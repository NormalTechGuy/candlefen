import { PLACES } from '../../../shared/layout.ts';
import type { Ballot, Evidence, PlaceId, PlayerView, Side, View } from '../../../shared/protocol.ts';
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

export type Lesson = 'walk' | 'errand' | 'trace' | 'moot' | 'show' | 'vote' | 'night' | 'wisp';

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
  if (phase === 'night') return seen.has('night') ? null : 'night';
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
    case 'night': return `Light protects you. Use ${keyName(keys.lantern)} between lamps; oil won’t last all night.`;
    case 'wisp': return `Fly through walls. Use ${keyName(keys.interact)} at a lamp to make it flicker once a night.`;
  }
}
