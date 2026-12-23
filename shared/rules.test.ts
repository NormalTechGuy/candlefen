import { expect, test } from 'vitest';
import {
  ERRAND_SECONDS, GATHER_AFTER_SECONDS, GATHER_BELL_SECONDS, INTERACT_REACH, LAMP_BURNOUT_SECONDS,
  LAMP_RADIUS, LAMP_WARNING_SECONDS, LANTERN_OIL_SECONDS, MOOT_SETTLE_SECONDS, NIGHT_LAMPS, PHASE_SECONDS, SNUFF_REACH,
} from './constants.ts';
import { LAMPS, PLACES, seatPosition } from './layout.ts';
import type { MoveInput, PlaceId } from './protocol.ts';
import { act, advance, canSnuff, createRound, protectedByLamp } from './rules.ts';
import type { Player, Point, Round } from './rules.ts';

function village(seats = 5, seed = 518): Round {
  return createRound(Array.from({ length: seats }, (_, i) => `p${i}`), seed);
}

function night(seats = 5, seed = 518) {
  const r = village(seats, seed);
  advance(r, GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS + PHASE_SECONDS.moot);
  const hollow = r.players.filter(p => p.side === 'hollow');
  const fen = r.players.filter(p => p.side === 'fen');
  const attacker = hollow[0]!;
  const victim = fen[0]!;
  Object.assign(attacker, { x: 0, z: 2 });
  Object.assign(victim, { x: 0, z: 2 });
  return { r, attacker, victim, hollow, fen };
}

function station(id: PlaceId): Point {
  return PLACES.find(p => p.id === id)!.station!;
}

function step(r: Round, p: Player, patch: Partial<MoveInput> = {}) {
  act(r, p, { t: 'move', inputs: [{ seq: p.ackSeq + 1, yaw: 0, forward: 1, right: 0, run: false, ...patch }] });
}

test.each([[5, 1], [6, 1], [7, 2], [8, 2], [9, 2], [10, 3]])('%i seats deal %i Hollow deterministically', (n, count) => {
  const r = village(n);
  expect(r.players.filter(p => p.side === 'hollow')).toHaveLength(count);
  expect(r.goal).toBe(3 * (n - count));
  expect(r.players.every(p => p.errand && station(p.errand.place))).toBe(true);
  expect(r).toEqual(village(n));
  const deals = new Set(Array.from({ length: 15 }, (_, seed) => village(n, seed).players.map(p => p.side).join()));
  expect(deals.size).toBeGreaterThan(1);
});

test('an interrupted errand requires actual work in reach, pays once, and only dawn publishes wax', () => {
  const r = village();
  for (const p of r.players) {
    const active = { t: 'errand', active: true } as const;
    act(r, p, active);
    expect(p.working).toBe(false);
    const site = station(p.errand!.place);
    Object.assign(p, site);
    act(r, p, active);
    advance(r, ERRAND_SECONDS / 2);
    expect(p.errand?.progress).toBeCloseTo(0.5);
    act(r, p, { t: 'errand', active: false });
    advance(r, 1);
    expect(p.errand?.progress).toBeCloseTo(0.5);
    act(r, p, active);
    advance(r, ERRAND_SECONDS / 2);
    act(r, p, active);
    expect(p.working).toBe(false);
    expect(p.errand).toMatchObject({ progress: 1, done: true });
    expect(r.events.at(-1)).toEqual({ to: p.id, event: { kind: 'errand-done', place: p.errand!.place } });
    expect(r.wax).toBe(0);
  }
  advance(r, r.remaining + PHASE_SECONDS.moot);
  expect(r.wax).toBe(0);
  advance(r, r.remaining);
  expect(r.wax).toBe(4);
  expect(r.events).toContainEqual({ event: { kind: 'dawn', waxAdded: 4, lost: [] } });
  expect(r.players.every(p => p.errand && !p.errand.done)).toBe(true);
});

test('walking away from the station interrupts work even if the key is held', () => {
  const r = village();
  const p = r.players[0]!;
  p.errand!.place = 'ferry';
  Object.assign(p, { x: 4 - INTERACT_REACH, z: 40 });
  act(r, p, { t: 'errand', active: true });
  expect(p.working).toBe(true);
  step(r, p, { yaw: Math.PI / 2 });
  advance(r, ERRAND_SECONDS);
  expect(p.errand!.progress).toBe(0);
});

