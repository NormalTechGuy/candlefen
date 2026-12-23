import { MathUtils } from 'three';
import type { ServerMsg } from '../../../shared/protocol.ts';

/** Only a private confirmation starts the gesture. The side-wide snuffUsed flag is not evidence. */
export class SnuffMotion {
  private age = Infinity;
  reach = 0;
  grasp = 0;
  flame = 0;
  water = 0;

  receive(message: ServerMsg): void {
    if (message.t === 'event' && message.event.kind === 'you-snuffed') this.age = 0;
  }

  update(dt: number): void {
    if (!Number.isFinite(this.age)) return;
    const t = this.age += dt;
    this.reach = MathUtils.smoothstep(t, 0, 0.28) * (1 - MathUtils.smoothstep(t, 0.51, 0.86));
    this.grasp = MathUtils.smoothstep(t, 0.23, 0.43) * (1 - MathUtils.smoothstep(t, 0.58, 0.85));
    this.flame = MathUtils.smoothstep(t, 0, 0.11) * (1 - MathUtils.smoothstep(t, 0.26, 0.41));
    this.water = MathUtils.smoothstep(t, 0.38, 0.58) * (1 - MathUtils.smoothstep(t, 0.66, 1.28));
    if (t >= 1.28) this.age = Infinity;
  }
}
