import { EYE_HEIGHT, VOICE_RANGE } from '../../../shared/constants.ts';
import { wallBetween } from '../../../shared/layout.ts';
import type { GameEvent, PlayerView, View } from '../../../shared/protocol.ts';
import type { Game } from '../contracts.ts';

// Only the server's copy of a position determines eligibility. In particular, a
// missing position during the night is indistinguishable from being far away.
export function route(view: View, other: PlayerView): 'clear' | 'near' | 'send' | 'receive' | null {
  const { phase, self } = view;
  if (other.id === self.id || other.bot || !other.connected) return null;
  if (phase === 'lobby' || phase === 'over') return 'clear';
  const living = self.status === 'living';
  if (living !== (other.status === 'living')) {
    if (phase !== 'moot') return null;
    return living ? 'send' : 'receive';
  }
  if (!living || phase === 'moot') return 'clear';
  const p = other.pos;
  return p && (p.x - self.x) ** 2 + (p.z - self.z) ** 2 <= VOICE_RANGE ** 2 ? 'near' : null;
}

const iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
const { VITE_TURN_URL, VITE_TURN_USER, VITE_TURN_PASS } = import.meta.env;
if (VITE_TURN_URL) iceServers.push({ urls: VITE_TURN_URL, username: VITE_TURN_USER, credential: VITE_TURN_PASS });

export interface Playback {
  position(view: View, player: PlayerView): void;
  dispose(): void;
}

function playTrack(output: AudioNode, track: MediaStreamTrack, paused: Set<() => void>): Playback {
  const ctx = output.context as AudioContext;
  const stream = new MediaStream([track]);
  // Keep Safari and Chromium pulling the remote stream. Only the Web Audio
  // branch is audible; never unmute the element, even to recover playback.
  const element = new Audio();
  element.muted = true;
  element.srcObject = stream;
  const defer = () => {
    if (element.srcObject === stream) paused.add(start);
  };
  function start() {
    paused.delete(start);
    void element.play().catch(defer);
  }
  element.onpause = defer;
  start();
  const source = ctx.createMediaStreamSource(stream);
  const filter = ctx.createBiquadFilter();
  const volume = ctx.createGain();
  const panner = ctx.createPanner();
  panner.rolloffFactor = 0;
  filter.Q.value = -3;
  volume.gain.value = 0;
  source.connect(filter).connect(volume);
  panner.connect(output);
  let spatial: boolean | undefined;
  let x = NaN, z = NaN, ox = NaN, oz = NaN;
  return {
    position(view, player) {
      const near = route(view, player) === 'near';
      if (near !== spatial) {
        volume.disconnect();
        volume.connect(near ? panner : output);
        spatial = near;
        x = NaN;
      } else if (!near) return;
      const p = player.pos;
      const now = ctx.currentTime;
      let level = 1, cutoff = 18000;
      if (near && p) {
        if (x === p.x && z === p.z && ox === view.self.x && oz === view.self.z) return;
        const first = Number.isNaN(x);
        x = p.x; z = p.z; ox = view.self.x; oz = view.self.z;
        if (first) panner.setPosition(x, EYE_HEIGHT, z);
        else {
          panner.positionX.setTargetAtTime(x, now, 0.03);
          panner.positionZ.setTargetAtTime(z, now, 0.03);
        }
        const d = Math.hypot(x - ox, z - oz);
        level = Math.min(1, (VOICE_RANGE - d) / (VOICE_RANGE - 3));
        if (wallBetween(view.self, p)) {
          cutoff = 2100;
          level *= 0.76;
        }
      }
      filter.frequency.setTargetAtTime(cutoff, now, 0.025);
      volume.gain.setTargetAtTime(level, now, 0.025);
    },
    dispose() {
      paused.delete(start);
      element.onpause = null;
      element.pause();
      element.srcObject = null;
      source.disconnect(); filter.disconnect(); volume.disconnect(); panner.disconnect();
      track.stop();
    },
  };
}

type Signal = { key: string; reply?: string } & (
  | { kind: 'ready'; sending: boolean }
  | { kind: 'bye' }
  | { kind: 'description'; description: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit }
);

export interface Devices {
  capture(): Promise<MediaStream | null>;
  connect(): RTCPeerConnection;
  play(track: MediaStreamTrack, paused: Set<() => void>): Playback;
}