test('residue retains the last two distinct visits, including repeat visits', () => {
  const r = village();
  const p = r.players[0]!;
  for (const place of ['peat-kiln', 'chandlery', 'ferry', 'chandlery'] as const) {
    Object.assign(p, station(place));
    step(r, p);
    step(r, p);
  }
  expect(p.residue).toEqual(['river-silt', 'beeswax']);
});

test('moot fixes the seats, night begins seated and the next day does not teleport anyone', () => {
  const r = village();
  const p = r.players[2]!;
  step(r, p);
  advance(r, r.remaining);
  const seat = seatPosition(2, r.players.length);
  step(r, p, { yaw: -1 });
  expect(p).toMatchObject({ ...seat, ackSeq: 2 });
  advance(r, r.remaining);
  expect(p).toMatchObject(seat);
  step(r, p);
  const pos = { x: p.x, z: p.z };
  advance(r, r.remaining + 3.5);
  expect(r).toMatchObject({ phase: 'day', day: 2, remaining: PHASE_SECONDS.day - 3.5 });
  expect(p).toMatchObject(pos);
});

test('a seeded five lamps guard their exact radius, but an unlit lamp does not', () => {
  const { r, attacker, victim } = night();
  expect(new Set(r.litLamps).size).toBe(NIGHT_LAMPS);
  expect(r.litLamps).toEqual(night().r.litLamps);
  expect(r.litLamps).not.toEqual(night(5, 91).r.litLamps);
  for (const lamp of LAMPS) expect(protectedByLamp(r.litLamps, lamp)).toBe(r.litLamps.includes(lamp.id));
  const lamp = LAMPS.find(l => r.litLamps.includes(l.id))!;
  for (const p of [victim, attacker]) Object.assign(p, { x: lamp.x, z: lamp.z + LAMP_RADIUS });
  expect(canSnuff(r, attacker, victim)).toBe(false);
  victim.z += 0.01;
  expect(canSnuff(r, attacker, victim)).toBe(true);
  advance(r, r.remaining);
  expect(r.litLamps).toEqual(LAMPS.map(l => l.id));
  expect(canSnuff(r, attacker, victim)).toBe(false);
});

test('seeded burnouts warn, then remove protection through dawn, even across a long frame', () => {
  const { r, attacker, victim } = night();
  const replay = night().r;
  let elapsed = 0;
  for (const time of LAMP_BURNOUT_SECONDS) {
    const start = r.events.length;
    advance(r, time - elapsed - LAMP_WARNING_SECONDS - 0.1);
    expect(r.events).toHaveLength(start);
    advance(r, 0.1);
    const event = r.events.at(-1)!.event;
    if (event.kind !== 'flicker') throw new Error('Missing warning');
    const lamp = LAMPS.find(l => l.id === event.lamp)!;
    for (const p of [attacker, victim]) Object.assign(p, { x: lamp.x - 1, z: lamp.z });
    expect(canSnuff(r, attacker, victim)).toBe(false);
    advance(r, LAMP_WARNING_SECONDS);
    expect(canSnuff(r, attacker, victim)).toBe(true);
    expect(r.litLamps).not.toContain(lamp.id);
    elapsed = time;
  }
  advance(replay, elapsed);
  expect(replay.events).toEqual(r.events);
  expect(replay.litLamps).toEqual(r.litLamps);
  expect(r.litLamps).toHaveLength(NIGHT_LAMPS - LAMP_BURNOUT_SECONDS.length);
});

test('the bell needs an uninterrupted living majority after the gathering threshold', () => {
  const r = village(7);
  r.players[0]!.status = 'snuffed';
  const outside = r.players.slice(4);
  for (const p of outside) p.z = 9;
  advance(r, GATHER_AFTER_SECONDS);
  expect(r.closing).toBeNull();
  outside[0]!.z = 3;
  advance(r, 3);
  expect(r.closing).toEqual({ why: 'gathered', seconds: GATHER_BELL_SECONDS - 3 });
  outside[0]!.z = 9;
  advance(r, 1);
  expect(r.closing).toBeNull();
  outside[0]!.z = 3;
  advance(r, GATHER_BELL_SECONDS - 1);
  expect(r.phase).toBe('day');
  expect(r.remaining).toBeGreaterThan(1);
  advance(r, 1);
  expect(r).toMatchObject({ phase: 'moot', closing: null, remaining: PHASE_SECONDS.moot });
});

