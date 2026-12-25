import type { PlaceId, View } from '../../../shared/protocol.ts';
import { EMBER_COST, LAMP_WARNING_SECONDS, LANTERN_OIL_SECONDS } from '../../../shared/constants.ts';
import { distanceSq, protectedByLamp } from '../../../shared/rules.ts';
import type { Game } from '../contracts.ts';
import { icon, seal } from './art.ts';
import { el, status } from './dom.ts';
import { bearing, bellText, dawnHint, destination, fading, huntText, keyName, lampActions, pickupText, places, safety, sideName, wispHint } from './rules.ts';
import type { SearchState } from './rules.ts';

export function roleCard(view: View, key: string | null) {
  const hollow = view.self.side === 'hollow';
  const panel = el('section', `role ${hollow ? 'hollow' : 'fen'}`);
  panel.setAttribute('role', 'status');
  panel.append(seal(hollow), el('div', 'eyebrow', 'You are'), el('h2', '', sideName[view.self.side!]),
    el('p', 'story', hollow ? 'Snuff the unlit until you equal or outnumber the Fenfolk.' :
      'Banish every Hollow or fill the Great Candle by dawn.'));
  if (hollow) {
    const partners = view.players.filter(p => p.side === 'hollow' && p.id !== view.self.id);
    panel.append(el('p', 'partners', partners.length ? `With you: ${partners.map(p => p.name).join(' · ')}` : 'You hunt alone.'));
  }
  panel.append(el('p', 'muted', key ? `Hold ${keyName(key)} to look again` : 'Hold Side to look again'));
  return panel;
}

function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

