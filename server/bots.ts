import { BREATHS_PER_NIGHT, EMBER_COST, INPUT_DT, INTERACT_REACH, LAMP_RADIUS, LAMP_SHELTER_SECONDS,
  PHASE_SECONDS, PLAYER_RADIUS, hollowCount } from '../shared/constants.ts';
import { LAMPS, PLACES, canStand, placeAt, seatPosition, wallBetween } from '../shared/layout.ts';
import type { GameEvent, MoveInput, Phase, PlaceId, PlayerView, Residue, View } from '../shared/protocol.ts';
import { act, advance, distanceSq, protectedByLamp, random } from '../shared/rules.ts';
import type { Action, Point } from '../shared/rules.ts';
import { steer } from './navigation.ts';
import { viewFor } from './view.ts';
import type { Table } from './view.ts';

const workplaces = PLACES.filter(p => p.station);
const places = new Map(PLACES.map(p => [p.id, p]));
const pick = <T>(bot: Bot, choices: readonly T[]): T => choices[Math.floor(random(bot) * choices.length)]!;
const personalSpace = (PLAYER_RADIUS * 2 + 0.06) ** 2;
const offsets = Array.from({ length: 10 }, (_, i) => {
  const angle = (i + 0.5) * Math.PI / 5;
  return { x: Math.sin(angle) * 1.34, z: Math.cos(angle) * 1.34 };
});

// Two rows beside the work edge, two further back. All are within reach of the station.
const workSpots = workplaces.map(place => {
  const { x, z } = place.station!;
  const inward = z < (place.floor.z0 + place.floor.z1) / 2 ? 1 : -1;
  return Array.from({ length: 10 }, (_, i) => ({
    x: x + (i < 8 ? i % 4 - 1.5 : i - 8.5) * 0.85,
    z: z + inward * (0.02 + Math.floor(i / 4) * 0.84),
  }));
});

type Say = (text: string, template?: string) => void;

/** Shared by all the room's bot seats, including temporary stand-ins. */
export class BotSpeech {
  time = 0;
  private recent = new Map<string, number>();

  allow(text: string, template = text): boolean {
    // Insertion order is expiry order. Only spoken lines enter the history.
    for (const [line, expiry] of this.recent) {
      if (expiry > this.time) break;
      this.recent.delete(line);
    }
    if (this.recent.has(text) || this.recent.has(template)) return false;
    const expiry = this.time + 180;
    this.recent.set(text, expiry);
    if (template !== text) this.recent.set(template, expiry);
    return true;
  }
}

function mention(say: Say, template: string, detail: string): void {
  say(template.replace('{}', () => detail), template);
}

const reports = [
  '{place}: I counted {tally}.',
  'I saw {tally} at {place}.',
  'Who worked at {place}? I found {tally} when I passed.',
  'My tally for {place} was {count}.',
  '{place} had {tally} on the workbench.',
  'I checked {place} myself. Count was {count}.',
  'Mark this down for {place}: {tally}.',
  'Did anyone else check {place}? I found {tally}.',
  'Last I looked at {place}, I made it {count}.',
  'I ran a thumb along the bench at {place}. Felt {tally}.',
  '{tally} at {place}, unless someone came behind me.',
  'Can anyone account for {tally} at {place}?',
  'Before I left {place} I checked twice. Still {tally}.',
  'If we’re counting hands at {place}, I make it {count}.',
  'The marks at {place} add up to {count}. Who was there?',
];

const smears = ['Found {} in the wet prints.', 'Who tracked {} onto the boards?',
  'That smear in the heel mark was {}.', 'Look here. Bits of {} in the tread.'];

function occupied(view: View, point: Point): boolean {
  for (const p of view.players) {
    if (p.id === view.self.id || !p.pos || distanceSq(point, p.pos) >= personalSpace) continue;
    // When two bots arrive at an empty spot together only one should yield. Otherwise
    // both can keep choosing the same alternative forever. Humans never have to yield.
    if (p.bot && !p.working && distanceSq(view.self, point) < 0.1
      && p.seat > view.players.findIndex(me => me.id === view.self.id)) continue;
    return true;
  }
  return false;
}

/** A different approach for every seat, with alternatives for people and railings. */
function beside(view: View, seat: number, target: Point): Point {
  const spots = workSpots[workplaces.findIndex(p => p.station === target)];
  for (let i = 0; i < offsets.length; i++) {
    const j = (seat + i * 3) % offsets.length;
    if (spots) {
      if (!occupied(view, spots[j]!)) return spots[j]!;
      continue;
    }
    const offset = offsets[j]!;
    const point = { x: target.x + offset.x, z: target.z + offset.z };
    if (canStand(point.x, point.z) && !occupied(view, point) && !wallBetween(point, target)) return point;
  }
  return target;
}

