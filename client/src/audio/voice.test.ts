import { afterEach, expect, test, vi } from 'vitest';
import { VOICE_RANGE } from '../../../shared/constants.ts';
import type { ClientMsg, Phase, PlayerView, Status, View } from '../../../shared/protocol.ts';
import { Voice, createVoice, obstructed, route } from './voice.ts';

function view(id = 'a', phase: Phase = 'day', self: Status = 'living', other: Status = 'living'): View {
  const player: PlayerView = {
    id: id === 'a' ? 'b' : 'a', name: 'Rush', seat: 1, bot: false, connected: true, status: other,
    pos: { x: 1, z: 0, moving: false, yaw: 0 }, working: false, lantern: false,
  };
  return {
    t: 'view', tick: 1, phase, remaining: 10, day: 1, seats: 5, host: 'a', wax: 0, waxGoal: 12,
    players: [player], traces: [], litLamps: [], shown: [], ballots: {}, outcome: null,
    self: { id, side: null, status: self, x: 0, z: 0, ackSeq: 0, oil: 1, residue: [], errand: null,
      evidence: [], canSnuff: null, snuffUsed: false, flickerUsed: false },
  };
}

test.each(['lobby', 'day', 'moot', 'night', 'over'] as const)('%s voice follows the chat partition', phase => {
  const states = ['living', 'snuffed', 'banished'] as const;
  for (const self of states) for (const remote of states) {
    const v = view('a', phase, self, remote), p = v.players[0]!;
    const together = phase === 'lobby' || phase === 'over';
    const ghosts = self !== 'living' && remote !== 'living';
    const living = self === 'living' && remote === 'living';
    const global = together || ghosts || (living && phase === 'moot');
    p.pos!.x = VOICE_RANGE;
    expect(route(v, p)).toBe(global ? 'clear' : living ? 'near' : null);
    p.pos!.z = 0.1;
    expect(route(v, p)).toBe(global ? 'clear' : null);
    p.pos = null;
    expect(route(v, p)).toBe(global ? 'clear' : null);
    p.connected = false;
    expect(route(v, p)).toBeNull();
    p.connected = p.bot = true;
    expect(route(v, p)).toBeNull();
  }
});

test('voices travel clearly through the moothouse doorway but not across timber', () => {
  expect(obstructed(0, 0, 0, -9)).toBe(false);
  expect(obstructed(0, -9, 0, 0)).toBe(false);
  expect(obstructed(1, -9, 1, -4)).toBe(true);
  expect(obstructed(0, 0, 10, 0)).toBe(true);
  expect(obstructed(0, 0, -8, -5)).toBe(true);
  expect(obstructed(2, -6, -3, 6)).toBe(false);
});

class Peer {
  signalingState = 'stable';
  connectionState = 'new';
  localDescription?: { toJSON(): RTCSessionDescriptionInit };
  onconnectionstatechange?: () => void;
  onnegotiationneeded?: () => Promise<void>;
  ontrack?: (e: { track: { kind: string } }) => void;
  sender = { replaceTrack: vi.fn(async () => { this.sending = true; }) };
  sending = false;
  addTrack = vi.fn(() => { this.sending = true; return this.sender; });
  removeTrack = vi.fn(() => { this.sending = false; });
  getTransceivers = () => [{ sender: this.sender, direction: this.sending ? 'sendrecv' : 'recvonly' }];
  addIceCandidate = vi.fn();
  close = vi.fn();
  setRemoteDescription = vi.fn(async ({ type }: RTCSessionDescriptionInit) => {
    this.signalingState = type === 'offer' ? 'have-remote-offer' : 'stable';
  });
  async setLocalDescription() {
    const type = this.signalingState === 'have-remote-offer' ? 'answer' : 'offer';
    this.signalingState = type === 'offer' ? 'have-local-offer' : 'stable';
    this.localDescription = { toJSON: () => ({ type, sdp: this.sending ? 'audio' : 'recvonly' }) };
  }
}

