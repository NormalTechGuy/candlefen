import type { PerspectiveCamera } from 'three';
import type { ClientMsg, ServerMsg, View } from '../../../shared/protocol.ts';
import type { Game, Settings } from '../contracts.ts';
import { Controller } from './controller.ts';
import { loadSettings, saveSettings, validateSettings } from './settings.ts';

type Join = Extract<ClientMsg, { t: 'join' }>;
type State = 'open' | 'connecting' | 'lost';

function storedSeat(room: string): Join | null {
  if (!room) return null;
  try {
    const seat = JSON.parse(sessionStorage.getItem(`candlefen.seat.${room}`) ?? 'null');
    if (typeof seat?.token === 'string' && typeof seat.name === 'string') {
      return { t: 'join', room, name: seat.name, token: seat.token };
    }
  } catch {
    // Storage can be blocked, or a saved session damaged.
  }
  return null;
}

function saveSeat(room: string, seat: Join | null): void {
  const key = `candlefen.seat.${room}`;
  try {
    if (seat) sessionStorage.setItem(key, JSON.stringify({ name: seat.name, token: seat.token }));
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory token still works for reconnects within the page.
  }
}

export function createGame(canvas: HTMLCanvasElement, camera: PerspectiveCamera, room: string) {
  const messages = new Set<(msg: ServerMsg) => void>();
  const connections = new Set<(state: State) => void>();
  const changes = new Set<(settings: Readonly<Settings>) => void>();
  let settings = loadSettings();
  let view: View | null = null;
  let socket: WebSocket;
  let join = storedSeat(room);
  let state: State = 'connecting';
  let retry = 400;
  let timer = 0;
  let closed = false;
  let joined = false;
  const notify = (next: State) => {
    state = next;
    for (const fn of connections) fn(next);
  };
  const game: Game = {
    get settings() { return settings; },
    get view() { return view; },
    get focus() { return controller.focus; },
    get pointerLocked() { return document.pointerLockElement === canvas; },
    setInterfaceOpen(open) {
      controller.setOpen(open);
      if (open && game.pointerLocked) document.exitPointerLock();
    },
    async capturePointer() {
      if (game.pointerLocked) return true;
      if (!canvas.requestPointerLock) return false;
      // Older browsers return void and signal both outcomes with events only.
      const request = async (raw: boolean) => {
        const events = new AbortController();
        const changed = new Promise<void>(resolve => {
          const done = () => resolve();
          document.addEventListener('pointerlockchange', done, { signal: events.signal });
          document.addEventListener('pointerlockerror', done, { signal: events.signal });
        });
        try {
          await (canvas.requestPointerLock(raw ? { unadjustedMovement: true } : undefined) ?? changed);
          return game.pointerLocked;
        } finally {
          events.abort();
        }
      };
      try {
        return await request(true);
      } catch (error) {
        if (error instanceof TypeError || (error instanceof DOMException && error.name === 'NotSupportedError')) {
          return request(false).catch(() => false);
        }
        return false;
      }
    },
    send(msg) {
      if (msg.t === 'join') {
        const code = msg.room.trim().toUpperCase();
        join = { ...msg, room: code, token: msg.token ?? storedSeat(code)?.token };
        msg = join;
      } else if (!joined) return;
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
    },
    onMessage(fn) {
      messages.add(fn);
      return () => messages.delete(fn);
    },
    onConnection(fn) {
      connections.add(fn);
      fn(state);
      return () => connections.delete(fn);
    },
    onSettings(fn) {
      changes.add(fn);
      return () => changes.delete(fn);
    },
    updateSettings(patch) {
      if (patch.keys) controller.release();
      settings = validateSettings(patch, settings);
      saveSettings(settings);
      for (const fn of changes) fn(settings);
    },
  };
  const controller = new Controller(game, camera);

  function connect(): void {
    const url = new URL('/ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(url);
    notify('connecting');
    socket.onopen = () => {
      if (join) socket.send(JSON.stringify(join));
      notify('open');
    };
    socket.onmessage = event => {
      const msg = JSON.parse(event.data) as ServerMsg;
      if (msg.t === 'welcome' && join) {
        retry = 400;
        joined = true;
        join = { ...join, room: msg.room, token: msg.token };
        saveSeat(msg.room, join);
        const url = new URL(location.href);
        url.searchParams.set('room', msg.room);
        history.replaceState(history.state, '', url);
      } else if (msg.t === 'view') {
        controller.accept(msg, view);
        view = msg;
      } else if (msg.t === 'error' && !joined && join) {
        if (msg.code === 'no-room') saveSeat(join.room, null);
        join = null;
        view = null;
      }
      for (const fn of messages) fn(msg);
    };
    socket.onclose = () => {
      if (closed) return;
      joined = false;
      controller.disconnected();
      notify('lost');
      timer = window.setTimeout(connect, retry);
      retry = Math.min(8000, retry * 2);
    };
  }
  connect();
  return {
    game, controller,
    dispose() {
      closed = true;
      controller.dispose();
      window.clearTimeout(timer);
      socket.close();
      connections.clear();
      messages.clear();
      changes.clear();
    },
  };
}