interface Reply {
  phase: Phase;
  when: number;
  question: string;
}

/** Each villager makes decisions from a private view, public dawn news and audible chat. */
export class Bot {
  seed: number;
  phase: Phase = 'lobby';
  nextThink = 0;
  inputs: MoveInput[] = [];
  planned = 0;
  used = 0;
  move: Extract<Action, { t: 'move' }> = { t: 'move', inputs: [] };
  private seat = 0;
  private readonly pace: number;
  private home: Point = { x: 0, z: 0 };
  private goal: Point | null = null;
  private search: PlaceId | null = null;
  private searchAt = 0;
  private leaveAt = 0;
  private shareAt = 0;
  private voteAt = 0;
  private called = false;
  private work = '';
  private visit: PlaceId | null = null;
  private report = '';
  private reportStyle = '';
  private reply: Reply | null = null;
  private shelter: string | null = null;
  private arrived = false;
  private spoken = new Set<string>();
  private careless = false;
  private met = new Map<string, Residue[]>();
  private lastSeen = new Map<string, { x: number; z: number; remaining: number }>();
  private suspicion = new Map<string, number>();

  constructor(seed: number) {
    this.seed = seed;
    // Different strides keep walkers from marching in lockstep through a doorway.
    this.pace = 0.84 + random(this) * 0.16;
  }

  dawn(event: Extract<GameEvent, { kind: 'dawn' }>): void {
    const lost = event.lost[0];
    this.search = lost && random(this) < 0.42 ? lost.near : null;
    if (!lost) return;
    const missing = this.lastSeen.get(lost.id);
    if (!missing) return;
    for (const [id, here] of this.lastSeen) {
      if (Math.abs(missing.remaining - here.remaining) <= 3 && distanceSq(here, missing) < 36) {
        this.suspicion.set(id, (this.suspicion.get(id) ?? 0) + 1);
      }
    }
  }

  hear(text: string, name: string, phase: Phase, remaining: number): void {
    const question = text.toLowerCase();
    const at = question.indexOf(name.toLowerCase());
    if (at < 0 || /[\p{L}\d]/u.test(question[at - 1] ?? '') || /[\p{L}\d]/u.test(question[at + name.length] ?? '')) return;
    this.reply = { phase, when: remaining - 2, question };
  }

  private answer(view: View, say: Say): void {
    const reply = this.reply;
    if (!reply || reply.phase !== view.phase || reply.when < view.remaining!) return;
    this.reply = null;
    if (/wax|notch|check|mark/.test(reply.question) && this.report) say(this.report, this.reportStyle);
    else if (/where|saw|work|errand|alibi/.test(reply.question) && this.work) {
      mention(say, pick(this, ['I worked at {}. Count the marks.', '{}. Ask who else was there.',
        'I left my notch at {}.', 'My hands were busy at {}.', 'Check the bench at {}. One mark is mine.']), this.work);
    } else if (/trace|proof|print|evidence/.test(reply.question)) {
      if (view.self.evidence.length) say('I lifted prints. Let me lay them out.');
      else if (view.shown.some(item => item.by === view.self.id)) say('My find is on the table. Look at the tracks.');
      else say('I have no prints to show.');
    } else say(pick(this, ['Me? What did you actually see?', 'Say where and when, then.', 'I can account for my daylight.',
      'Show me a mark that points my way.', 'I was watching the lamps, not watching you.']));
  }

  private observe(view: View): void {
    for (const p of view.players) {
      if (!p.pos || p.id === view.self.id || p.status !== 'living') continue;
      if (view.phase === 'night') {
        if (!p.lantern && !protectedByLamp(view.litLamps, p.pos)) continue;
        const sight = this.lastSeen.get(p.id) ?? { x: 0, z: 0, remaining: 0 };
        sight.x = p.pos.x;
        sight.z = p.pos.z;
        sight.remaining = view.remaining!;
        this.lastSeen.set(p.id, sight);
      }
      const place = placeAt(p.pos.x, p.pos.z);
      const residue = place && places.get(place)?.residue;
      if (!residue) continue;
      const recent = this.met.get(p.id) ?? [];
      if (recent.at(-1) === residue) continue;
      if (recent.length === 2) recent.shift();
      recent.push(residue);
      this.met.set(p.id, recent);
    }
  }

