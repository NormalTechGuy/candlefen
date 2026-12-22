import { ERRAND_SECONDS, INPUT_DT, INTERACT_REACH, PHASE_SECONDS } from '../shared/constants.ts';
import { LAMPS, PLACES, placeAt } from '../shared/layout.ts';
import type { GameEvent, MoveInput, Phase, PlaceId, PlayerView, Residue, View } from '../shared/protocol.ts';
import { act, advance, distanceSq, protectedByLamp, random } from '../shared/rules.ts';
import type { Action, Point } from '../shared/rules.ts';
import { steer } from './navigation.ts';
import { viewFor } from './view.ts';
import type { Table } from './view.ts';

const stations = PLACES.flatMap(p => p.station ? [p.station] : []);
const residues = new Map(PLACES.map(p => [p.id, p.residue]));
const centre = { x: 0, z: 0 };
const pick = <T>(bot: Bot, choices: readonly T[]): T => choices[Math.floor(random(bot) * choices.length)]!;

/** Private observations persist across phases, never across games or between bots. */
export class Bot {
  seed: number;
  phase: Phase = 'lobby';
  nextThink = 0;
  inputs: MoveInput[] = [];
  planned = 0;
  used = 0;
  move: Extract<Action, { t: 'move' }> = { t: 'move', inputs: [] };
  goal: Point | null = null;
  private search: PlaceId | null = null;
  private searchAt = 0;
  private leaveAt = 0;
  private shareAt = 0;
  private voteAt = 0;
  private called = false;
  private met = new Map<string, Residue[]>();
  private lastSeen = new Map<string, { x: number; z: number; remaining: number }>();
  private suspicion = new Map<string, number>();

  constructor(seed: number) {
    this.seed = seed;
  }

  dawn(event: Extract<GameEvent, { kind: 'dawn' }>): void {
    const lost = event.lost[0];
    if (!lost) return;
    this.search = random(this) < 0.3 ? lost.near : null;
    const missing = this.lastSeen.get(lost.id);
    if (!missing) return;
    for (const [id, here] of this.lastSeen) {
      if (Math.abs(missing.remaining - here.remaining) <= 3 && distanceSq(here, missing) < 36) {
        this.suspicion.set(id, (this.suspicion.get(id) ?? 0) + 1);
      }
    }
  }

  private observe(view: View): void {
    for (const p of view.players) {
      if (!p.pos || p.id === view.self.id || p.status !== 'living') continue;
      if (view.phase === 'night') {
        const sight = this.lastSeen.get(p.id) ?? { x: 0, z: 0, remaining: 0 };
        sight.x = p.pos.x;
        sight.z = p.pos.z;
        sight.remaining = view.remaining!;
        this.lastSeen.set(p.id, sight);
      }
      const place = placeAt(p.pos.x, p.pos.z);
      const residue = place && residues.get(place);
      if (!residue) continue;
      const recent = this.met.get(p.id) ?? [];
      if (recent.at(-1) === residue) continue;
      if (recent.length === 2) recent.shift();
      recent.push(residue);
      this.met.set(p.id, recent);
    }
  }

  private day(view: View, send: (a: Action) => void, say: (text: string) => void): number {
    const { self, remaining, traces } = view;
    const errand = self.errand!;
    if (remaining! <= this.searchAt && (this.search || errand.done)) {
      const trace = traces[0];
      if (trace) {
        if (distanceSq(self, trace) <= INTERACT_REACH ** 2) {
          send({ t: 'take-trace', id: trace.id });
          this.search = null;
          this.goal = null;
          return 2;
        }
        this.goal = trace;
        return 1;
      }
      if (this.search) {
        const place = PLACES.find(p => p.id === this.search)!;
        this.goal = place.station ?? centre;
        if (distanceSq(self, this.goal) < 1) this.search = null;
      }
    }
    if (this.goal && distanceSq(self, this.goal) < 1) this.goal = null;
    if (!this.goal && !errand.done) {
      const place = PLACES.find(p => p.id === errand.place)!;
      if (distanceSq(self, place.station!) <= INTERACT_REACH ** 2) {
        send({ t: 'errand', active: true });
        if (!this.called && random(this) < 0.32) {
          say(pick(this, ['A hand with the wicks?', 'Keep an eye on the door.', 'Mind the loose planks.']));
          this.called = true;
        }
        return ERRAND_SECONDS;
      }
      this.goal = place.station;
    }
    if (!this.goal && remaining! <= this.leaveAt) {
      this.goal = random(this) < 0.65 ? centre : pick(this, stations);
      this.leaveAt = -1;
    }
    return this.goal ? 1 : 5;
  }

