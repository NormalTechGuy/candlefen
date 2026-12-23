import { INPUT_DT, RUN_SPEED, WALK_SPEED, WISP_SPEED } from '../shared/constants.ts';
import { canStand } from '../shared/layout.ts';
import type { MoveInput } from '../shared/protocol.ts';
import type { Point } from '../shared/rules.ts';

// Village door centres and the clear lanes between railings are all on the metre lattice.
// A reverse flood from each destination can be shared by every traveller heading there.
const span = 101;
const centre = 50;
const key = (x: number, z: number) => (z + centre) * span + x + centre;
const col = (i: number) => i % span - centre;
const row = (i: number) => Math.floor(i / span) - centre;
const ground = new Uint8Array(span * span);
const queue = new Uint16Array(ground.length);
const paths = new Map<number, Uint16Array>();
const directions = [1, -1, span, -span];
// A half-metre wall can sit entirely between two walkable cells.
for (let i = 0; i < ground.length; i++) {
  // Stay off the exact edge: a rounding error at a turn would strand the next step in water.
  if (!canStand(col(i) - 0.05, row(i)) || !canStand(col(i) + 0.05, row(i))
    || !canStand(col(i), row(i) - 0.05) || !canStand(col(i), row(i) + 0.05)) continue;
  for (let d = 0; d < directions.length; d++) {
    const j = i + directions[d]!;
    if (canStand(col(j), row(j)) && canStand((col(i) + col(j)) / 2, (row(i) + row(j)) / 2)) {
      ground[i] = ground[i]! | (1 << d);
    }
  }
}

function cell(x: number, z: number): number {
  const i = key(Math.round(x), Math.round(z));
  if (ground[i]) return i;
  let best = 0;
  let distance = Infinity;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const neighbour = i + a + span * b;
    const d = (x - col(neighbour)) ** 2 + (z - row(neighbour)) ** 2;
    if (ground[neighbour] && d < distance) {
      best = neighbour;
      distance = d;
    }
  }
  return best;
}

function route(goal: number): Uint16Array {
  const cached = paths.get(goal);
  if (cached) return cached;
  const next = new Uint16Array(ground.length);
  next[goal] = goal;
  queue[0] = goal;
  let end = 1;
  for (let read = 0; read < end; read++) {
    const i = queue[read]!;
    for (let d = 0; d < directions.length; d++) {
      const j = i + directions[d]!;
      if (ground[j] && (ground[i]! & (1 << d)) && !next[j]) {
        next[j] = i;
        queue[end++] = j;
      }
    }
  }
  if (paths.size >= 96) paths.clear();
  paths.set(goal, next);
  return next;
}

/** Plan one second of ordinary inputs. Only the rules apply movement and resolve collisions. */
export function steer(inputs: MoveInput[], start: Point, goal: Point, run: boolean, wisp: boolean, pace = 1): number {
  let { x, z } = start;
  const speed = (wisp ? WISP_SPEED : run ? RUN_SPEED : WALK_SPEED) * INPUT_DT * pace;
  let count = 0;
  const destination = cell(goal.x, goal.z);
  const path = wisp ? null : route(destination);
  let at = cell(x, z);
  let align = Math.abs(x - col(at)) > 0.01 && Math.abs(z - row(at)) > 0.01;
  while (count < 1 / INPUT_DT) {
    const direct = !path || at === destination;
    if (!direct && !align) {
      const step = path[at]! - at;
      do { at += step; } while (at !== destination && path[at]! - at === step);
    }
    align = false;
    const dx = (direct ? goal.x : col(at)) - x;
    const dz = (direct ? goal.z : row(at)) - z;
    const length = Math.hypot(dx, dz);
    if (length > 1e-6) {
      const yaw = Math.atan2(-dx, -dz);
      for (let left = length; left > 1e-6 && count < 1 / INPUT_DT; left -= speed) {
        const input = inputs[count] ??= { seq: 0, forward: 1, right: 0, run, yaw };
        input.yaw = yaw;
        input.run = run;
        input.forward = pace * Math.min(1, left / speed);
        count++;
      }
      x += dx;
      z += dz;
    }
    if (direct) break;
  }
  return count;
}