  private day(view: View, send: (a: Action) => void, say: Say): void {
    const { self, remaining, traces, notches } = view;
    const errand = self.errand!;
    const place = places.get(errand.place)!;
    if (!errand.done) {
      const stand = beside(view, this.seat, place.station!);
      const working = view.players[this.seat]!.working;
      if ((working || distanceSq(self, stand) < 0.1) && !occupied(view, self)) {
        if (!working) send({ t: 'errand', active: true });
        if (!this.called && errand.progress === 0 && random(this) < 0.35) {
          say(pick(this, ['A hand with the wicks?', 'Keep an eye on the door.', 'Mind the loose planks.',
            'Who else drew this errand?', 'Keep a tally. Someone will ask.', 'Has anyone checked the other door?',
            'If you see me here, remember it.', 'Stay a moment. I need a witness.']));
          this.called = true;
        }
      } else {
        if (working) send({ t: 'errand', active: false });
        this.goal = stand;
      }
      return;
    }
    this.work = place.name;
    if (remaining! <= this.searchAt && remaining! > 20) {
      const trace = traces.find(t => !t.taken);
      if (trace) {
        if (distanceSq(self, trace) <= INTERACT_REACH ** 2 && !occupied(view, self)) {
          send({ t: 'take-trace', id: trace.id });
          this.search = null;
          return;
        }
        this.goal = beside(view, this.seat, trace);
        return;
      }
      if (this.search) {
        const site = places.get(this.search)!;
        const target = site.station ?? this.home;
        if (distanceSq(self, target) > 36) {
          this.goal = target;
          return;
        }
        this.search = null;
      }
    }
    if (remaining! <= this.leaveAt) {
      this.goal = occupied(view, this.home) ? beside(view, this.seat, this.home) : this.home;
      return;
    }
    if (this.visit) {
      if (notches?.place !== this.visit) {
        this.goal = places.get(this.visit)!.station;
        return;
      }
      const name = places.get(this.visit)!.name;
      const count = notches.count;
      const tally = count === 0 ? 'no notches' : count === 1 ? 'one notch' : `${count} notches`;
      this.reportStyle = reports[(this.seat + (view.day - 1) * 5) % reports.length]!;
      this.report = this.reportStyle.replace('{place}', name).replace('{tally}', tally).replace('{count}', String(count));
      this.visit = null;
      if (random(this) < 0.55) say(this.report, this.reportStyle);
    }
    if (notches) this.goal = beside(view, this.seat, places.get(notches.place)!.station!);
  }

  private moot(view: View, send: (a: Action) => void, say: Say): void {
    const { self, players, ballots, shown, remaining } = view;
    const hollow = self.side === 'hollow';
    const evidence = self.evidence[0];
    if (remaining! <= this.shareAt) {
      if (evidence && (!hollow || random(this) < 0.24)) {
        send({ t: 'show-evidence', id: evidence.id });
        if (random(this) < 0.5) {
          mention(say, smears[(this.seat + view.day) % smears.length]!, evidence.residue.replace('-', ' '));
        }
      } else if (this.report && random(this) < 0.23) say(this.report, this.reportStyle);
      this.shareAt = -1;
    }
    if (remaining! > this.voteAt || ballots[self.id]) return;
    let best = -1;
    let suspect: PlayerView | undefined;
    const votes = Object.values(ballots);
    for (const other of players) {
      if (other.id === self.id || other.status !== 'living' || other.side === 'hollow') continue;
      let score = random(this) * 1.2;
      if (!hollow) {
        score += (this.suspicion.get(other.id) ?? 0) * 0.8;
        for (const item of shown) {
          if (this.met.get(other.id)?.includes(item.evidence.residue)) score += 1.25;
        }
      }
      for (const vote of votes) if (vote === other.id) score += shown.length ? 0.7 : 0.37;
      if (score > best) { best = score; suspect = other; }
    }
    // There are more coincidental residue matches and more chances to start a
    // bandwagon in a crowded room; ask for some corroboration before joining one.
    const threshold = 1.3 + Math.max(0, players.length - 6) * 0.08;
    if (suspect && ((best > threshold && random(this) > 0.15) || random(this) < (hollow ? 0.65 : 0.1))) {
      send({ t: 'vote', ballot: suspect.id });
      if (random(this) < 0.48) mention(say, pick(this, [
        'Where did you go, {}?', "I don't trust {}.", '{}, who saw you?',
        "{}, where's your notch?", 'What proof have you got, {}?', 'Who can speak for {}?',
        '{}, what did you find on the walk?', 'I want to hear from {} before the bell.',
      ]), suspect.name);
    } else {
      send({ t: 'vote', ballot: 'empty-chair' });
      if (random(this) < 0.11) say(pick(this, ['Too thin a thread.', 'Not on a guess.', 'Let the chair take it.',
        'Two tracks can cross.', 'A name needs more than a hunch.', 'We still have too many stories.',
        'I won’t send someone out on that alone.']));
    }
  }

