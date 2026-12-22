import { Vector3 } from 'three';
import type { ServerMsg } from '../../../shared/protocol.ts';
import type { CreateAudio, Settings } from '../contracts.ts';
import { Village } from './village.ts';
import { createVoice, type Voice } from './voice.ts';

// A short wooden reflection in each ear, without a recirculating delay that
// would mask the direction of the next footfall.
function reflect(ctx: BaseAudioContext, bus: GainNode, pan: number, seconds: number) {
  const delay = ctx.createDelay(0.1);
  const filter = ctx.createBiquadFilter();
  const level = ctx.createGain();
  const stereo = ctx.createStereoPanner();
  delay.delayTime.value = seconds;
  filter.frequency.value = 1850;
  level.gain.value = 0.087;
  stereo.pan.value = pan;
  bus.connect(delay).connect(filter).connect(level).connect(stereo);
  return stereo;
}

class Mix {
  readonly effects: GainNode;
  readonly music: GainNode;
  readonly voices: GainNode;
  private master: GainNode;
  private meter: AnalyserNode;
  private samples = new Float32Array(1024);
  private lastCheck = 0;
  private lastSpeech = -1;
  private ducked = false;

  constructor(private ctx: BaseAudioContext) {
    this.effects = ctx.createGain();
    this.voices = ctx.createGain();
    this.music = ctx.createGain();
    this.master = ctx.createGain();
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = this.samples.length;
    this.music.connect(this.effects);
    this.effects.connect(this.master);
    reflect(ctx, this.effects, -0.68, 0.029).connect(this.master);
    reflect(ctx, this.effects, 0.74, 0.048).connect(this.master);
    this.voices.connect(this.meter).connect(this.master);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 4;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.19;
    // Catch sub-attack transients even if nine microphones peak together.
    const ceiling = ctx.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = i / 1024 - 1;
      curve[i] = Math.abs(x) < 0.76 ? x : Math.sign(x) * (0.76 + 0.22 * Math.tanh((Math.abs(x) - 0.76) / 0.22));
    }
    ceiling.curve = curve;
    this.master.connect(limiter).connect(ceiling).connect(ctx.destination);
  }

  volumes(s: Readonly<Settings>) {
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.017);
    this.voices.gain.setTargetAtTime(s.voice, t, 0.017);
    if (s.voice === 0 && this.ducked) {
      this.lastSpeech = -1;
      this.ducked = false;
      this.music.gain.setTargetAtTime(1, t, 0.42);
    }
  }

  audible(on: boolean) {
    const gain = this.effects.gain, t = this.ctx.currentTime;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(on ? 1 : 0, t + 0.024);
  }

  duck() {
    const t = this.ctx.currentTime;
    if (t - this.lastCheck < 0.045) return;
    this.lastCheck = t;
    this.meter.getFloatTimeDomainData(this.samples);
    let energy = 0;
    for (let i = 0; i < this.samples.length; i++) energy += this.samples[i]! ** 2;
    if (energy > this.samples.length * 0.000045) this.lastSpeech = t;
    const speaking = t - this.lastSpeech < 0.42;
    if (this.ducked !== speaking) {
      this.ducked = speaking;
      this.music.gain.setTargetAtTime(speaking ? 0.21 : 1, t, speaking ? 0.054 : 0.42);
    }
  }
}

export const createAudio: CreateAudio = (game, camera) => {
  let ctx: AudioContext | undefined;
  let mix: Mix | undefined;
  let voice: Voice | undefined;
  let village: Village | undefined;
  let connected = false;
  const forward = new Vector3(), up = new Vector3();
  const visibility = () => mix?.audible(!!village && !document.hidden);
  document.addEventListener('visibilitychange', visibility);
  const settings = (s: Readonly<Settings>) => {
    mix?.volumes(s);
    voice?.configure(!!village && s.microphone, !!village && s.voice > 0);
    if (village && !voice && s.microphone) game.updateSettings({ microphone: false });
  };
  function leave() {
    voice?.leave();
    village?.dispose();
    village = undefined;
    visibility();
  }
  const offConnection = game.onConnection(state => {
    connected = state === 'open';
    if (!connected) leave();
  });
  function join() {
    if (!mix || village) return;
    village = new Village(mix.effects, mix.music);
    visibility();
    settings(game.settings);
  }
  function receive(msg: ServerMsg | Readonly<Settings>) {
    if (!('t' in msg)) return settings(msg);
    switch (msg.t) {
      case 'view':
        join();
        voice?.update(msg);
        village?.accept(msg);
        break;
      case 'rtc': voice?.signal(msg.from, msg.data); break;
      case 'event':
        // Do not wait for the next position snapshot to leave the living.
        if (msg.event.kind === 'snuffed-you') voice?.clear();
        village?.event(msg.event);
        break;
      case 'welcome': leave(); break;
    }
  }

  // Socket and settings listeners run synchronously, before the UI. Isolate
  // the device boundary: an unexpected browser audio failure must not consume
  // the game message or leave the microphone recording in a broken session.
  function fromGame(msg: ServerMsg | Readonly<Settings>) {
    try { receive(msg); }
    catch (error) {
      dispose();
      if (game.settings.microphone) game.updateSettings({ microphone: false });
      if (!(error instanceof DOMException)) console.error('Audio disabled', error);
    }
  }
  const offMessage = game.onMessage(fromGame);
  const offSettings = game.onSettings(fromGame);
  function dispose() {
    offMessage(); offSettings(); offConnection();
    document.removeEventListener('visibilitychange', visibility);
    leave();
    if (ctx && ctx.state !== 'closed') void ctx.close();
  }

  return {
    async unlock() {
      if (!ctx) {
        ctx = new AudioContext({ latencyHint: 'interactive' });
        mix = new Mix(ctx);
        voice = createVoice(game, mix.voices);
        if (connected && game.view) {
          join();
          voice?.update(game.view);
          village?.accept(game.view);
        }
      }
      if (ctx.state === 'suspended') await ctx.resume();
    },
    update() {
      if (!ctx || !village) return;
      const ear = ctx.listener;
      const p = camera.position;
      forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      ear.setPosition(p.x, p.y, p.z);
      ear.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
      if (game.settings.voice > 0) mix?.duck();
    },
    dispose,
  };
};