test('leaving and returning within one input packet still breaks an uninterrupted gathering', () => {
  const r = village();
  for (const outside of r.players.slice(3)) outside.z = 10;
  const walker = r.players[0]!;
  Object.assign(walker, { x: 0, z: 6.99 });
  advance(r, GATHER_AFTER_SECONDS + 4);
  act(r, walker, { t: 'move', inputs: [
    { seq: 1, forward: -1, right: 0, run: false, yaw: 0 },
    { seq: 2, forward: 1, right: 0, run: false, yaw: 0 },
  ] });
  expect(r.closing).toEqual({ why: 'gathered', seconds: GATHER_BELL_SECONDS });
});

test('a changed ballot restarts settling; a duplicate does not, and wisps do not delay it', () => {
  const r = village();
  r.players[0]!.status = 'banished';
  advance(r, GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS);
  for (const p of r.players.slice(1)) act(r, p, { t: 'vote', ballot: 'empty-chair' });
  advance(r, MOOT_SETTLE_SECONDS - 2);
  expect(r.closing).toEqual({ why: 'settled', seconds: 2 });
  const changed = { t: 'vote', ballot: r.players[2]!.id } as const;
  act(r, r.players[1]!, changed);
  advance(r, 3);
  expect(r.closing?.seconds).toBe(MOOT_SETTLE_SECONDS - 3);
  act(r, r.players[1]!, changed);
  advance(r, MOOT_SETTLE_SECONDS - 3);
  expect(r.phase).toBe('night');
  expect(r.remaining).toBe(PHASE_SECONDS.night);
});

test('late gatherings and a changed ballot cannot extend either phase', () => {
  const r = village();
  for (const p of r.players) p.z = 9;
  advance(r, r.remaining - 3);
  for (const p of r.players) p.z = 3;
  advance(r, 3);
  expect(r.phase).toBe('moot');
  advance(r, r.remaining - MOOT_SETTLE_SECONDS - 1);
  for (const p of r.players) act(r, p, { t: 'vote', ballot: 'empty-chair' });
  advance(r, 5);
  act(r, r.players[1]!, { t: 'vote', ballot: r.players[2]!.id });
  expect(r.closing).toBeNull();
  advance(r, r.remaining);
  expect(r.phase).toBe('night');
  expect(r.remaining).toBe(PHASE_SECONDS.night);
});

test('light is personal and oil cannot go below zero or refill before day', () => {
  const { r, victim, attacker } = night();
  act(r, attacker, { t: 'lantern', on: true });
  expect(canSnuff(r, attacker, victim)).toBe(true);
  act(r, victim, { t: 'lantern', on: true });
  advance(r, 10);
  expect(canSnuff(r, attacker, victim)).toBe(false);
  act(r, victim, { t: 'lantern', on: false });
  advance(r, 5);
  expect(victim.oil).toBe(LANTERN_OIL_SECONDS - 10);
  act(r, victim, { t: 'lantern', on: true });
  advance(r, LANTERN_OIL_SECONDS - 10);
  act(r, victim, { t: 'lantern', on: true });
  expect(victim).toMatchObject({ oil: 0, lantern: false });
  expect(canSnuff(r, attacker, victim)).toBe(true);
  advance(r, r.remaining);
  expect(victim).toMatchObject({ oil: LANTERN_OIL_SECONDS, lantern: false });
});

