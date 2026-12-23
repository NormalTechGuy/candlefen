import { expect, test } from 'vitest';
import type { PlayerView } from '../../../shared/protocol.ts';
import { LAMPS } from '../../../shared/layout.ts';
import { EMBER_COST } from '../../../shared/constants.ts';
import { mootAccess } from './moot.ts';
import { ChatHistory } from './chat.ts';
import { ballotRows, bellText, dawnHint, evidenceText, huntText, lampActions, lessonFor, pickupText, rebind, safety, wispGoal } from './rules.ts';

test('protection follows the actual lit radius, then the wearer’s own oil and switch', () => {
  const lamp = LAMPS[0]!;
  const self = { x: lamp.x, z: lamp.z, oil: 22.5 };
  expect(safety([lamp.id], self, false)).toEqual({ shape: 'ring', label: 'Safe in lamplight' });
  expect(safety([], self, false)).toEqual({ shape: 'exposed', label: 'Exposed' });
  self.x += 5;
  expect(safety([lamp.id], self, true)).toEqual({ shape: 'lantern', label: 'Safe by your lantern · 23 s' });
  self.oil = 0;
  expect(safety([lamp.id], self, true).label).toBe('Exposed');
});

test('hunt reports protection and reach without naming a target or suggesting a second snuff', () => {
  const target = 'a secret name';
  expect(huntText(null, false)).toBe('Listen for someone alone in the dark.');
  expect(huntText({ state: 'distant', heading: -Math.PI / 4 }, false)).toBe('Footsteps, north-east.');
  expect(huntText({ target, state: 'lamp' }, false)).toBe('They stand in lamplight.');
  expect(huntText({ target, state: 'lantern' }, false)).toBe('Their lantern protects them. Wait for it to fail.');
  expect(huntText({ target, state: 'far' }, false)).toBe('Someone is near. Get closer.');
  expect(huntText({ target, state: 'ready' }, false)).toBe('Snuff');
  expect(huntText(null, true)).toBe('The Hush is fed tonight. Be seen somewhere else.');
});

test('the dawn hint tracks the named place, including the stationless moothouse, until searched', () => {
  const origin = { x: 0, z: 0 };
  expect(dawnHint(null, 'looking', origin)).toBe('');
  expect(dawnHint('chandlery', 'looking', origin)).toBe('Search near the Chandlery · 36 m north-west');
  expect(dawnHint('chandlery', 'looking', { x: -30, z: -40 })).toBe('Search near the Chandlery · 20 m south');
  expect(dawnHint('moothouse', 'looking', { x: 16, z: 0 })).toBe('Search near the Moothouse · 16 m west');
  expect(dawnHint('moothouse', 'looking', { x: 15, z: 0 })).toBe('Search here');
  expect(dawnHint('moothouse', 'looking', origin)).toBe('Search here');
  expect(dawnHint('chandlery', 'searched', origin)).toBe('Searched · Chandlery');
  expect(dawnHint('chandlery', 'kept', origin)).toBe('Trace kept');
});

test('a new round preserves history behind a divider without replaying old accusations', () => {
  const log = new ChatHistory();
  log.startRound(7);
  const old = { channel: 'Moot', speaker: 'Wind', text: 'It was Ebb.' };
  log.append(old);
  log.startRound(8);
  expect(log.preview).toBeNull();
  const next = { channel: 'Nearby', speaker: 'Ebb', text: 'Who has seen Wind?' };
  log.append(next);
  expect(log.preview).toEqual(next);
  expect(log.entries).toEqual([{ divider: 'Round 7' }, old, { divider: 'Round 8' }, next]);
});

test('the early bell waits for an outside errand and the countdown replaces the wait', () => {
  const gathering = { inside: 3, living: 5 };
  const self = { x: 20, z: 4, errand: { place: 'chandlery' as const, done: false, progress: 0 } };
  expect(bellText(null, gathering, self)).toBe('The bell waits for your errand');
  expect(bellText(null, gathering, { ...self, x: 0 })).toContain('Leave to work');
  self.errand.done = true;
  expect(bellText(null, gathering, self)).toBe('');
  expect(bellText({ why: 'gathered', seconds: 11.6 }, gathering, self)).toBe('The bell rings in 12 s');
});