function stop(stream: MediaStream | undefined) {
  if (stream) for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

// randomUUID is secure-context-only, but a listener may be on a LAN origin
// without mediaDevices. The generation key is a correlation ID, not a secret.
function generationKey() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

// One earshot interval, potentially spanning several connection attempts.
// Exchanging intent before opening a peer keeps two listeners from sharing
// addresses. Keys reject delayed answers and ICE from previous encounters.
class Link {
  private key = generationKey();
  private remoteSending = false;
  private received?: MediaStreamTrack;
  private remote = '';
  private pc?: RTCPeerConnection;
  private playback?: Playback;
  private timer?: NodeJS.Timeout;
  private backoff = 2000;
  private pending = Promise.resolve();
  private sender?: RTCRtpSender;
  private offering = false;
  private ignoring = false;

  constructor(private game: Pick<Game, 'send'>, private devices: Devices, private stream: MediaStream | undefined,
    private view: View, private player: PlayerView, readonly direction: 'send' | 'receive' | 'both',
    private paused: Set<() => void>) {
    this.start();
  }

  position(view: View, player: PlayerView, stream: MediaStream | undefined) {
    this.view = view;
    this.player = player;
    this.playback?.position(view, player);
    if (this.stream === stream) return;
    this.stream = stream;
    if (!stream && !this.remoteSending) {
      this.close();
      this.key = generationKey();
    }
    // Announce a change before the negotiationneeded event it may cause.
    // Keep the same peer and receiver whenever the other end is speaking.
    this.start();
    const pc = this.pc;
    if (!pc) return;
    if (!stream) {
      if (this.sender) pc.removeTrack(this.sender);
    } else if (!this.sender) {
      this.attach(pc, stream);
    } else {
      const sender = this.sender;
      const transceiver = pc.getTransceivers().find(t => t.sender === sender);
      if (transceiver) transceiver.direction = 'sendrecv';
      void sender.replaceTrack(stream.getAudioTracks()[0]!).catch(() => { if (pc === this.pc) this.retry(); });
    }
  }

  matches(view: View) {
    return this.view === view;
  }

  private send(data: Signal) {
    this.game.send({ t: 'rtc', to: this.player.id, data });
  }

  private start() {
    if (!this.pc) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.retry(), 10000);
    }
    this.send({ kind: 'ready', key: this.key, sending: !!this.stream });
  }

  private retry() {
    this.close();
    this.key = generationKey();
    this.timer = setTimeout(() => this.start(), this.backoff);
    this.backoff = Math.min(32000, this.backoff * 2);
  }

  private close() {
    clearTimeout(this.timer);
    const pc = this.pc;
    this.pc = undefined;
    this.remote = '';
    this.playback?.dispose();
    this.playback = undefined;
    pc?.close();
    this.pending = Promise.resolve();
    this.remoteSending = this.offering = this.ignoring = false;
    this.sender = undefined;
    this.received = undefined;
  }

  dispose() {
    if (this.remote) this.send({ kind: 'bye', key: this.key, reply: this.remote });
    this.close();
  }

  receive(data: unknown) {
    if (!data || typeof data !== 'object') return;
    const signal = data as Signal;
    if (typeof signal.key !== 'string' || !signal.key || (signal.reply && signal.reply !== this.key)) return;
    if (signal.kind === 'ready') {
      if (!signal.reply) this.send({ kind: 'ready', key: this.key, reply: signal.key, sending: !!this.stream });
      const remoteSending = this.direction !== 'send' && signal.sending;
      if (!this.stream && !remoteSending) {
        this.close();
        return;
      }
      if (this.remote !== signal.key) this.close();
      this.remote = signal.key;
      this.remoteSending = remoteSending;
      if (!this.pc) {
        try { this.open(); } catch { this.retry(); }
      }
      return;
    }
    const pc = this.pc;
    if (!pc || this.remote !== signal.key || signal.reply !== this.key) return;
    if (signal.kind === 'bye') return this.retry();
    // Trickle candidates can arrive while setRemoteDescription is still pending.
    // Serialising incoming operations also ensures an answer completes before
    // deciding whether the next offer collides.
    this.pending = this.pending.then(async () => {
      if (pc !== this.pc) return;
      if (signal.kind === 'ice') {
        if (!this.ignoring) await pc.addIceCandidate(signal.candidate);
      } else if (signal.kind === 'description') {
        const offer = signal.description.type === 'offer';
        const collision = offer && (this.offering || pc.signalingState !== 'stable');
        const polite = this.view.self.id > this.player.id;
        this.ignoring = !polite && collision;
        if (this.ignoring) return;
        // The polite peer implicitly rolls back its own offer on collision.
        await pc.setRemoteDescription(signal.description);
        if (offer && pc === this.pc) {
          if (this.stream && !this.sender) this.attach(pc, this.stream);
          await this.describe(pc);
        }
      }
    }).catch(() => { if (pc === this.pc) this.retry(); });
  }

  private async describe(pc: RTCPeerConnection) {
    await pc.setLocalDescription();
    if (pc === this.pc && pc.localDescription) {
      this.send({ kind: 'description', key: this.key, reply: this.remote, description: pc.localDescription.toJSON() });
    }
  }

  private open() {
    const pc = this.pc = this.devices.connect();
    this.timer = setTimeout(() => this.retry(), 15000);
    pc.onnegotiationneeded = async () => {
      if (pc !== this.pc) return;
      this.offering = true;
      try { await this.describe(pc); }
      catch { if (pc === this.pc) this.retry(); }
      finally { if (pc === this.pc) this.offering = false; }
    };
    pc.onicecandidate = ({ candidate }) => {
      if (pc === this.pc && candidate) this.send({ kind: 'ice', key: this.key, reply: this.remote, candidate: candidate.toJSON() });
    };
    pc.ontrack = ({ track }) => {
      if (pc !== this.pc || this.direction === 'send' || track.kind !== 'audio' || this.received === track) return;
      this.received = track;
      this.playback?.dispose();
      this.playback = this.devices.play(track, this.paused);
      this.playback.position(this.view, this.player);
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      switch (pc.connectionState) {
        case 'connected':
          this.backoff = 2000;
          clearTimeout(this.timer);
          break;
        case 'failed': case 'closed': case 'disconnected': this.retry(); break;
      }
    };
    // Only a sender can start. A bare receiver implicitly answers recvonly.
    // For two senders break the tie by id; later renegotiation can still glare.
    if (this.stream && (!this.remoteSending || this.view.self.id < this.player.id)) this.attach(pc, this.stream);
  }

  private attach(pc: RTCPeerConnection, stream: MediaStream) {
    const track = stream.getAudioTracks()[0]!;
    this.sender = this.direction === 'send'
      ? pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] }).sender
      : pc.addTrack(track, stream);
  }
}

