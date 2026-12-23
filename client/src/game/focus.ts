import { INTERACT_REACH } from '../../../shared/constants.ts';
import { LAMPS, PLACES, wallBetween } from '../../../shared/layout.ts';
import type { View } from '../../../shared/protocol.ts';
import type { Focus } from '../contracts.ts';

type Eye = { x: number; y: number; z: number };
const closeTraceSq = 1.2 ** 2 + 1e-9;

/** Server reach is planar. Aim at a vertical span, not a single pixel of the prop. */
export function chooseFocus(view: View, eye: Eye, yaw: number, pitch: number, working = false): Focus {
  const { self, phase } = view;
  if (phase !== 'day' && phase !== 'night') return null;
  const living = self.status === 'living';
  if (!living && phase !== 'night') return null;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let best = Infinity;
  let focus: Focus = null;
  function aim(point: { x: number; z: number }, low: number, high: number, width: number): boolean {
    const dx = point.x - eye.x;
    const dz = point.z - eye.z;
    const d = Math.hypot(dx, dz);
    if (d > INTERACT_REACH) return false;
    const flat = dx * fx + dz * fz;
    // At one's feet an object can extend to both sides of the eye ray.
    const horizontal = d < width ? 0 : Math.abs(Math.atan2(dx * fz - dz * fx, flat));
    const vertical = Math.max(0, Math.atan2(low - eye.y, d) - pitch, pitch - Math.atan2(high - eye.y, d));
    if (horizontal > 0.29 + Math.atan2(width, d) || vertical > 0.42) return false;
    const error = horizontal * horizontal + vertical * vertical + 0.015 * d;
    if (error >= best || wallBetween(eye, point)) return false;
    best = error;
    return true;
  }
  if (!living) {
    for (const lamp of LAMPS) {
      if (aim(lamp, 0.5, 2.5, 0.3)) focus = { kind: 'lamp', id: lamp.id, lit: view.litLamps.includes(lamp.id) };
    }
    return focus;
  }
  // canSnuff already accounts for reach. Don't make the player aim in darkness.
  if (phase === 'night' && self.side === 'hollow' && self.canSnuff && !self.snuffUsed) {
    const target = view.players.find(p => p.id === self.canSnuff)?.pos;
    if (target && !wallBetween(eye, target)) return { kind: 'snuff', target: self.canSnuff };
  }
  const task = self.errand;
  const station = phase === 'day' && task && !task.done && PLACES.find(place => place.id === task.place)?.station;
  const canWork = station && Math.hypot(station.x - eye.x, station.z - eye.z) <= INTERACT_REACH && !wallBetween(eye, station);
  if (working && canWork) return { kind: 'errand' };

  // At the player's feet furniture can hide the exact spot. Proximity
  // wins over aim for untaken traces, but never across a wall.
  let nearest = Infinity;
  for (const trace of view.traces) {
    if (trace.taken) continue;
    const distanceSq = (trace.x - eye.x) ** 2 + (trace.z - eye.z) ** 2;
    if (distanceSq >= nearest) continue;
    if (distanceSq <= closeTraceSq) {
      if (wallBetween(eye, trace)) continue;
      nearest = distanceSq;
      focus = { kind: 'trace', id: trace.id };
    } else if (aim(trace, 0, 0.25, 0.45)) focus = { kind: 'trace', id: trace.id };
  }
  if (focus) return focus;
  if (canWork) return { kind: 'errand' };
  for (const trace of view.traces) {
    if (trace.taken && aim(trace, 0, 0.25, 0.45)) focus = { kind: 'searched', id: trace.id };
  }
  return focus;
}