  private night(view: View, send: (a: Action) => void, say: Say): void {
    const { self, players, remaining, litLamps } = view;
    const hunting = self.side === 'hollow' && !self.snuffUsed;
    const me = players[this.seat]!;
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
    const shelter = LAMPS.find(l => l.id === this.shelter);
    if (shelter && !this.arrived && distanceSq(self, shelter) <= LAMP_RADIUS ** 2) {
      this.arrived = true;
      this.leaveAt = remaining! - (this.careless || hunting ? LAMP_SHELTER_SECONDS + 1
        : LAMP_SHELTER_SECONDS * (0.55 + random(this) * 0.4));
    }
    if (this.shelter && !litLamps.includes(this.shelter)) {
      this.shelter = null;
      this.leaveAt = remaining! - (this.careless ? 3 : 1);
      if (!this.called && close) {
        say(pick(this, ['Gone out! Move!', 'Which way to the next light?', 'I thought that one would hold.',
          'No flame left here.', 'Stay close. I can barely see the edge.', 'Light a wick, quick!',
          'That was our last bit of light.', 'Who’s still beside me?']));
        this.called = true;
      }
    }
    const light = self.oil > 0 && (this.careless ? remaining! > 30
      : !covered && (close || remaining! < self.oil + 1 || remaining! > 67));
    if (light !== me.lantern) send({ t: 'lantern', on: light });
    if (hunting && remaining! < 65) {
      const solo = !players.some(p => p !== me && p.side === 'hollow' && p.status === 'living');
      if (self.canSnuff && (!witnesses || remaining! < (solo ? 26 : 10))) {
        send({ t: 'snuff', target: self.canSnuff });
        this.goal = pick(this, workplaces).station;
        return;
      }
      if (prey && (best < 600 || remaining! < 45)) {
        this.goal = beside(view, this.seat, prey);
        return;
      }
    }
    if (hunting && !prey && !witnesses && this.shelter && covered) return;
    if (hunting && !this.shelter && this.goal && distanceSq(self, this.goal) < 1 && !prey) {
      this.goal = distanceSq(self, this.home) < 1 ? pick(this, workplaces).station : this.home;
    }
    if (!this.goal || remaining! <= this.leaveAt) {
      const lights = LAMPS.filter(lamp => litLamps.includes(lamp.id) && lamp.id !== this.shelter);
      let lamp: typeof LAMPS[number] | null = null;
      // Fewer threats encourage a solo crossing. Larger parties seek company.
      const hazards = hollowCount(view.seats);
      const crossAlone = !hunting && hazards === 1 && random(this) < 0.55;
      if (lights.length && !crossAlone && (!hunting || (!witnesses && !prey))) {
        // Look for light near a companion. A lone Hollow can spend a deserted post's shelter.
        let bestLight = Infinity;
        for (const l of lights) {
          const shared = players.some(p => p !== me && p.pos && distanceSq(p.pos, l) < LAMP_RADIUS ** 2);
          if (hunting && shared) continue;
          const cost = Math.sqrt(distanceSq(self, l)) + random(this) * 20 - (shared ? 9 : 0);
          if (cost < bestLight) { bestLight = cost; lamp = l; }
        }
      }
      this.shelter = lamp?.id ?? null;
      this.arrived = false;
      this.goal = beside(view, this.seat, lamp ?? pick(this, workplaces).station!);
      this.leaveAt = remaining! - 16 - random(this) * 12;
    }
    if (distanceSq(self, this.goal) < 1 && close && !this.called && random(this) < 0.035) {
      say(pick(this, ['Did you hear that?', 'Stay where I can see you.', 'Keep your flame up.',
        'Do you still have oil?', 'No running behind me.', 'I heard planks creaking.']));
      this.called = true;
    }
  }

