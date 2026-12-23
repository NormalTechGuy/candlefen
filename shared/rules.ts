import {
  BREATH_SECONDS, BREATHS_PER_NIGHT, EMBER_COST, EMBER_REACH, EMBERS_AFLOAT, ERRAND_SECONDS,
  GATHER_AFTER_SECONDS, GATHER_BELL_SECONDS, HUNT_SENSE_RANGE, INTERACT_REACH,
  LAMP_RADIUS, LAMP_SHELTER_SECONDS, LAMP_WARNING_SECONDS, LANTERN_OIL_SECONDS, MOOT_SETTLE_SECONDS, NIGHT_LAMPS,
  PHASE_SECONDS, RESIDUE_CARRIED, SNUFF_REACH, hollowCount, waxGoal,
} from './constants.ts';
import { BOARDWALKS, LAMPS, PLACES, placeAt, seatPosition, stepMove, wallBetween } from './layout.ts';
import type {
  Ballot, ClientMsg, Evidence, GameEvent, MoveInput, PlaceId, PlayerId, Residue, SelfView, Side,
  Status, TraceView, View,
} from './protocol.ts';

export type Action = Exclude<ClientMsg, { t: 'join' | 'seats' | 'start' | 'again' | 'chat' | 'rtc' }>;
export interface Point { x: number; z: number }
export interface Player extends Point {
  id: PlayerId;
  seat: number;
  side: Side;
  status: Status;
  yaw: number;
  movingUntil: number;
  crouchingUntil: number;
  ackSeq: number;
  residue: Residue[];
  oil: number;
  lantern: boolean;
  working: boolean;
  errand: SelfView['errand'];
  evidence: Evidence[];
  flickerUsed: boolean;
  embers: number;
  breaths: number;
  scent: { heading: number; measuredAt: number } | null;
}

interface Departure extends Point {
  culprit: Player;
  trace: Extract<TraceView, { taken: false }>;
  at: number;
}

export interface Round {
  players: Player[];
  phase: 'day' | 'moot' | 'night' | 'over';
  day: number;
  time: number;
  remaining: number;
  closing: View['closing'];
  gathering: View['gathering'];
  shelter: Record<string, number>;
  embers: View['embers'];
  current: { seed: number; serial: number; origins: Point[]; angles: number[] };
  seed: number;
  wax: number;
  pendingWax: number;
  goal: number;
  litLamps: string[];
  victim: PlayerId | null;
  departure: Departure | null;
  traces: TraceView[];
  shown: View['shown'];
  ballots: Record<PlayerId, Ballot>;
  outcome: View['outcome'];
  events: { event: GameEvent; to?: PlayerId }[];
}

const workplaces = PLACES.filter(place => place.station);
const allLamps = LAMPS.map(lamp => lamp.id);
const rounding = 1e-9;

// Mulberry32: the state lives entirely in the round (or a bot's independent stream).
export function random(state: { seed: number }): number {
  let n = state.seed = (state.seed + 0x6d2b79f5) | 0;
  n = Math.imul(n ^ (n >>> 15), n | 1);
  n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
}

function shuffle<T>(round: Round, values: T[]): void {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random(round) * (i + 1));
    [values[i], values[j]] = [values[j]!, values[i]!];
  }
}

