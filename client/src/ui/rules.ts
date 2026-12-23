import { EMBER_COST } from '../../../shared/constants.ts';
import { PLACES, placeAt } from '../../../shared/layout.ts';
import type { Ballot, Evidence, PlaceId, PlayerView, SelfView, Side, View } from '../../../shared/protocol.ts';
import { protectedByLamp } from '../../../shared/rules.ts';
import type { Point } from '../../../shared/rules.ts';
import type { Action, Focus, Settings } from '../contracts.ts';

export const sideName: Record<Side, string> = { hollow: 'Hollow', fen: 'Fenfolk' };
export const actions: Record<Action, string> = {
  forward: 'Forward', back: 'Back', left: 'Left', right: 'Right', run: 'Run',
  interact: 'Interact', lantern: 'Lantern', role: 'Hold for side', chat: 'Chat', menu: 'Menu',
};
export const actionList = Object.keys(actions) as Action[];
export const places = new Map(PLACES.map(p => [p.id, p]));
const directions = ['north', 'north-west', 'west', 'south-west', 'south', 'south-east', 'east', 'north-east'];

export function bearing(heading: number) {
  return directions[Math.round(heading * 4 / Math.PI) & 7]!;
}

export function destination(place: PlaceId, x: number, z: number) {
  const at = places.get(place)!.station!;
  const dx = at.x - x, dz = at.z - z;
  const distance = Math.round(Math.hypot(dx, dz));
  return distance < 2 ? 'Within reach' : `${distance} m ${bearing(Math.atan2(-dx, -dz))}`;
}

export type SearchState = 'looking' | 'searched' | 'kept';

export function dawnHint(place: PlaceId | null, state: SearchState, point: Point) {
  if (!place) return '';
  const { name, floor } = places.get(place)!;
  if (state === 'searched') return `Searched · ${name}`;
  if (state === 'kept') return 'Trace kept';
  const edgeX = Math.max(floor.x0 - point.x, 0, point.x - floor.x1);
  const edgeZ = Math.max(floor.z0 - point.z, 0, point.z - floor.z1);
  if (edgeX * edgeX + edgeZ * edgeZ <= 8 ** 2) return 'Search here';
  // Always aim at the centre of the named building, never the trace or its nearest edge.
  const dx = (floor.x0 + floor.x1) / 2 - point.x;
  const dz = (floor.z0 + floor.z1) / 2 - point.z;
  const distance = Math.round(Math.hypot(dx, dz));
  return `Search near the ${name} · ${distance} m ${bearing(Math.atan2(-dx, -dz))}`;
}

export function safety(lit: readonly string[], self: Pick<SelfView, 'x' | 'z' | 'oil'>, lantern: boolean) {
  if (protectedByLamp(lit, self)) return { shape: 'ring', label: 'Safe in lamplight' } as const;
  if (lantern && self.oil > 0) return { shape: 'lantern', label: `Safe by your lantern · ${Math.ceil(self.oil)} s` } as const;
  return { shape: 'exposed', label: 'Exposed' } as const;
}

export function huntText(hunt: SelfView['hunt'], spent: boolean) {
  if (spent) return 'The Hush is fed tonight. Be seen somewhere else.';
  switch (hunt?.state) {
    case 'distant': return `Footsteps, ${bearing(hunt.heading)}.`;
    case 'far': return 'Someone is near. Get closer.';
    case 'lamp': return 'They stand in lamplight.';
    case 'lantern': return 'Their lantern protects them. Wait for it to fail.';
    case 'ready': return 'Snuff';
    default: return 'Listen for someone alone in the dark.';
  }
}

export function bellText(closing: View['closing'], gathering: View['gathering'], self: Pick<SelfView, 'x' | 'z' | 'errand'>) {
  if (closing) {
    const seconds = Math.ceil(closing.seconds);
    return closing.why === 'settled' ? `Votes settled · ${seconds} s` : `The bell rings in ${seconds} s`;
  }
  if (!gathering || !self.errand || self.errand.done) return '';
  return placeAt(self.x, self.z) === 'moothouse'
    ? 'Leave to work and the bell will wait'
    : 'The bell waits for your errand';
}

export function wispGoal(side: Side) {
  return side === 'fen' ? 'Fenfolk wisps keep lamps alive.' : 'Hollow wisps put lamps out.';
}

