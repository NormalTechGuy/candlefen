import { PerspectiveCamera } from 'three';
import { expect, test } from 'vitest';
import { EMBER_COST, INPUT_DT, PLAYER_RADIUS, RUN_SPEED, WALK_SPEED } from '../../../shared/constants.ts';
import { DOOR_WIDTH, LAMPS, PLACES, seatPosition, stepMove } from '../../../shared/layout.ts';
import type { ClientMsg, View } from '../../../shared/protocol.ts';
import { CameraCapture } from './capture.ts';
import { Controller } from './controller.ts';
import { chooseFocus } from './focus.ts';
import { Prediction } from './prediction.ts';
import { initialSettings, validateSettings } from './settings.ts';

const station = PLACES.find(p => p.id === 'chandlery')!.station!;
const eye = { x: station.x, y: 1.62, z: station.z + 1.5 };
function day(): View {
  return {
    t: 'view', tick: 1, phase: 'day', day: 1, remaining: 20, seats: 5, host: 'p', wax: 0, waxGoal: 12,
    round: 1, gathering: null, embers: [],
    self: {
      id: 'p', x: eye.x, z: eye.z, ackSeq: 0, side: 'fen', status: 'living', oil: 40, residue: [],
      errand: { place: 'chandlery', progress: 0, done: false }, evidence: [],
      canSnuff: null, hunt: null, snuffUsed: false, flickerUsed: false, embers: 0, breathsLeft: 0,
    },
    players: [{ id: 'p', seat: 0, name: 'Alder', status: 'living', connected: true, working: false,
      bot: false, lantern: false, pos: { x: eye.x, z: eye.z, yaw: 0, moving: false } }],
    traces: [], litLamps: [], shown: [], ballots: {}, outcome: null, closing: null, notches: null,
  };
}

test('fixed steps interpolate between the last two simulation states', () => {
  const sim = new Prediction();
  sim.reset({ x: 2, z: 0, ackSeq: 0 }, false);
  sim.step(1, 0, 0, false);
  expect(sim.render(0.25, INPUT_DT).z).toBeCloseTo(-WALK_SPEED * INPUT_DT / 4);
  expect(sim.current.z).toBeCloseTo(-WALK_SPEED * INPUT_DT);
});

test('a skipped ack replays only newer inputs; duplicate and late acks never double a step', () => {
  const sim = new Prediction();
  sim.reset({ x: 2, z: 0, ackSeq: 10 }, false);
  sim.step(1, 0, 0, false);
  sim.step(1, 0, 0, true);
  sim.step(0, 1, 0, true);
  const afterDrop = { x: 2, z: -0.1, ackSeq: 12 };
  sim.reconcile(afterDrop);
  sim.reconcile(afterDrop);
  sim.reconcile({ x: 3, z: -0.05, ackSeq: 11 });
  expect(sim.current.x).toBeCloseTo(2 + RUN_SPEED * INPUT_DT);
  expect(sim.current.z).toBeCloseTo(-0.1);
  sim.reconcile({ x: 2, z: -0.1, ackSeq: 13 });
  expect(sim.current.x).toBe(2);
  expect(sim.render(1, INPUT_DT).x).toBeGreaterThan(2);
  expect(sim.render(1, 0.6).x).toBeCloseTo(2, 4);
});

test('100 ms late snapshots cause no camera jumps on a running slide past a jamb or a post', () => {
  const lamp = LAMPS.find(l => l.id === 'ferry-post')!;
  for (const start of [
    { x: DOOR_WIDTH / 2 - PLAYER_RADIUS + 0.16, z: 8 },
    { x: lamp.x - 0.17, z: lamp.z + 1.5 },
  ]) {
    const sim = new Prediction();
    sim.reset({ ...start, ackSeq: 0 }, false);
    const history = [start];
    let largestCorrection = 0;
    for (let seq = 1; seq <= 42; seq++) {
      const input = sim.step(1, 0, 0, true);
      history.push(stepMove(history[seq - 1]!, input, false));
      const ackSeq = seq - Math.round(0.1 / INPUT_DT);
      const { x, z } = sim.render(0.5, INPUT_DT);
      if (ackSeq > 0 && ackSeq % 4 === 0) {
        sim.reconcile({ ...history[ackSeq]!, ackSeq });
        const after = sim.render(0.5, 0);
        largestCorrection = Math.max(largestCorrection, Math.hypot(x - after.x, z - after.z));
      }
    }
    expect(sim.current.z).toBeLessThan(start.z - 2.6);
    expect(sim.current.x).toBeLessThan(start.x - 0.1);
    expect(largestCorrection).toBe(0);
  }
});