export class Voice {
  private links = new Map<string, Link>();
  private paused = new Set<() => void>();
  private stream?: MediaStream;
  private microphone = false;
  private listening = false;
  private generation = 0;
  private view?: View;
  private awaitingView = false;

  constructor(private game: Pick<Game, 'send' | 'updateSettings'>, private devices: Devices) {}

  unlock() {
    if (this.paused.size) for (const start of this.paused) start();
  }

  configure(microphone: boolean, listening: boolean) {
    if (this.microphone === microphone && this.listening === listening) return;
    this.listening = listening;
    if (microphone !== this.microphone) {
      this.microphone = microphone;
      const generation = ++this.generation;
      if (!microphone) {
        stop(this.stream);
        this.stream = undefined;
      } else {
        const lost = () => {
          if (generation !== this.generation) return;
          this.configure(false, this.listening);
          this.game.updateSettings({ microphone: false });
        };
        void this.devices.capture().then(stream => {
          if (!stream) return lost();
          if (generation !== this.generation) return stop(stream);
          this.stream = stream;
          for (const track of stream.getAudioTracks()) {
            if (track.readyState === 'ended') return lost();
            track.onended = lost;
          }
          if (this.view && !this.awaitingView) this.update(this.view);
        }, lost);
      }
    }
    if (!this.stream && !this.listening) this.clear();
    else if (this.view && !this.awaitingView) this.update(this.view);
  }

  // Events precede the next snapshot. Stop affected streams now, and never
  // rebuild from pre-verdict statuses if a mic grant arrives in that gap.
  event(event: GameEvent) {
    if (event.kind === 'snuffed-you') {
      this.awaitingView = true;
      this.clear();
      return;
    }
    if (this.view?.phase !== 'moot') return;
    if (event.kind !== 'verdict' && (event.kind !== 'phase' || event.phase === 'moot')) return;
    this.awaitingView = true;
    const banished = event.kind === 'verdict' ? event.banished : null;
    if (banished === this.view.self.id || (event.kind === 'phase' && event.phase === 'over')) {
      this.clear();
      return;
    }
    for (const [id, link] of this.links) {
      if (link.direction === 'both' && id !== banished) continue;
      link.dispose();
      this.links.delete(id);
    }
  }

  update(view: View) {
    this.awaitingView = false;
    const last = this.view;
    this.view = view;
    if (!this.stream && !this.listening) return this.clear();
    if (last && (last.self.id !== view.self.id || last.self.status !== view.self.status ||
        (last.phase !== view.phase && (view.phase === 'over' || view.phase === 'lobby' || last.phase === 'lobby')))) this.clear();
    for (let i = 0; i < view.players.length; i++) {
      const p = view.players[i]!;
      const path = route(view, p);
      if (!path) continue;
      const direction = path === 'send' || path === 'receive' ? path : 'both';
      // Never hand a wisp's microphone to a living peer, including on a
      // settings change, retry or re-offer. Other wisps still get the stream.
      const stream = direction === 'receive' ? undefined : this.stream;
      const link = this.links.get(p.id);
      const old = last?.players[i];
      if (link && link.direction === direction && old?.id === p.id && old.status === p.status) {
        link.position(view, p, stream);
      } else {
        link?.dispose();
        this.links.set(p.id, new Link(this.game, this.devices, stream, view, p, direction, this.paused));
      }
    }
    for (const [id, link] of this.links) {
      if (link.matches(view)) continue;
      link.dispose();
      this.links.delete(id);
    }
  }

  signal(from: string, data: unknown) {
    this.links.get(from)?.receive(data);
  }

  private clear() {
    for (const link of this.links.values()) link.dispose();
    this.links.clear();
  }

  leave() {
    this.view = undefined;
    this.clear();
    this.configure(false, false);
  }
}

export function createVoice(game: Pick<Game, 'send' | 'updateSettings'>, output: AudioNode) {
  if (!globalThis.RTCPeerConnection) return;
  return new Voice(game, {
    async capture() {
      // Insecure LAN pages can receive WebRTC but have no capture API.
      if (!navigator.mediaDevices?.getUserMedia) return null;
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    },
    connect: () => new RTCPeerConnection({ iceServers }),
    play: (track, paused) => playTrack(output, track, paused),
  });
}