export function lampActions(phase: View['phase'], lit: boolean, self: Pick<SelfView, 'flickerUsed' | 'embers' | 'breathsLeft'>) {
  const flicker = phase !== 'night' ? 'Night only' : self.flickerUsed ? 'Used tonight' : !lit ? 'Lamp is dark' : '';
  const need = EMBER_COST - self.embers;
  const breath = phase !== 'night' ? 'Night only' : self.breathsLeft === 0 ? 'No breaths left' :
    need > 0 ? `Need ${need} more ember${need === 1 ? '' : 's'}` : '';
  return { flicker, action: lit ? 'Draw' : 'Kindle', breath };
}

export function pickupText(id: string, evidence: readonly Evidence[]) {
  return evidence.some(e => e.id === id) ? 'Trace kept' : 'Someone has already searched here';
}

export function evidenceText(e: Evidence) {
  const site = e.foundAt === 'boardwalk' ? 'Boardwalk' : places.get(e.foundAt)!.name;
  const residue = e.residue.charAt(0).toUpperCase() + e.residue.slice(1).replace('-', ' ');
  return `${residue} · ${site} · Day ${e.day}. Footprints led ${bearing(e.heading)}.`;
}

export function ballotRows(players: readonly PlayerView[], ballots: View['ballots'], me: string) {
  const living = players.filter(p => p.status === 'living');
  const options: { target: Ballot; name: string }[] = living.map(p => ({ target: p.id, name: p.name }));
  options.push({ target: 'empty-chair', name: 'Empty chair' });
  return options.map(({ target, name }) => ({
    target, name, mine: ballots[me] === target,
    voters: living.filter(p => ballots[p.id] === target).map(p => p.name),
  }));
}

export function keyName(code: string) {
  if (code === 'Escape') return 'Esc';
  return code.replace(/^(Key|Digit|Arrow)/, '').replace(/(Shift|Alt|Control)(Left|Right)/, '$2 $1');
}

export function rebind(keys: Settings['keys'], action: Action, code: string) {
  const conflict = actionList.find(a => a !== action && keys[a] === code);
  if (conflict) return `${keyName(code)} is already bound to ${actions[conflict]}. Change that action first.`;
  if (code === 'Escape' && action !== 'menu') return 'Esc always opens the menu.';
  return { ...keys, [action]: code };
}

export type Lesson = 'walk' | 'errand' | 'trace' | 'moot' | 'show' | 'vote' | 'night' | 'shelter' | 'wisp';

// Specific opportunities take precedence over general advice, even on the first frame.
export function lessonFor(seen: ReadonlySet<Lesson>, phase: View['phase'], wisp: boolean,
  focus: Focus, voting: boolean, evidence: boolean): Lesson | null {
  if (wisp) return seen.has('wisp') ? null : 'wisp';
  if (phase === 'moot') {
    if (!voting) return seen.has('moot') ? null : 'moot';
    if (evidence && !seen.has('show')) return 'show';
    return seen.has('vote') ? null : 'vote';
  }
  if (focus?.kind === 'trace' && !seen.has('trace')) return 'trace';
  if (phase === 'night') {
    if (!seen.has('night')) return 'night';
    return seen.has('shelter') ? null : 'shelter';
  }
  if (focus?.kind === 'errand' && !seen.has('errand')) return 'errand';
  if (phase === 'day' && !seen.has('walk')) return 'walk';
  return null;
}

export function lessonText(lesson: Lesson, keys: Settings['keys']) {
  switch (lesson) {
    case 'walk': return `Move with ${[keys.forward, keys.left, keys.back, keys.right].map(keyName).join(' ')}. Follow the compass to your errand.`;
    case 'errand': return `Hold ${keyName(keys.interact)} here to work. Fenfolk errands add wax at dawn.`;
    case 'trace': return 'Take the trace. It carries a visitor’s residue, not a name.';
    case 'moot': return `Look around, then press ${keyName(keys.interact)} to weigh the evidence.`;
    case 'show': return 'Only you can see your traces. Show one to let everyone read it.';
    case 'vote': return 'Set your candle by a name. You can move it until the bell.';
    case 'night': return `Only ringed lamps and your lantern (${keyName(keys.lantern)}) protect you. Candles and other lanterns don’t.`;
    case 'shelter': return 'A lamp burns down while anyone shelters under it. Keep moving.';
    case 'wisp': return `Fly in every phase. Gather ${EMBER_COST} embers for one breath.`;
  }
}
