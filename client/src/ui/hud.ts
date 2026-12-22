import type { View } from '../../../shared/protocol.ts';
import { LANTERN_OIL_SECONDS } from '../../../shared/constants.ts';
import type { Game } from '../contracts.ts';
import { icon, seal } from './art.ts';
import { el, status } from './dom.ts';
import { bearing, destination, keyName, places, sideName } from './rules.ts';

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
  clock.append(phase, time, details);
  const errand = el('div', 'errand ink');
  const compass = el('span', 'muted');
  const site = el('h3');
  const hint = el('span', 'direction');
  errand.append(compass, site, hint);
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
  let lastTarget = '';
  let looking = false;
  let searching = false;
  function focus() {
    if (!looking || !last) return;
    const f = game.focus;
    const target = f?.kind === 'snuff' ? f.target : '';
    if (lastKind === f?.kind && lastTarget === target) return;
    lastKind = f?.kind;
    lastTarget = target;
    const key = el('kbd', '', keyName(keys.interact));
    if (last.phase === 'moot') prompt.replaceChildren(key, ' Evidence & vote');
    else if (f?.kind === 'errand') prompt.replaceChildren('Hold ', key, ' Work on errand');
    else if (f?.kind === 'snuff') prompt.replaceChildren(key, ` Snuff ${last.players.find(p => p.id === target)?.name}`);
    else if (f?.kind === 'trace') prompt.replaceChildren(key, ' Take trace');
    else if (f?.kind === 'lamp') prompt.replaceChildren(key, ' Flicker lamp');
    else prompt.replaceChildren();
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
      bag.hidden = lamp.hidden = moot || wisp;
      commands.hidden = open || moot;
      cross.hidden = open || moot;
      prompt.hidden = open;
    }
    const sec = Math.ceil(remaining!);
    text(time, `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    text(wax, `Dawn wax · ${view.wax} / ${view.waxGoal}`);
    text(mic, window.isSecureContext && game.settings.microphone ? 'Mic on' : 'Mic off');
    clock.classList.toggle('at-moot', vote);
    if (!moot) {
      const me = view.players.find(p => p.id === self.id);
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
          text(hint, task.done ? 'Seek traces before the moot' : task.progress > 0 ?
            `Work · ${Math.floor(task.progress * 100)}%` : `Errand · ${destination(task.place, self.x, self.z)}`);
        } else {
          text(site, me?.lantern ? 'Lantern lit' : 'Lantern out');
          text(hint, 'Stay in lamplight');
        }
        const oil = Math.ceil(self.oil);
        text(fuel, `${keyName(keys.lantern)} · Oil ${oil}s`);
        if (gauge.value !== oil) gauge.value = oil;
        text(residues, `Residue · ${self.residue[0]?.replace('-', ' ') ?? '—'} / ${self.residue[1]?.replace('-', ' ') ?? '—'}`);
        text(evidence, `Traces kept · ${self.evidence.length}`);
      }
    }
    if (moot || (last && self.evidence.length > last.self.evidence.length)) searching = false;
    search.hidden = !searching || view.phase !== 'day' || wisp;
    looking = !open;
    last = view;
    focus();
  }
  return { layer, caption, update, focus, search(line: string) {
    search.textContent = line;
    searching = Boolean(line);
  } };
}
