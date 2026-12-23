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
export const DOOR_WIDTH = 2.2;
export const LAMP_POST_RADIUS = 0.14;
export const GREAT_CANDLE_RADIUS = 0.82;

const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

export const PLACES: readonly Place[] = [
  { id: 'moothouse', name: 'Moothouse', floor: rect(-7, -7, 7, 7), doors: [{ side: 'n', at: 0 }, { side: 's', at: 0 }], residue: null, station: null },
  { id: 'chandlery', name: 'Chandlery', floor: rect(-34.5, -24.5, -25.5, -15.5), doors: [{ side: 'e', at: -20 }, { side: 's', at: -31 }], residue: 'beeswax', station: { x: -32.5, z: -22.5 } },
  { id: 'smokehouse', name: 'Eel Smokehouse', floor: rect(27.5, -20.5, 36.5, -11.5), doors: [{ side: 'w', at: -16 }, { side: 's', at: 31 }], residue: 'eel-scale', station: { x: 34.5, z: -18.5 } },
  { id: 'reed-loft', name: 'Reed Loft', floor: rect(-36.5, 13.5, -27.5, 22.5), doors: [{ side: 'e', at: 18 }, { side: 'n', at: -31 }], residue: 'reed-pollen', station: { x: -34.5, z: 20.5 } },
  { id: 'peat-kiln', name: 'Peat Kiln', floor: rect(25.5, 17.5, 34.5, 26.5), doors: [{ side: 'w', at: 22 }, { side: 'n', at: 31 }], residue: 'peat-ash', station: { x: 32.5, z: 24.5 } },
  { id: 'ferry', name: 'Ferry Landing', floor: rect(-6, 34, 6, 42), doors: null, residue: 'river-silt', station: { x: 4, z: 40 } },
];

/** The interaction point is just in front of each workbench, on its open side. */
export const STATION_TABLES: readonly (Rect & { place: PlaceId })[] = PLACES.flatMap(({ id, station, floor }) => {
  if (!station) return [];
  const away = station.z > (floor.z0 + floor.z1) / 2 ? 1 : -1;
  const centre = station.z + away * 0.84;
  return [{ place: id, x0: station.x - 1.33, x1: station.x + 1.33, z0: centre - 0.447, z1: centre + 0.447 }];
});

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

/** Segment–rectangle intersection, on both box axes and the segment normal. */
export function wallBetween(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const z0 = Math.min(a.z, b.z);
  const z1 = Math.max(a.z, b.z);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const w of WALLS) {
    if (w.x0 > x1 || w.x1 < x0 || w.z0 > z1 || w.z1 < z0) continue;
    const cross = (w.x0 + w.x1 - 2 * a.x) * dz - (w.z0 + w.z1 - 2 * a.z) * dx;
    if (Math.abs(cross) <= (w.x1 - w.x0) * Math.abs(dz) + (w.z1 - w.z0) * Math.abs(dx)) return true;
  }
  return false;
}

const WALKABLE: readonly Rect[] = [...PLACES.map((p) => p.floor), ...BOARDWALKS];
const FEN_LIMIT = 60;

const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export function placeAt(x: number, z: number): PlaceId | null {
  return PLACES.find((p) => inside(p.floor, x, z))?.id ?? null;
}

// A round post is a zero-size rectangle with extra clearance. Index the static solids
// once so each replayed footstep only tests the walls and posts in its own four-metre cell.
interface Solid extends Rect { clearance: number; squared: number }
const solids: Solid[][] = Array.from({ length: 32 * 32 }, () => []);
const cell = (v: number) => Math.floor((v + FEN_LIMIT) / 4);
function register(box: Rect, radius: number): void {
  const clearance = PLAYER_RADIUS + radius;
  const solid = { ...box, clearance, squared: clearance * clearance };
  for (let i = cell(box.x0 - clearance); i <= cell(box.x1 + clearance); i++) {
    for (let j = cell(box.z0 - clearance); j <= cell(box.z1 + clearance); j++) solids[i + j * 32]!.push(solid);
  }
}
for (const wall of WALLS) register(wall, 0);
for (const table of STATION_TABLES) register(table, 0);
for (const { x, z } of LAMPS) register(rect(x, z, x, z), LAMP_POST_RADIUS);
register(rect(0, 0, 0, 0), GREAT_CANDLE_RADIUS);

export function canStand(x: number, z: number): boolean {
  let onDeck = false;
  for (const deck of WALKABLE) {
    if (inside(deck, x, z)) {
      onDeck = true;
      break;
    }
  }
  if (!onDeck) return false;
  for (const w of solids[cell(x) + cell(z) * 32]!) {
    const dx = Math.max(w.x0 - x, 0, x - w.x1);
    const dz = Math.max(w.z0 - z, 0, z - w.z1);
    if (dx * dx + dz * dz < w.squared) return false;
  }
  return true;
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
  // Resolve contacts along the normal so an off-centre approach slides around a jamb.
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const w of solids[cell(px) + cell(pz) * 32]!) {
      const cx = Math.max(w.x0, Math.min(px, w.x1));
      const cz = Math.max(w.z0, Math.min(pz, w.z1));
      const dx = px - cx;
      const dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 === 0 || d2 >= w.squared) continue;
      const push = (w.clearance + 1e-6) / Math.sqrt(d2);
      px = cx + dx * push;
      pz = cz + dz * push;
      moved = true;
    }
    if (!moved) break;
  }
  if (canStand(px, pz)) return { x: px, z: pz };
  // Deck edges still need per-axis sliding.
  const nextX = canStand(x, pos.z) ? x : pos.x;
  return { x: nextX, z: canStand(nextX, z) ? z : pos.z };
}