test('rejoining discards old pending steps and restarts sequence at the server ack', () => {
  const sim = new Prediction();
  sim.reset({ x: 1, z: 0, ackSeq: 77 }, false);
  sim.step(1, 1, 0, true);
  sim.reset({ x: 6.48, z: 4, ackSeq: 65 }, true, true);
  expect(sim.step(0, 1, 0, false).seq).toBe(66);
  sim.reconcile({ x: 6.48, z: 4, ackSeq: 65 });
  expect(sim.current.x).toBeGreaterThan(6.5);
  expect(sim.current.z).toBe(4);
});

test('looking down selects the trace; otherwise an errand in reach keeps focus whichever way one faces', () => {
  const view = day();
  view.traces = [{ ...station, id: 'scale', taken: false, residue: 'eel-scale', heading: 0 }];
  expect(chooseFocus(view, eye, 0, 0)).toEqual({ kind: 'errand' });
  expect(chooseFocus(view, eye, 0, -0.83)).toEqual({ kind: 'trace', id: 'scale' });
  expect(chooseFocus(view, eye, Math.PI, -0.4)).toEqual({ kind: 'errand' });
  expect(chooseFocus(view, { ...eye, z: eye.z + 0.6 }, 0, -0.4)).toBeNull();
  view.phase = 'moot';
  expect(chooseFocus(view, eye, 0, -0.83)).toBeNull();
});

test('a trace beneath a moot chair wins facing away, nearest first, but not beyond 1.2 metres', () => {
  const view = day();
  const seat = seatPosition(0, view.seats);
  const here = { x: seat.x, y: 1.62, z: seat.z - 0.78 };
  const underChair = { id: 'chair', x: seat.x, z: seat.z, taken: false, residue: 'peat-ash', heading: 0 } as const;
  view.traces = [
    { ...underChair, id: 'ahead', z: here.z - 1.5 },
    { ...underChair, id: 'close', z: here.z - 1.1 },
    underChair,
    { ...underChair, id: 'also-close', x: seat.x + 0.5 },
  ];
  expect(chooseFocus(view, here, 0, -0.86)).toEqual({ kind: 'trace', id: 'chair' });
  expect(chooseFocus(view, here, 0, 0.45)).toEqual({ kind: 'trace', id: 'chair' });
  view.traces = [underChair];
  expect(chooseFocus(view, { ...here, z: seat.z - 1.2 }, 0, 0)).toEqual({ kind: 'trace', id: 'chair' });
  expect(chooseFocus(view, { ...here, z: seat.z - 1.21 }, 0, 0)).toBeNull();
});

test('a nearby trace cannot be picked up through the moothouse wall', () => {
  const view = day();
  const here = { x: 3, y: 1.62, z: 6.48 };
  view.traces = [{ id: 'outside', x: 3, z: 7.53, taken: false, residue: 'peat-ash', heading: 0 }];
  expect(chooseFocus(view, here, 0, 0)).toBeNull();
  expect(chooseFocus(view, here, Math.PI, -1.03)).toBeNull();
});

test('searched patches lose to a live trace, a station in reach and a vulnerable target', () => {
  const view = day();
  view.traces = [{ ...station, id: 'spent', taken: true }];
  expect(chooseFocus(view, eye, 0, -0.83)).toEqual({ kind: 'errand' });
  view.traces = [{ x: eye.x, z: eye.z + 1, id: 'behind', taken: true }];
  expect(chooseFocus(view, eye, Math.PI, -1)).toEqual({ kind: 'errand' });
  view.traces = [{ ...station, id: 'spent', taken: true }];
  view.self.errand = null;
  expect(chooseFocus(view, eye, 0, -0.83)).toEqual({ kind: 'searched', id: 'spent' });
  expect(chooseFocus(view, eye, 0, 0)).toBeNull();
  view.traces.push({ ...station, x: station.x + 0.3, id: 'live', taken: false, residue: 'eel-scale', heading: 1 });
  expect(chooseFocus(view, eye, 0, -0.83)).toEqual({ kind: 'trace', id: 'live' });
  view.traces.pop();
  view.phase = 'night';
  view.self.side = 'hollow';
  view.self.canSnuff = 'b';
  view.players.push({ ...view.players[0]!, id: 'b', pos: { ...station, x: station.x + 0.2, yaw: 0, moving: false } });
  expect(chooseFocus(view, eye, 0, -0.83)).toEqual({ kind: 'snuff', target: 'b' });
});

