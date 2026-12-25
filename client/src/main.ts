import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { MIN_SEATS, waxGoal } from '../../shared/constants.ts';
import { LAMPS } from '../../shared/layout.ts';
import type { View } from '../../shared/protocol.ts';
import { createActors } from './actors/index.ts';
import { createAudio } from './audio/index.ts';
import { createGame } from './game/index.ts';
import { createUi } from './ui/index.ts';
import { createWorld } from './world/index.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#fen')!;
const root = document.querySelector<HTMLElement>('#ui')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
const room = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '';
root.dataset.room = room;

// The title shares the same village and weather as the lobby, with no occupants.
const unoccupied: View = {
  t: 'view', tick: 0, phase: 'lobby', remaining: null, day: 0, seats: MIN_SEATS, host: '', wax: 0,
  waxGoal: waxGoal(MIN_SEATS), players: [], traces: [], litLamps: LAMPS.map(lamp => lamp.id),
  shown: [], ballots: {}, outcome: null, closing: null, notches: null, gathering: null, round: 0, embers: [],
  self: { id: '', side: null, status: 'living', x: 0, z: 0, ackSeq: 0, oil: 0, residue: [],
    errand: null, evidence: [], canSnuff: null, hunt: null, snuffUsed: false, flickerUsed: false, embers: 0, breathsLeft: 0 },
};

function start(context: WebGL2RenderingContext): void {
  const renderer = new WebGLRenderer({ canvas, context, powerPreference: 'high-performance' });
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 1, 0.035, 160);
  scene.add(camera);
  const session = createGame(canvas, camera, room);
  const { game, controller } = session;
  const world = createWorld(game, scene, camera, renderer);
  const actors = createActors(game, scene, camera);
  const audio = createAudio(game, camera);
  const ui = createUi(game, root);
  const events = new AbortController();
  const opts = { signal: events.signal };
  // Touch pointerdown is not a user activation in Safari. A later gesture
  // also restores an audio context interrupted by a call or screen lock.
  const unlock = () => { void audio.unlock(); };
  for (const event of ['pointerup', 'click', 'keydown']) {
    window.addEventListener(event, unlock, { ...opts, capture: true });
  }

  const viewport = game.touch ? window.visualViewport : null;
  const halfAngle = Math.tan(55 * Math.PI / 360);
  function project(): void {
    const minimum = game.touch && camera.aspect < 1 ? Math.atan(halfAngle / camera.aspect) * 360 / Math.PI : 0;
    camera.fov = Math.max(game.settings.fov, minimum);
    camera.updateProjectionMatrix();
  }
  let width = 0;
  let height = 0;
  function resize(): void {
    const w = Math.max(1, Math.round(viewport?.width ?? innerWidth));
    let h = Math.max(1, Math.round(viewport?.height ?? innerHeight));
    if (viewport) {
      const active = document.activeElement;
      const editing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);
      // Only the chat/editor follows the software keyboard. During rotation
      // with a keyboard already up, Safari's layout viewport stays full height.
      if (editing && w === width && h < height) return;
      if (h < innerHeight * 0.78) h = innerHeight;
    }
    // A desktop window can keep its size but change pixel density when it moves to another monitor.
    if (game.touch && width === w && height === h) return;
    width = w;
    height = h;
    camera.aspect = width / height;
    project();
    world.resize(width, height);
    if (game.touch) {
      // The CSS box must stay put as well as the drawing buffer. Otherwise
      // a browser that shrinks the layout viewport squashes the village.
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
  }
  let fov = game.settings.fov;
  const unsubscribe = game.onSettings(settings => {
    if (settings.fov === fov) return;
    fov = settings.fov;
    project();
  });
  window.addEventListener('resize', resize, opts);
  viewport?.addEventListener('resize', resize, opts);
  resize();

  let last = 0;
  let orbit = 0;
  let frame = 0;
  let lost = false;
  let playing = false;
  let wake: WakeLockSentinel | null = null;
  let requesting = false;
  async function syncWake(): Promise<void> {
    if (!playing || document.hidden || events.signal.aborted) {
      if (wake && !wake.released) void wake.release();
      wake = null;
      return;
    }
    if (requesting || (wake && !wake.released)) return;
    requesting = true;
    try {
      wake = await navigator.wakeLock.request('screen');
    } catch {
      // Power saving, permissions policy or a newly hidden tab may refuse.
    } finally {
      requesting = false;
    }
    if (wake && (!playing || document.hidden || events.signal.aborted)) {
      void wake.release();
      wake = null;
    }
  }
  const watchPhase = game.touch && navigator.wakeLock && game.onMessage(msg => {
    if (msg.t !== 'view' && msg.t !== 'error') return;
    const phase = game.view?.phase;
    const active = phase === 'day' || phase === 'moot' || phase === 'night';
    if (playing === active) return;
    playing = active;
    void syncWake();
  });
  if (watchPhase) document.addEventListener('visibilitychange', syncWake, opts);
  function draw(now: number): void {
    const dt = last ? Math.max(0, Math.min((now - last) / 1000, 0.08)) : 0;
    last = now;
    const view = game.view ?? unoccupied;
    if (view.phase === 'lobby') {
      orbit += dt * 0.07;
      camera.position.set(5 + 5 * Math.sin(orbit), 3.8 + 0.6 * Math.cos(orbit), 19 + 3 * Math.cos(orbit));
      camera.lookAt(0, 1.6, 1.5);
    } else controller.update(dt, view);
    camera.updateMatrixWorld();
    world.update(dt, view);
    actors.update(dt, view);
    if (game.view) audio.update(dt, view);
    world.render(dt);
    frame = requestAnimationFrame(draw);
  }
  function resume(): void {
    cancelAnimationFrame(frame);
    last = 0;
    if (lost || document.hidden) controller.release();
    else frame = requestAnimationFrame(draw);
  }
  document.addEventListener('visibilitychange', resume, opts);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = true;
    notice.textContent = 'Candlefen paused.\nWaiting for your graphics device to recover…';
    notice.hidden = false;
    resume();
  }, opts);
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    notice.hidden = true;
    width = 0;
    resize();
    resume();
  }, opts);
  function dispose(): void {
    cancelAnimationFrame(frame);
    events.abort();
    if (watchPhase) {
      watchPhase();
      void syncWake();
    }
    unsubscribe();
    ui.dispose();
    audio.dispose();
    actors.dispose();
    world.dispose();
    session.dispose();
    renderer.dispose();
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) dispose();
  }, opts);
  if (import.meta.hot) import.meta.hot.dispose(dispose);
  resume();
}

const context = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
if (context) start(context);
else {
  notice.hidden = false;
  notice.textContent = 'Candlefen needs WebGL 2 to draw the village.\nEnable hardware acceleration or try another browser, then reload.';
}
