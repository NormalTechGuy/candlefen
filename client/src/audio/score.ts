import type { Phase, View } from '../../../shared/protocol.ts';
import type { Bed, Instrument, Synth } from './synth.ts';

export type Scene = Exclude<Phase, 'over'> | NonNullable<View['outcome']>['reason'];
interface Air {
  // Band gains: wind over water, high reeds, under-board resonance.
  weather: readonly [number, number, number];
  root: number;
  mode: readonly number[];
  lead: Instrument;
  volume: number;
  pause: number;
  answer: number;
}

// Each outcome grows out of a different interval of the village's six-note
// reed scale. The night leaves only the two low, rubbing notes and a fifth.
const airs: Record<Scene, Air> = {
  lobby: { weather: [0.19, 0.047, 0.24], root: 146.83, mode: [0, 2, 3, 6, 7, 10], lead: 'reed', volume: 0.038, pause: 4, answer: 0.64 },
  day: { weather: [0.21, 0.061, 0.33], root: 146.83, mode: [0, 2, 3, 6, 7, 10], lead: 'bow', volume: 0.033, pause: 7, answer: 0.54 },
  moot: { weather: [0.063, 0.009, 0.064], root: 98, mode: [0, 5, 7, 12], lead: 'bow', volume: 0.019, pause: 13, answer: 0.15 },
  night: { weather: [0.043, 0.006, 0.079], root: 82.41, mode: [0, 1, 7], lead: 'reed', volume: 0.014, pause: 21, answer: 0 },
  'hollow-banished': { weather: [0.1, 0.028, 0.11], root: 196, mode: [0, 2, 4, 7, 9, 12], lead: 'reed', volume: 0.052, pause: 2.1, answer: 0.77 },
  'candle-complete': { weather: [0.14, 0.033, 0.13], root: 146.83, mode: [0, 4, 6, 7, 11, 14], lead: 'bow', volume: 0.057, pause: 3.5, answer: 0.94 },
  'hollow-parity': { weather: [0.08, 0.012, 0.35], root: 73.42, mode: [0, 1, 3, 6, 8], lead: 'bow', volume: 0.067, pause: 4, answer: 0.58 },
};

export class Score {
  private scene?: Scene;
  private phrase?: GainNode;
  private next = 0;
  private degree = 0;
  private beds: { gain: GainNode; stop: (at?: number) => void }[] = [];

  constructor(private synth: Synth, ambience: AudioNode, private music: AudioNode) {
    const layers: [Bed, number][] = [['wind', -0.49], ['reeds', 0.63], ['water', 0.09]];
    for (const [kind, pan] of layers) {
      const gain = synth.ctx.createGain();
      const stereo = synth.ctx.createStereoPanner();
      stereo.pan.value = pan;
      gain.gain.value = 0;
      gain.connect(stereo).connect(ambience);
      this.beds.push({ gain, stop: synth.bed(kind, gain, 1) });
    }
  }

  change(scene: Scene) {
    if (scene === this.scene) return;
    this.scene = scene;
    const ctx = this.synth.ctx;
    const t = ctx.currentTime;
    this.phrase?.gain.setTargetAtTime(0, t, 0.24);
    this.phrase = ctx.createGain();
    this.phrase.connect(this.music);
    this.degree = 0;
    this.next = t + (scene === 'night' ? 10 : scene === 'moot' ? 6 : 0.2);
    const air = airs[scene];
    for (let i = 0; i < this.beds.length; i++) this.beds[i]!.gain.gain.setTargetAtTime(air.weather[i]!, t, 0.51);
  }

  update(t: number) {
    if (!this.scene || !this.phrase || t < this.next) return;
    const { mode, root, lead, volume, pause, answer } = airs[this.scene];
    const pitch = (i: number) => root * 2 ** (mode[i % mode.length]! / 12);
    const length = 3.3 + Math.random() * 2.15;
    this.synth.note(this.phrase, t, lead, pitch(this.degree), volume, length);
    if (Math.random() < answer) {
      const reply = pitch(this.degree + (Math.random() < 0.7 ? 2 : 3));
      this.synth.note(this.phrase, t + length * 0.43, lead === 'reed' ? 'bow' : 'reed',
        lead === 'reed' ? reply / 2 : reply * 2, volume * 0.61, length * 0.81);
    }
    const step = Math.random() < 0.38 ? -1 : Math.random() < 0.65 ? 1 : 2;
    this.degree = (this.degree + step + mode.length) % mode.length;
    this.next = t + pause * (0.86 + Math.random() * 0.9);
  }

  stop(at = this.synth.ctx.currentTime) {
    for (const bed of this.beds) bed.stop(at);
    this.phrase?.gain.setTargetAtTime(0, at, 0.05);
  }
}