test('a server-selected snuff wins even facing away, but never through a wall or twice', () => {
  const view = day();
  view.phase = 'night';
  view.self.side = 'hollow';
  const pos = { x: 3, z: 5.4, yaw: 0, moving: false };
  view.players.push({ ...view.players[0]!, id: 'b', pos });
  const here = { x: 3, y: 1.6, z: 6.3 };
  expect(chooseFocus(view, here, 0, 0)).toBeNull();
  view.self.canSnuff = 'b';
  expect(chooseFocus(view, here, 0, 0)).toEqual({ kind: 'snuff', target: 'b' });
  view.traces = [{ id: 'strands', x: 3, z: 5.1, taken: false, residue: 'eel-scale', heading: 0 }];
  expect(chooseFocus(view, here, 0, -0.95)).toEqual({ kind: 'snuff', target: 'b' });
  expect(chooseFocus(view, here, Math.PI, 0)).toEqual({ kind: 'snuff', target: 'b' });
  view.self.snuffUsed = true;
  expect(chooseFocus(view, here, 0, -0.95)).toEqual({ kind: 'trace', id: 'strands' });
  view.self.snuffUsed = false;
  pos.z = 7.6;
  view.traces = [];
  expect(chooseFocus(view, here, Math.PI, 0)).toBeNull();
});

test('night wisps see both lamp states and can still breathe after flickering', () => {
  const view = day();
  const lamp = LAMPS[0]!;
  view.self.status = 'snuffed';
  const here = { x: lamp.x, y: 2.2, z: lamp.z + 1 };
  expect(chooseFocus(view, here, 0, 0)).toBeNull();
  view.phase = 'night';
  expect(chooseFocus(view, here, 0, 0)).toEqual({ kind: 'lamp', id: lamp.id, lit: false });
  view.litLamps = [lamp.id];
  view.self.flickerUsed = true;
  expect(chooseFocus(view, here, 0, 0)).toEqual({ kind: 'lamp', id: lamp.id, lit: true });
  expect(chooseFocus(view, here, Math.PI, 0)).toBeNull();
});

test('flicker is free but lit-only and once per night; a breath costs embers and a charge', () => {
  const { target, controller, view, press, messages } = controls();
  const lamp = LAMPS[0]!;
  view.phase = 'night';
  Object.assign(view.self, { status: 'banished', x: lamp.x, z: lamp.z + 1, breathsLeft: 1, embers: EMBER_COST - 1 });
  controller.accept(view, null);
  function tap(code: string) {
    controller.update(0, view);
    press(code);
    target.dispatchEvent(Object.assign(new Event('keyup'), { code }));
  }
  tap('KeyE');
  tap('KeyF');
  expect(messages).toEqual([]);
  view.self.embers++;
  tap('KeyF');
  view.litLamps = [lamp.id];
  tap('KeyE');
  view.self.flickerUsed = true;
  tap('KeyE');
  tap('KeyF');
  view.self.breathsLeft = 0;
  tap('KeyF');
  view.litLamps = [];
  tap('KeyF');
  expect(messages).toEqual([
    { t: 'breathe', lamp: lamp.id, kind: 'kindle' },
    { t: 'flicker', lamp: lamp.id },
    { t: 'breathe', lamp: lamp.id, kind: 'draw' },
  ]);
  controller.dispose();
});

test('a wisp glides through the moot bell and can disable all camera bob and banking', () => {
  const { target, controller, view, press, camera, settings } = controls();
  view.self.status = 'snuffed';
  controller.accept(view, null);
  press('KeyD');
  controller.update(3 * INPUT_DT, view);
  expect(camera.rotation.z).toBeLessThan(0);
  const moot = { ...view, phase: 'moot' } as const;
  controller.accept(moot, view);
  settings.headBob = false;
  controller.update(3 * INPUT_DT, moot);
  const { x, y } = camera.position;
  controller.update(3 * INPUT_DT, moot);
  expect(camera.position.x).toBeGreaterThan(x);
  expect(camera.rotation.z).toBe(0);
  expect(camera.position.y).toBe(y);
  target.dispatchEvent(new Event('blur'));
  controller.update(3 * INPUT_DT, moot);
  const stopped = camera.position.x;
  controller.update(3 * INPUT_DT, moot);
  expect(camera.position.x).toBe(stopped);
  controller.dispose();
});

