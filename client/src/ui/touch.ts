import type { View } from '../../../shared/protocol.ts';
import type { Game } from '../contracts.ts';
import { icon } from './art.ts';
import { button, el } from './dom.ts';
import { lampActions } from './rules.ts';
import './touch.css';

const radius = 44;
const deadZone = 5;

export function stick(dx: number, dy: number, out: { forward: number; right: number }) {
  const length = Math.hypot(dx, dy);
  if (length <= deadZone) {
    out.forward = out.right = 0;
    return;
  }
  const scale = Math.min(1, (length - deadZone) / (radius - deadZone)) / length;
  out.forward = -dy * scale;
  out.right = dx * scale;
}

// Each surface owns one pointer. Capturing the original finger also keeps a drag
// that crosses a newly revealed action from turning into a button press.
export function finger(node: HTMLElement, start: (e: PointerEvent) => void,
  end: (up?: PointerEvent) => void, move?: (e: PointerEvent) => void) {
  let id: number | undefined;
  function finish(up?: PointerEvent) {
    if (id === undefined) return;
    const old = id;
    id = undefined;
    if (node.hasPointerCapture(old)) node.releasePointerCapture(old);
    end(up);
  }
  node.onpointerdown = e => {
    if (id !== undefined || e.button !== 0) return;
    e.preventDefault();
    id = e.pointerId;
    node.setPointerCapture(id);
    start(e);
  };
  node.onpointermove = e => { if (id === e.pointerId) move?.(e); };
  node.onpointerup = e => { if (id === e.pointerId) finish(e); };
  node.onpointercancel = node.onlostpointercapture = e => { if (id === e.pointerId) finish(); };
  return () => finish();
}

interface Controls {
  role(held: boolean): void;
  menu(): void;
  chat(): void;
  moot(): void;
}