type Packet = { kind: string; key: string; reply?: string; sending?: boolean };
function seat(id: string) {
  const sent: Packet[] = [], peers: Peer[] = [];
  const dispose = vi.fn(), updateSettings = vi.fn(), stop = vi.fn();
  const track: { stop: typeof stop; onended?: () => void } = { stop };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  const capture = vi.fn(async () => stream);
  const game = { updateSettings, send(m: ClientMsg) { if (m.t === 'rtc') sent.push(m.data as Packet); } };
  const voice = new Voice(game, {
    capture,
    connect() {
      const pc = new Peer();
      peers.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    play: () => ({ position: vi.fn(), dispose }),
  });
  const receive = (packet: Packet) => voice.signal(id === 'a' ? 'b' : 'a', packet);
  return { voice, peers, sent, stop, dispose, receive, updateSettings, capture, track };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('insecure LAN: no randomUUID or mediaDevices, but offers still get a recvonly answer', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('RTCPeerConnection', Peer);
  const sent: Packet[] = [];
  const updateSettings = vi.fn();
  const voice = createVoice({
    updateSettings,
    send(msg) { if (msg.t === 'rtc') sent.push(msg.data as Packet); },
  }, {} as AudioNode)!;
  voice.configure(true, true);
  voice.update(view('a'));
  await vi.advanceTimersByTimeAsync(0);
  expect(updateSettings).toHaveBeenCalledWith({ microphone: false });
  const hello = sent[0]!;
  expect(hello.sending).toBe(false);
  const peer = { key: 'remote-generation', reply: hello.key };
  voice.signal('b', { ...peer, kind: 'ready', sending: true });
  voice.signal('b', { ...peer, kind: 'description', description: { type: 'offer', sdp: 'audio' } });
  await vi.advanceTimersByTimeAsync(0);
  expect(sent.at(-1)).toMatchObject({ kind: 'description', description: { type: 'answer', sdp: 'recvonly' } });
  voice.leave();
});

async function pair(aSends = true, bSends = true) {
  vi.useFakeTimers();
  const a = seat('a'), b = seat('b');
  a.voice.configure(aSends, true);
  b.voice.configure(bSends, true);
  await vi.advanceTimersByTimeAsync(0);
  a.voice.update(view('a', 'night'));
  b.voice.update(view('b', 'night'));
  const deliver = () => {
    while (a.sent.length) b.receive(a.sent.shift()!);
    while (b.sent.length) a.receive(b.sent.shift()!);
  };
  deliver(); deliver();
  return { a, b, ap: a.peers[0]!, bp: b.peers[0]!, deliver };
}

test('simultaneous offers: only the polite end rolls back; the other ignores colliding ICE', async () => {
  const { a, b, ap, bp, deliver } = await pair();
  // Establish the normal one-offer call first, then collide on renegotiation.
  await ap.onnegotiationneeded!();
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  expect([ap.signalingState, bp.signalingState]).toEqual(['stable', 'stable']);
  ap.setRemoteDescription.mockClear();
  bp.setRemoteDescription.mockClear();
  await Promise.all([ap.onnegotiationneeded!(), bp.onnegotiationneeded!()]);
  b.sent.push({ ...b.sent[0]!, kind: 'ice' });
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  expect(ap.setRemoteDescription).not.toHaveBeenCalled();
  expect(ap.addIceCandidate).not.toHaveBeenCalled();
  expect(bp.setRemoteDescription).toHaveBeenCalledWith({ type: 'offer', sdp: 'audio' });
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  expect(ap.setRemoteDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'audio' });
  expect(ap.addTrack).toHaveBeenCalledOnce();
  expect(bp.addTrack).toHaveBeenCalledOnce();
  expect([ap.signalingState, bp.signalingState]).toEqual(['stable', 'stable']);
  a.voice.leave(); b.voice.leave();
});