  private wisp(view: View, send: (a: Action) => void): void {
    const { self } = view;
    this.goal = null;
    if (view.phase === 'night' && self.breathsLeft && self.embers >= EMBER_COST) {
      const draw = self.side === 'hollow';
      let choice: typeof LAMPS[number] | null = null;
      let best = Infinity;
      for (const lamp of LAMPS) {
        if (view.litLamps.includes(lamp.id) !== draw) continue;
        for (const p of view.players) {
          if (!p.pos || p.status !== 'living' || p.side !== 'fen') continue;
          const cost = distanceSq(p.pos, lamp) + distanceSq(self, lamp) * 0.09;
          if (cost < best) { best = cost; choice = lamp; }
        }
      }
      if (choice) {
        if (distanceSq(self, choice) <= INTERACT_REACH ** 2) {
          send({ t: 'breathe', lamp: choice.id, kind: draw ? 'draw' : 'kindle' });
        } else this.goal = choice;
        return;
      }
    }
    if (self.embers < BREATHS_PER_NIGHT * EMBER_COST) {
      let nearest = Infinity;
      for (const e of view.embers) {
        const d = distanceSq(self, e);
        if (d < nearest) { nearest = d; this.goal = e; }
      }
    } else if (view.phase === 'night' && !self.flickerUsed) {
      const lamp = LAMPS.find(l => view.litLamps.includes(l.id));
      if (lamp && distanceSq(self, lamp) <= INTERACT_REACH ** 2) send({ t: 'flicker', lamp: lamp.id });
      else this.goal = lamp ?? null;
    }
  }

  think(view: View, send: (a: Action) => void, chat: Say): number {
    const say: Say = (text, template) => {
      if (this.spoken.has(text)) return;
      this.spoken.add(text);
      chat(text, template);
    };
    const { self, phase } = view;
    const wisp = self.status !== 'living';
    if (phase !== this.phase) {
      this.phase = phase;
      this.seat = view.players.findIndex(p => p.id === self.id);
      this.home = seatPosition(this.seat, view.seats);
      this.goal = null;
      this.called = false;
      if (phase === 'day') {
        this.work = this.report = '';
        this.searchAt = PHASE_SECONDS.day - 30 - Math.floor(random(this) * 31);
        this.leaveAt = PHASE_SECONDS.day - 46 - random(this) * 15;
        const others = workplaces.filter(p => p.id !== self.errand?.place);
        this.visit = pick(this, others).id;
      } else if (phase === 'moot') {
        this.shareAt = PHASE_SECONDS.moot - 3 - random(this) * 8;
        this.voteAt = PHASE_SECONDS.moot - 13 - random(this) * 28;
      } else {
        this.lastSeen.clear();
        this.leaveAt = 0;
        this.shelter = null;
        this.careless = random(this) < 0.68 / hollowCount(view.seats);
      }
    }
    if (wisp) {
      this.wisp(view, send);
    } else {
      this.answer(view, say);
      if (phase === 'moot') {
        this.moot(view, send, say);
        return 1;
      }
      this.observe(view);
      if (phase === 'day') {
        this.goal = null;
        this.day(view, send, say);
      } else this.night(view, send, say);
      if ((!this.goal || distanceSq(self, this.goal) < 0.1) && occupied(view, self)) {
        this.goal = beside(view, this.seat, self);
      }
    }
    if (this.goal && distanceSq(self, this.goal) > 0.1) {
      this.planned = steer(this.inputs, self, this.goal, phase === 'night' || !!this.search, wisp, this.pace);
    }
    return 1;
  }
}

export interface BotTable extends Table {
  bots: (Bot | null)[];
  readonly speech: BotSpeech;
}

/** Slice at decision boundaries so accelerated clocks and ordinary play share the same simulation. */
export function simulate(table: BotTable, seconds: number, chat: (seat: number, text: string) => void): void {
  const r = table.round;
  if (!r) return;
  while (seconds > 1e-9 && !r.outcome) {
    const before = r.time;
    const dt = Math.min(seconds, Math.floor(before + 1e-9) + 1 - before, r.remaining, r.closing?.seconds ?? Infinity);
    for (let i = 0; i < table.bots.length; i++) {
      const bot = table.bots[i];
      if (!bot) continue;
      const p = r.players[i]!;
      if (bot.phase !== r.phase || before + 1e-8 >= bot.nextThink) {
        bot.used = bot.planned = 0;
        bot.nextThink = before + bot.think(viewFor(table, i), a => act(r, p, a), (text, template) => {
          if (table.speech.allow(text, template)) chat(i, text);
        });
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
    table.speech.time += dt;
    for (let i = eventIndex; i < r.events.length; i++) {
      const { event } = r.events[i]!;
      if (event.kind === 'dawn') for (const bot of table.bots) bot?.dawn(event);
    }
    seconds -= dt;
  }
}