test('wisps know which lamp action is possible and what stops each one', () => {
  const self = { embers: EMBER_COST, breathsLeft: 1, flickerUsed: false };
  expect(lampActions('night', false, self)).toEqual({ action: 'Kindle', flicker: 'Lamp is dark', breath: '' });
  expect(lampActions('night', true, self)).toEqual({ action: 'Draw', flicker: '', breath: '' });
  expect(lampActions('night', true, { ...self, breathsLeft: 0, flickerUsed: true })).toMatchObject({ flicker: 'Used tonight', breath: 'No breaths left' });
  expect(lampActions('night', true, { ...self, embers: EMBER_COST - 1 }).breath).toBe('Need 1 more ember');
  expect(lampActions('day', true, self).breath).toBe('Night only');
  expect(wispGoal('fen')).toContain('keep lamps alive');
  expect(wispGoal('hollow')).toContain('put lamps out');
});

test('an owned trace cannot be confused with a different searched spot', () => {
  const evidence = [{ id: 'a', heading: 0, residue: 'beeswax', foundAt: 'boardwalk', day: 1 }] as const;
  expect(pickupText('a', evidence)).toBe('Trace kept');
  expect(pickupText('b', evidence)).toBe('Someone has already searched here');
});

test('wisps cannot show held evidence or choose any ballot, including the empty chair', () => {
  const evidence = [{ id: 't', heading: 0, residue: 'beeswax' as const, foundAt: 'boardwalk' as const, day: 2 }];
  for (const status of ['banished', 'snuffed'] as const) {
    const panel = mootAccess({ id: 'self', status, evidence });
    expect(panel.showable).toEqual([]);
    expect(panel.canVote('neighbour')).toBe(false);
    expect(panel.canVote('empty-chair')).toBe(false);
  }
  const living = mootAccess({ id: 'self', status: 'living', evidence });
  expect(living.showable).toEqual(evidence);
  expect(living.canVote('empty-chair')).toBe(true);
});

test('a moved candle appears only at its new chair, with its owner, even for a bot-held seat', () => {
  const players: PlayerView[] = ['Nym', 'Ebb', 'Fay', 'Ash'].map((name, seat) => ({
    id: String(seat), name, seat, connected: seat !== 2, bot: seat === 2, pos: null,
    status: seat === 3 ? 'banished' : 'living', working: false, lantern: false,
  }));
  const votes = { '0': '1', '1': 'empty-chair', '2': '1' };
  expect(ballotRows(players, votes, '0')[1]).toMatchObject({ mine: true, voters: ['Nym', 'Fay'] });
  votes['0'] = 'empty-chair';
  expect(ballotRows(players, votes, '0')).toEqual([
    { target: '0', name: 'Nym', mine: false, voters: [] },
    { target: '1', name: 'Ebb', mine: false, voters: ['Fay'] },
    { target: '2', name: 'Fay', mine: false, voters: [] },
    { target: 'empty-chair', name: 'Empty chair', mine: true, voters: ['Nym', 'Ebb'] },
  ]);
});

test('traces are legible and bearings follow positive yaw to the left', () => {
  expect(evidenceText({ id: 't', residue: 'peat-ash', heading: Math.PI * 2.25, foundAt: 'smokehouse', day: 2 }))
    .toBe('Peat ash · Eel Smokehouse · Day 2. Footprints led north-west.');
  expect(evidenceText({ id: 's', residue: 'beeswax', heading: -Math.PI / 2, foundAt: 'boardwalk', day: 4 }))
    .toBe('Beeswax · Boardwalk · Day 4. Footprints led east.');
});

test('guidance prioritises traces, moves from looking to evidence to ballots, and retires seen lessons', () => {
  expect(lessonFor(new Set(), 'day', false, { kind: 'trace', id: 't' }, false, false)).toBe('trace');
  expect(lessonFor(new Set(), 'moot', false, null, false, true)).toBe('moot');
  expect(lessonFor(new Set(['moot']), 'moot', false, null, true, true)).toBe('show');
  expect(lessonFor(new Set(['show']), 'moot', false, null, true, true)).toBe('vote');
  expect(lessonFor(new Set(['show', 'vote']), 'moot', false, null, true, true)).toBeNull();
  expect(lessonFor(new Set(), 'night', true, null, false, false)).toBe('wisp');
});

test('conflicts do not steal another action; Esc remains a way out after rebinding', () => {
  const keys = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft',
    chat: 'KeyT', role: 'KeyR', menu: 'KeyM', interact: 'KeyE', lantern: 'KeyF' };
  expect(rebind(keys, 'chat', 'KeyE')).toContain('Interact');
  expect(rebind(keys, 'role', 'Escape')).toContain('menu');
  expect(rebind(keys, 'menu', 'Escape')).toMatchObject({ menu: 'Escape' });
  expect(rebind(keys, 'interact', 'KeyQ')).toMatchObject({ interact: 'KeyQ', chat: 'KeyT' });
});