export function distanceSq(a: Point, b: Point): number {
  return (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
}

// The current runs in small circles in the gaps between decks. Keep even the nearest
// edge of each orbit beyond grabbing distance from the boards.
const pools: Point[] = [];
const decks = [...BOARDWALKS, ...PLACES.map(p => p.floor)];
for (let x = -36; x <= 36; x += 6) for (let z = -24; z <= 36; z += 6) {
  let nearest = Infinity;
  for (const d of decks) {
    const dx = Math.max(d.x0 - x, 0, x - d.x1);
    const dz = Math.max(d.z0 - z, 0, z - d.z1);
    nearest = Math.min(nearest, dx * dx + dz * dz);
  }
  if (nearest > (EMBER_REACH + 1) ** 2 && nearest <= 100) pools.push({ x, z });
}

function placeEmber(r: Round, i: number): void {
  const c = r.current;
  // Each pool is six metres from its neighbours. Test each at most once; a wisp
  // can exclude only one pool and there are more than players plus embers.
  let j = Math.floor(random(c) * pools.length);
  while (c.origins.includes(pools[j]!) || r.players.some(p =>
    p.status !== 'living' && distanceSq(p, pools[j]!) < (EMBER_REACH + 1) ** 2)) j = (j + 1) % pools.length;
  const origin = c.origins[i] = pools[j]!;
  const angle = c.angles[i] = random(c) * Math.PI * 2;
  r.embers[i] = { id: `e${++c.serial}`, x: origin.x + Math.cos(angle), z: origin.z + Math.sin(angle) };
}

function collect(r: Round, p: Player): void {
  for (let i = 0; i < r.embers.length; i++) {
    if (distanceSq(p, r.embers[i]!) > EMBER_REACH ** 2) continue;
    p.embers++;
    placeEmber(r, i);
  }
}

function drift(r: Round, dt: number): void {
  for (let i = 0; i < r.embers.length; i++) {
    const origin = r.current.origins[i]!;
    const angle = r.current.angles[i] = r.current.angles[i]! + dt * 0.14;
    const e = r.embers[i]!;
    e.x = origin.x + Math.cos(angle);
    e.z = origin.z + Math.sin(angle);
  }
  for (const p of r.players) if (p.status !== 'living') collect(r, p);
}

export function createRound(ids: PlayerId[], seed: number): Round {
  const r: Round = {
    players: [], phase: 'day', day: 0, time: 0, remaining: 0, closing: null, gathering: null, seed,
    shelter: {}, embers: [], current: { seed: seed ^ 0x19ec2f5d, serial: 0, origins: [], angles: [] },
    wax: 0, pendingWax: 0, goal: waxGoal(ids.length), litLamps: allLamps,
    victim: null, departure: null, traces: [], shown: [], ballots: {}, outcome: null, events: [],
  };
  const roles: Side[] = ids.map((_, i) => i < hollowCount(ids.length) ? 'hollow' : 'fen');
  shuffle(r, roles);
  r.players = ids.map((id, seat) => ({
    id, seat, ...seatPosition(seat, ids.length), side: roles[seat]!, status: 'living',
    movingUntil: 0, crouchingUntil: 0, ackSeq: 0, residue: [], oil: LANTERN_OIL_SECONDS, lantern: false,
    working: false, errand: null, evidence: [], flickerUsed: false,
    embers: 0, breaths: 0, scent: null,
  }));
  for (let i = 0; i < EMBERS_AFLOAT; i++) placeEmber(r, i);
  beginDay(r);
  return r;
}

function phase(r: Round, next: Round['phase']): void {
  r.phase = next;
  r.closing = null;
  r.gathering = null;
  r.remaining = next === 'over' ? 0 : PHASE_SECONDS[next];
  r.events.push({ event: { kind: 'phase', phase: next, day: r.day } });
}

function beginDay(r: Round): void {
  r.day++;
  phase(r, 'day');
  r.litLamps = allLamps;
  for (const p of r.players) {
    if (p.status !== 'living') continue;
    p.oil = LANTERN_OIL_SECONDS;
    const place = workplaces[Math.floor(random(r) * workplaces.length)]!.id;
    p.errand = { place, progress: 0, done: false };
  }
}

function becomeWisp(p: Player, status: 'banished' | 'snuffed'): void {
  p.status = status;
  p.lantern = false;
  p.errand = null;
  p.working = false;
}

function finishIfWon(r: Round): boolean {
  let hollow = 0;
  let fen = 0;
  for (const p of r.players) {
    if (p.status === 'living') p.side === 'hollow' ? hollow++ : fen++;
  }
  if (!hollow) r.outcome = { winner: 'fen', reason: 'hollow-banished' };
  else if (r.wax >= r.goal) r.outcome = { winner: 'fen', reason: 'candle-complete' };
  else if (hollow >= fen) r.outcome = { winner: 'hollow', reason: 'hollow-parity' };
  else return false;
  phase(r, 'over');
  return true;
}

function verdict(r: Round): void {
  const living = r.players.filter(p => p.status === 'living');
  const target = living.find(candidate => {
    let count = 0;
    for (const voter of living) if (r.ballots[voter.id] === candidate.id) count++;
    return count * 2 > living.length;
  });
  if (target) {
    becomeWisp(target, 'banished');
    r.events.push({ event: { kind: 'verdict', banished: target.id, side: target.side } });
  } else r.events.push({ event: { kind: 'verdict', banished: null } });
  r.ballots = {};
}

function nearestPlace(point: Point): PlaceId {
  let best = Infinity;
  let near: PlaceId = 'moothouse';
  for (const { id, floor } of PLACES) {
    const dx = Math.max(floor.x0 - point.x, 0, point.x - floor.x1);
    const dz = Math.max(floor.z0 - point.z, 0, point.z - floor.z1);
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      near = id;
    }
  }
  return near;
}

