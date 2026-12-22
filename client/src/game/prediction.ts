import { stepMove } from '../../../shared/layout.ts';
import type { MoveInput, SelfView } from '../../../shared/protocol.ts';

type Position = { x: number; z: number };
type Authority = Pick<SelfView, 'x' | 'z' | 'ackSeq'>;

/** Fixed-step simulation and a separate, visually smoothed render position. */
export class Prediction {
  private pending: MoveInput[] = [];
  private acknowledged = 0;
  private wisp = false;
  private previous: Position = { x: 0, z: 0 };
  private offset = { x: 0, z: 0 };
  private seq = 0;
  current: Position = this.previous;
  readonly rendered = { x: 0, z: 0 };

  reset(self: Authority, wisp: boolean, newConnection = false): void {
    this.pending.length = 0;
    this.seq = newConnection ? self.ackSeq : Math.max(this.seq, self.ackSeq);
    this.acknowledged = self.ackSeq;
    this.wisp = wisp;
    this.current = this.previous = { x: self.x, z: self.z };
    this.rendered.x = self.x;
    this.rendered.z = self.z;
    this.offset.x = this.offset.z = 0;
  }

  step(forward: number, right: number, yaw: number, run: boolean): MoveInput {
    const input = { seq: ++this.seq, forward, right, yaw, run };
    this.previous = this.current;
    this.current = stepMove(this.current, input, this.wisp);
    this.pending.push(input);
    return input;
  }

  reconcile(self: Authority): void {
    if (self.ackSeq < this.acknowledged) return;
    this.acknowledged = self.ackSeq;
    this.seq = Math.max(this.seq, self.ackSeq);
    let count = 0;
    while (count < this.pending.length && this.pending[count]!.seq <= self.ackSeq) count++;
    if (count) this.pending.splice(0, count);
    let next: Position = self;
    for (const input of this.pending) next = stepMove(next, input, this.wisp);
    const dx = this.current.x - next.x;
    const dz = this.current.z - next.z;
    if (dx === 0 && dz === 0) return;
    this.current = next;
    if (dx * dx + dz * dz > 4) {
      this.previous = next;
      this.offset.x = this.offset.z = 0;
    } else {
      this.previous = { x: this.previous.x - dx, z: this.previous.z - dz };
      this.offset.x += dx;
      this.offset.z += dz;
    }
  }

  render(alpha: number, dt: number): Position {
    const decay = Math.exp(-16 * dt);
    this.offset.x *= decay;
    this.offset.z *= decay;
    this.rendered.x = this.previous.x * (1 - alpha) + this.current.x * alpha + this.offset.x;
    this.rendered.z = this.previous.z * (1 - alpha) + this.current.z * alpha + this.offset.z;
    return this.rendered;
  }
}
