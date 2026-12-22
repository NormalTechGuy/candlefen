import { INTERACT_REACH, SNUFF_REACH } from '../../../shared/constants.ts';
import { LAMPS, PLACES, WALLS } from '../../../shared/layout.ts';
import type { View } from '../../../shared/protocol.ts';
import type { Focus } from '../contracts.ts';

type Eye = { x: number; y: number; z: number };

/** Line segment vs wall slabs in the walk plane. */
function blocked(eye: Eye, dx: number, dz: number): boolean {
  for (const wall of WALLS) {
    if (dx === 0 && (eye.x < wall.x0 || eye.x > wall.x1)) continue;
    if (dz === 0 && (eye.z < wall.z0 || eye.z > wall.z1)) continue;
    const x0 = dx ? (wall.x0 - eye.x) / dx : -Infinity;
    const x1 = dx ? (wall.x1 - eye.x) / dx : Infinity;
    const z0 = dz ? (wall.z0 - eye.z) / dz : -Infinity;
    const z1 = dz ? (wall.z1 - eye.z) / dz : Infinity;
    if (Math.max(0, Math.min(x0, x1), Math.min(z0, z1)) <= Math.min(1, Math.max(x0, x1), Math.max(z0, z1))) return true;
  }
  return false;
}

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
  function aim(x: number, z: number, low: number, high: number, width: number, reach = INTERACT_REACH): boolean {
    const dx = x - eye.x;
    const dz = z - eye.z;
    const d = Math.hypot(dx, dz);
    if (d > reach || blocked(eye, dx, dz)) return false;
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
  if (phase === 'night' && self.canSnuff && !self.snuffUsed) {
    const target = view.players.find(p => p.id === self.canSnuff)?.pos;
    if (target && aim(target.x, target.z, 0.3, 1.78, 0.3, SNUFF_REACH)) focus = { kind: 'snuff', target: self.canSnuff };
  }
  for (const trace of view.traces) {
    if (aim(trace.x, trace.z, 0, 0.25, 0.45)) focus = { kind: 'trace', id: trace.id };
  }
  // Work only has to be in reach; anything the player is looking at comes first.
  const task = self.errand;
  if (!focus && phase === 'day' && task && !task.done) {
    const p = PLACES.find(place => place.id === task.place)?.station;
    if (p) {
      const dx = p.x - eye.x;
      const dz = p.z - eye.z;
      if (Math.hypot(dx, dz) <= INTERACT_REACH && !blocked(eye, dx, dz)) focus = { kind: 'errand' };
    }
  }
  return focus;
}