test('all Hollow share one snuff, respecting sides, life, reach and phase', () => {
  const { r, victim, attacker, hollow, fen } = night(7);
  const partner = hollow[1]!;
  const spare = fen[1]!;
  Object.assign(partner, { x: 0, z: 2 });
  Object.assign(spare, { x: 0, z: 2 });
  expect(canSnuff(r, attacker, partner)).toBe(false);
  expect(canSnuff(r, victim, spare)).toBe(false);
  victim.x = SNUFF_REACH + 0.001;
  act(r, attacker, { t: 'snuff', target: victim.id });
  expect(victim.status).toBe('living');
  victim.x = SNUFF_REACH;
  act(r, attacker, { t: 'snuff', target: victim.id });
  act(r, partner, { t: 'snuff', target: spare.id });
  expect(victim.status).toBe('snuffed');
  expect(spare.status).toBe('living');
  expect(r.events.at(-1)).toEqual({ to: victim.id, event: { kind: 'snuffed-you' } });
  advance(r, r.remaining + GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS + PHASE_SECONDS.moot);
  Object.assign(partner, { x: 0, z: 2 });
  Object.assign(spare, { x: 0, z: 2 });
  Object.assign(victim, { x: 0, z: 0 });
  expect(canSnuff(r, partner, victim)).toBe(false);
  expect(canSnuff(r, partner, spare)).toBe(true);
});

test.each(['fen', 'hollow'] as const)('%s can find, hide, and later show real evidence only once', side => {
  const { r, attacker, victim, fen } = night();
  const finder = side === 'fen' ? fen[1]! : attacker;
  attacker.residue = ['peat-ash', 'eel-scale'];
  act(r, attacker, { t: 'snuff', target: victim.id });
  advance(r, 0.9);
  expect(r.traces).toHaveLength(0);
  step(r, attacker, { forward: 0, right: 1 });
  advance(r, 0.1);
  const trace = r.traces[0]!;
  if (trace.taken) throw new Error('Trace was never collected');
  expect(attacker.residue).toContain(trace.residue);
  expect(trace.heading).toBeCloseTo(-Math.PI / 2);
  step(r, attacker, { yaw: 1 });
  advance(r, r.remaining);
  expect(trace.heading).toBeCloseTo(-Math.PI / 2);
  expect(r.events).toContainEqual({ event: { kind: 'dawn', waxAdded: 0, lost: [{ id: victim.id, near: 'moothouse' }] } });
  const take = { t: 'take-trace', id: trace.id } as const;
  act(r, victim, take);
  finder.x = INTERACT_REACH + 0.1;
  act(r, finder, take);
  expect(r.traces).toHaveLength(1);
  advance(r, GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS + PHASE_SECONDS.moot + PHASE_SECONDS.night);
  Object.assign(finder, { x: trace.x, z: trace.z });
  act(r, finder, take);
  act(r, finder, take);
  expect(r.traces).toEqual([{ taken: true, id: trace.id, x: trace.x, z: trace.z }]);
  expect(finder.evidence).toEqual([{ id: trace.id, heading: trace.heading, residue: trace.residue, foundAt: 'moothouse', day: 3 }]);
  const show = { t: 'show-evidence', id: trace.id } as const;
  act(r, finder, show);
  advance(r, r.remaining);
  act(r, fen[2]!, show);
  expect(r.shown).toEqual([]);
  act(r, finder, show);
  act(r, finder, show);
  expect(r.shown).toMatchObject([{ by: finder.id, evidence: { id: trace.id } }]);
  expect(finder.evidence).toEqual([]);
  advance(r, r.remaining + PHASE_SECONDS.night);
  expect(r.traces).toEqual([]);
});

test('late-night traces use silt if empty, the nearest floor at dawn, not a flying wisp', () => {
  const { r, victim, attacker } = night();
  advance(r, r.remaining - 0.2);
  for (const p of [victim, attacker]) Object.assign(p, { x: 0, z: 25 });
  act(r, attacker, { t: 'snuff', target: victim.id });
  victim.z = -5;
  advance(r, r.remaining);
  expect(r.traces[0]).toMatchObject({ x: 0, z: 25, residue: 'river-silt' });
  expect(r.events.at(-2)?.event).toMatchObject({ kind: 'dawn', lost: [{ id: victim.id, near: 'ferry' }] });
});

