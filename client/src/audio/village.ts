import { LANTERN_OIL_SECONDS, RUN_SPEED, VOICE_RANGE, WALK_SPEED } from '../../../shared/constants.ts';
import { LAMPS, PLACES, placeAt, wallBetween } from '../../../shared/layout.ts';
import type { GameEvent, View } from '../../../shared/protocol.ts';
import { Score } from './score.ts';
import { Synth } from './synth.ts';

type Point = { x: number; z: number };
const kiln = PLACES.find(p => p.id === 'peat-kiln')!.station!;
const smokehouse = PLACES.find(p => p.id === 'smokehouse')!.station!;
const near = (a: Point, b: Point, range: number) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < range ** 2;

interface Motion {
  distance: number;
  speed: number;
  nextWork: number;
  nextDrift: number;
}

export class Village {
  private score: Score;
  private synth: Synth;
  private last?: View;
  private motion = new Map<string, Motion>();
  private lamps = new Map<string, () => void>();
  private fire?: () => void;
  private flight?: () => void;
  private nextCall = 0;
  private nextCreak = 0;
  private nextEmber = 0;
  private nextDrip = 0;
  private nextBeat = 0;
  private lastTime = 0;
  private low = false;

  constructor(private out: AudioNode, music: AudioNode) {
    this.synth = new Synth(out.context);
    this.score = new Score(this.synth, out, music);
  }

  private spot(p: Point, height: number, range: number, local = false) {
    if (local) return this.out;
    const ctx = this.out.context;
    const node = ctx.createPanner();
    node.panningModel = 'HRTF';
    node.distanceModel = 'linear';
    node.refDistance = 1.5;
    node.maxDistance = range;
    node.positionX.value = p.x;
    node.positionY.value = height;
    node.positionZ.value = p.z;
    const self = this.last?.self;
    if (self && wallBetween(self, p)) {
      const wall = ctx.createBiquadFilter();
      wall.frequency.value = 1430;
      node.connect(wall).connect(this.out);
    } else node.connect(this.out);
    return node;
  }

  event(event: GameEvent) {
    switch (event.kind) {
      case 'phase':
        if (event.phase === 'moot') this.synth.cue('bell', this.out);
        break;
      case 'dawn': this.synth.cue('dawn', this.out); break;
      case 'verdict': this.synth.cue(event.banished ? 'banish' : 'spare', this.out); break;
      case 'snuffed-you': this.synth.cue('snuff', this.out); break;
      case 'you-snuffed': this.synth.cue('culprit', this.out); break;
      case 'errand-done': this.synth.cue('done', this.out); break;
      case 'flicker': {
        const lamp = LAMPS.find(l => l.id === event.lamp);
        if (lamp && this.last && near(lamp, this.last.self, 13)) this.synth.cue('flicker', this.spot(lamp, 1.8, 13));
        break;
      }
    }
  }

