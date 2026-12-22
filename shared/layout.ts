import { INPUT_DT, PLAYER_RADIUS, RUN_SPEED, WALK_SPEED, WISP_SPEED } from './constants.ts';
import type { MoveInput, PlaceId, Residue } from './protocol.ts';

/** Axis-aligned area on the ground plane. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** North is -Z and east is +X. `at` is the door centre's world coordinate along its wall. */
export interface Door {
  side: 'n' | 's' | 'e' | 'w';
  at: number;
}

export interface Place {
  id: PlaceId;
  name: string;
  floor: Rect;
  /** Open decks have no walls or doors. */
  doors: Door[] | null;
  residue: Residue | null;
  /** Where its errand is done. */
  station: { x: number; z: number } | null;
}

export const WALL_THICKNESS = 0.3;
export const DOOR_WIDTH = 1.8;

const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

export const PLACES: readonly Place[] = [
  { id: 'moothouse', name: 'Moothouse', floor: rect(-7, -7, 7, 7), doors: [{ side: 'n', at: 0 }, { side: 's', at: 0 }], residue: null, station: null },
  { id: 'chandlery', name: 'Chandlery', floor: rect(-34.5, -24.5, -25.5, -15.5), doors: [{ side: 'e', at: -20 }, { side: 's', at: -31 }], residue: 'beeswax', station: { x: -32.5, z: -22.5 } },
  { id: 'smokehouse', name: 'Eel Smokehouse', floor: rect(27.5, -20.5, 36.5, -11.5), doors: [{ side: 'w', at: -16 }, { side: 's', at: 31 }], residue: 'eel-scale', station: { x: 34.5, z: -18.5 } },
  { id: 'reed-loft', name: 'Reed Loft', floor: rect(-36.5, 13.5, -27.5, 22.5), doors: [{ side: 'e', at: 18 }, { side: 'n', at: -31 }], residue: 'reed-pollen', station: { x: -34.5, z: 20.5 } },
  { id: 'peat-kiln', name: 'Peat Kiln', floor: rect(25.5, 17.5, 34.5, 26.5), doors: [{ side: 'w', at: 22 }, { side: 'n', at: 31 }], residue: 'peat-ash', station: { x: 32.5, z: 24.5 } },
  { id: 'ferry', name: 'Ferry Landing', floor: rect(-6, 34, 6, 42), doors: null, residue: 'river-silt', station: { x: 4, z: 40 } },
];

export const BOARDWALKS: readonly Rect[] = [
  rect(-12, -12, 12, 12),
  rect(-25.5, -21.5, -7, -18.5),
  rect(-10, -21.5, -7, -12),
  rect(8, -17.5, 27.5, -14.5),
  rect(8, -17.5, 11, -12),
  rect(-27.5, 16.5, -8, 19.5),
  rect(-11, 12, -8, 19.5),
  rect(7, 20.5, 25.5, 23.5),
  rect(7, 12, 10, 23.5),
  rect(-1.5, 12, 1.5, 34),
  rect(-32.5, -15.5, -29.5, 13.5),
  rect(29.5, -11.5, 32.5, 17.5),
];

export const LAMPS: readonly { id: string; x: number; z: number }[] = [
  { id: 'moot-north', x: 2.4, z: -8.4 },
  { id: 'moot-south', x: -2.4, z: 8.4 },
  { id: 'chandlery-door', x: -24, z: -18.8 },
  { id: 'smokehouse-door', x: 26, z: -14.8 },
  { id: 'loft-door', x: -26, z: 19.2 },
  { id: 'kiln-door', x: 24, z: 20.8 },
  { id: 'west-walk', x: -29.8, z: -1 },
  { id: 'east-walk', x: 32.2, z: 3 },
  { id: 'ferry-post', x: 1.2, z: 33 },
];

/** Seats ring the Great Candle, which stands at the origin. */
export function seatPosition(seat: number, seats: number): { x: number; z: number; yaw: number } {
  const angle = (seat / seats) * Math.PI * 2;
  return { x: Math.sin(angle) * 4.2, z: Math.cos(angle) * 4.2, yaw: angle };
}

function wallsOf(place: Place): Rect[] {
  if (!place.doors) return [];
  const { x0, z0, x1, z1 } = place.floor;
  const half = WALL_THICKNESS / 2;
  const walls: Rect[] = [];
  for (const side of ['n', 's', 'e', 'w'] as const) {
    const alongX = side === 'n' || side === 's';
    const line = side === 'n' ? z0 : side === 's' ? z1 : side === 'e' ? x1 : x0;
    const end = alongX ? x1 : z1;
    const cuts = place.doors.filter((d) => d.side === side).map((d) => d.at).sort((a, b) => a - b);
    let from = alongX ? x0 : z0;
    for (const to of [...cuts.map((at) => at - DOOR_WIDTH / 2), end]) {
      walls.push(alongX ? rect(from, line - half, to, line + half) : rect(line - half, from, line + half, to));
      from = to + DOOR_WIDTH;
    }
  }
  return walls;
}

export const WALLS: readonly Rect[] = PLACES.flatMap(wallsOf);
const WALKABLE: readonly Rect[] = [...PLACES.map((p) => p.floor), ...BOARDWALKS];
const FEN_LIMIT = 60;

const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export function placeAt(x: number, z: number): PlaceId | null {
  return PLACES.find((p) => inside(p.floor, x, z))?.id ?? null;
}

export function canStand(x: number, z: number): boolean {
  if (!WALKABLE.some((r) => inside(r, x, z))) return false;
  return !WALLS.some((w) => {
    const dx = x - Math.max(w.x0, Math.min(x, w.x1));
    const dz = z - Math.max(w.z0, Math.min(z, w.z1));
    return dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS;
  });
}

/** Advances a position by one INPUT_DT. Client prediction and the server both call this. */
export function stepMove(pos: { x: number; z: number }, input: MoveInput, wisp: boolean): { x: number; z: number } {
  const length = Math.max(1, Math.hypot(input.forward, input.right));
  const speed = wisp ? WISP_SPEED : input.run ? RUN_SPEED : WALK_SPEED;
  const scale = (speed * INPUT_DT) / length;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const x = pos.x + (input.right * cos - input.forward * sin) * scale;
  const z = pos.z + (-input.right * sin - input.forward * cos) * scale;
  if (wisp) {
    const clamp = (v: number) => Math.max(-FEN_LIMIT, Math.min(FEN_LIMIT, v));
    return { x: clamp(x), z: clamp(z) };
  }
  // Resolving each axis alone lets people slide along walls and railings.
  const nextX = canStand(x, pos.z) ? x : pos.x;
  return { x: nextX, z: canStand(nextX, z) ? z : pos.z };
}
