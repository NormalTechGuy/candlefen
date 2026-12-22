import { expect, test } from 'vitest';
import { MAX_SEATS, MIN_SEATS } from './constants.ts';
import { LAMPS, PLACES, canStand, seatPosition, stepMove } from './layout.ts';

/** Flood fill on a grid finer than a doorway's clear width. */
function reachable(): (x: number, z: number) => boolean {
  const step = 0.25;
  const key = (i: number, j: number) => `${i},${j}`;
  const seen = new Set([key(0, 0)]);
  const queue: [number, number][] = [[0, 0]];
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [i, j] = next;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as [number, number][]) {
      if (seen.has(key(a, b)) || !canStand(a * step, b * step)) continue;
      seen.add(key(a, b));
      queue.push([a, b]);
    }
  }
  return (x, z) => seen.has(key(Math.round(x / step), Math.round(z / step)));
}

test('every errand station, lamp and moot seat can be walked to from the Great Candle', () => {
  const canReach = reachable();
  for (const place of PLACES) if (place.station) expect(canReach(place.station.x, place.station.z), place.id).toBe(true);
  for (const lamp of LAMPS) expect(canReach(lamp.x, lamp.z), lamp.id).toBe(true);
  for (let seats = MIN_SEATS; seats <= MAX_SEATS; seats++) {
    for (let seat = 0; seat < seats; seat++) {
      const { x, z } = seatPosition(seat, seats);
      expect(canReach(x, z), `seat ${seat} of ${seats}`).toBe(true);
    }
  }
});

test('walls stop the living but not wisps', () => {
  const east = { seq: 0, forward: 1, right: 0, yaw: -Math.PI / 2, run: true };
  let living = { x: 5, z: 3 };
  let wisp = { x: 5, z: 3 };
  for (let i = 0; i < 120; i++) {
    living = stepMove(living, east, false);
    wisp = stepMove(wisp, east, true);
  }
  expect(living.x).toBeLessThan(7);
  expect(living.x).toBeGreaterThan(6);
  expect(wisp.x).toBeGreaterThan(15);
});

test('a seated player faces the Great Candle', () => {
  const seat = seatPosition(2, 7);
  const forward = { seq: 0, forward: 1, right: 0, yaw: seat.yaw, run: false };
  const after = stepMove(seat, forward, false);
  expect(Math.hypot(after.x, after.z)).toBeLessThan(Math.hypot(seat.x, seat.z));
});
