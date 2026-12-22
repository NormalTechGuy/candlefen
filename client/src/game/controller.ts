import type { PerspectiveCamera } from 'three';
import { EYE_HEIGHT, INPUT_DT } from '../../../shared/constants.ts';
import type { MoveInput, View } from '../../../shared/protocol.ts';
import type { Action, Focus, Game } from '../contracts.ts';
import { chooseFocus } from './focus.ts';
import { Prediction } from './prediction.ts';

const roaming = (view: View) => view.phase === 'day' || view.phase === 'night';

export class Controller {
  private events = new AbortController();
  private keys = new Set<Action>();
  private prediction = new Prediction();
  private packet: MoveInput[] = [];
  private elapsed = 0;
  private clock = 0;
  private stride = 0;
  private bob = 0;
  private yaw = 0;
  private pitch = 0;
  private working = false;
  private open = true;
  private awaitingView = true;
  focus: Focus = null;

  constructor(private game: Pick<Game, 'view' | 'settings' | 'pointerLocked' | 'send'>,
    private camera: PerspectiveCamera, target: Window = window) {
    const opts = { signal: this.events.signal };
    target.addEventListener('blur', this.release, opts);
    target.addEventListener('keydown', this.down, opts);
    target.addEventListener('keyup', this.up, opts);
    target.addEventListener('mousemove', (event) => {
      if (this.open || !game.pointerLocked) return;
      const scale = 0.002 * game.settings.sensitivity;
      this.yaw = (this.yaw - event.movementX * scale) % (Math.PI * 2);
      this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch - event.movementY * scale));
    }, opts);
  }

  setOpen(open: boolean): void {
    this.open = open;
    if (open) this.release();
  }

  release = (): void => {
    this.keys.clear();
    this.stopWorking();
  };

  private stopWorking(): void {
    if (this.working) this.game.send({ t: 'errand', active: false });
    this.working = false;
  }

  private down = (event: KeyboardEvent): void => {
    const { view, settings } = this.game;
    if (this.open || this.awaitingView || !view || !roaming(view) || event.defaultPrevented) return;
    const element = event.target as HTMLElement | null;
    if (element?.isContentEditable || element?.tagName === 'INPUT' || element?.tagName === 'TEXTAREA') return;
    const action = (Object.keys(settings.keys) as Action[]).find(key => settings.keys[key] === event.code);
    if (!action || action === 'chat' || action === 'role' || action === 'menu') return;
    event.preventDefault();
    if (event.repeat || this.keys.has(action)) return;
    this.keys.add(action);
    if (action === 'lantern' && view.phase === 'night' && view.self.status === 'living') {
      const me = view.players.find(p => p.id === view.self.id);
      if (me) this.game.send({ t: 'lantern', on: !me.lantern });
    }
    if (action !== 'interact') return;
    const f = this.focus;
    if (f?.kind === 'errand') {
      this.working = true;
      this.game.send({ t: 'errand', active: true });
    } else if (f?.kind === 'trace') this.game.send({ t: 'take-trace', id: f.id });
    else if (f?.kind === 'snuff') this.game.send({ t: 'snuff', target: f.target });
    else if (f?.kind === 'lamp') this.game.send({ t: 'flicker', lamp: f.id });
  };

  private up = (event: KeyboardEvent): void => {
    const bindings = this.game.settings.keys;
    for (const key of this.keys) {
      if (event.code !== bindings[key]) continue;
      this.keys.delete(key);
      if (key === 'interact') this.stopWorking();
    }
  };

  disconnected(): void {
    this.release();
    this.focus = null;
    this.awaitingView = true;
  }

  accept(view: View, previous: View | null): void {
    const { self } = view;
    if (!previous || this.awaitingView || previous.phase !== view.phase || previous.self.status !== self.status) {
      this.release();
      this.focus = null;
      this.packet = [];
      this.elapsed = this.bob = 0;
      this.prediction.reset(self, self.status !== 'living', this.awaitingView);
      this.awaitingView = false;
      const pos = view.players.find(p => p.id === self.id)?.pos;
      this.yaw = pos?.yaw ?? Math.atan2(self.x, self.z);
      this.pitch = 0;
    } else if (roaming(view)) this.prediction.reconcile(self);
  }

  update(dt: number, view: View): void {
    if (this.awaitingView || view.phase === 'lobby' || view.phase === 'over') return;
    this.clock += dt;
    const wisp = view.self.status !== 'living';
    const sim = this.prediction;
    const keys = this.keys;
    if (roaming(view)) {
      this.elapsed += dt;
      const forward = Number(keys.has('forward')) - Number(keys.has('back'));
      const right = Number(keys.has('right')) - Number(keys.has('left'));
      let distance = 0;
      while (this.elapsed >= INPUT_DT) {
        this.elapsed -= INPUT_DT;
        const old = sim.current;
        this.packet.push(sim.step(forward, right, this.yaw, keys.has('run')));
        distance += Math.hypot(sim.current.x - old.x, sim.current.z - old.z);
        if (this.packet.length === 3) {
          this.game.send({ t: 'move', inputs: this.packet });
          this.packet = [];
        }
      }
      if (!wisp && this.game.settings.headBob) {
        this.stride += distance * 3.7;
        this.bob = Math.min(1, this.bob * Math.exp(-10 * dt) + distance * 4);
      } else this.bob = 0;
    }
    const pos = sim.render(this.elapsed / INPUT_DT, dt);
    const height = wisp ? 2.18 + 0.08 * Math.sin(this.clock * 1.8) : view.phase === 'moot' ? 1.28 : EYE_HEIGHT;
    this.camera.position.set(pos.x, height + this.bob * 0.022 * Math.sin(this.stride * 2), pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, this.bob * 0.004 * Math.sin(this.stride), 'YXZ');
    this.focus = chooseFocus(view, this.camera.position, this.yaw, this.pitch);
    if (this.focus?.kind !== 'errand') this.stopWorking();
  }

  dispose(): void {
    this.release();
    this.events.abort();
  }
}
