import type { PlaceId } from '../../../shared/protocol.ts';

export type Cue = 'creak' | 'call' | 'drip' | 'ember' | 'work' | 'done' | 'pickup' | 'ignite' | 'quench'
  | 'low' | 'pulse' | 'snuff' | 'drift' | 'bell' | 'vote' | 'banish' | 'spare' | 'dawn' | 'flicker'
  | 'lamp-out' | 'lamp-in' | 'breath' | 'culprit' | 'gather';
export type Bed = 'wind' | 'reeds' | 'water' | 'hiss' | 'coals' | 'flight';
export type Instrument = 'bow' | 'reed';

// Centre frequency, bandwidth (Q), modulation frequency and sweep depth.
const textures: Record<Bed, readonly [number, number, number, number]> = {
  wind: [290, 1.45, 0.082, 130], reeds: [1950, 2.6, 0.137, 780],
  water: [135, 3.4, 0.43, 57], hiss: [3600, 1.7, 2.3, 380], coals: [490, 0.8, 0.76, 160],
  flight: [2750, 5.2, 0.72, 530],
};

const emberPitches = [440, 493.88, 523.25, 587.33, 659.25, 698.46, 739.99, 783.99];

// Heel resonance, plank mode, scrape centre, scrape length. Outdoors the
// board has no air cavity below it; the reed mat almost swallows the heel.
const floors: Record<PlaceId | 'walk', readonly [number, number, number, number]> = {
  walk: [103, 279, 1530, 0.095], moothouse: [72, 161, 810, 0.13],
  chandlery: [89, 222, 1010, 0.105], smokehouse: [80, 204, 2360, 0.16],
  'reed-loft': [65, 122, 3240, 0.25], 'peat-kiln': [95, 354, 1250, 0.19], ferry: [119, 326, 2770, 0.14],
};

export class Synth {
  private noise: AudioBuffer;
  private waves: Record<Instrument, PeriodicWave>;

  constructor(readonly ctx: BaseAudioContext) {
    this.noise = ctx.createBuffer(1, 3 * ctx.sampleRate, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    // Nasal stopped-pipe odd harmonics, and a bowed string with a broad body resonance.
    const wave = (partials: number[]) => ctx.createPeriodicWave(new Float32Array(partials.length), partials);
    this.waves = {
      reed: wave([0, 1, 0.052, 0.46, 0.07, 0.15, 0.026, 0.08, 0.014, 0.034]),
      bow: wave([0, 1, 0.53, 0.31, 0.19, 0.25, 0.18, 0.095, 0.05, 0.018, 0.03, 0.021]),
    };
  }

  // Finite sources own their entire graph up to `out`; when the scheduled
  // source ends the browser can collect that graph without a cleanup timer.
  private envelope(out: AudioNode, t: number, peak: number, attack: number, length: number, swell = false) {
    const node = this.ctx.createGain();
    const g = node.gain;
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(peak, t + attack);
    if (swell) g.linearRampToValueAtTime(peak * 0.68, t + length * 0.61);
    g.exponentialRampToValueAtTime(peak * 0.0008, t + length * 0.98);
    g.linearRampToValueAtTime(0, t + length);
    node.connect(out);
    return node;
  }

  private tone(out: AudioNode, t: number, hz: number, end: number, peak: number, length: number,
    attack = 0.004, instrument?: Instrument) {
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, t);
    if (hz !== end) osc.frequency.exponentialRampToValueAtTime(end, t + length * 0.73);
    if (instrument) osc.setPeriodicWave(this.waves[instrument]);
    osc.connect(this.envelope(out, t, peak, attack, length, !!instrument));
    osc.start(t);
    osc.stop(t + length);
    return osc;
  }

