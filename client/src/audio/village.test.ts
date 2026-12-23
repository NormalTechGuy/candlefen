import { expect, test, vi } from 'vitest';
import type { Phase, Status, View } from '../../../shared/protocol.ts';
import { Synth } from './synth.ts';
import { Village } from './village.ts';

// Record what reaches the instruments, without starting a browser audio device.
vi.mock('./synth.ts');
vi.mock('./score.ts');

function village() {
  const connect = (to: AudioNode) => to;
  const out = { context: {
    currentTime: 0,
    createPanner: () => ({ positionX: {}, positionY: {}, positionZ: {}, connect }),
    createBiquadFilter: () => ({ frequency: {}, connect }),
  } } as unknown as AudioNode;
  const scene = new Village(out, out);
  const synth = vi.mocked(vi.mocked(Synth).mock.instances.at(-1)!);
  const stop = vi.fn();
  synth.bed.mockReturnValue(stop);
  return { scene, synth, stop, heard: () => synth.cue.mock.calls.map(([cue]) => cue) };
}

function snapshot(phase: Phase, status: Status, tick: number): View {
  const pos = { x: tick / 3, z: 0, moving: tick === 2, yaw: 0 };
  const player = { id: 'a', name: 'Bog', seat: 1, bot: false, connected: true, status, pos, lantern: false, working: false };
  return {
    t: 'view', tick, phase, remaining: 50 - tick / 15, round: 1, day: 2, seats: 5, host: 'a', wax: 3, waxGoal: 12,
    gathering: null, embers: [], traces: [], litLamps: [], shown: [], ballots: {}, outcome: null, closing: null, notches: null,
    players: [player, { ...player, id: 'b', name: 'Drift', seat: 2, status: 'snuffed', pos: { ...pos, x: pos.x + 2 } }],
    self: { id: 'a', side: 'fen', status, x: pos.x, z: pos.z, ackSeq: 0, oil: 1, residue: [], errand: null,
      evidence: [], canSnuff: null, hunt: null, snuffUsed: false, flickerUsed: false, embers: 0, breathsLeft: 2 },
  };
}

test.each(['day', 'moot', 'night'] as const)('a wisp can hear flight, ember collection and nearby wisps during %s', phase => {
  const { scene, synth, stop, heard } = village();
  scene.accept(snapshot(phase, 'banished', 1));
  const moving = snapshot(phase, 'banished', 2);
  moving.self.embers = 2;
  scene.accept(moving);
  expect(synth.bed.mock.calls.map(([bed]) => bed)).toEqual(['flight']);
  expect(synth.chime.mock.calls.map(([, , count]) => count)).toEqual([1, 2]);
  expect(heard()).toEqual(['drift']);
  const still = snapshot(phase, 'banished', 3);
  still.self.embers = 2;
  scene.accept(still);
  expect(stop).toHaveBeenCalledOnce();
  expect(synth.chime).toHaveBeenCalledTimes(2);
});

test.each(['day', 'moot', 'night'] as const)('living listeners hear no wisps during %s even with a visible position', phase => {
  const { scene, synth, heard } = village();
  scene.accept(snapshot(phase, 'living', 1));
  scene.accept(snapshot(phase, 'living', 2));
  expect(heard()).toEqual([]);
  expect(synth.bed).not.toHaveBeenCalled();
  expect(synth.chime).not.toHaveBeenCalled();
});

test('only the acting wisp hears a breath; only nearby lamp changes are public', () => {
  for (const status of ['snuffed', 'living'] as const) {
    const { scene, heard } = village();
    const dark = snapshot('night', status, 1);
    dark.players.length = 1;
    const lit = { ...dark, litLamps: ['moot-south', 'ferry-post'], self: { ...dark.self, breathsLeft: 1 } };
    const drawn = { ...dark, self: { ...dark.self, breathsLeft: 0 } };
    scene.accept(dark); scene.accept(lit); scene.accept(lit); scene.accept(drawn);
    expect(heard()).toEqual(status === 'living' ? ['lamp-in', 'lamp-out'] : ['lamp-in', 'breath', 'lamp-out', 'breath']);
  }
});

test('only the private event, not a partner spending the nightly snuff, makes the close breath', () => {
  const { scene, heard } = village();
  const v = snapshot('night', 'living', 1);
  v.self.side = 'hollow';
  scene.accept(v);
  scene.accept({ ...v, self: { ...v.self, snuffUsed: true } });
  expect(heard()).toEqual([]);
  scene.event({ kind: 'you-snuffed' });
  expect(heard()).toEqual(['culprit']);
});

test('the gathering bell strikes only on countdown start, not updates, cancellation or a settled vote', () => {
  const { scene, heard } = village();
  const v = snapshot('day', 'living', 1);
  scene.accept(v);
  for (const seconds of [15, 14, 13]) scene.accept({ ...v, closing: { why: 'gathered', seconds } });
  scene.accept(v);
  const moot = snapshot('moot', 'living', 1);
  scene.accept(moot);
  scene.accept({ ...moot, closing: { why: 'settled', seconds: 10 } });
  expect(heard()).toEqual(['gather']);
});