function transition(r: Round): void {
  switch (r.phase) {
    case 'day':
      phase(r, 'moot');
      for (const p of r.players) {
        if (p.status !== 'living') continue;
        Object.assign(p, seatPosition(p.seat, r.players.length));
        p.movingUntil = 0;
        p.crouchingUntil = 0;
        p.working = false;
        p.errand = null;
      }
      break;
    case 'moot':
      verdict(r);
      if (finishIfWon(r)) break;
      phase(r, 'night');
      r.litLamps = allLamps.slice();
      shuffle(r, r.litLamps);
      r.litLamps.length = NIGHT_LAMPS;
      r.litLamps.sort();
      r.shelter = {};
      for (const id of r.litLamps) r.shelter[id] = LAMP_SHELTER_SECONDS;
      for (const p of r.players) {
        p.flickerUsed = false;
        p.breaths = 0;
        p.scent = null;
      }
      refreshScents(r);
      break;
    case 'night':
      for (const p of r.players) p.lantern = false;
      r.wax += r.pendingWax;
      r.traces = r.traces.filter(trace => !trace.taken);
      r.events.push({ event: { kind: 'dawn', waxAdded: r.pendingWax,
        lost: r.victim ? [{ id: r.victim, near: nearestPlace(r.traces.at(-1)!) }] : [] } });
      r.pendingWax = 0;
      r.victim = null;
      if (!finishIfWon(r)) beginDay(r);
      break;
  }
}

function advanceWork(r: Round, p: Player, dt: number): void {
  if (!p.working || !p.errand) return;
  p.errand.progress += dt / ERRAND_SECONDS;
  if (p.errand.progress + rounding < 1) return;
  p.working = false;
  p.errand.progress = 1;
  p.errand.done = true;
  if (p.side === 'fen') r.pendingWax++;
  r.events.push({ to: p.id, event: { kind: 'errand-done', place: p.errand.place } });
}

function recordDeparture(r: Round, d: Departure): void {
  // Use displacement rather than camera angle: a culprit can strafe or back away.
  d.trace.heading = distanceSq(d, d.culprit) > 0.001
    ? Math.atan2(d.x - d.culprit.x, d.z - d.culprit.z) : d.culprit.yaw;
  r.traces.push(d.trace);
  r.departure = null;
}

const bellWindow = PHASE_SECONDS.day - GATHER_AFTER_SECONDS;

function checkGathering(r: Round): void {
  if (r.remaining > bellWindow + rounding) return;
  let inside = 0;
  let living = 0;
  let unfinished = false;
  for (const p of r.players) {
    if (p.status !== 'living') continue;
    living++;
    if (placeAt(p.x, p.z) === 'moothouse') inside++;
    else if (!p.errand?.done) unfinished = true;
  }
  if (r.gathering?.inside !== inside || r.gathering.living !== living) r.gathering = { inside, living };
  if (inside * 2 <= living || unfinished) r.closing = null;
  else if (!r.closing && r.remaining > GATHER_BELL_SECONDS) {
    r.closing = { why: 'gathered', seconds: GATHER_BELL_SECONDS };
  }
}

function spendShelter(r: Round, lamp: string, seconds: number): void {
  const before = r.shelter[lamp]!;
  const left = before - seconds;
  if (before > LAMP_WARNING_SECONDS + rounding && left <= LAMP_WARNING_SECONDS + rounding) {
    r.events.push({ event: { kind: 'flicker', lamp } });
  }
  if (left <= rounding) {
    delete r.shelter[lamp];
    r.litLamps.splice(r.litLamps.indexOf(lamp), 1);
  } else r.shelter[lamp] = left;
}

const scentInterval = 12;