export function hud(game: Game, touch?: (view: View) => void) {
  const layer = el('div', 'hud');
  const clock = el('div', 'clock ink');
  const phase = el('h3');
  const time = el('time');
  const details = el('div', 'wax row');
  const wax = el('span');
  const mic = el('span');
  details.append(wax, mic);
  const gathering = el('span', 'gathering');
  const closing = el('strong', 'closing');
  clock.append(phase, time, details, gathering, closing);
  const errand = el('div', 'errand ink');
  const compass = el('span', 'muted');
  const site = el('h3');
  const hint = el('span', 'direction');
  const notches = el('div', 'notches ink');
  const protection = el('div', 'protection');
  const safetyLabel = el('span');
  errand.append(compass, site, hint, protection);
  const taskStack = el('div', 'task-stack');
  taskStack.append(errand, notches);
  const lamp = el('div', 'oil ink');
  const fuel = el('span');
  const gauge = el('meter');
  gauge.min = 0;
  gauge.max = LANTERN_OIL_SECONDS;
  gauge.setAttribute('aria-label', 'Oil remaining');
  lamp.append(icon('lantern'), fuel, gauge);
  const bag = el('div', 'bag ink');
  const residues = el('div');
  const evidence = el('span', 'muted');
  bag.append(residues, evidence);
  const prompt = el('div', 'prompt ink');
  const cross = el('div', 'cross');
  const search = el('div', 'search ink');
  const caption = status('caption ink');
  const commands = el('div', 'commands ink');
  const timeStack = el('div', 'time-stack');
  timeStack.append(clock, search);
  layer.append(timeStack, taskStack, lamp, bag, cross, prompt, commands, caption);
  if (game.touch) timeStack.append(bag);
  let last: View | undefined;
  let lastHeading = '';
  let lastPhase = '';
  let keys = game.settings.keys;
  let lastKind: string | undefined;
  let looking = false;
  let searchPlace: PlaceId | null = null;
  let searchState: SearchState = 'looking';
  let nearTaken: string | null = null;
  let reportedTaken: string | null = null;
  let lampLit = false;
  const flickering: string[] = [];
  let flickerUntil = 0;
  function focus(refresh = false) {
    if (!looking || !last) return;
    const f = game.focus;
    const { self } = last;
    // Offer a key only for what the controller will act on.
    const taken = f?.kind === 'searched' ? f.id : nearTaken;
    const kind = last.phase === 'moot' ? 'moot' : f?.kind === 'trace' && f.id === taken
      ? 'searched' : f?.kind ?? (taken ? 'searched' : undefined);
    const lit = f?.kind === 'lamp' && f.lit;
    const changed = lastKind !== kind || reportedTaken !== taken || lampLit !== lit;
    if (changed || refresh) touch?.(last);
    if (!changed) return;
    lastKind = kind;
    reportedTaken = taken;
    lampLit = lit;
    const disturbed = taken ? pickupText(taken, self.evidence) : '';
    if (!game.touch) prompt.classList.toggle('lamp-actions', kind === 'lamp');
    if (kind === 'searched') {
      if (searchState === 'looking') {
        searchState = 'searched';
        text(search, dawnHint(searchPlace, searchState, self));
      }
      prompt.textContent = disturbed;
      return;
    }
    if (!kind || game.touch) {
      prompt.textContent = disturbed;
      return;
    }
    const key = el('kbd', '', keyName(keys.interact));
    if (kind === 'moot') prompt.replaceChildren(key, self.status === 'living' ? ' Evidence & vote' : ' Watch the moot');
    else if (kind === 'errand') prompt.replaceChildren('Hold ', key, ' Work on errand');
    else if (kind === 'snuff') prompt.replaceChildren(key, ' Snuff');
    else if (kind === 'trace') prompt.replaceChildren(key, ' Take trace');
    else if (kind === 'lamp') {
      const { flicker, action, breath, caution } = lampActions(last.phase, lit, self);
      const first = el('div');
      first.append(key, ' Flicker');
      if (flicker) first.append(el('span', 'muted', ` · ${flicker}`));
      const second = el('div');
      second.append(el('kbd', '', keyName(keys.lantern)), ` ${action}`);
      if (breath) second.append(el('div', 'muted', breath));
      prompt.replaceChildren(first, second);
      if (caution) prompt.append(el('strong', 'caution', caution));
    }
    if (taken) prompt.append(el('div', 'muted', disturbed));
  }
  function update(view: View, open: boolean, vote: boolean) {
    const { self, remaining, day } = view;
    if (view.phase === 'lobby' || view.phase === 'over') return;
    const wisp = self.status !== 'living';
    const moot = view.phase === 'moot';
    const changed = lastPhase !== view.phase || last?.day !== day || keys !== game.settings.keys || last?.self.status !== self.status || looking === open;
    if (changed) {
      keys = game.settings.keys;
      lastPhase = view.phase;
      phase.replaceChildren(icon(view.phase), `${moot ? 'Moot' : view.phase === 'day' ? 'Day' : 'Night'} ${day}`);
      if (!game.touch) commands.textContent = `${keyName(keys.chat)} Chat · ${keyName(keys.role)} Side · ${keyName(keys.menu)} Menu`;
      lastKind = '';
      lastHeading = '';
      site.hidden = view.phase === 'night' && !wisp;
      compass.hidden = site.hidden && self.side !== 'hollow';
      hint.classList.remove('fading');
      protection.hidden = view.phase !== 'night' || wisp || self.side === 'hollow';
      bag.hidden = moot || wisp;
      lamp.hidden = bag.hidden || game.touch;
      commands.hidden = game.touch || open || (moot && !wisp);
      cross.hidden = open || (moot && !wisp);
      prompt.hidden = open;
    }
    const sec = Math.ceil(remaining!);
    text(time, `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    text(wax, `${game.touch ? 'Wax' : 'Dawn wax'} · ${Math.min(view.wax, view.waxGoal)} / ${view.waxGoal}`);
    const crowd = view.gathering;
    text(gathering, crowd ? `In the moothouse · ${crowd.inside} of ${crowd.living}` : '');
    text(closing, game.touch && moot && view.closing ? `Closes in ${Math.ceil(view.closing.seconds)}s` : bellText(view.closing, crowd, self));
    text(mic, window.isSecureContext && game.settings.microphone ? 'Mic on' : 'Mic off');
    timeStack.classList.toggle('at-moot', vote);
    taskStack.hidden = moot && (!wisp || vote);
    nearTaken = null;
    if (moot) searchPlace = null;
    if (view.phase === 'day' && !wisp) {
      if (last && self.evidence.length > last.self.evidence.length) {
        searchState = 'kept';
        lastKind = '';
      }
      for (const trace of view.traces) {
        if (trace.taken && distanceSq(self, trace) <= 9) {
          nearTaken = trace.id;
          if (searchState === 'looking') searchState = 'searched';
          break;
        }
      }
      text(search, dawnHint(searchPlace, searchState, self));
    }
    search.hidden = !searchPlace || view.phase !== 'day' || wisp || searchState === 'kept';
    if (!moot || wisp) {
      const me = view.players.find(p => p.id === self.id);
      const work = view.notches;
      text(notches, work ? `${places.get(work.place)!.name} · ${work.count} ${work.count === 1 ? 'has' : 'have'} worked here today` : '');
      const heading = me?.pos ? bearing(me.pos.yaw) : '';
      if (!wisp && (lastHeading !== heading || changed)) {
        compass.textContent = `Facing ${heading || 'the fen'}`;
        lastHeading = heading;
      }
      if (wisp) {
        if (last?.self.embers !== self.embers || last.self.breathsLeft !== self.breathsLeft || last.self.flickerUsed !== self.flickerUsed) lastKind = '';
        text(compass, view.phase !== 'night' ? 'Wisp' : game.touch ? `Wisp · Breaths ${self.breathsLeft}` :
          `Wisp · ${self.breathsLeft} breath${self.breathsLeft === 1 ? '' : 's'} left tonight`);
        text(site, `Embers · ${self.embers} / ${EMBER_COST}`);
        text(hint, wispHint(view.phase, self));
      } else {
        const { errand: task } = self;
        if (view.phase === 'day' && task) {
          text(site, task.done ? 'Errand complete' : places.get(task.place)!.name);
          text(hint, task.done ? 'Gather in the moothouse when ready' : task.progress > 0 ?
            `Work · ${Math.floor(task.progress * 100)}%` : `Errand · ${destination(task.place, self.x, self.z)}`);
        } else if (self.side === 'hollow') {
          hint.classList.toggle('fading', !self.snuffUsed && fading(self.hunt));
          text(hint, self.hunt?.state === 'ready' && !self.snuffUsed ? 'Within reach' : huntText(self.hunt, self.snuffUsed));
        } else {
          const state = safety(view.litLamps, self, !!me?.lantern);
          if (protection.dataset.shape !== state.shape) {
            protection.dataset.shape = state.shape;
            protection.replaceChildren(icon(state.shape), safetyLabel);
          }
          text(safetyLabel, state.label);
          const warning = performance.now() < flickerUntil && view.litLamps.includes(flickering[0]!) && protectedByLamp(flickering, self);
          text(hint, warning ? 'This lamp is failing… or a wisp is near.' : '');
        }
        const oil = Math.ceil(self.oil);
        if (!game.touch) {
          text(fuel, `${keyName(keys.lantern)} · Oil ${oil}s`);
          if (gauge.value !== oil) gauge.value = oil;
        }
        text(residues, `Residue · ${self.residue[0]?.replace('-', ' ') ?? '—'} / ${self.residue[1]?.replace('-', ' ') ?? '—'}`);
        text(evidence, `Traces kept · ${self.evidence.length}`);
      }
    }
    looking = !open;
    last = view;
    focus(true);
  }
  return {
    layer, caption, update, focus,
    search(place: PlaceId | null) {
      searchPlace = place;
      searchState = 'looking';
    },
    flicker(lamp: string) {
      if (!last || !protectedByLamp([lamp], last.self)) return;
      flickering[0] = lamp;
      flickerUntil = performance.now() + LAMP_WARNING_SECONDS * 1000;
    },
  };
}