  private moot(view: View, send: (a: Action) => void, say: (text: string) => void): number {
    const { self, players, ballots, shown, remaining } = view;
    const hollow = self.side === 'hollow';
    const evidence = self.evidence[0];
    if (evidence && remaining! <= this.shareAt && (!hollow || random(this) < 0.17)) {
      send({ t: 'show-evidence', id: evidence.id });
      if (random(this) < 0.5) say(`Found ${evidence.residue.replace('-', ' ')} in the wet prints.`);
    }
    if (hollow && remaining! <= this.shareAt) this.shareAt = -1;
    if (remaining! > this.voteAt || ballots[self.id]) return 4;
    let best = -1;
    let suspect: PlayerView | undefined;
    for (const other of players) {
      if (other.id === self.id || other.status !== 'living' || other.side === 'hollow') continue;
      let score = random(this) * 1.2;
      if (!hollow) {
        score += (this.suspicion.get(other.id) ?? 0) * 0.8;
        for (const item of shown) {
          if (this.met.get(other.id)?.includes(item.evidence.residue)) score += 1.25;
        }
      }
      for (const vote of Object.values(ballots)) if (vote === other.id) score += shown.length ? 0.7 : 0.37;
      if (score > best) { best = score; suspect = other; }
    }
    if (suspect && ((best > 1.3 && random(this) > 0.15) || random(this) < (hollow ? 0.65 : 0.1))) {
      send({ t: 'vote', ballot: suspect.id });
      if (random(this) < 0.32) say(pick(this, [
        `Where did you go, ${suspect.name}?`, `I don't trust ${suspect.name}.`, `${suspect.name}, who saw you?`,
      ]));
    } else {
      send({ t: 'vote', ballot: 'empty-chair' });
      if (random(this) < 0.09) say(pick(this, ['Too thin a thread.', 'Not on a guess.', 'Let the chair take it.']));
    }
    return 90;
  }

  private night(view: View, send: (a: Action) => void, say: (text: string) => void): number {
    const { self, players, remaining, litLamps } = view;
    const hunting = self.side === 'hollow' && !self.snuffUsed;
    const me = players.find(p => p.id === self.id)!;
    const covered = protectedByLamp(litLamps, self);
    let close = false;
    let prey: Point | null = null;
    let best = Infinity;
    let witnesses = 0;
    for (const p of players) {
      if (p === me || !p.pos) continue;
      const d = distanceSq(self, p.pos);
      if (d < 100) close = true;
      if (!hunting || p.side === 'hollow') continue;
      if (p.id !== self.canSnuff && d < 144) witnesses++;
      if (protectedByLamp(litLamps, p.pos)) continue;
      let cost = d + (p.lantern ? 180 : 0);
      for (const buddy of players) {
        if (buddy !== me && buddy !== p && buddy.pos && buddy.side !== 'hollow' && distanceSq(p.pos, buddy.pos) < 64) cost += 100;
      }
      if (cost < best) { best = cost; prey = p.pos; }
    }
    const light = self.oil > 0 && !covered && (close || remaining! < self.oil + 1 || remaining! > 67);
    if (light !== me.lantern) send({ t: 'lantern', on: light });
    if (hunting && remaining! < 65) {
      if (self.canSnuff && (!witnesses || remaining! < 14)) {
        send({ t: 'snuff', target: self.canSnuff });
        this.goal = pick(this, stations);
        return 1;
      }
      if (prey && (best < 600 || remaining! < 45)) {
        this.goal = prey;
        return 1;
      }
    }
    if (hunting && this.goal && distanceSq(self, this.goal) < 1 && !prey) {
      this.goal = distanceSq(self, centre) < 1 ? pick(this, stations) : centre;
    }
    if (!this.goal || remaining! < this.leaveAt) {
      const lights = LAMPS.filter(lamp => litLamps.includes(lamp.id));
      // Small parties spread out; in a crowded village more walkers gather at a lamp.
      const shelter = view.seats < 7 ? 0.24 : 0.52;
      this.goal = !hunting && random(this) < shelter ? pick(this, lights) : pick(this, stations);
      this.leaveAt = remaining! - 27 - random(this) * 25;
    }
    if (distanceSq(self, this.goal) < 1) {
      if (close && !this.called && random(this) < 0.04) {
        say(pick(this, ['Did you hear that?', 'Stay where I can see you.', 'Keep your flame up.']));
        this.called = true;
      }
      return hunting || !covered ? 1 : 3;
    }
    return 1;
  }