test('wisps fly through walls and get one nearby flicker per night without breaking protection', () => {
  const { r, victim, attacker } = night();
  act(r, attacker, { t: 'snuff', target: victim.id });
  Object.assign(victim, { x: 6.5, z: 3 });
  step(r, victim, { yaw: -Math.PI / 2 });
  expect(victim.x).toBeGreaterThan(6.5);
  const lamp = LAMPS.find(l => r.litLamps.includes(l.id))!;
  const flicker = { t: 'flicker', lamp: lamp.id } as const;
  act(r, victim, flicker);
  expect(victim.flickerUsed).toBe(false);
  Object.assign(victim, { x: lamp.x, z: lamp.z });
  act(r, victim, flicker);
  act(r, victim, flicker);
  expect(r.events.filter(e => e.event.kind === 'flicker')).toHaveLength(1);
  expect(protectedByLamp(r.litLamps, lamp)).toBe(true);
  advance(r, r.remaining + GATHER_AFTER_SECONDS + GATHER_BELL_SECONDS + PHASE_SECONDS.moot);
  expect(victim.flickerUsed).toBe(false);
});

test.each([['tie', 2], ['empty chair', 3], ['missing votes', 0]] as const)('no banishment for %s without a strict majority', (kind, others) => {
  const r = village();
  advance(r, r.remaining);
  for (const voter of r.players.slice(0, 2)) act(r, voter, { t: 'vote', ballot: r.players[4]!.id });
  for (const voter of r.players.slice(2, 2 + others)) {
    act(r, voter, { t: 'vote', ballot: kind === 'tie' ? r.players[0]!.id : 'empty-chair' });
  }
  advance(r, r.remaining);
  expect(r.events).toContainEqual({ event: { kind: 'verdict', banished: null } });
  expect(r.players.every(p => p.status === 'living')).toBe(true);
});

test('living voters can change ballots, not vote for themselves, and banishment wins before parity', () => {
  const r = village();
  const attacker = r.players.find(p => p.side === 'hollow')!;
  const fen = r.players.filter(p => p.side === 'fen');
  for (const p of fen.slice(2)) p.status = 'snuffed';
  advance(r, r.remaining);
  for (const p of r.players) act(r, p, { t: 'vote', ballot: attacker.id });
  expect(Object.keys(r.ballots)).toEqual(fen.slice(0, 2).map(p => p.id));
  act(r, fen[0]!, { t: 'vote', ballot: 'empty-chair' });
  expect(r.ballots[fen[0]!.id]).toBe('empty-chair');
  act(r, fen[0]!, { t: 'vote', ballot: attacker.id });
  advance(r, r.remaining);
  expect(r.events.at(-2)?.event).toEqual({ kind: 'verdict', banished: attacker.id, side: 'hollow' });
  expect(r.outcome).toEqual({ winner: 'fen', reason: 'hollow-banished' });
  expect(attacker.status).toBe('banished');
});

test('a last-Hollow verdict takes precedence even with no Fenfolk remaining', () => {
  const r = village();
  advance(r, r.remaining);
  const attacker = r.players.find(p => p.side === 'hollow')!;
  for (const p of r.players) if (p !== attacker) p.status = 'snuffed';
  // A synthetic tied end state exercises the win ordering independent of legal ballot generation.
  attacker.status = 'banished';
  advance(r, r.remaining);
  expect(r.outcome).toEqual({ winner: 'fen', reason: 'hollow-banished' });
});

test('a Fenfolk verdict can cause immediate parity', () => {
  const r = village(7);
  const fen = r.players.filter(p => p.side === 'fen');
  for (const p of fen.slice(3)) p.status = 'snuffed';
  advance(r, r.remaining);
  for (const p of r.players) act(r, p, { t: 'vote', ballot: fen[0]!.id });
  advance(r, r.remaining);
  expect(r.outcome).toEqual({ winner: 'hollow', reason: 'hollow-parity' });
});

test.each([true, false])('night parity waits until dawn, when completed wax wins first: %s', complete => {
  const { r, victim, attacker, fen } = night();
  for (const p of fen.slice(2)) p.status = 'snuffed';
  r.pendingWax = complete ? r.goal : 1;
  act(r, attacker, { t: 'snuff', target: victim.id });
  expect(r.outcome).toBeNull();
  advance(r, r.remaining);
  expect(r.outcome).toEqual(complete ? { winner: 'fen', reason: 'candle-complete' } : { winner: 'hollow', reason: 'hollow-parity' });
});
