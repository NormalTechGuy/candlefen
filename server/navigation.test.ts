import { expect, test } from 'vitest';
import { INTERACT_REACH } from '../shared/constants.ts';
import { LAMPS, PLACES, canStand, seatPosition, stepMove } from '../shared/layout.ts';
import type { MoveInput } from '../shared/protocol.ts';
import { distanceSq } from '../shared/rules.ts';
import { steer } from './navigation.ts';

test('ordinary bot steps reach every station and lamp from both moot seats and other destinations', () => {
  const inputs: MoveInput[] = [];
  const goals = [...LAMPS, ...PLACES.flatMap(site => site.station ? [site.station] : [])];
  const starts = goals.map(p => canStand(p.x, p.z) ? p
    : { x: p.x + (canStand(p.x - 1, p.z) ? -1 : 1), z: p.z });
  starts.push(...Array.from({ length: 10 }, (_, i) => seatPosition(i, 10)));
  for (const start of starts) for (const goal of goals) {
    let pos = start;
    expect(canStand(pos.x, pos.z)).toBe(true);
    for (let s = 0; s < 50 && distanceSq(pos, goal) > INTERACT_REACH ** 2; s++) {
      const count = steer(inputs, pos, goal, false, false);
      for (let i = 0; i < count; i++) pos = stepMove(pos, inputs[i]!, false);
    }
    expect(distanceSq(pos, goal), `${start.x},${start.z} to ${goal.x},${goal.z}`).toBeLessThanOrEqual(INTERACT_REACH ** 2);
  }
});
