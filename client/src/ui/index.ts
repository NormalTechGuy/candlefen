import type { GameEvent, View } from '../../../shared/protocol.ts';
import type { CreateUi } from '../contracts.ts';
import { ending, lobby, title } from './book.ts';
import type { RoomPage } from './book.ts';
import { chat } from './chat.ts';
import { button, el, status } from './dom.ts';
import { hud, roleCard } from './hud.ts';
import { moot } from './moot.ts';
import { keyName, lessonFor, lessonText, places, sideName, wispGoal } from './rules.ts';
import type { Lesson } from './rules.ts';
import { microphone, preferences } from './settings.ts';
import type { Preferences } from './settings.ts';
import './style.css';
import { touchControls } from './touch.ts';

type Dialog = 'settings' | 'menu' | 'chat' | 'enter' | 'refused' | null;
const errors = {
  'no-room': 'No room with that code. Check with the host and try again.',
  'room-full': 'All ten seats are taken.',
  'in-progress': 'This round has begun. Join again when it ends.',
  'bad-message': 'The village couldn’t read that. Check your entry and try again.',
  'not-allowed': 'You can’t do that right now.',
};
const lessonStorage = 'candlefen.taught';
const safetyStorage = 'candlefen.lamplight';

export const createUi: CreateUi = (game, root) => {
  const ui = el('div', 'candlefen-ui');
  const stage = el('div', 'stage');
  const veil = el('div', 'veil');
  const alert = status('toast ink');
  const notice = status('notice ink');
  const guide = el('div', 'guide ink');
  const role = el('div', 'role-veil');
  const listeners = new AbortController();
  const { signal } = listeners;
  const hands = game.touch ? touchControls(game, {
    menu: () => open('menu'), chat: () => open('chat'), moot: toggleMoot, role: reveal,
  }, signal) : null;
  const display = hud(game, hands?.update);
  const conversation = chat(game, () => open('chat'), resume);
  const ballot = moot(game, toggleMoot, teach);
  const invite = new URLSearchParams(location.search).get('room') ?? root.dataset.room ?? '';
  let code = invite.trim().toUpperCase();
  const home = title(game, () => open('settings'), code);
  let book: RoomPage | undefined;
  let settings: Preferences | undefined;
  let view: View | null = null;
  let dialog: Dialog = null;
  let backToMenu = false;
  let vote = false;
  let lost = false;
  let micWanted = game.settings.microphone;
  function setMic(on: boolean) {
    micWanted = on;
    game.updateSettings({ microphone: on });
  }
  const lobbyMic = microphone(micWanted, setMic);
  const settingsMic = microphone(micWanted, setMic);
  let interfaceOpen: boolean | undefined;
  let attempt = 0;
  let held = false;
  let showRole = false;
  let restoreFocus: HTMLElement | null = null;
  let guideId: Lesson | null = null;
  const seen = new Set<Lesson>();
  let teaching = true;
  try {
    teaching = !localStorage.getItem(lessonStorage);
    const safety = localStorage.getItem(safetyStorage);
    if (safety) seen.add('night');
    if (safety === 'shelter') seen.add('shelter');
  } catch { /* Private play without storage. */ }
  const history: string[] = [];
  let toastTimer = 0, guideTimer = 0, roleTimer = 0, noteTimer = 0, captionTimer = 0, frame = 0;
  stage.append(home.page);
  if (hands) {
    ui.classList.add('touch');
    ui.append(hands.layer);
    role.onclick = () => { if (showRole && !held) resume(); };
    const viewport = window.visualViewport;
    if (viewport) {
      const fitKeyboard = () => {
        ui.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
        ui.style.setProperty('--visible-height', `${viewport.height}px`);
        if (dialog === 'chat') conversation.scrollToEnd();
        else if (home.page.contains(document.activeElement)) {
          document.activeElement?.scrollIntoView({ block: 'nearest' });
        }
      };
      viewport.addEventListener('resize', fitKeyboard, { signal });
      viewport.addEventListener('scroll', fitKeyboard, { signal });
      fitKeyboard();
    }
  }
  ui.append(stage, display.layer, ballot.panel, notice, guide, conversation.box, veil, role, alert);
  root.append(ui);

  function toast(line: string) {
    alert.textContent = line;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { alert.textContent = ''; }, 5200);
  }

  function caption(line: string, confirmation = false) {
    if (!game.settings.captions && !confirmation) return;
    display.caption.textContent = line;
    clearTimeout(captionTimer);
    captionTimer = window.setTimeout(() => { display.caption.textContent = ''; }, 3300);
  }

  function announce(heading: string, line: string, duration = 4900) {
    notice.replaceChildren(el('h2', '', heading), el('p', '', line));
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => { notice.replaceChildren(); }, duration);
  }

  function record(message: GameEvent) {
    const players = view?.players;
    switch (message.kind) {
      case 'dawn': {
        const missing = message.lost.map(({ id, near }) => {
          const name = players?.find(p => p.id === id)?.name ?? 'A neighbour';
          return `${name} went dark near the ${places.get(near)!.name}.`;
        }).join(' ');
        const line = missing || 'Every light returned.';
        const heading = `Dawn · ${message.waxAdded} wax added`;
        display.search(message.lost[0]?.near ?? null);
        announce(heading, line);
        history.push(`${heading}. ${line}`);
        caption('Dawn bell');
        break;
      }
      case 'verdict': {
        const banished = players?.find(p => p.id === message.banished);
        const line = banished && message.side ? `${banished.name} was banished · ${sideName[message.side]}.` : 'No one was banished.';
        history.push(`Moot ${view?.day} · ${line}`);
        if (message.banished === view?.self.id && message.side) announce('Banished', `You are a wisp. ${wispGoal(message.side)}`);
        else announce('The verdict', line);
        break;
      }
      case 'snuffed-you':
        announce('Your light went out', `You are a wisp. ${wispGoal('fen')}`, 5800);
        caption('Your wick hisses out.');
        break;
      case 'you-snuffed':
        caption('Their light is yours.', true);
        break;
      case 'flicker':
        display.flicker(message.lamp);
        caption('A lamp sputters.');
        break;
      case 'errand-done':
        announce('Errand complete', `${places.get(message.place)!.name} · Wax is counted at dawn.`, 3000);
        break;
      case 'phase':
        if (message.phase === 'night') {
          caption('Night falls. Lanterns begin to burn oil.');
          if (!notice.childElementCount) announce(`Night ${message.day}`, 'The Hush moves beneath the boards.');
        } else if (message.phase === 'moot') caption('The moot bell calls.');
        break;
    }
  }

  function active() {
    return view && view.phase !== 'lobby' && view.phase !== 'over';
  }

  function dismiss() {
    clearTimeout(guideTimer);
    if (guideId) seen.add(guideId);
    guideId = null;
    guide.replaceChildren();
  }

  function teach() {
    if (!view || !active() || dialog || lost || showRole || held) return;
    if (!teaching && !(view.phase === 'night' && view.self.status === 'living' && view.self.side === 'fen')) return;
    const turn = hands && teaching && !vote && !seen.has('turn') && innerHeight > innerWidth;
    const next = turn ? 'turn' : lessonFor(seen, view, game.focus, vote, game.settings.fov, innerWidth / innerHeight, ballot.page);
    if (next === guideId) return;
    dismiss();
    if (!next) return;
    if (next === 'night' || next === 'shelter') {
      try { localStorage.setItem(safetyStorage, next); } catch { /* The session still tracks seen lessons. */ }
    }
    guideId = next;
    guide.append(el('span', '', lessonText(next, game.settings.keys, game.touch)));
    if (hands) {
      const close = button('', dismiss, 'dismiss', 'close');
      close.setAttribute('aria-label', 'Dismiss tip');
      guide.append(close);
    } else {
      guide.append(el('kbd', '', '⌫'));
      guide.title = 'Backspace to dismiss';
    }
    guideTimer = window.setTimeout(dismiss, turn ? 3300 : vote ? 5200 : 8500);
  }

  function render() {
    const playing = Boolean(active());
    const open = !playing || vote || Boolean(dialog) || lost;
    if (open !== interfaceOpen) {
      interfaceOpen = open;
      if (open) {
        attempt++;
        cancelAnimationFrame(frame);
        hands?.release();
      } else frame = requestAnimationFrame(checkFocus);
      game.setInterfaceOpen(open);
    }
    if (hands) {
      hands.layer.hidden = open;
      const panelChat = vote && dialog !== 'chat';
      if (panelChat && conversation.box.parentElement !== ballot.panel) ballot.panel.append(conversation.box);
      if (!panelChat && conversation.box.parentElement !== ui) ui.insertBefore(conversation.box, veil);
      if (vote && guide.parentElement !== ballot.panel) ballot.panel.append(guide);
      if (!vote && guide.parentElement !== ui) ui.insertBefore(guide, conversation.box);
    }
    const blocking = lost || Boolean(dialog && dialog !== 'chat');
    const returning = dialog === 'enter' || dialog === 'refused';
    stage.inert = Boolean(dialog) || lost;
    ballot.panel.inert = Boolean(dialog) || lost;
    veil.hidden = !blocking;
    role.hidden = !playing || !(showRole || held) || (blocking && dialog !== 'enter') || lost;
    veil.inert = !role.hidden;
    ballot.panel.inert ||= !role.hidden;
    display.layer.hidden = !playing || !role.hidden;
    ballot.panel.hidden = !vote;
    notice.hidden = !playing || !role.hidden || vote || lost || dialog === 'menu' || dialog === 'settings';
    guide.hidden = !playing || !role.hidden || Boolean(dialog) || lost;
    guide.classList.toggle('at-moot', vote);
    conversation.box.hidden = !view || lost || (blocking && !returning) || !role.hidden;
    if (view) {
      conversation.update(view, dialog === 'chat', vote);
      if (playing) display.update(view, open, vote);
    }
    teach();
  }

  function look() {
    const id = ++attempt;
    void game.capture().then(ok => {
      if (id === attempt && !ok && !signal.aborted) open('refused');
    });
  }

  function resume() {
    if (lost) return;
    dialog = null;
    settings = undefined;
    held = showRole = false;
    clearTimeout(roleTimer);
    veil.replaceChildren();
    render();
    if (active() && !vote) look();
    else if (restoreFocus?.isConnected && !restoreFocus.closest('[hidden]')) restoreFocus.focus();
    else if (vote) ballot.lookButton.focus();
    restoreFocus = null;
  }

  function toggleMoot() {
    if (view?.phase !== 'moot' || lost) return;
    vote = !vote;
    dismiss();
    if (!vote) return resume();
    dialog = null;
    ballot.update(view);
    const living = view.self.status === 'living';
    ballot.lookButton.textContent = hands ? living ? 'Look' : 'Fly' :
      `${keyName(game.settings.keys.interact)} · ${living ? 'Look around' : 'Return to flying'}`;
    render();
    const first = ballot.panel.querySelector<HTMLButtonElement>('button:not([aria-disabled="true"])');
    if (!hands) first?.focus({ preventScroll: true });
  }

  function open(next: Exclude<Dialog, null>) {
    if (lost) return;
    if (!dialog) restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backToMenu = next === 'settings' && dialog === 'menu';
    dialog = next;
    settings = undefined;
    held = showRole = false;
    clearTimeout(roleTimer);
    veil.replaceChildren();
    let focus: HTMLElement;
    if (next === 'chat') {
      focus = conversation.entry;
    } else if (next === 'settings') {
      settings = preferences(game, settingsMic.panel, () => backToMenu ? open('menu') : resume());
      veil.append(settings.panel);
      focus = settings.back;
    } else if (next === 'menu') {
      const menu = el('section', 'plank menu');
      const keys = game.settings.keys;
      focus = button('Resume', resume, 'primary');
      const leave = el('a', 'quiet', 'Leave room');
      leave.href = location.pathname;
      menu.append(el('h2', '', 'Menu'), el('div', 'muted', `Room ${code} · Time still passes`), focus,
        button('Settings', () => open('settings'), '', 'settings'),
        el('p', 'muted', hands ? 'Move on the left, look on the right. Hold Side to see your side.' :
          `${keyName(keys.interact)} Interact · ${keyName(keys.lantern)} Lantern · ${keyName(keys.chat)} Chat · Hold ${keyName(keys.role)} for your side`), leave);
      veil.append(menu);
    } else {
      const prompt = el('div', 'enter ink');
      focus = button(next === 'enter' ? 'Enter the fen' : 'Click to return', resume, 'primary', 'arrow');
      prompt.append(focus);
      if (next === 'refused') prompt.append(el('p', 'muted', 'Mouse capture was refused. Wait a moment, then click and allow mouse control.'));
      veil.append(prompt);
    }
    veil.classList.toggle('light', next === 'enter' || next === 'refused');
    render();
    focus.focus();
  }

  function receive(next: View) {
    const previous = view;
    view = next;
    if (lost) {
      lost = false;
      veil.replaceChildren();
      if (active()) open('enter');
    }
    if (previous && previous.host !== next.host) {
      const name = next.players.find(p => p.id === next.host)?.name;
      toast(next.host === next.self.id ? 'You are now the host.' : `${name ?? 'Another player'} is now the host.`);
    }
    const newRound = previous?.round !== next.round;
    const transition = newRound || previous?.phase !== next.phase;
    if (transition) {
      dismiss();
      vote = false;
      held = showRole = false;
      clearTimeout(roleTimer);
      book = undefined;
      stage.replaceChildren();
      if (!active() || newRound || !previous || previous.phase === 'lobby') {
        settings = undefined;
        dialog = null;
        veil.replaceChildren();
        notice.replaceChildren();
        display.caption.textContent = '';
        display.search(null);
        role.replaceChildren();
      }
      if (next.phase === 'lobby') {
        history.length = 0;
        book = lobby(game, code, lobbyMic.panel, () => open('settings'));
      } else if (next.phase === 'over') {
        teaching = false;
        try { localStorage.setItem(lessonStorage, '1'); } catch { /* Session memory still suppresses lessons. */ }
        book = ending(game, next, history);
      } else if (newRound || !previous || previous.phase === 'lobby') {
        history.length = 0;
        conversation.startRound(next.round);
        open('enter');
        if (next.self.side && next.self.status === 'living') {
          const card = roleCard(next, hands ? null : game.settings.keys.role);
          if (hands) card.append(el('strong', '', 'Tap to enter'));
          role.replaceChildren(card);
          showRole = true;
          roleTimer = window.setTimeout(() => { showRole = false; render(); }, 4700);
        }
      } else if (!dialog && !game.captured && interfaceOpen) {
        if (hands) return resume();
        open('enter');
      }
      if (book) stage.append(book.page);
    }
    if (previous && previous.self.status !== next.self.status) dismiss();
    if (guideId === 'show' && !next.self.evidence.length) dismiss();
    book?.update(next);
    if (vote) ballot.update(next);
    if (transition) render();
    else if (active()) {
      display.update(next, Boolean(interfaceOpen), vote);
      teach();
      if (previous?.self.status !== next.self.status) conversation.update(next, dialog === 'chat', vote);
    }
  }

  function handleKey(event: KeyboardEvent) {
    if (event.isComposing || lost) return;
    const keys = game.settings.keys;
    const code = event.code;
    if (settings?.bind(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.metaKey || event.altKey && !event.code.startsWith('Alt') || event.ctrlKey && !event.code.startsWith('Control')) return;
    const editing = event.target instanceof HTMLInputElement && event.target.type === 'text';
    const escape = code === 'Escape' || (!editing && code === keys.menu);
    const pressed = event.target instanceof HTMLButtonElement && (code === 'Enter' || code === 'Space');
    if (pressed && !escape && !showRole) return;
    if (editing && !escape) return;
    let action: (() => void) | undefined;
    if (escape) {
      if (dialog === 'settings' && backToMenu) action = () => open('menu');
      else if (dialog && dialog !== 'enter' && dialog !== 'refused') action = resume;
      else action = () => open(active() ? 'menu' : 'settings');
    } else if ((!dialog || dialog === 'enter') && active() && code === keys.role) {
      action = () => reveal(true);
    } else if (dialog === 'enter' || dialog === 'refused') {
      // A movement key is a user gesture too, so walking on also recaptures the pointer.
      if (code === 'Enter' || code === 'Space' ||
        code === keys.forward || code === keys.back || code === keys.left || code === keys.right) action = resume;
    } else if (!dialog && view) {
      if (code === keys.chat) action = () => open('chat');
      else if (view.phase === 'moot' && code === keys.interact) action = toggleMoot;
      else if (guideId && code === 'Backspace') action = dismiss;
    }
    if (!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) action();
  }

  function reveal(on: boolean) {
    if (!on) return conceal();
    if (!view?.self.side) return;
    role.replaceChildren(roleCard(view, game.touch ? null : game.settings.keys.role));
    held = true;
    render();
  }

  function conceal() {
    if (!held && !showRole) return;
    held = showRole = false;
    render();
  }
  window.addEventListener('keydown', handleKey, { signal, capture: true });
  window.addEventListener('keyup', event => { if (event.code === game.settings.keys.role) conceal(); }, { signal });
  window.addEventListener('blur', conceal, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) conceal(); }, { signal });
  if (!game.touch) document.addEventListener('pointerlockchange', () => {
    if (!interfaceOpen && !game.captured && !document.pointerLockElement && active()) open('menu');
  }, { signal });
  const stopSettings = game.onSettings(s => {
    if (window.isSecureContext && !s.microphone && micWanted) {
      toast('Microphone blocked or unplugged. You can still listen and use text chat.');
    }
    micWanted = s.microphone;
    lobbyMic.sync(s.microphone);
    settingsMic.sync(s.microphone);
    if (!s.captions) display.caption.textContent = '';
    settings?.refresh();
    ui.style.setProperty('--scale', String(s.textScale));
    ui.classList.toggle('large', s.textScale > 1.2);
    render();
  });
  const stopMessages = game.onMessage(message => {
    switch (message.t) {
      case 'welcome': code = message.room; break;
      case 'view': receive(message); break;
      case 'event': record(message.event); break;
      case 'chat': if (view) conversation.push(message, view); break;
      case 'error':
        if (view && !lost) toast(errors[message.code]);
        else {
          lost = false;
          view = null;
          book = undefined;
          vote = false;
          dialog = null;
          stage.replaceChildren(home.page);
          home.error(errors[message.code]);
          render();
        }
        break;
    }
  });
  const stopConnection = game.onConnection(state => {
    if (state !== 'lost') return;
    if (!view) {
      home.error('Connection lost. Try again when you’re back online.');
      return;
    }
    lost = true;
    dialog = null;
    settings = undefined;
    held = showRole = false;
    const reconnect = el('section', 'plank menu');
    reconnect.append(el('h2', '', 'Connection lost'), el('p', 'muted', 'Trying to return to your seat…'),
      button('Reload', () => location.reload()));
    veil.classList.remove('light');
    veil.replaceChildren(reconnect);
    render();
  });
  ui.style.setProperty('--scale', String(game.settings.textScale));
  ui.classList.toggle('large', game.settings.textScale > 1.2);
  if (game.view) receive(game.view);
  else render();
  function checkFocus() {
    display.focus();
    frame = requestAnimationFrame(checkFocus);
  }
  return { dispose() {
    listeners.abort();
    cancelAnimationFrame(frame);
    for (const timer of [roleTimer, noteTimer, guideTimer, captionTimer, toastTimer]) clearTimeout(timer);
    conversation.dispose();
    stopMessages();
    stopConnection();
    stopSettings();
    game.setInterfaceOpen(true);
    ui.remove();
  } };
};