  think(view: View, send: (a: Action) => void, say: (text: string) => void): number {
    const { self, phase } = view;
    if (phase !== this.phase) {
      this.phase = phase;
      this.goal = null;
      this.called = false;
      if (phase === 'day') {
        this.searchAt = PHASE_SECONDS.day - 13 - random(this) * 18;
        this.leaveAt = 35 + random(this) * 35;
      } else if (phase === 'moot') {
        this.shareAt = 70 + random(this) * 14;
        this.voteAt = 9 + random(this) * 50;
      } else {
        this.lastSeen.clear();
        this.leaveAt = 0;
      }
    }
    let delay = 1;
    const wisp = self.status !== 'living';
    if (wisp) {
      if (phase !== 'night' || self.flickerUsed) return 120;
      const lamp = LAMPS.find(p => p === this.goal) ?? pick(this, LAMPS.filter(l => view.litLamps.includes(l.id)));
      if (distanceSq(lamp, self) <= INTERACT_REACH ** 2) {
        send({ t: 'flicker', lamp: lamp.id });
        return 120;
      }
      this.goal = lamp;
    } else {
      this.observe(view);
      if (phase === 'day') delay = this.day(view, send, say);
      else if (phase === 'moot') return this.moot(view, send, say);
      else delay = this.night(view, send, say);
    }
    if (this.goal && distanceSq(self, this.goal) > 0.2) {
      this.planned = steer(this.inputs, self, this.goal, phase === 'night' || !!this.search, wisp);
    }
    return delay;
  }
}

export interface BotTable extends Table {
  bots: (Bot | null)[];
}

/** Slice at decision boundaries so accelerated clocks and ordinary play share the same simulation. */
export function simulate(table: BotTable, seconds: number, chat: (seat: number, text: string) => void): void {
  const r = table.round;
  if (!r) return;
  while (seconds > 1e-9 && !r.outcome) {
    const before = r.time;
    const dt = Math.min(seconds, Math.floor(before + 1e-9) + 1 - before, r.remaining);
    for (let i = 0; i < table.bots.length; i++) {
      const bot = table.bots[i];
      if (!bot) continue;
      const p = r.players[i]!;
      if (bot.phase !== r.phase || before + 1e-8 >= bot.nextThink) {
        bot.used = bot.planned = 0;
        bot.nextThink = before + bot.think(viewFor(table, i), a => act(r, p, a), text => chat(i, text));
      }
    }
    // Everyone decides from the same instant before any queued footsteps are spent.
    const steps = Math.floor((before + dt + 1e-9) / INPUT_DT) - Math.floor((before + 1e-9) / INPUT_DT);
    for (let i = 0; steps > 0 && i < table.bots.length; i++) {
      const bot = table.bots[i];
      if (!bot || bot.used === bot.planned) continue;
      const p = r.players[i]!;
      const n = Math.min(bot.planned - bot.used, steps);
      bot.move.inputs.length = n;
      for (let j = 0; j < n; j++) {
        const input = bot.inputs[bot.used++]!;
        input.seq = p.ackSeq + j + 1;
        bot.move.inputs[j] = input;
      }
      act(r, p, bot.move);
    }
    const eventIndex = r.events.length;
    advance(r, dt);
    for (let i = eventIndex; i < r.events.length; i++) {
      const { event } = r.events[i]!;
      if (event.kind === 'dawn') for (const bot of table.bots) bot?.dawn(event);
    }
    seconds -= dt;
  }
}
