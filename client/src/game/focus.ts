import { INTERACT_REACH } from '../../../shared/constants.ts';
import { LAMPS, PLACES, wallBetween } from '../../../shared/layout.ts';
import type { View } from '../../../shared/protocol.ts';
import type { Focus } from '../contracts.ts';

type Eye = { x: number; y: number; z: number };

/** Server reach is planar. Aim at a vertical span, not a single pixel of the prop. */
export function chooseFocus(view: View, eye: Eye, yaw: number, pitch: number): Focus {
  const { self, phase } = view;
  if (phase !== 'day' && phase !== 'night') return null;
  const living = self.status === 'living';
  if (!living && (phase !== 'night' || self.flickerUsed)) return null;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let best = Infinity;
  let focus: Focus = null;
  function aim(x: number, z: number, low: number, high: number, width: number): boolean {
    const dx = x - eye.x;
    const dz = z - eye.z;
    const d = Math.hypot(dx, dz);
    if (d > INTERACT_REACH || wallBetween(eye, { x, z })) return false;
    const flat = dx * fx + dz * fz;
    // At one's feet an object can extend to both sides of the eye ray.
    const horizontal = d < width ? 0 : Math.abs(Math.atan2(dx * fz - dz * fx, flat));
    const vertical = Math.max(0, Math.atan2(low - eye.y, d) - pitch, pitch - Math.atan2(high - eye.y, d));
    if (horizontal > 0.29 + Math.atan2(width, d) || vertical > 0.42) return false;
    const error = horizontal * horizontal + vertical * vertical + 0.015 * d;
    if (error >= best) return false;
    best = error;
    return true;
  }
  if (!living) {
    for (const lamp of LAMPS) {
      if (view.litLamps.includes(lamp.id) && aim(lamp.x, lamp.z, 0.5, 2.5, 0.3)) focus = { kind: 'lamp', id: lamp.id };
    }
    return focus;
  }
  // canSnuff already accounts for reach. Don't make the player aim in darkness.
  if (phase === 'night' && self.side === 'hollow' && self.canSnuff && !self.snuffUsed) {
    const target = view.players.find(p => p.id === self.canSnuff)?.pos;
    if (target && !wallBetween(eye, target)) return { kind: 'snuff', target: self.canSnuff };
  }
  for (const trace of view.traces) {
    if (!trace.taken && aim(trace.x, trace.z, 0, 0.25, 0.45)) focus = { kind: 'trace', id: trace.id };
  }
  if (focus) return focus;
  // A station you're looking at wins over a searched patch. Otherwise
  // keep work available anywhere in reach unless looking at a patch.
  const task = self.errand;
  if (phase === 'day' && task && !task.done) {
    const p = PLACES.find(place => place.id === task.place)?.station;
    if (p && Math.hypot(p.x - eye.x, p.z - eye.z) <= INTERACT_REACH && !wallBetween(eye, p)) {
      focus = { kind: 'errand' };
      if (aim(p.x, p.z, 0.25, 1.6, 0.65)) return focus;
    }
  }
  for (const trace of view.traces) {
    if (trace.taken && aim(trace.x, trace.z, 0, 0.25, 0.45)) focus = { kind: 'searched', id: trace.id };
  }
  return focus;
}
