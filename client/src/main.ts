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
  const gesture = new AbortController();
  function unlock(): void {
    gesture.abort();
    void audio.unlock();
  }
  window.addEventListener('pointerdown', unlock, { signal: gesture.signal, capture: true });
  window.addEventListener('keydown', unlock, { signal: gesture.signal, capture: true });

  function resize(): void {
    const width = Math.max(1, innerWidth);
    const height = Math.max(1, innerHeight);
    camera.aspect = width / height;
    camera.fov = game.settings.fov;
    camera.updateProjectionMatrix();
    // World sizes the renderer and post-processing targets together, including quality scaling.
    world.resize(width, height);
  }
  const unsubscribe = game.onSettings(settings => {
    if (settings.fov === camera.fov) return;
    camera.fov = settings.fov;
    camera.updateProjectionMatrix();
  });
  const events = new AbortController();
  const opts = { signal: events.signal };
  window.addEventListener('resize', resize, opts);
  resize();

  let last = 0;
  let orbit = 0;
  let frame = 0;
  let lost = false;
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
    resize();
    resume();
  }, opts);
  function dispose(): void {
    cancelAnimationFrame(frame);
    events.abort();
    gesture.abort();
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
