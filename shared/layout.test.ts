import { expect, test } from 'vitest';
import { INPUT_DT, INTERACT_REACH, MAX_SEATS, MIN_SEATS, PLAYER_RADIUS, RUN_SPEED } from './constants.ts';
import { DOOR_WIDTH, LAMPS, PLACES, STATION_TABLES, canStand, seatPosition, stepMove, wallBetween } from './layout.ts';

/** Flood fill on a grid finer than a doorway's clear width. */
function reachable(): (x: number, z: number) => boolean {
  const step = 0.25;
  const key = (i: number, j: number) => `${i},${j}`;
  const seen = new Set([key(0, 16)]);
  const queue: [number, number][] = [[0, 16]];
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
  for (const place of PLACES) if (place.station) {
    const table = STATION_TABLES.find(t => t.place === place.id)!;
    expect(canStand((table.x0 + table.x1) / 2, (table.z0 + table.z1) / 2), place.id).toBe(false);
    expect(canStand(place.station.x, place.station.z), place.id).toBe(true);
    expect(canReach(place.station.x, place.station.z), place.id).toBe(true);
  }
  expect(canStand(0, 0)).toBe(false);
  for (const lamp of LAMPS) {
    expect(canStand(lamp.x, lamp.z), lamp.id).toBe(false);
    const reachableSide = [-1, 1].some(side => canReach(lamp.x + side * INTERACT_REACH / 2, lamp.z));
    expect(reachableSide, lamp.id).toBe(true);
  }
  for (let seats = MIN_SEATS; seats <= MAX_SEATS; seats++) {
    for (let seat = 0; seat < seats; seat++) {
      const { x, z } = seatPosition(seat, seats);
      expect(canReach(x, z), `seat ${seat} of ${seats}`).toBe(true);
    }
  }
});

test('a walker can pass the moothouse door off-centre without clipping the frame', () => {
  expect(canStand(0.7, 7)).toBe(true);
  expect(canStand(0.8, 7)).toBe(false);
});

function run(x: number, z: number, yaw: number, steps: number) {
  const input = { seq: 1, forward: 1, right: 0, run: true, yaw };
  const path = [{ x, z }];
  let longest = 0;
  for (let i = 0; i < steps; i++) {
    const before = path[i]!;
    const p = stepMove(before, input, false);
    longest = Math.max(longest, Math.hypot(before.x - p.x, before.z - p.z));
    path.push(p);
  }
  expect(longest).toBeLessThanOrEqual(RUN_SPEED * INPUT_DT + 0.001);
  return path;
}

test('a grazing run slides through each jamb from either side, but the wall stops a direct hit', () => {
  for (const place of PLACES) for (const door of place.doors ?? []) {
    const alongX = door.side === 'n' || door.side === 's';
    const line = { n: place.floor.z0, s: place.floor.z1, w: place.floor.x0, e: place.floor.x1 }[door.side];
    for (const direction of [-1, 1]) for (const edge of [-1, 1]) {
      for (const excess of [0.025, 0.09, 0.16, 0.25, 0.4]) {
        const along = door.at + edge * (DOOR_WIDTH / 2 - PLAYER_RADIUS + excess);
        const start = line - direction;
        const path = alongX ? run(along, start, direction > 0 ? Math.PI : 0, 26)
          : run(start, along, -direction * Math.PI / 2, 26);
        const end = path.at(-1)!;
        const crossed = ((alongX ? end.z : end.x) - line) * direction > 0;
        expect(crossed, `${place.id} ${door.side} ${direction}/${edge} +${excess}`).toBe(excess < 0.4);
      }
    }
  }
});

test('round obstacles deflect a glancing run and replay the identical path', () => {
  const lamp = LAMPS[0]!;
  for (const { x, z } of [lamp, { x: 0, z: 0 }]) {
    const path = run(x - 2, z - 0.25, -Math.PI / 2, 62);
    expect(path.at(-1)!.x).toBeGreaterThan(x);
    expect(path.at(-1)!.z).toBeLessThan(z - 0.4);
    expect(path.every(p => canStand(p.x, p.z))).toBe(true);
    expect(run(x - 2, z - 0.25, -Math.PI / 2, 62)).toEqual(path);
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

test('wall intersections exclude doorways, posts, candle and near misses on a diagonal', () => {
  expect(wallBetween({ x: -3, z: 0 }, { x: 3, z: 0 })).toBe(false);
  expect(wallBetween({ x: 1, z: -8.4 }, { x: 4, z: -8.4 })).toBe(false);
  expect(wallBetween({ x: 0, z: -5 }, { x: 0, z: -10 })).toBe(false);
  expect(wallBetween({ x: 1.5, z: -5 }, { x: -1.5, z: -10 })).toBe(false);
  expect(wallBetween({ x: 1.5, z: -5 }, { x: 1.5, z: -10 })).toBe(true);
  expect(wallBetween({ x: -20, z: -20 }, { x: -33, z: -22 })).toBe(false);
  expect(wallBetween({ x: -33, z: -23 }, { x: -24, z: -21.5 })).toBe(true);
});

test('a seated player faces the Great Candle', () => {
  const seat = seatPosition(2, 7);
  const forward = { seq: 0, forward: 1, right: 0, yaw: seat.yaw, run: false };
  const after = stepMove(seat, forward, false);
  expect(Math.hypot(after.x, after.z)).toBeLessThan(Math.hypot(seat.x, seat.z));
});
