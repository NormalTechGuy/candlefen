import { expect, test } from 'vitest';
import type { PlayerView } from '../../../shared/protocol.ts';
import { LAMPS } from '../../../shared/layout.ts';
import { EMBER_COST } from '../../../shared/constants.ts';
import { mootAccess } from './moot.ts';
import { ChatHistory } from './chat.ts';
import { ballotRows, bellText, dawnHint, evidenceText, huntText, lampActions, lessonFor, lessonText, pickupText, rebind, safety, wispGoal, wispHint } from './rules.ts';
import type { Lesson } from './rules.ts';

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
  expect(huntText({ state: 'distant', heading: -Math.PI / 4, age: 5.99 }, false)).toBe('Footsteps, north-east');
  expect(huntText({ state: 'distant', heading: -Math.PI / 4, age: 6 }, false)).toBe('Footsteps, north-east · fading');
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
  const self = { embers: EMBER_COST, breathsLeft: 1, flickerUsed: false, side: 'fen' as const };
  expect(lampActions('night', false, self)).toEqual({ action: 'Relight lamp', flicker: 'Lamp is dark', breath: '', caution: '' });
  expect(lampActions('night', true, self)).toEqual({ action: 'Drain lamp · removes its shelter', flicker: '', breath: '', caution: 'This harms the living' });
  expect(lampActions('night', true, { ...self, side: 'hollow' }).caution).toBe('');
  expect(lampActions('night', true, { ...self, breathsLeft: 0, flickerUsed: true })).toMatchObject({ flicker: 'Used tonight', breath: 'No breaths left' });
  expect(lampActions('night', true, { ...self, embers: EMBER_COST - 1 }).breath).toBe('Need 1 more ember');
  expect(lampActions('day', true, self).breath).toBe('Night only');
  expect(wispGoal('fen')).toContain('keep lamps alive');
  expect(wispGoal('hollow')).toContain('put lamps out');
});

