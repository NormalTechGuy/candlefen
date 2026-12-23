import { canStand } from '../../../shared/layout.ts';

type XZ = { x: number; z: number };
type Body = { seat: number; pos: XZ };
const limit = 0.35;

/** The parent group gets this offset; the interpolation samples and view stay untouched. */
export function separate(offset: XZ, person: Body, others: Body[], right: XZ, dt: number, workStep?: XZ): void {
  const base = person.pos;
  let x = workStep?.x ?? 0;
  let z = workStep?.z ?? 0;
  for (const other of others) {
    if (other === person) continue;
    const dx = base.x - other.pos.x;
    const dz = base.z - other.pos.z;
    const squared = dx * dx + dz * dz;
    if (squared >= 4 * limit * limit) continue;
    const distance = Math.sqrt(squared);
    const push = limit - distance * 0.5;
    if (distance < 0.025) {
      // Exactly coincident centres have no normal. Give the pair opposite sides of the sightline.
      const sign = person.seat < other.seat ? -1 : 1;
      x += sign * push * right.x;
      z += sign * push * right.z;
    } else {
      x += push * dx / distance;
      z += push * dz / distance;
    }
  }
  if (!x && !z && !offset.x && !offset.z) return;
  const length = Math.hypot(x, z);
  const scale = length > limit ? limit / length : 1;
  const blend = 1 - Math.exp(-dt * 14);
  x = offset.x + (x * scale - offset.x) * blend;
  z = offset.z + (z * scale - offset.z) * blend;
  if (Math.abs(x) + Math.abs(z) < 0.001) x = z = 0;
  // Check the eased result, not just the goal: the underlying player may have moved.
  if (!canStand(base.x + x, base.z + z)) {
    if (canStand(base.x + x, base.z)) z = 0;
    else if (canStand(base.x, base.z + z)) x = 0;
    else x = z = 0;
  }
  offset.x = x;
  offset.z = z;
}
