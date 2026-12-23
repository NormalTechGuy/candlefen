import type { PlaceId, View } from '../../../shared/protocol.ts';
import { LAMP_WARNING_SECONDS, LANTERN_OIL_SECONDS } from '../../../shared/constants.ts';
import { distanceSq, protectedByLamp } from '../../../shared/rules.ts';
import type { Game } from '../contracts.ts';
import { icon, seal } from './art.ts';
import { el, status } from './dom.ts';
import { bearing, dawnHint, destination, huntText, keyName, places, safety, sideName } from './rules.ts';
import type { SearchState } from './rules.ts';

export function roleCard(view: View, key: string) {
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
  panel.append(el('p', 'muted', `Hold ${keyName(key)} to look again`));
  return panel;
}

function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

export function hud(game: Game) {
  const layer = el('div', 'hud');
  const clock = el('div', 'clock ink');
  const phase = el('h3');
  const time = el('time');
  const details = el('div', 'wax row');
  const wax = el('span');
  const mic = el('span');
  details.append(wax, mic);
  const closing = el('strong', 'closing');
  clock.append(phase, time, details, closing);
  const errand = el('div', 'errand ink');
  const compass = el('span', 'muted');
  const site = el('h3');
  const hint = el('span', 'direction');
  const notches = el('div', 'muted notches');
  const protection = el('div', 'protection');
  const safetyLabel = el('span');
  errand.append(compass, site, hint, notches, protection);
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
  layer.append(clock, errand, lamp, bag, search, cross, prompt, commands, caption);
  let last: View | undefined;
  let lastHeading = '';
  let lastPhase = '';
  let keys = game.settings.keys;
  let lastKind: string | undefined;
  let looking = false;
  let searchPlace: PlaceId | null = null;
  let searchState: SearchState = 'looking';
  let nearTaken = false;
  let reportedTaken = false;
  const flickering: string[] = [];
  let flickerUntil = 0;
  function focus() {
    if (!looking || !last) return;
    const f = game.focus;
    const { self } = last;
    // Offer a key only for what the controller will act on.
    const kind = last.phase === 'moot' ? 'moot' : f?.kind ?? (nearTaken ? 'searched' : undefined);
    if (lastKind === kind && reportedTaken === nearTaken) return;
    lastKind = kind;
    reportedTaken = nearTaken;
    const disturbed = 'Someone has already searched here';
    if (kind === 'searched') {
      if (searchState === 'looking') {
        searchState = 'searched';
        text(search, dawnHint(searchPlace, searchState, self));
      }
      prompt.textContent = disturbed;
      return;
    }
    if (!kind) {
      prompt.replaceChildren();
      return;
    }
    const key = el('kbd', '', keyName(keys.interact));
    if (kind === 'moot') prompt.replaceChildren(key, ' Evidence & vote');
    else if (kind === 'errand') prompt.replaceChildren('Hold ', key, ' Work on errand');
    else if (kind === 'snuff') prompt.replaceChildren(key, ' Snuff');
    else if (kind === 'trace') prompt.replaceChildren(key, ' Take trace');
    else if (kind === 'lamp') prompt.replaceChildren(key, ' Flicker lamp');
    if (nearTaken) prompt.append(el('div', 'muted', disturbed));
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
      commands.textContent = `${keyName(keys.chat)} Chat · ${keyName(keys.role)} Side · ${keyName(keys.menu)} Menu`;
      lastKind = '';
      lastHeading = '';
      errand.hidden = moot;
      compass.hidden = site.hidden = view.phase === 'night' && !wisp;
      protection.hidden = view.phase !== 'night' || wisp || self.side === 'hollow';
      bag.hidden = lamp.hidden = moot || wisp;
      commands.hidden = open || moot;
      cross.hidden = open || moot;
      prompt.hidden = open;
    }
    const sec = Math.ceil(remaining!);
    text(time, `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    text(wax, `Dawn wax · ${Math.min(view.wax, view.waxGoal)} / ${view.waxGoal}`);
    const end = view.closing;
    text(closing, end ? `${end.why === 'settled' ? 'Votes settled ·' : 'The bell rings in'} ${Math.ceil(end.seconds)} s` : '');
    text(mic, window.isSecureContext && game.settings.microphone ? 'Mic on' : 'Mic off');
    clock.classList.toggle('at-moot', vote);
    nearTaken = false;
    if (moot) searchPlace = null;
    if (view.phase === 'day' && !wisp) {
      if (last && self.evidence.length > last.self.evidence.length) searchState = 'kept';
      for (const trace of view.traces) {
        if (trace.taken && distanceSq(self, trace) <= 9) {
          nearTaken = true;
          if (searchState === 'looking') searchState = 'searched';
          break;
        }
      }
      text(search, dawnHint(searchPlace, searchState, self));
    }
    search.hidden = !searchPlace || view.phase !== 'day' || wisp;
    if (!moot) {
      const me = view.players.find(p => p.id === self.id);
      const count = view.notches?.count;
      text(notches, count === undefined ? '' : `${count} ${count === 1 ? 'has' : 'have'} worked here today`);
      const heading = me?.pos ? bearing(me.pos.yaw) : '';
      if (lastHeading !== heading || changed) {
        compass.textContent = wisp ? 'Wisp' : `Facing ${heading || 'the fen'}`;
        lastHeading = heading;
      }
      if (wisp) {
        text(site, 'Drift through walls');
        text(hint, view.phase === 'day' ? 'Flicker a lamp at night' : self.flickerUsed ? 'Flicker spent' : 'One flicker left');
      } else {
        const { errand: task } = self;
        if (view.phase === 'day' && task) {
          text(site, task.done ? 'Errand complete' : places.get(task.place)!.name);
          text(hint, task.done ? 'Gather in the moothouse when ready' : task.progress > 0 ?
            `Work · ${Math.floor(task.progress * 100)}%` : `Errand · ${destination(task.place, self.x, self.z)}`);
        } else if (self.side === 'hollow') {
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
        text(fuel, `${keyName(keys.lantern)} · Oil ${oil}s`);
        if (gauge.value !== oil) gauge.value = oil;
        text(residues, `Residue · ${self.residue[0]?.replace('-', ' ') ?? '—'} / ${self.residue[1]?.replace('-', ' ') ?? '—'}`);
        text(evidence, `Traces kept · ${self.evidence.length}`);
      }
    }
    looking = !open;
    last = view;
    focus();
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