test('moot wisps send fractional inputs, reconcile a late ack and keep their gaze into night', () => {
  const { target, controller, view, press, camera, messages } = controls();
  view.self.status = 'banished';
  controller.accept(view, null);
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 190, movementY: -110 }));
  press('ArrowUp');
  controller.update(3 * INPUT_DT, view);
  const { x: pitch, y: yaw } = camera.rotation;
  const moot = { ...view, phase: 'moot' } as const;
  controller.accept(moot, view);
  controller.update(3 * INPUT_DT, moot);
  const moves = messages.filter(m => m.t === 'move');
  expect(moves[0]!.inputs[0]!.forward).toBeGreaterThan(0);
  expect(moves[0]!.inputs[0]!.forward).toBeLessThan(1);
  expect(moves[1]!.inputs[2]!.forward).toBeGreaterThan(moves[0]!.inputs[0]!.forward);
  const corrected = { ...moot, self: { ...view.self, x: 18, z: 23, ackSeq: 3 } };
  controller.accept(corrected, moot);
  controller.update(0, corrected);
  expect(camera.position.x).toBeCloseTo(18 + moves[1]!.inputs.reduce((x, input) =>
    x + stepMove({ x: 0, z: 0 }, input, true).x, 0));
  const night = { ...corrected, phase: 'night' } as const;
  controller.accept(night, corrected);
  controller.update(3 * INPUT_DT, night);
  expect(camera.rotation.x).toBe(pitch);
  expect(camera.rotation.y).toBe(yaw);
  expect(camera.position.z).toBeLessThan(23);
  expect(camera.position.y).toBeGreaterThan(2);
  controller.dispose();
});

test('settings clamp finite numbers, reject malformed fields and preserve valid swaps', () => {
  const saved = validateSettings({ quality: 'low', master: 0.4, keys: { role: 'KeyE', interact: 'KeyR' } });
  const result = validateSettings({
    quality: 'max', master: NaN, voice: -1, fov: 120, textScale: 0.25, sensitivity: 200,
    microphone: 'false', captions: false, keys: { forward: 'KeyR' },
  }, saved);
  expect(result).toMatchObject({ quality: 'low', master: 0.4, voice: 0, fov: 95, textScale: 1,
    sensitivity: 3, microphone: false, captions: false, keys: { forward: 'KeyW', interact: 'KeyR', role: 'KeyE' } });
  expect(validateSettings({ keys: { forward: 'w' } }, saved).keys.forward).toBe('KeyW');
});

function controls(touch = false) {
  const target = Object.assign(new EventTarget(), { innerWidth: 844, innerHeight: 390 });
  const view = day();
  const settings = validateSettings({ keys: { forward: 'ArrowUp' } });
  const messages: ClientMsg[] = [];
  const game = { view, settings, captured: true, touch, send: (msg: ClientMsg) => messages.push(msg) };
  const camera = new PerspectiveCamera();
  const controller = new Controller(game, camera, target as Window);
  controller.accept(view, null);
  controller.setOpen(false);
  controller.update(0, view);
  const press = (code: string) => target.dispatchEvent(Object.assign(new Event('keydown'), { code }));
  return { messages, view, controller, target, press, camera, settings };
}

test('touch capture needs no pointer lock and opening the interface gives the camera back', async () => {
  const control = new CameraCapture(null);
  expect(control.captured).toBe(false);
  expect(await control.capture()).toBe(true);
  expect(control.captured).toBe(true);
  control.release();
  expect(control.captured).toBe(false);
});

test('a saved quality wins over the first-visit touch default', () => {
  expect(initialSettings(true, null).quality).toBe('low');
  expect(initialSettings(false, null).quality).toBe('high');
  expect(initialSettings(true, { quality: 'medium' }).quality).toBe('medium');
  expect(initialSettings(true, { quality: 'bad' }).quality).toBe('low');
});

