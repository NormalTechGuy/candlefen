import { expect, test } from 'vitest';
import type { PlayerView } from '../../../shared/protocol.ts';
import { ballotRows, evidenceText, lessonFor, rebind } from './rules.ts';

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