test('a snuffed client immediately stops both directions; no death notification or inference on the other end', async () => {
  const { a, b, ap, bp } = await pair();
  bp.ontrack!({ track: { kind: 'audio' } });
  b.voice.update(view('b', 'night', 'snuffed'));
  expect(bp.close).toHaveBeenCalledOnce();
  expect(b.dispose).toHaveBeenCalledOnce();
  // The server drops any bye. The other end just sees an ordinary lost peer.
  ap.connectionState = 'failed'; ap.onconnectionstatechange!();
  await vi.advanceTimersByTimeAsync(2000);
  expect(a.sent.map(p => p.kind)).toEqual(['ready']);
  expect(a.updateSettings).not.toHaveBeenCalled();
  const hidden = view('a', 'night'); hidden.players[0]!.pos = null;
  a.voice.update(hidden);
  await vi.advanceTimersByTimeAsync(60000);
  expect(a.sent).toHaveLength(1);
  a.voice.update(view('a', 'day', 'living', 'snuffed'));
  a.voice.update(view('a', 'over', 'living', 'snuffed'));
  expect(a.sent.at(-1)!.key).not.toBe(a.sent[0]!.key);
  a.voice.leave(); b.voice.leave();
});

test('unanswered offers time out with backoff; old answers cannot revive a link', async () => {
  const { a, b, ap, bp } = await pair();
  await ap.onnegotiationneeded!();
  await bp.onnegotiationneeded!();
  const stale = { ...b.sent[0]!, description: { type: 'answer', sdp: 'audio' } };
  a.sent.length = 0;
  await vi.advanceTimersByTimeAsync(16999);
  expect(ap.close).toHaveBeenCalledOnce();
  expect(a.sent).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(a.sent[0]!.kind).toBe('ready');
  a.receive({ kind: 'ready', key: 'next', reply: a.sent[0]!.key, sending: true });
  a.receive(stale);
  await vi.advanceTimersByTimeAsync(18999);
  expect(a.peers[1]!.setRemoteDescription).not.toHaveBeenCalled();
  expect(a.sent).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(a.sent).toHaveLength(2);
  a.voice.leave(); b.voice.leave();
});