export function touchControls(game: Game, controls: Controls, signal: AbortSignal) {
  const layer = el('div', 'hands');
  const left = el('div', 'steer');
  const right = el('div', 'turn');
  const base = el('div', 'socket');
  const thumb = el('div', 'thumb');
  base.hidden = true;
  base.append(thumb);
  const utilities = el('div', 'utilities');
  const side = el('button', 'side', 'Side');
  side.setAttribute('aria-label', 'Hold for your side');
  const menu = button('', controls.menu, '', 'settings');
  menu.setAttribute('aria-label', 'Menu');
  const chat = button('', controls.chat, '', 'chat');
  chat.setAttribute('aria-label', 'Chat');
  utilities.append(chat, side, menu);
  const action = el('button', 'action primary');
  const lantern = el('button', 'hand-lamp');
  lantern.hidden = true;
  const lamp = icon('lantern');
  const fuel = el('span');
  const hint = el('div', 'lamp-hint');
  const tools = el('div', 'tools');
  tools.append(action, lantern, hint);
  layer.append(left, right, base, utilities, tools);
  const { pad } = game;
  const axes = { forward: 0, right: 0 };
  let x = 0, y = 0, lookX = 0, lookY = 0;
  const stopStick = finger(left, e => {
    x = e.clientX;
    y = e.clientY;
    base.hidden = false;
    base.style.transform = `translate(${x}px, ${y}px)`;
    thumb.style.transform = '';
  }, () => {
    base.hidden = true;
    pad.steer(0, 0);
  }, e => {
    stick(e.clientX - x, e.clientY - y, axes);
    pad.steer(axes.forward, axes.right);
    thumb.style.transform = `translate(${axes.right * radius}px, ${-axes.forward * radius}px)`;
  });
  const stopLook = finger(right, e => {
    lookX = e.clientX;
    lookY = e.clientY;
  }, () => { lookX = lookY = 0; }, e => {
    pad.turn(e.clientX - lookX, e.clientY - lookY);
    lookX = e.clientX;
    lookY = e.clientY;
  });
  const stopSide = finger(side, () => controls.role(true), () => controls.role(false));
  const stopLantern = finger(lantern, () => pad.press('lantern'), () => pad.release('lantern'));
  let pressing = false, tapX = 0, tapY = 0, dragged = false;
  let target: string | null = null;
  const stopAction = finger(action, e => {
    tapX = e.clientX;
    tapY = e.clientY;
    dragged = false;
    const focus = game.focus;
    target = focus?.kind === 'snuff' ? focus.target : null;
    pressing = game.view?.phase !== 'moot' && !target;
    if (pressing) pad.press('interact');
  }, up => {
    if (pressing) pad.release('interact');
    else if (up && !dragged && Math.hypot(up.clientX - tapX, up.clientY - tapY) < 12) {
      if (game.view?.phase === 'moot') controls.moot();
      else if (target && game.focus?.kind === 'snuff' && game.focus.target === target) {
        pad.press('interact');
        pad.release('interact');
      }
    }
    pressing = false;
    target = null;
  }, e => {
    if (Math.hypot(e.clientX - tapX, e.clientY - tapY) >= 12) dragged = true;
  });
  function release() {
    stopStick();
    stopLook();
    stopSide();
    stopLantern();
    stopAction();
  }
  window.addEventListener('blur', release, { signal });
  document.addEventListener('visibilitychange', release, { signal });
  signal.addEventListener('abort', release, { once: true });
  let lastAction = '', lastLamp = '', lastHint = '', lastOil = -1, lastOn = false, lastProgress = -1;
  function update(view: View) {
    const { self, phase } = view;
    const focus = game.focus;
    const kind = phase === 'moot' ? 'moot' : focus?.kind;
    const wisp = self.status !== 'living';
    const lit = focus?.kind === 'lamp' && focus.lit;
    const breath = kind === 'lamp' ? lampActions(phase, lit, self) : null;
    const label = kind === 'moot' ? wisp ? 'Watch moot' : 'Evidence & vote' :
      kind === 'trace' ? 'Take trace' : kind === 'snuff' ? 'Snuff' : kind === 'errand' ? 'Hold · Work' :
      breath && !breath.flicker ? 'Flicker' : '';
    if (lastAction !== label) {
      stopAction();
      action.textContent = lastAction = label;
    }
    if (action.hidden !== !label) action.hidden = !label;
    const progress = kind === 'errand' ? Math.floor((self.errand?.progress ?? 0) * 100) : -1;
    if (progress !== lastProgress) {
      lastProgress = progress;
      if (progress > 0) {
        action.style.setProperty('--work', `${progress}%`);
        action.textContent = `Work · ${progress}%`;
      } else {
        action.style.removeProperty('--work');
        action.textContent = label;
      }
    }
    const nextLamp = wisp ? breath ? lit ? 'Drain lamp' : 'Relight lamp' : '' : phase === 'moot' ? '' : 'Lantern';
    if (lastLamp !== nextLamp) {
      stopLantern();
      lastLamp = nextLamp;
      lastOil = -1;
      lantern.hidden = !nextLamp;
      if (wisp) lantern.textContent = nextLamp;
      else lantern.replaceChildren(lamp, fuel);
    }
    if (wisp) {
      if (lantern.disabled !== !!breath?.breath) lantern.disabled = !!breath?.breath;
      let reason = '';
      if (breath) {
        if (lit) reason = `Removes its shelter${breath.caution ? ` · ${breath.caution}` : ''}`;
        if (breath.breath) reason += `${reason ? ' · ' : ''}${breath.breath}`;
        if (breath.flicker && breath.flicker !== breath.breath) reason += `${reason ? ' · ' : ''}Flicker: ${breath.flicker}`;
      }
      if (lastHint !== reason) hint.textContent = lastHint = reason;
      if (lantern.hasAttribute('aria-pressed')) lantern.removeAttribute('aria-pressed');
    } else {
      const oil = Math.ceil(self.oil);
      const on = !!view.players.find(p => p.id === self.id)?.lantern;
      if (on !== lastOn || oil !== lastOil) {
        lastOil = oil;
        lastOn = on;
        lantern.setAttribute('aria-pressed', String(on));
        lantern.disabled = !oil;
        fuel.textContent = `Lantern ${on ? 'on' : 'off'} · ${oil}s`;
      }
      if (lastHint) hint.textContent = lastHint = '';
    }
  }
  return { layer, update, release };
}