test('enough embers replace gathering directions but cannot buy a spent breath', () => {
  const full = { embers: EMBER_COST, breathsLeft: 0 };
  expect(wispHint('moot', { ...full, embers: EMBER_COST - 1 })).toBe('Gather embers while they talk');
  for (const phase of ['day', 'moot'] as const) expect(wispHint(phase, full)).toBe('Breath ready. Use it on a lamp tonight.');
  expect(wispHint('night', { ...full, breathsLeft: 1 })).toBe('Breath ready. Find a lamp.');
  expect(wispHint('night', full)).toBe('No breaths left tonight');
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

const keys = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft',
  chat: 'KeyT', role: 'KeyR', menu: 'KeyM', interact: 'KeyE', lantern: 'KeyF' };

function lessonView(): Parameters<typeof lessonFor>[1] {
  const pos = { x: 0, z: 0, yaw: 0, moving: false };
  return {
    phase: 'day', litLamps: [], embers: [], shown: [],
    players: [{ id: 'a', name: 'Elm', seat: 0, bot: false, connected: true, status: 'living', pos, lantern: false, working: false }],
    self: { id: 'a', x: 0, z: 0, side: 'fen', status: 'living', errand: { place: 'chandlery', done: false, progress: 0 },
      evidence: [], residue: [], embers: 0 },
  };
}

test('touch lessons name gestures and controls rather than the keyboard bindings', () => {
  expect(lessonText('walk', keys, true)).toContain('Look with your right');
  expect(lessonText('run', keys, true)).toContain('stick');
  expect(lessonText('errand', keys, true)).toContain('Hold Work');
  expect(lessonText('moot', keys, true)).toContain('Evidence & vote');
  expect(lessonText('night', keys, true)).toContain('Lantern');
  for (const tip of ['walk', 'run', 'errand', 'moot', 'night'] as const) {
    expect(lessonText(tip, keys, true)).not.toMatch(/\b(?:W|A|S|D|E|F|Shift)\b/);
  }
});

test('guidance follows movement, prioritises nearby traces and explains the first residue', () => {
  const view = lessonView();
  const seen = new Set<Lesson>();
  const next = () => lessonFor(seen, view, null, false, 72, 16 / 9);
  expect(next()).toBe('walk');
  view.players[0]!.pos!.moving = true;
  expect(next()).toBe('run');
  expect(lessonText('run', { ...keys, run: 'KeyG' })).toBe('Hold G to run. Follow the boardwalks.');
  view.self.residue.push('beeswax');
  expect(lessonFor(seen, view, { kind: 'trace', id: 't' }, false, 72, 16 / 9)).toBe('trace');
  expect(next()).toBe('residue');
  expect(lessonText('residue', keys)).toBe('Places leave residue on you. A killer’s residue is left in the trace.');
  seen.add('residue');
  view.self.x = -31;
  view.self.z = -20;
  seen.add('walk');
  expect(next()).toBeNull();
});

test('moot lessons go from looking to evidence to ballots; public evidence also prompts comparison', () => {
  const view = lessonView();
  view.phase = 'moot';
  const seen = new Set<Lesson>();
  const next = () => lessonFor(seen, view, null, true, 72, 16 / 9);
  expect(lessonFor(seen, view, null, false, 72, 16 / 9)).toBe('moot');
  expect(next()).toBe('vote');
  const evidence = { id: 't', heading: 0, residue: 'beeswax' as const, foundAt: 'boardwalk' as const, day: 1 };
  view.self.evidence.push(evidence);
  expect(next()).toBe('show');
  seen.add('show');
  view.self.evidence.pop();
  view.shown.push({ by: 'a', evidence });
  expect(next()).toBe('compare');
  expect(lessonText('compare', keys)).toBe('Who visited that place? Compare residue, footprints and notches.');
  seen.add('compare');
  expect(next()).toBe('vote');
  seen.add('vote');
  expect(next()).toBe('empty');
  expect(lessonText('empty', keys)).toBe('Choose the empty chair to banish nobody.');
  seen.add('empty');
  expect(next()).toBeNull();
});

test('only a living Hollow sharing a lit ring with a living neighbour gets the burn lesson', () => {
  const view = lessonView();
  view.phase = 'night';
  const lamp = LAMPS[0]!;
  view.self.x = lamp.x;
  view.self.z = lamp.z;
  view.litLamps.push(lamp.id);
  const neighbour = { ...view.players[0]!, id: 'b', pos: { ...lamp, yaw: 0, moving: false } };
  view.players.push(neighbour);
  const seen = new Set<Lesson>(['night', 'shelter']);
  const next = () => lessonFor(seen, view, null, false, 72, 16 / 9);
  expect(next()).toBeNull();
  view.self.side = 'hollow';
  expect(next()).toBe('burn');
  expect(lessonText('burn', keys)).toBe('Your presence burns this lamp down too.');
  neighbour.status = 'snuffed';
  expect(next()).toBeNull();
  neighbour.status = 'living';
  neighbour.pos.x += 6;
  expect(next()).toBeNull();
  neighbour.pos.x = lamp.x;
  view.litLamps.pop();
  expect(next()).toBeNull();
});

test('wisps learn to fly first, then gather an ember in sight, never in the read-only panel', () => {
  const view = lessonView();
  view.self.status = 'snuffed';
  view.phase = 'moot';
  const seen = new Set<Lesson>();
  const next = () => lessonFor(seen, view, null, false, 72, 16 / 9);
  expect(next()).toBe('wisp');
  seen.add('wisp');
  view.embers.push({ id: 'spark', x: 0, z: 10 });
  expect(next()).toBeNull();
  view.players[0]!.pos!.yaw = Math.PI;
  expect(next()).toBe('ember');
  expect(lessonText('ember', keys)).toBe('Fly through embers to gather them.');
  expect(lessonFor(seen, view, null, true, 72, 16 / 9)).toBeNull();
});

test('conflicts do not steal another action; Esc remains a way out after rebinding', () => {
  expect(rebind(keys, 'chat', 'KeyE')).toContain('Interact');
  expect(rebind(keys, 'role', 'Escape')).toContain('menu');
  expect(rebind(keys, 'menu', 'Escape')).toMatchObject({ menu: 'Escape' });
  expect(rebind(keys, 'interact', 'KeyQ')).toMatchObject({ interact: 'KeyQ', chat: 'KeyT' });
});
