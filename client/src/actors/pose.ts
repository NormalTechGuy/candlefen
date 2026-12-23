import { MathUtils, Vector3 } from 'three';
import { INTERACT_REACH } from '../../../shared/constants.ts';
import { PLACES, seatPosition, STATION_TABLES } from '../../../shared/layout.ts';
import type { PlayerView, View } from '../../../shared/protocol.ts';
import { makeFolk } from './folk.ts';

type Sample = { at: number; pos: NonNullable<PlayerView['pos']> };
const down = new Vector3(0, -1, 0);
const aim = new Vector3();
const shortTurn = (delta: number) => Math.atan2(Math.sin(delta), Math.cos(delta));

export function puppet(seat: number) {
  const { root, hips, body, limbs, hood, height, material, lamp, wick, silhouette, lanternCount, spill } = makeFolk(seat);
  const holder = limbs[0]!;
  let skipped = 0;
  let posed = false;
  const samples: Sample[] = [];
  let phase = '';
  let status = '';
  let yaw = 0;
  let pace = seat;
  let speed = 0;
  let effort = 0;
  let turn = 0;
  let ballotYaw: number | null = null;
  let stationYaw: number | null = null;
  let standingWork = 0;
  let inHand = 0;
  const workStep = new Vector3();
  let pointing = 0;
  let moving = false;

  function record(p: PlayerView, view: View, at: number): void {
    const pos = p.pos;
    if (!pos) {
      samples.length = 0;
      return;
    }
    const last = samples.at(-1);
    if (!last || last.at < at - 500 || (view.phase !== phase && p.status === 'living') || p.status !== status ||
        Math.hypot(pos.x - last.pos.x, pos.z - last.pos.z) > 3) {
      samples.length = 0;
      root.position.set(pos.x, 0, pos.z);
      root.rotation.y = yaw = pos.yaw;
      speed = pointing = effort = inHand = 0;
      posed = false;
    }
    phase = view.phase;
    status = p.status;
    samples.push({ at, pos });
    if (samples.length > 6) samples.shift();
    stationYaw = null;
    workStep.set(0, 0, 0);
    if (p.working) {
      for (const place of PLACES) {
        const { station } = place;
        if (!station || Math.hypot(pos.x - station.x, pos.z - station.z) > INTERACT_REACH) continue;
        const table = STATION_TABLES.find(item => item.place === place.id)!;
        const dx = MathUtils.clamp(pos.x, table.x0, table.x1) - pos.x;
        const dz = MathUtils.clamp(pos.z, table.z0, table.z1) - pos.z;
        const distance = Math.hypot(dx, dz);
        stationYaw = Math.atan2(pos.x - station.x, pos.z - (table.z0 + table.z1) / 2);
        standingWork = MathUtils.smoothstep(distance, 0.81, 1.12);
        // The common separation solver checks this step against walls and
        // the bench, and caps the total visual offset, including neighbours.
        const step = MathUtils.clamp(distance - 0.42, 0, 0.32) * (1 - standingWork);
        workStep.set(dx, 0, dz).setLength(step);
        break;
      }
    }
    ballotYaw = null;
    const vote = view.ballots[p.id];
    if (phase === 'moot' && vote) {
      const target = vote === 'empty-chair' ? null : view.players.find(player => player.id === vote);
      const place = target?.pos ?? (target ? seatPosition(target.seat, view.seats) : { x: 5.83, z: 0 });
      ballotYaw = Math.atan2(pos.x - place.x, pos.z - place.z);
    }
  }

  function sample(at: number) {
    const now = at - 120;
    while (samples.length >= 2 && samples[1]!.at <= now) samples.shift();
    const first = samples[0];
    const second = samples[1];
    if (first) {
      const a = first.pos;
      const b = second?.pos ?? a;
      const f = second ? Math.max(0, (now - first.at) / (second.at - first.at)) : 0;
      root.position.set(a.x + (b.x - a.x) * f, 0, a.z + (b.z - a.z) * f);
      yaw = a.yaw + shortTurn(b.yaw - a.yaw) * f;
      moving = b.moving;
    }
  }

  function animate(p: PlayerView, time: number, dt: number, distant: boolean, skip: boolean): void {
    const lit = p.lantern && phase !== 'moot';
    const start = lit ? 0 : lanternCount;
    root.geometry.setDrawRange(start, (distant ? silhouette : Infinity) - start);
    if (distant && skip && posed && lamp.visible === lit) {
      skipped = dt;
      return;
    }
    dt += skipped;
    skipped = 0;
    posed = true;
    const seated = phase === 'moot';
    const blend = 1 - Math.exp(-dt * 11);
    turn = shortTurn((stationYaw ?? yaw) - root.rotation.y);
    root.rotation.y += turn * blend;
    speed += (Number(moving && !seated) - speed) * blend;
    effort += (Number(p.working && !seated) - effort) * blend;
    inHand += (standingWork * Number(p.working && !seated) - inHand) * blend;
    const bench = effort - inHand;
    pointing += (Number(ballotYaw !== null) - pointing) * blend;
    pace += dt * speed * 10.2;
    const step = Math.sin(pace) * speed;
    const breath = Math.sin(time * 1.93 + seat * 4);
    const hammer = Math.sin(time * 6.8 + seat);
    // Lower the hip as the support leg reaches forward; the sole stays on the boards.
    hips.position.y = seated ? 0.515 : height * (0.419 + 0.4 * Math.cos(step * 0.52));
    body.position.y = breath * 0.006;
    body.rotation.set(-0.06 * speed - bench * (0.29 + 0.085 * hammer) - inHand * 0.09,
      step * 0.076 + inHand * 0.16 * hammer, 0.012 * breath + step * 0.036 + 0.064 * hammer * effort);
    hood.rotation.set(0.023 * breath - effort * 0.19, Math.max(-0.59, Math.min(0.59, turn)) + Math.sin(time * 0.87 + seat) * 0.08,
      0.024 * Math.sin(time * 1.4 + seat));
    const angle = shortTurn((ballotYaw ?? yaw) - root.rotation.y);
    hood.rotation.y += Math.max(-0.6, Math.min(0.6, angle)) * pointing;
    for (const { sign, shoulder, elbow, hip, knee, index } of limbs) {
      const stride = step * sign;
      const lift = Math.max(0, Math.cos(pace) * sign) * speed;
      hip.rotation.x = seated ? 1.57 : stride * 0.52 + lift * 0.33;
      knee.rotation.x = seated ? -1.6 : -hip.rotation.x;
      knee.scale.y = seated ? 1.22 / height : 1 - 0.12 * lift;
      const holding = p.lantern && sign === -1;
      // Push down in alternating strokes at a bench. Further away, bring
      // the fists up to chest height and twist the work between the hands.
      const stroke = sign * hammer;
      shoulder.rotation.set(seated ? 0.33 : holding ? 0.32 :
        bench * (0.94 + stroke * 0.26) + inHand * (1.05 + stroke * 0.28) - stride * 0.38,
        seated ? sign * 0.43 : sign * (0.14 * bench + 0.63 * inHand),
        sign * (holding ? 0.33 : 0.145 + breath * 0.02 + inHand * (0.18 + 0.13 * hammer)));
      elbow.rotation.x = seated ? 0.95 : holding ? 0.96 :
        0.23 + bench * (0.53 + stroke * 0.19) + inHand * (1.24 - stroke * 0.42);
      elbow.rotation.y = sign * inHand * 0.4;
      if (inHand > 0.01) {
        const fist = sign < 0 ? wick.position : aim;
        fist.set(0, -0.296, -0.016).applyQuaternion(elbow.quaternion).add(elbow.position)
          .applyQuaternion(shoulder.quaternion).add(shoulder.position);
      }
      const gesture = pointing > 0.005 && sign === (angle > 0 ? -1 : 1);
      index.scale.setScalar(gesture && pointing > 0.5 ? 1 : 0);
      if (gesture) {
        aim.set(-Math.sin(angle), -0.16, -Math.cos(angle)).normalize();
        shoulder.quaternion.slerp(targetRotation.setFromUnitVectors(down, aim), pointing);
        elbow.rotation.x *= 1 - pointing;
      }
    }
    if (inHand > 0.01) {
      aim.sub(wick.position);
      wick.scale.set(inHand, aim.length() * inHand, inHand);
      wick.quaternion.setFromUnitVectors(down, aim.normalize());
    } else wick.scale.setScalar(0);
    lamp.visible = lit;
    if (lit) {
      // Hang from the fist, counter-rotating the shoulder and elbow.
      lamp.quaternion.copy(holder.shoulder.quaternion).multiply(holder.elbow.quaternion).invert();
      lamp.rotateX(0.07 * step);
      lamp.position.set(0, -0.376, 0).applyQuaternion(lamp.quaternion);
      lamp.position.y -= 0.295;
    }
    hips.updateMatrixWorld();
  }
  const targetRotation = root.quaternion.clone();
  return { root, record, sample, animate, material, lamp, height, spill, workStep };
}