test('muting, leaving and crossing out of range dispose remote audio and cancel pending negotiation', async () => {
  const { a, b, ap, bp } = await pair();
  ap.ontrack!({ track: { kind: 'audio' } });
  const pending = ap.onnegotiationneeded!();
  a.voice.configure(false, false);
  await pending;
  expect(a.sent.map(p => p.kind)).toEqual(['bye']);
  expect(a.stop).toHaveBeenCalledOnce();
  expect(a.dispose).toHaveBeenCalledOnce();
  expect(ap.close).toHaveBeenCalledOnce();
  const far = view('b'); far.players[0]!.pos!.x = VOICE_RANGE + 1;
  b.voice.update(far);
  expect(bp.close).toHaveBeenCalledOnce();
  expect(b.stop).not.toHaveBeenCalled();
  b.voice.leave();
  expect(b.stop).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test('mic denial falls back to chat and a late grant after leaving releases the microphone', async () => {
  const a = seat('a');
  expect(a.capture).not.toHaveBeenCalled();
  a.capture.mockRejectedValueOnce(new Error('denied'));
  a.voice.configure(true, false);
  await Promise.resolve();
  expect(a.updateSettings).toHaveBeenCalledWith({ microphone: false });
  a.voice.configure(true, false);
  a.voice.leave();
  await Promise.resolve();
  expect(a.stop).toHaveBeenCalledOnce();
  expect(a.sent).toEqual([]);
});

test.each([true, false])('the only sender initiates and the listener needs no microphone (a sends: %s)', async aSends => {
  const { a, b, ap, bp, deliver } = await pair(aSends, !aSends);
  const sender = aSends ? ap : bp, receiver = aSends ? bp : ap;
  const listener = aSends ? b : a;
  expect(listener.capture).not.toHaveBeenCalled();
  expect(sender.addTrack).toHaveBeenCalledOnce();
  expect(receiver.addTrack).not.toHaveBeenCalled();
  await sender.onnegotiationneeded!();
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  expect(sender.setRemoteDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'recvonly' });
  expect(receiver.addTrack).not.toHaveBeenCalled();
  receiver.ontrack!({ track: { kind: 'audio' } });
  listener.voice.configure(false, false);
  expect(receiver.close).toHaveBeenCalledOnce();
  expect(listener.dispose).toHaveBeenCalledOnce();
  a.voice.leave(); b.voice.leave();
});

test('two listeners exchange no SDP or candidates, then a new sender can start the call', async () => {
  const { a, b, deliver } = await pair(false, false);
  await vi.advanceTimersByTimeAsync(60000);
  expect(a.capture).not.toHaveBeenCalled();
  expect(b.capture).not.toHaveBeenCalled();
  expect(a.peers).toEqual([]);
  expect(b.peers).toEqual([]);
  expect(a.sent).toEqual([]);
  expect(b.sent).toEqual([]);
  b.voice.configure(true, true);
  await vi.advanceTimersByTimeAsync(0);
  deliver(); deliver();
  expect(b.peers[0]!.addTrack).toHaveBeenCalledOnce();
  expect(a.peers[0]!.addTrack).not.toHaveBeenCalled();
  b.voice.configure(false, true);
  deliver(); deliver();
  expect(a.peers[0]!.close).toHaveBeenCalledOnce();
  expect(b.peers[0]!.close).toHaveBeenCalledOnce();
  a.voice.leave(); b.voice.leave();
});

test('microphone changes, unplug and playback muting preserve an incoming call', async () => {
  const { a, b, ap, bp, deliver } = await pair(false, true);
  await bp.onnegotiationneeded!();
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  ap.ontrack!({ track: { kind: 'audio' } });
  a.voice.configure(true, true);
  await vi.advanceTimersByTimeAsync(0);
  deliver(); deliver();
  expect(ap.addTrack).toHaveBeenCalledOnce();
  a.voice.configure(true, false);
  expect(a.stop).not.toHaveBeenCalled();
  a.voice.configure(false, true);
  deliver(); deliver();
  expect(a.stop).toHaveBeenCalledOnce();
  expect(ap.removeTrack).toHaveBeenCalledWith(ap.sender);
  a.voice.configure(true, true);
  await vi.advanceTimersByTimeAsync(0);
  deliver(); deliver();
  expect(ap.sender.replaceTrack).toHaveBeenCalledOnce();
  a.track.onended!();
  deliver(); deliver();
  expect(a.updateSettings).toHaveBeenCalledWith({ microphone: false });
  expect(ap.removeTrack).toHaveBeenCalledTimes(2);
  expect(ap.close).not.toHaveBeenCalled();
  expect(bp.close).not.toHaveBeenCalled();
  expect(a.dispose).not.toHaveBeenCalled();
  a.voice.leave(); b.voice.leave();
});

test('refusing capture still allows a recvonly connection; snuffing a listener immediately silences it', async () => {
  const { a, b, deliver } = await pair(false, false);
  a.capture.mockRejectedValueOnce(new Error('refused'));
  a.voice.configure(true, true);
  b.voice.configure(true, true);
  await vi.advanceTimersByTimeAsync(0);
  deliver(); deliver();
  const listener = a.peers[0]!, sender = b.peers[0]!;
  await sender.onnegotiationneeded!();
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  deliver();
  await vi.advanceTimersByTimeAsync(0);
  expect(sender.setRemoteDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'recvonly' });
  expect(a.updateSettings).toHaveBeenCalledWith({ microphone: false });
  listener.ontrack!({ track: { kind: 'audio' } });
  a.voice.update(view('a', 'night', 'snuffed'));
  expect(listener.close).toHaveBeenCalledOnce();
  expect(a.dispose).toHaveBeenCalledOnce();
  expect(a.updateSettings).toHaveBeenCalledOnce();
  expect(a.sent.map(p => p.kind)).toEqual(['bye']);
  a.voice.leave(); b.voice.leave();
});
