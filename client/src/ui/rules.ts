import { EMBER_COST, LAMP_RADIUS, SIGHT_RANGE } from '../../../shared/constants.ts';
import { LAMPS, PLACES, placeAt } from '../../../shared/layout.ts';
import type { Ballot, Evidence, PlaceId, PlayerView, SelfView, Side, View } from '../../../shared/protocol.ts';
import { distanceSq, protectedByLamp } from '../../../shared/rules.ts';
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

export function fading(hunt: SelfView['hunt']) {
  return hunt?.state === 'distant' && hunt.age >= 6;
}

export function huntText(hunt: SelfView['hunt'], spent: boolean) {
  if (spent) return 'The Hush is fed tonight. Be seen somewhere else.';
  switch (hunt?.state) {
    case 'distant': return `Footsteps, ${bearing(hunt.heading)}${fading(hunt) ? ' · fading' : ''}`;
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

export function wispHint(phase: View['phase'], self: Pick<SelfView, 'embers' | 'breathsLeft'>) {
  if (phase === 'night') {
    if (!self.breathsLeft) return 'No breaths left tonight';
    return self.embers >= EMBER_COST ? 'Breath ready. Find a lamp.' : 'Gather embers for a breath';
  }
  if (self.embers >= EMBER_COST) return 'Breath ready. Use it on a lamp tonight.';
  return phase === 'moot' ? 'Gather embers while they talk' : 'Gather embers for tonight';
}

export function lampActions(phase: View['phase'], lit: boolean, self: Pick<SelfView, 'flickerUsed' | 'embers' | 'breathsLeft' | 'side'>) {
  const flicker = phase !== 'night' ? 'Night only' : self.flickerUsed ? 'Used tonight' : !lit ? 'Lamp is dark' : '';
  const need = EMBER_COST - self.embers;
  const breath = phase !== 'night' ? 'Night only' : self.breathsLeft === 0 ? 'No breaths left' :
    need > 0 ? `Need ${need} more ember${need === 1 ? '' : 's'}` : '';
  const action = lit ? 'Drain lamp · removes its shelter' : 'Relight lamp';
  const caution = lit && self.side === 'fen' ? 'This harms the living' : '';
  return { flicker, action, breath, caution };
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

export type Lesson = 'turn' | 'walk' | 'run' | 'residue' | 'errand' | 'trace' | 'moot' | 'show' | 'compare' |
  'vote' | 'empty' | 'night' | 'shelter' | 'burn' | 'wisp' | 'ember';

type LessonView = Pick<View, 'phase' | 'players' | 'litLamps' | 'embers' | 'shown'> & {
  self: Pick<SelfView, 'id' | 'status' | 'side' | 'x' | 'z' | 'residue' | 'errand' | 'evidence' | 'embers'>;
};

function sharesLight(view: LessonView) {
  for (const lamp of LAMPS) {
    if (distanceSq(view.self, lamp) > LAMP_RADIUS ** 2 || !view.litLamps.includes(lamp.id)) continue;
    for (const p of view.players) {
      if (p.id !== view.self.id && p.status === 'living' && p.pos && distanceSq(p.pos, lamp) <= LAMP_RADIUS ** 2) return true;
    }
  }
  return false;
}

function seesEmber(view: LessonView, fov: number, aspect: number) {
  const pos = view.players.find(p => p.id === view.self.id)?.pos;
  if (!pos) return false;
  const width = Math.tan(fov * Math.PI / 360) * aspect;
  const sin = Math.sin(pos.yaw), cos = Math.cos(pos.yaw);
  for (const ember of view.embers) {
    if (distanceSq(view.self, ember) > SIGHT_RANGE ** 2) continue;
    const x = ember.x - view.self.x, z = ember.z - view.self.z;
    const depth = -x * sin - z * cos;
    if (depth > 0 && Math.abs(x * cos - z * sin) < depth * width) return true;
  }
  return false;
}

// The active lesson stays eligible until dismissed or no longer relevant. A newly
// available, higher priority action can replace it without queuing stale advice.
export function lessonFor(seen: ReadonlySet<Lesson>, view: LessonView, focus: Focus, voting: boolean,
  fov: number, aspect: number, page?: 'evidence' | 'vote'): Lesson | null {
  const { phase, self } = view;
  if (self.status !== 'living') {
    if (voting) return null;
    if (!seen.has('wisp')) return 'wisp';
    if (!seen.has('ember') && self.embers < EMBER_COST && seesEmber(view, fov, aspect)) return 'ember';
    return null;
  }
  if (phase === 'moot') {
    if (!voting) return seen.has('moot') ? null : 'moot';
    if (page !== 'vote') {
      if (self.evidence.length && !seen.has('show')) return 'show';
      if ((self.evidence.length || view.shown.length) && !seen.has('compare')) return 'compare';
      if (page === 'evidence') return null;
    }
    if (!seen.has('vote')) return 'vote';
    return seen.has('empty') ? null : 'empty';
  }
  if (phase === 'night') {
    if (self.side === 'hollow') return !seen.has('burn') && sharesLight(view) ? 'burn' : null;
    if (!seen.has('night')) return 'night';
    return seen.has('shelter') ? null : 'shelter';
  }
  if (focus?.kind === 'trace' && !seen.has('trace')) return 'trace';
  if (focus?.kind === 'errand' && !seen.has('errand')) return 'errand';
  if (self.residue.length && !seen.has('residue')) return 'residue';
  if (!seen.has('run') && self.errand && !self.errand.done) {
    const station = places.get(self.errand.place)!.station;
    if (station && distanceSq(station, self) >= 15 ** 2 && view.players.find(p => p.id === self.id)?.pos?.moving) return 'run';
  }
  return seen.has('walk') ? null : 'walk';
}

export function lessonText(lesson: Lesson, keys: Settings['keys'], touch = false) {
  if (touch) {
    switch (lesson) {
      case 'walk': return 'Move with your left thumb. Look with your right.';
      case 'run': return 'Push the stick fully to run. Follow the boardwalks.';
      case 'errand': return 'Hold Work here. Fenfolk errands add wax at dawn.';
      case 'moot': return 'Tap Evidence & vote to weigh the traces.';
      case 'night': return 'Only ringed lamps and your own Lantern protect you.';
    }
  }
  switch (lesson) {
    case 'turn': return 'Try turning your phone for a wider view.';
    case 'walk': return `Move with ${[keys.forward, keys.left, keys.back, keys.right].map(keyName).join(' ')}. Follow the compass to your errand.`;
    case 'run': return `Hold ${keyName(keys.run)} to run. Follow the boardwalks.`;
    case 'residue': return 'Places leave residue on you. A killer’s residue is left in the trace.';
    case 'errand': return `Hold ${keyName(keys.interact)} here to work. Fenfolk errands add wax at dawn.`;
    case 'trace': return 'Take the trace. It carries a visitor’s residue, not a name.';
    case 'moot': return `Look around, then press ${keyName(keys.interact)} to weigh the evidence.`;
    case 'show': return 'Only you can see your traces. Show one to let everyone read it.';
    case 'vote': return 'Set your candle by a name. You can move it until the bell.';
    case 'compare': return 'Who visited that place? Compare residue, footprints and notches.';
    case 'empty': return 'Choose the empty chair to banish nobody.';
    case 'ember': return 'Fly through embers to gather them.';
    case 'burn': return 'Your presence burns this lamp down too.';
    case 'night': return `Only ringed lamps and your lantern (${keyName(keys.lantern)}) protect you. Candles and other lanterns don’t.`;
    case 'shelter': return 'A lamp burns down while anyone shelters under it. Keep moving.';
    case 'wisp': return `Fly in every phase. Gather ${EMBER_COST} embers for one breath.`;
  }
}
