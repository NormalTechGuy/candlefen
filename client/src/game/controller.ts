import type { PerspectiveCamera } from 'three';
import { EMBER_COST, EYE_HEIGHT, INPUT_DT } from '../../../shared/constants.ts';
import type { MoveInput, View } from '../../../shared/protocol.ts';
import type { Action, Focus, Game, Pad } from '../contracts.ts';
import { chooseFocus } from './focus.ts';
import { Prediction } from './prediction.ts';

const roaming = (view: View) => view.phase === 'day' || view.phase === 'night' ||
  (view.phase === 'moot' && view.self.status !== 'living');
const acceleration = 9 * INPUT_DT;
const approach = (speed: number, goal: number) => speed + Math.max(-acceleration, Math.min(acceleration, goal - speed));

export class Controller {
  private events = new AbortController();
  private keys = new Set<Action>();
  private stickForward = 0;
  private stickRight = 0;
  private stickRun = false;
  readonly pad: Pad;
  private prediction = new Prediction();
  private packet: MoveInput[] = [];
  private elapsed = 0;
  private clock = 0;
  private stride = 0;
  private bob = 0;
  private glideForward = 0;
  private glideRight = 0;
  private bank = 0;
  private yaw = 0;
  private pitch = 0;
  private working = false;
  private open = true;
  private awaitingView = true;
  private readonly handNear: number;
  focus: Focus = null;

  constructor(private game: Pick<Game, 'view' | 'settings' | 'captured' | 'touch' | 'send'>,
    private camera: PerspectiveCamera, target: Window = window) {
    this.handNear = camera.near;
    const opts = { signal: this.events.signal };
    target.addEventListener('blur', this.release, opts);
    target.addEventListener('keydown', this.down, opts);
    target.addEventListener('keyup', this.up, opts);
    if (!game.touch) target.addEventListener('mousemove', event => {
      if (!this.open && game.captured) this.turn(event.movementX, event.movementY, 0.002);
    }, opts);
    this.pad = {
      steer: (forward, right) => {
        if (this.open || this.awaitingView || !game.view || !roaming(game.view)) return;
        this.stickForward = forward;
        this.stickRight = right;
        this.stickRun = forward * forward + right * right > 0.9 ** 2;
      },
      turn: (dx, dy) => {
        if (this.open || this.awaitingView || !game.captured) return;
        this.turn(dx, dy, 2 * Math.PI / Math.max(target.innerWidth, target.innerHeight));
      },
      press: action => {
        const view = game.view;
        if (!this.open && !this.awaitingView && view && roaming(view)) this.press(action, view);
      },
      release: action => {
        if (!this.open) this.lift(action);
      },
    };
  }

  private turn(dx: number, dy: number, radiansPerPixel: number): void {
    const scale = radiansPerPixel * this.game.settings.sensitivity;
    this.yaw = (this.yaw - dx * scale) % (Math.PI * 2);
    this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch - dy * scale));
  }

  setOpen(open: boolean): void {
    this.open = open;
    if (open) this.release();
  }

  release = (): void => {
    this.keys.clear();
    this.stickForward = this.stickRight = 0;
    this.stickRun = false;
    this.glideForward = this.glideRight = this.bank = 0;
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
    if (view.phase === 'moot' && action === 'interact') return;
    event.preventDefault();
    if (!event.repeat) this.press(action, view);
  };

  private press(action: Action, view: View): void {
    if (this.keys.has(action)) return;
    this.keys.add(action);
    const f = this.focus;
    if (view.self.status !== 'living') {
      if (view.phase !== 'night' || f?.kind !== 'lamp') return;
      if (action === 'interact' && f.lit && !view.self.flickerUsed) {
        this.game.send({ t: 'flicker', lamp: f.id });
      } else if (action === 'lantern' && view.self.embers >= EMBER_COST && view.self.breathsLeft > 0) {
        this.game.send({ t: 'breathe', lamp: f.id, kind: f.lit ? 'draw' : 'kindle' });
      }
      return;
    }
    if (action === 'lantern' && view.phase === 'night') {
      const me = view.players.find(p => p.id === view.self.id);
      if (me) this.game.send({ t: 'lantern', on: !me.lantern });
    }
    if (action !== 'interact') return;
    if (f?.kind === 'errand') {
      this.working = true;
      this.game.send({ t: 'errand', active: true });
    } else if (f?.kind === 'trace') this.game.send({ t: 'take-trace', id: f.id });
    else if (f?.kind === 'snuff') this.game.send({ t: 'snuff', target: f.target });
  }

  private lift(action: Action): void {
    if (this.keys.delete(action) && action === 'interact') this.stopWorking();
  }

  private up = (event: KeyboardEvent): void => {
    const bindings = this.game.settings.keys;
    for (const key of this.keys) {
      if (event.code === bindings[key]) this.lift(key);
    }
  };

  disconnected(): void {
    this.release();
    this.focus = null;
    this.awaitingView = true;
  }

  accept(view: View, previous: View | null): void {
    const { self } = view;
    // A wisp keeps flying through the bell, without losing held controls or resetting its gaze.
    const flying = self.status !== 'living' && previous && roaming(previous) && roaming(view);
    if (!previous || this.awaitingView || previous.round !== view.round || previous.self.status !== self.status ||
        (!flying && previous.phase !== view.phase)) {
      this.release();
      this.focus = null;
      this.packet = [];
      this.elapsed = this.bob = 0;
      this.prediction.reset(self, self.status !== 'living', this.awaitingView);
      // Wisps phase through structures: clip the lamp glass and wall faces
      // before they fill the lens. The living need their hands much closer.
      const near = self.status === 'living' ? this.handNear : 0.34;
      if (this.camera.near !== near) {
        this.camera.near = near;
        this.camera.updateProjectionMatrix();
      }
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
      const steering = this.stickForward !== 0 || this.stickRight !== 0;
      const forward = steering ? this.stickForward : Number(keys.has('forward')) - Number(keys.has('back'));
      const right = steering ? this.stickRight : Number(keys.has('right')) - Number(keys.has('left'));
      const run = steering ? this.stickRun : keys.has('run');
      let distance = 0;
      while (this.elapsed >= INPUT_DT) {
        this.elapsed -= INPUT_DT;
        const old = sim.current;
        if (wisp) {
          // Accelerate the same analogue inputs we send, so replay needs no private velocity state.
          this.glideForward = approach(this.glideForward, forward);
          this.glideRight = approach(this.glideRight, right);
          this.packet.push(sim.step(this.glideForward, this.glideRight, this.yaw, false));
        } else {
          this.packet.push(sim.step(forward, right, this.yaw, run));
          distance += Math.hypot(sim.current.x - old.x, sim.current.z - old.z);
        }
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
    let height = view.phase === 'moot' ? 1.28 : EYE_HEIGHT;
    let roll = this.bob * 0.004 * Math.sin(this.stride);
    if (wisp) {
      height = 2.18;
      if (this.game.settings.headBob) {
        this.bank += (-this.glideRight * 0.026 - this.bank) * (1 - Math.exp(-dt * 7));
        height += 0.052 * Math.sin(this.clock * 1.8);
        roll = this.bank;
      } else this.bank = 0;
    }
    this.camera.position.set(pos.x, height + this.bob * 0.022 * Math.sin(this.stride * 2), pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, roll, 'YXZ');
    this.focus = chooseFocus(view, this.camera.position, this.yaw, this.pitch, this.working);
    if (this.focus?.kind !== 'errand') this.stopWorking();
  }

  dispose(): void {
    this.release();
    this.events.abort();
  }
}