function refreshScents(r: Round): void {
  if (r.victim) return;
  for (const p of r.players) {
    if (p.side !== 'hollow' || p.status !== 'living' || (p.scent && p.scent.measuredAt + scentInterval > r.time + rounding)) continue;
    let closest: Player | null = null;
    let nearest = Infinity;
    for (const other of r.players) {
      if (other.side !== 'fen' || other.status !== 'living') continue;
      const d = distanceSq(p, other);
      if (d < nearest) {
        closest = other;
        nearest = d;
      }
    }
    if (!closest || nearest <= HUNT_SENSE_RANGE ** 2) {
      p.scent = null;
      continue;
    }
    const eighth = Math.PI / 4;
    const heading = Math.round(Math.atan2(p.x - closest.x, p.z - closest.z) / eighth) * eighth;
    p.scent = { heading, measuredAt: r.time };
  }
}

/** Consume game seconds, including any overshoot across phase boundaries. */
export function advance(r: Round, seconds: number): void {
  while (seconds > 0 && r.phase !== 'over') {
    const previous = r.remaining;
    if (r.phase === 'day') checkGathering(r);
    let dt = Math.min(previous, seconds, r.closing?.seconds ?? Infinity);
    if (r.phase === 'day') {
      if (previous > bellWindow + rounding) dt = Math.min(dt, previous - bellWindow);
      for (const p of r.players) if (p.working && p.errand) {
        dt = Math.min(dt, (1 - p.errand.progress) * ERRAND_SECONDS);
      }
    } else if (r.phase === 'night') {
      refreshScents(r);
      if (!r.victim) for (const p of r.players) if (p.scent) dt = Math.min(dt, p.scent.measuredAt + scentInterval - r.time);
    }
    seconds -= dt;
    r.time += dt;
    r.remaining -= dt;
    if (r.closing) r.closing.seconds -= dt;
    drift(r, dt);
    if (r.phase === 'day') {
      for (const p of r.players) advanceWork(r, p, dt);
      checkGathering(r);
    } else if (r.phase === 'night') {
      refreshScents(r);
      for (const lamp of LAMPS) {
        if (!r.shelter[lamp.id]) continue;
        for (const p of r.players) {
          if (p.status !== 'living' || distanceSq(p, lamp) > LAMP_RADIUS ** 2) continue;
          spendShelter(r, lamp.id, dt);
          break;
        }
      }
      for (const p of r.players) {
        if (!p.lantern) continue;
        p.oil -= dt;
        if (p.oil < rounding) {
          p.oil = 0;
          p.lantern = false;
        }
      }
      if (r.departure && (r.time + rounding >= r.departure.at || r.remaining < rounding)) {
        recordDeparture(r, r.departure);
      }
    }
    if (r.remaining < rounding || (r.closing && r.closing.seconds < rounding)) transition(r);
  }
}

function gather(p: Player, place: PlaceId): void {
  const residue = workplaces.find(site => site.id === place)?.residue;
  if (!residue || p.residue.at(-1) === residue) return;
  const previous = p.residue.indexOf(residue);
  if (previous >= 0) p.residue.splice(previous, 1);
  else if (p.residue.length === RESIDUE_CARRIED) p.residue.shift();
  p.residue.push(residue);
}

function atStation(p: Player): boolean {
  const station = workplaces.find(site => site.id === p.errand?.place)?.station;
  return !!station && distanceSq(p, station) <= INTERACT_REACH ** 2;
}

function move(r: Round, p: Player, input: MoveInput): void {
  if (input.seq <= p.ackSeq) return;
  p.ackSeq = input.seq;
  if (r.phase === 'moot' && p.status === 'living') return;
  p.yaw = input.yaw;
  if (!input.forward && !input.right) return;
  const wisp = p.status !== 'living';
  const next = stepMove(p, input, wisp);
  if (next.x === p.x && next.z === p.z) return;
  const bell = !wisp && r.phase === 'day' && r.remaining <= bellWindow + rounding;
  const wasInside = bell && placeAt(p.x, p.z) === 'moothouse';
  p.x = next.x;
  p.z = next.z;
  p.movingUntil = r.time + 0.16;
  if (wisp) {
    collect(r, p);
    return;
  }
  const place = placeAt(p.x, p.z);
  // A single input packet can include leaving and immediately stepping back inside.
  if (bell && wasInside !== (place === 'moothouse')) checkGathering(r);
  if (place) gather(p, place);
  if (p.working && !atStation(p)) p.working = false;
}

export function protectedByLamp(lit: readonly string[], point: Point): boolean {
  for (const lamp of LAMPS) {
    if (distanceSq(lamp, point) <= LAMP_RADIUS ** 2 && lit.includes(lamp.id)) return true;
  }
  return false;
}