test('the thumbstick preserves partial speed, runs above 90% tilt and clamps diagonal speed', () => {
  const { controller, messages, view, camera } = controls(true);
  const { pad } = controller;
  pad.steer(0.5, 0);
  controller.update(INPUT_DT * 3, view);
  expect(camera.position.z).toBeCloseTo(eye.z - WALK_SPEED * INPUT_DT);
  pad.steer(0, 0.9);
  controller.update(INPUT_DT * 3, view);
  pad.steer(0.7, 0.6);
  controller.update(INPUT_DT * 3, view);
  pad.steer(1, 1);
  controller.update(INPUT_DT * 3, view);
  const moves = messages.filter(msg => msg.t === 'move');
  expect(moves[0]!.inputs[0]).toMatchObject({ forward: 0.5, right: 0, run: false });
  expect(moves[1]!.inputs[0]).toMatchObject({ forward: 0, right: 0.9, run: false });
  expect(moves[2]!.inputs[0]).toMatchObject({ forward: 0.7, right: 0.6, run: true });
  const delta = stepMove({ x: 0, z: 4 }, moves[3]!.inputs[0]!, false);
  expect(Math.hypot(delta.x, delta.z - 4)).toBeCloseTo(RUN_SPEED * INPUT_DT);
  controller.dispose();
});

test('opening the menu releases all pad actions and ignores steer, turn and press until closed', () => {
  const { controller, messages, view, camera } = controls(true);
  const { pad } = controller;
  pad.press('interact');
  pad.steer(1, 0);
  pad.turn(422, 0);
  controller.setOpen(true);
  pad.steer(0, 1);
  pad.turn(300, 0);
  pad.press('interact');
  controller.setOpen(false);
  controller.update(INPUT_DT * 3, view);
  expect(camera.rotation.y).toBeCloseTo(-Math.PI);
  expect(camera.position.z).toBeCloseTo(eye.z, 10);
  expect(messages.slice(0, 2)).toEqual([{ t: 'errand', active: true }, { t: 'errand', active: false }]);
  expect(messages[2]).toMatchObject({ t: 'move', inputs: Array(3).fill({ forward: 0, right: 0, run: false }) });
  controller.dispose();
});

test.each(['blur', 'disconnect', 'phase'])('%s clears held thumbstick and action state', cause => {
  const { controller, view, messages, target } = controls(true);
  controller.pad.press('interact');
  controller.pad.steer(1, 0);
  if (cause === 'blur') target.dispatchEvent(new Event('blur'));
  else {
    if (cause === 'disconnect') controller.disconnected();
    else controller.accept({ ...view, phase: 'moot' }, view);
    controller.accept(view, { ...view, phase: 'moot' });
  }
  controller.update(INPUT_DT * 3, view);
  controller.pad.press('interact');
  expect(messages[1]).toEqual({ t: 'errand', active: false });
  expect(messages[2]).toMatchObject({ t: 'move', inputs: Array(3).fill({ forward: 0, right: 0, run: false }) });
  expect(messages[3]).toEqual({ t: 'errand', active: true });
  controller.dispose();
});

test('a held action button keeps working and needs a fresh press to pick up a trace', () => {
  const { controller, messages, view } = controls(true);
  const { pad } = controller;
  pad.press('interact');
  view.traces = [{ ...station, z: eye.z, id: 'cord', taken: false, residue: 'beeswax', heading: 0 }];
  controller.update(0, view);
  pad.press('interact');
  expect(controller.focus).toEqual({ kind: 'errand' });
  expect(messages).toEqual([{ t: 'errand', active: true }]);
  pad.release('interact');
  controller.update(0, view);
  pad.press('interact');
  expect(messages.slice(1)).toEqual([{ t: 'errand', active: false }, { t: 'take-trace', id: 'cord' }]);
  controller.dispose();
});

test('the wisp pad flickers lit lamps and breathes on both lamp states', () => {
  const { controller, messages, view } = controls(true);
  const lamp = LAMPS[0]!;
  view.phase = 'night';
  Object.assign(view.self, { status: 'snuffed', x: lamp.x, z: lamp.z + 1, breathsLeft: 2, embers: EMBER_COST * 2 });
  controller.accept(view, null);
  const { pad } = controller;
  controller.update(0, view);
  pad.press('lantern');
  pad.release('lantern');
  view.litLamps = [lamp.id];
  controller.update(0, view);
  pad.press('interact');
  pad.press('lantern');
  expect(messages).toEqual([
    { t: 'breathe', kind: 'kindle', lamp: lamp.id },
    { t: 'flicker', lamp: lamp.id },
    { t: 'breathe', kind: 'draw', lamp: lamp.id },
  ]);
  controller.dispose();
});