  private air(out: AudioNode, t: number, hz: number, q: number, peak: number, length: number, attack = 0.003) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    filter.connect(this.envelope(out, t, peak, attack, length));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.connect(filter);
    src.start(t, Math.random() * this.noise.duration);
    src.stop(t + length);
  }

  private wobble(param: AudioParam, hz: number, amount: number, t: number, length?: number) {
    const lfo = this.ctx.createOscillator();
    const depth = this.ctx.createGain();
    lfo.frequency.value = hz;
    depth.gain.value = amount;
    lfo.connect(depth).connect(param);
    lfo.start(t);
    if (length) lfo.stop(t + length);
    return lfo;
  }

  bed(kind: Bed, out: AudioNode, level: number) {
    const [hz, q, rate, depth] = textures[kind];
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const amp = this.ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.value = hz;
    amp.gain.value = 0;
    amp.gain.linearRampToValueAtTime(level, t + 0.45);
    const lfo = this.wobble(filter.frequency, rate * (0.88 + Math.random() * 0.24), depth, t);
    src.connect(filter).connect(amp).connect(out);
    src.start(t, Math.random() * this.noise.duration);
    return (at = this.ctx.currentTime) => {
      if (at < t + 0.45) {
        const levelNow = level * (at - t) / 0.45;
        amp.gain.cancelScheduledValues(at);
        amp.gain.setValueAtTime(levelNow, at);
      } else amp.gain.setValueAtTime(level, at);
      amp.gain.linearRampToValueAtTime(0, at + 0.25);
      lfo.stop(at + 0.26);
      src.stop(at + 0.26);
    };
  }

  note(out: AudioNode, t: number, instrument: Instrument, hz: number, peak: number, length: number) {
    const bow = instrument === 'bow';
    const attack = length * (bow ? 0.32 : 0.18);
    const drift = 1 + (Math.random() - 0.5) * 0.009;
    const osc = this.tone(out, t, hz * drift, hz, peak, length, attack, instrument);
    this.wobble(osc.detune, 3.7 + Math.random() * 1.4, bow ? 8 : 5, t, length);
    this.tone(out, t + 0.03, hz * 1.003, hz * drift, peak * 0.31, length, attack, instrument);
    this.air(out, t, bow ? 1350 : 2450, 1.5, peak * 0.39, length * 0.8, attack);
  }

  step(out: AudioNode, place: PlaceId | null, running: boolean, t = this.ctx.currentTime) {
    const [heel, board, scrape, tail] = floors[place ?? 'walk'];
    const weight = (running ? 1.34 : 0.93) * (place === 'reed-loft' ? 0.55 : 1);
    const detune = 0.91 + Math.random() * 0.18;
    const toe = t + (running ? 0.045 : 0.078);
    this.tone(out, t, heel * 1.35 * detune, heel * 0.74, 0.124 * weight, 0.24);
    this.tone(out, t + 0.002, board * detune, board * 0.91, 0.058 * weight, 0.145);
    this.air(out, t, 620, 0.85, 0.44 * weight, 0.098);
    // A short wood partial keeps the heel distinct from the later scrape
    // when a small speaker loses both the heel and the plank fundamental.
    this.tone(out, t + 0.003, (490 + board) * detune, 460 + board, 0.025 * weight, 0.095);
    this.air(out, toe, scrape * detune, 1.08, running ? 0.29 : 0.19, tail, 0.013);
    this.tone(out, toe, heel * 1.5, heel, 0.047 * weight, 0.14);
    if (place === 'ferry' || place === 'smokehouse') this.tone(out, toe, 410, 950, 0.018, 0.08);
  }

  chime(out: AudioNode, t: number, count: number) {
    const hz = emberPitches[(count - 1) % emberPitches.length]! * (0.995 + Math.random() * 0.01);
    this.tone(out, t, hz, hz, 0.034, 1.44, 0.016);
    this.tone(out, t, hz * 2.36, hz * 2.35, 0.011, 0.61, 0.009);
    this.tone(out, t + 0.047, hz * 1.004, hz * 1.003, 0.014, 1.73, 0.052);
  }

  cue(name: Cue, out: AudioNode, t = this.ctx.currentTime) {
    switch (name) {
      case 'creak': {
        const hz = 165 + Math.random() * 105;
        const strain = this.tone(out, t, hz, hz * 0.68, 0.035, 1.47, 0.32, 'bow');
        this.wobble(strain.detune, 13, 29, t, 1.47);
        this.air(out, t, 640, 3, 0.23, 1.25, 0.23);
        this.tone(out, t + 0.93, 98, 58, 0.061, 0.4);
        break;
      }
      case 'call': {
        const hz = 78 + Math.random() * 20;
        const throat = this.tone(out, t, hz, hz * 0.84, 0.052, 3.6, 1.05, 'reed');
        this.wobble(throat.detune, 1.3, 42, t, 3.6);
        this.tone(out, t + 0.28, hz * 2, hz * 1.67, 0.028, 3.8, 1.14, 'bow');
        break;
      }
      case 'drip': {
        const hz = 510 + Math.random() * 240;
        this.tone(out, t, hz, hz * 2.8, 0.059, 0.147);
        this.tone(out, t + 0.035, hz * 1.76, hz * 2.2, 0.014, 0.213);
        this.air(out, t, 2420, 1.1, 0.12, 0.09);
        break;
      }
      case 'ember':
        this.air(out, t, 1780, 1.2, 0.28, 0.081);
        this.air(out, t + 0.067, 2680, 1, 0.14, 0.122);
        this.tone(out, t, 327, 171, 0.035, 0.071);
        break;
      case 'work':
        this.air(out, t, 1130, 1.1, 0.34, 0.49, 0.097);
        this.tone(out, t + 0.193, 224, 167, 0.078, 0.14);
        this.air(out, t + 0.193, 2630, 1.5, 0.24, 0.125);
        this.tone(out, t + 0.318, 302, 278, 0.04, 0.13);
        break;
      case 'done':
        this.tone(out, t, 438, 440, 0.077, 1.35);
        this.tone(out, t + 0.113, 663, 660, 0.047, 1.7);
        this.air(out, t, 1200, 1.9, 0.29, 0.39);
        break;
      case 'pickup':
        this.air(out, t, 1780, 1.2, 0.34, 0.36, 0.082);
        this.tone(out, t + 0.085, 273, 410, 0.07, 0.32, 0.013);
        this.tone(out, t + 0.14, 803, 821, 0.04, 0.71, 0.014);
        break;
      case 'ignite': case 'quench': case 'flicker': {
        const on = name === 'ignite';
        this.tone(out, t, on ? 880 : 655, on ? 940 : 532, 0.051, 0.14);
        this.air(out, t, 3900, 1.4, 0.24, 0.079);
        this.air(out, t + 0.039, on ? 640 : 1020, 0.73, 0.48, 0.61, on ? 0.11 : 0.027);
        if (name === 'flicker') this.air(out, t + 0.28, 2100, 1.6, 0.34, 0.27);
        break;
      }
      case 'lamp-out':
        this.air(out, t, 1580, 1.5, 0.124, 0.81, 0.135);
        this.air(out, t + 0.11, 740, 2.2, 0.176, 0.92, 0.14);
        this.tone(out, t + 0.08, 246, 113, 0.012, 0.72, 0.088);
        break;
      case 'lamp-in':
        this.air(out, t, 2800, 1.2, 0.092, 0.11, 0.008);
        this.air(out, t + 0.054, 920, 1.1, 0.189, 0.52, 0.071);
        this.tone(out, t + 0.047, 132, 217, 0.018, 0.35, 0.028);
        break;
      case 'breath':
        this.air(out, t, 280, 1.85, 0.37, 1.54, 0.34);
        this.air(out, t + 0.19, 674, 2.1, 0.19, 1.35, 0.27);
        this.tone(out, t, 97, 76, 0.029, 1.55, 0.37, 'reed');
        break;
      case 'culprit':
        this.air(out, t, 412, 1.2, 0.235, 0.78, 0.13);
        this.air(out, t + 0.041, 894, 2.7, 0.156, 0.61, 0.156);
        this.tone(out, t + 0.55, 594, 1205, 0.039, 0.168, 0.007);
        this.tone(out, t + 0.573, 837, 1083, 0.014, 0.21);
        break;
      case 'gather':
        this.tone(out, t, 294.5, 293.6, 0.06, 3.3, 0.014);
        this.tone(out, t, 414, 413, 0.023, 2.52, 0.012);
        this.tone(out, t, 616, 615, 0.023, 1.92, 0.01);
        this.air(out, t, 890, 1.1, 0.113, 0.14);
        break;
      case 'low':
        for (let i = 0; i < 3; i++) {
          this.air(out, t, 2360 - i * 450, 1.1, 0.33, 0.18);
          this.tone(out, t, 621 - i * 84, 508 - i * 79, 0.047, 0.174);
          t += 0.098 + i * 0.06;
        }
        break;
      case 'pulse':
        this.tone(out, t, 83, 44, 0.109, 0.37, 0.022);
        this.tone(out, t + 0.21, 99, 51, 0.064, 0.32, 0.026);
        this.air(out, t, 142, 1.1, 0.21, 0.33, 0.036);
        break;
      case 'snuff':
        this.air(out, t, 1050, 0.83, 0.71, 0.94, 0.161);
        this.tone(out, t + 0.16, 122, 31, 0.21, 1.48, 0.016);
        this.tone(out, t + 0.24, 491, 240, 0.038, 2.5, 0.42, 'reed');
        break;
      case 'drift':
        this.air(out, t, 2020, 4.8, 0.134, 1.86, 0.51);
        this.tone(out, t, 386, 411, 0.014, 1.82, 0.68, 'reed');
        break;
      case 'bell':
        this.air(out, t, 990, 1, 0.48, 0.181);
        for (const [ratio, peak, length] of [[1, 0.13, 4.9], [2.006, 0.076, 4], [2.82, 0.052, 3.8],
          [4.19, 0.056, 2.4], [5.52, 0.031, 1.94], [8.25, 0.022, 0.84]] as const) {
          this.tone(out, t, 147 * ratio, 146.8 * ratio, peak, length, 0.009);
        }
        break;
      case 'vote':
        this.tone(out, t, 211, 168, 0.109, 0.251);
        this.tone(out, t + 0.009, 521, 514, 0.036, 0.3);
        this.air(out, t, 1290, 1, 0.39, 0.16);
        break;
      case 'banish': case 'spare': {
        const cast = name === 'banish';
        this.tone(out, t, 98, 98, 0.12, 2.8, 0.015);
        this.tone(out, t + 0.09, 289, 293.6, 0.056, 2.4, 0.1, 'bow');
        this.tone(out, t + 0.51, cast ? 155 : 220, cast ? 136 : 220, 0.087, 2.66, 0.14, 'reed');
        break;
      }
      case 'dawn':
        this.air(out, t, 1330, 1.4, 0.143, 3.8, 1.13);
        this.note(out, t, 'bow', 146.83, 0.083, 3.9);
        this.note(out, t + 0.54, 'reed', 440, 0.039, 2.9);
        this.tone(out, t + 0.8, 883, 880, 0.041, 2.73, 0.013);
        break;
    }
  }
}