export function canSnuff(r: Round, p: Player, target: Player): boolean {
  return r.phase === 'night' && !r.victim && p.status === 'living' && p.side === 'hollow'
    && target.status === 'living' && target.side === 'fen' && !target.lantern
    && distanceSq(p, target) <= SNUFF_REACH ** 2 && !protectedByLamp(r.litLamps, target)
    && !wallBetween(p, target);
}

/** Applies a validated input to the given round. Illegal actions have no effect. */
export function act(r: Round, p: Player, msg: Action): void {
  if (r.phase === 'over') return;
  if (msg.t === 'move') {
    for (const input of msg.inputs) move(r, p, input);
    if (r.phase === 'night' && p.status === 'living') refreshScents(r);
    return;
  }
  if (p.status !== 'living') {
    if (r.phase !== 'night' || (msg.t !== 'flicker' && msg.t !== 'breathe')) return;
    const lamp = LAMPS.find(l => l.id === msg.lamp);
    if (!lamp || distanceSq(lamp, p) > INTERACT_REACH ** 2) return;
    const lit = r.litLamps.includes(lamp.id);
    if (msg.t === 'flicker') {
      if (!lit || p.flickerUsed) return;
      p.flickerUsed = true;
      r.events.push({ event: { kind: 'flicker', lamp: lamp.id } });
      return;
    }
    if (p.breaths >= BREATHS_PER_NIGHT || p.embers < EMBER_COST || lit !== (msg.kind === 'draw')) return;
    p.embers -= EMBER_COST;
    p.breaths++;
    if (lit) spendShelter(r, lamp.id, BREATH_SECONDS);
    else {
      r.litLamps.push(lamp.id);
      r.shelter[lamp.id] = BREATH_SECONDS;
    }
    return;
  }
  switch (msg.t) {
    case 'errand':
      if (r.phase === 'day') p.working = msg.active && !!p.errand && !p.errand.done && atStation(p);
      break;
    case 'lantern':
      if (r.phase === 'night') p.lantern = msg.on && p.oil > 0;
      break;
    case 'snuff': {
      const victim = r.players.find(other => other.id === msg.target);
      if (!victim || !canSnuff(r, p, victim)) return;
      const residue = p.residue[Math.floor(random(r) * p.residue.length)] ?? 'river-silt';
      becomeWisp(victim, 'snuffed');
      r.victim = victim.id;
      r.events.push({ to: p.id, event: { kind: 'you-snuffed' } });
      r.events.push({ to: victim.id, event: { kind: 'snuffed-you' } });
      r.departure = {
        culprit: p, at: r.time + 1, x: p.x, z: p.z,
        trace: { id: `t${r.day}`, taken: false, x: victim.x, z: victim.z, residue, heading: 0 },
      };
      break;
    }
    case 'take-trace': {
      if (r.phase !== 'day') return;
      const i = r.traces.findIndex(t => t.id === msg.id);
      const trace = r.traces[i];
      if (!trace || trace.taken || distanceSq(trace, p) > INTERACT_REACH ** 2) return;
      r.traces[i] = { id: trace.id, x: trace.x, z: trace.z, taken: true };
      p.crouchingUntil = r.time + 1;
      p.evidence.push({ id: trace.id, residue: trace.residue, heading: trace.heading,
        foundAt: placeAt(trace.x, trace.z) ?? 'boardwalk', day: r.day });
      break;
    }
    case 'show-evidence': {
      if (r.phase !== 'moot') return;
      const i = p.evidence.findIndex(e => e.id === msg.id);
      if (i >= 0) r.shown.push({ by: p.id, evidence: p.evidence.splice(i, 1)[0]! });
      break;
    }
    case 'vote':
      if (r.phase !== 'moot' || r.ballots[p.id] === msg.ballot) return;
      if (msg.ballot !== 'empty-chair' && !r.players.some(other =>
        other !== p && other.status === 'living' && other.id === msg.ballot)) return;
      r.ballots[p.id] = msg.ballot;
      r.closing = r.remaining > MOOT_SETTLE_SECONDS && r.players.every(other =>
        other.status !== 'living' || r.ballots[other.id])
        ? { why: 'settled', seconds: MOOT_SETTLE_SECONDS } : null;
      break;
  }
}
