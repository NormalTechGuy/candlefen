import {
  ERRAND_SECONDS, GATHER_AFTER_SECONDS, GATHER_BELL_SECONDS, INTERACT_REACH, LAMP_BURNOUT_SECONDS,
  LAMP_RADIUS, LAMP_WARNING_SECONDS, LANTERN_OIL_SECONDS, MOOT_SETTLE_SECONDS, NIGHT_LAMPS,
  PHASE_SECONDS, RESIDUE_CARRIED, SNUFF_REACH, hollowCount, waxGoal,
} from './constants.ts';
import { LAMPS, PLACES, placeAt, seatPosition, stepMove, wallBetween } from './layout.ts';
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
  burnouts: string[];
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

export function createRound(ids: PlayerId[], seed: number): Round {
  const r: Round = {
    players: [], phase: 'day', day: 0, time: 0, remaining: 0, closing: null, burnouts: [], seed,
    wax: 0, pendingWax: 0, goal: waxGoal(ids.length), litLamps: allLamps,
    victim: null, departure: null, traces: [], shown: [], ballots: {}, outcome: null, events: [],
  };
  const roles: Side[] = ids.map((_, i) => i < hollowCount(ids.length) ? 'hollow' : 'fen');
  shuffle(r, roles);
  r.players = ids.map((id, seat) => ({
    id, seat, ...seatPosition(seat, ids.length), side: roles[seat]!, status: 'living',
    movingUntil: 0, crouchingUntil: 0, ackSeq: 0, residue: [], oil: LANTERN_OIL_SECONDS, lantern: false,
    working: false, errand: null, evidence: [], flickerUsed: false,
  }));
  beginDay(r);
  return r;
}

function phase(r: Round, next: Round['phase']): void {
  r.phase = next;
  r.closing = null;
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
      // Do not publish the burnout order in the order of the lamp list.
      r.burnouts = r.litLamps.slice(0, LAMP_BURNOUT_SECONDS.length);
      r.litLamps.sort();
      for (const p of r.players) p.flickerUsed = false;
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
  let majority = 0;
  for (const p of r.players) {
    if (p.status === 'living') majority += placeAt(p.x, p.z) === 'moothouse' ? 1 : -1;
  }
  if (majority <= 0) r.closing = null;
  else if (!r.closing && r.remaining > GATHER_BELL_SECONDS) {
    r.closing = { why: 'gathered', seconds: GATHER_BELL_SECONDS };
  }
}

function dimLamps(r: Round, previous: number): void {
  const after = PHASE_SECONDS.night - r.remaining + rounding;
  const before = PHASE_SECONDS.night - previous + rounding;
  for (let i = 0; i < LAMP_BURNOUT_SECONDS.length; i++) {
    const time = LAMP_BURNOUT_SECONDS[i]!;
    const lamp = r.burnouts[i]!;
    if (before < time - LAMP_WARNING_SECONDS && after >= time - LAMP_WARNING_SECONDS) {
      r.events.push({ event: { kind: 'flicker', lamp } });
    }
    if (before < time && after >= time) r.litLamps.splice(r.litLamps.indexOf(lamp), 1);
  }
}

/** Consume game seconds, including any overshoot across phase boundaries. */
export function advance(r: Round, seconds: number): void {
  while (seconds > 0 && r.phase !== 'over') {
    const previous = r.remaining;
    if (r.phase === 'day') checkGathering(r);
    let dt = Math.min(previous, seconds, r.closing?.seconds ?? Infinity);
    if (r.phase === 'day' && previous > bellWindow + rounding) dt = Math.min(dt, previous - bellWindow);
    seconds -= dt;
    r.time += dt;
    r.remaining -= dt;
    if (r.closing) r.closing.seconds -= dt;
    if (r.phase === 'day') {
      if (previous > bellWindow + rounding) checkGathering(r);
      for (const p of r.players) advanceWork(r, p, dt);
    } else if (r.phase === 'night') {
      dimLamps(r, previous);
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
  if (r.phase !== 'day' && r.phase !== 'night') return;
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
  if (wisp) return;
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
    return;
  }
  if (p.status !== 'living') {
    if (msg.t !== 'flicker' || r.phase !== 'night' || p.flickerUsed || !r.litLamps.includes(msg.lamp)) return;
    const lamp = LAMPS.find(l => l.id === msg.lamp);
    if (!lamp || distanceSq(lamp, p) > INTERACT_REACH ** 2) return;
    p.flickerUsed = true;
    r.events.push({ event: { kind: 'flicker', lamp: lamp.id } });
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
