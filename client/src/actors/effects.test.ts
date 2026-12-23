import { expect, test } from 'vitest';
import { canStand } from '../../../shared/layout.ts';
import { SnuffMotion } from './snuff.ts';
import { separate } from './spacing.ts';

test('only the culprit receives the closing hand, with water following the extinguished flame', () => {
  const motion = new SnuffMotion();
  motion.receive({ t: 'event', event: { kind: 'snuffed-you' } });
  motion.update(0.22);
  expect(motion.reach).toBe(0);
  motion.receive({ t: 'event', event: { kind: 'you-snuffed' } });
  motion.update(0.21);
  expect(motion.flame).toBe(1);
  expect(motion.grasp).toBe(0);
  motion.update(0.24);
  expect(motion.grasp).toBe(1);
  expect(motion.flame).toBe(0);
  motion.update(0.18);
  expect(motion.water).toBe(1);
  motion.update(1);
  motion.update(0.2);
  expect(motion).toMatchObject({ reach: 0, grasp: 0, flame: 0, water: 0 });
});

function neighbours(x: number, z: number) {
  return [0, 1].map(seat => ({ seat, pos: { x, z } }));
}

test('coincident figures ease apart, respect walls and leave authoritative locations untouched', () => {
  const pair = neighbours(3, 4);
  const right = { x: 1, z: 0 };
  const shifts = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
  for (const p of pair) separate(shifts[p.seat]!, p, pair, right, 0.04);
  expect(shifts[0]!.x).toBeLessThan(0);
  expect(shifts[1]!.x).toBeGreaterThan(0);
  expect(shifts[1]!.x).toBeLessThan(0.35);
  expect(pair[1]!.pos.x).toBe(3);
  const againstWall = neighbours(6.48, 4);
  const neighbour = againstWall[1]!;
  const shift = shifts[1]!;
  separate(shift, neighbour, againstWall, right, 0.08);
  expect(canStand(neighbour.pos.x + shift.x, neighbour.pos.z + shift.z)).toBe(true);
});