  // Called once per authoritative snapshot; never infer a snuffing from an
  // extinguished lantern, a vanished player, or a trace disappearing.
  accept(v: View) {
    const t = this.out.context.currentTime;
    const prev = this.last;
    const dt = prev?.remaining != null && v.remaining != null ? prev.remaining - v.remaining : t - this.lastTime;
    this.last = v;
    this.lastTime = t;
    const { self, phase } = v;
    if (prev?.phase !== phase) {
      this.score.change(phase === 'over' ? v.outcome!.reason : phase);
      this.motion.clear();
      this.nextCreak = t + 5 + Math.random() * 9;
      this.nextCall = t + 20 + Math.random() * 25;
      this.low = false;
    }
    const walking = phase === 'day' || phase === 'night';
    this.environment(v, prev, t, walking);
    const wisp = self.status !== 'living' && (walking || phase === 'moot');
    const flying = wisp && v.players.some(p => p.id === self.id && p.pos?.moving);
    if (flying) this.flight ??= this.synth.bed('flight', this.out, 0.067);
    else if (this.flight) {
      this.flight();
      this.flight = undefined;
    }
    if (!prev || prev.phase !== phase) return;
    if (phase === 'day' && v.closing?.why === 'gathered' && !prev.closing) this.synth.cue('gather', this.out);
    if (wisp) {
      let at = t;
      for (let count = prev.self.embers + 1; count <= self.embers; count++) {
        this.synth.chime(this.out, at, count);
        at += 0.11;
      }
      if (phase === 'night' && self.breathsLeft < prev.self.breathsLeft) this.synth.cue('breath', this.out);
    }
    if (self.evidence.length > prev.self.evidence.length) this.synth.cue('pickup', this.out);
    let burning = false;
    for (let i = 0; i < v.players.length; i++) {
      const player = v.players[i]!;
      const id = player.id;
      const local = id === self.id;
      const p = local ? self : player.pos;
      if (phase === 'moot' && v.ballots[id] && v.ballots[id] !== prev.ballots[id]) {
        this.synth.cue('vote', p ? this.spot(p, 0.9, 18, local) : this.out);
      }
      // Only the living are seated at the moot. The local wisp has its own
      // flight bed; positional drift belongs exclusively to other wisps.
      if (player.status === 'living' ? !walking : !wisp || local) continue;
      if (local) burning = player.lantern;
      if (!p || !near(p, self, 19)) {
        this.motion.delete(id);
        continue;
      }
      const old = prev.players[i];
      const from = local ? prev.self : old?.pos;
      if (old?.id !== id || !from || player.status !== old.status) {
        this.motion.delete(id);
        continue;
      }
      let actor = this.motion.get(id);
      if (!actor) {
        actor = { distance: 0.73, speed: WALK_SPEED, nextWork: 0, nextDrift: 0 };
        this.motion.set(id, actor);
      }
      const moved = Math.hypot(p.x - from.x, p.z - from.z);
      const travelling = dt > 0 && dt < 0.4 && moved > 0.002 && moved < 2.5;
      if (player.status !== 'living') {
        if (travelling && t >= actor.nextDrift && near(p, self, 12)) {
          this.synth.cue('drift', this.spot(p, 1.9, 12));
          actor.nextDrift = t + 1.65;
        }
        continue;
      }
      if (player.lantern !== old.lantern && near(p, self, 12)) {
        this.synth.cue(player.lantern ? 'ignite' : 'quench', this.spot(p, 1.2, 12, local));
      }
      if (player.working && t >= actor.nextWork && near(p, self, 13)) {
        this.synth.cue('work', this.spot(p, 0.8, 13, local));
        actor.nextWork = t + 0.63 + Math.random() * 0.24;
      }
      if (!travelling) continue;
      actor.speed += (Math.min(RUN_SPEED, moved / dt) - actor.speed) * 0.36;
      actor.distance += moved;
      const running = actor.speed > (WALK_SPEED + RUN_SPEED) / 2;
      const stride = running ? 1.54 : 1.36;
      if (actor.distance >= stride) {
        this.synth.step(this.spot(p, 0.1, 19, local), placeAt(p.x, p.z), running);
        actor.distance %= stride;
      }
    }
    const low = burning && phase === 'night' && self.status === 'living' && self.oil > 0 && self.oil <= LANTERN_OIL_SECONDS * 0.2;
    if (low && !this.low) {
      this.synth.cue('low', this.out);
      this.nextBeat = t + 0.49;
    }
    this.low = low;
    if (low && t >= this.nextBeat) {
      this.synth.cue('pulse', this.out);
      this.nextBeat = t + 1.23;
    }
  }

  private environment(v: View, prev: View | undefined, t: number, walking: boolean) {
    const { self, phase } = v;
    this.score.update(t);
    for (const lamp of LAMPS) {
      const stop = this.lamps.get(lamp.id);
      const lit = v.litLamps.includes(lamp.id);
      // A spent wick and a drawn wick must sound identical. Dusk changes
      // the whole lamp set, so compare only consecutive night snapshots.
      if (phase === 'night' && prev?.phase === 'night' && near(self, lamp, VOICE_RANGE)
        && lit !== prev.litLamps.includes(lamp.id)) {
        this.synth.cue(lit ? 'lamp-in' : 'lamp-out', this.spot(lamp, 1.8, VOICE_RANGE));
      }
      const audible = walking && lit && near(self, lamp, 7);
      if (!stop && audible) this.lamps.set(lamp.id, this.synth.bed('hiss', this.spot(lamp, 1.8, 7), 0.044));
      if (stop && !audible) {
        stop();
        this.lamps.delete(lamp.id);
      }
    }
    if (walking && near(self, kiln, 11)) {
      this.fire ??= this.synth.bed('coals', this.spot(kiln, 0.45, 11), 0.17);
      if (t >= this.nextEmber) {
        this.synth.cue('ember', this.spot(kiln, 0.45, 10));
        this.nextEmber = t + 0.34 + Math.random() * 1.97;
      }
    } else if (this.fire) {
      this.fire();
      this.fire = undefined;
    }
    if (walking && t >= this.nextDrip && near(self, smokehouse, 11)) {
      this.synth.cue('drip', this.spot(smokehouse, 0.2, 11));
      this.nextDrip = t + 1.8 + Math.random() * 3.3;
    }
    if (!walking && phase !== 'lobby') return;
    const night = phase === 'night';
    if (t >= this.nextCreak) {
      const a = Math.random() * Math.PI * 2;
      this.synth.cue('creak', this.spot({ x: self.x + 10 * Math.cos(a), z: self.z + 10 * Math.sin(a) }, 0.54, 19));
      this.nextCreak = t + (night ? 19 : 10) + Math.random() * 17;
    }
    if (t >= this.nextCall) {
      const a = Math.random() * Math.PI * 2;
      this.synth.cue('call', this.spot({ x: self.x + 42 * Math.cos(a), z: self.z + 42 * Math.sin(a) }, 0.2, 61));
      this.nextCall = t + (night ? 56 : 39) + Math.random() * 38;
    }
  }

  dispose() {
    this.score.stop();
    for (const stop of this.lamps.values()) stop();
    this.fire?.();
    this.flight?.();
  }
}