test('blur releases a held errand, rebound movement and run even if no keyup arrives', () => {
  const { messages, view, controller, target, press } = controls();
  press('KeyE');
  press('ShiftLeft');
  press('ArrowUp');
  controller.update(INPUT_DT * 3, view);
  target.dispatchEvent(new Event('blur'));
  controller.update(INPUT_DT * 3, view);
  expect(messages.filter(m => m.t === 'errand').map(m => m.active)).toEqual([true, false]);
  const movement = messages.filter(m => m.t === 'move');
  expect(movement[0]?.inputs[0]).toMatchObject({ forward: 1, run: true });
  expect(movement[1]?.inputs[0]).toMatchObject({ forward: 0, run: false });
  controller.dispose();
});

test('a trace coming into reach does not steal held work, even across delayed server updates', () => {
  const { messages, view, controller, target, press } = controls();
  press('KeyE');
  view.traces = [{ x: eye.x, z: eye.z - 0.9, id: 'wax', taken: false, residue: 'beeswax', heading: 0 }];
  controller.update(INPUT_DT, view);
  expect(controller.focus).toEqual({ kind: 'errand' });
  view.players[0]!.working = true;
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 0, movementY: 520 }));
  controller.update(INPUT_DT, view);
  expect(controller.focus).toEqual({ kind: 'errand' });
  expect(messages).toEqual([{ t: 'errand', active: true }]);
  target.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyE' }));
  controller.update(0, view);
  expect(controller.focus).toEqual({ kind: 'trace', id: 'wax' });
  press('KeyE');
  expect(messages.slice(1)).toEqual([{ t: 'errand', active: false }, { t: 'take-trace', id: 'wax' }]);
  controller.dispose();
});

test('finishing work releases focus to the nearby trace without consuming the same press', () => {
  const { controller, view, press, messages } = controls();
  press('KeyE');
  view.traces = [{ x: eye.x, z: eye.z + 0.5, id: 'wax', taken: false, residue: 'beeswax', heading: 0 }];
  view.self.errand!.done = true;
  controller.update(0, view);
  expect(controller.focus).toEqual({ kind: 'trace', id: 'wax' });
  press('KeyE');
  expect(messages).toEqual([{ t: 'errand', active: true }, { t: 'errand', active: false }]);
  controller.dispose();
});

test('an errand survives looking away, ends once out of reach, and does not resume while the key is held', () => {
  const { messages, view, controller, target, press } = controls();
  const errands = () => messages.filter(m => m.t === 'errand').map(m => m.active);
  const steps = (count: number) => { for (let i = 0; i < count; i++) controller.update(INPUT_DT, view); };
  press('KeyE');
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 1500, movementY: 0 }));
  steps(1);
  expect(errands()).toEqual([true]);
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: -1500, movementY: 0 }));
  press('KeyS');
  steps(15);
  target.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyS' }));
  expect(errands()).toEqual([true, false]);
  press('ArrowUp');
  steps(15);
  expect(controller.focus).toEqual({ kind: 'errand' });
  target.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyE' }));
  expect(errands()).toEqual([true, false]);
  controller.dispose();
});

test('lantern and trace commands fire on press rather than repeating while held', () => {
  const { messages, view, controller, target, press } = controls();
  view.phase = 'night';
  view.traces = [{ ...station, id: 'scale', taken: false, residue: 'eel-scale', heading: 0 }];
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 0, movementY: 410 }));
  controller.update(INPUT_DT, view);
  press('KeyF');
  press('KeyF');
  press('KeyE');
  press('KeyE');
  expect(messages).toEqual([{ t: 'lantern', on: true }, { t: 'take-trace', id: 'scale' }]);
  controller.dispose();
});

test('looking at a searched patch shows it but pressing interact sends no claim', () => {
  const { target, controller, view, press, messages } = controls();
  view.self.errand = null;
  view.traces = [{ ...station, id: 'spent', taken: true }];
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 0, movementY: 410 }));
  controller.update(0, view);
  expect(controller.focus).toEqual({ kind: 'searched', id: 'spent' });
  press('KeyE');
  expect(messages).toEqual([]);
  controller.dispose();
});

test('moot suppresses movement and interaction but permits looking around', () => {
  const { messages, view, controller, target, press, camera } = controls();
  const moot = { ...view, phase: 'moot' } as const;
  controller.accept(moot, view);
  view.phase = 'moot';
  target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 120, movementY: 60 }));
  press('ArrowUp');
  press('KeyE');
  controller.update(0.08, moot);
  expect(messages).toEqual([]);
  expect(controller.focus).toBeNull();
  expect(camera.position.z).toBe(eye.z);
  expect(camera.rotation.y).toBeLessThan(0);
  controller.dispose();
});
