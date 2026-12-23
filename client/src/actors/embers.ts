import {
  DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  MathUtils, Mesh, ShaderMaterial, Vector3,
} from 'three';
import type { Camera } from 'three';
import { EMBER_COST, EMBERS_AFLOAT, MAX_SEATS } from '../../../shared/constants.ts';
import type { PlayerView, View } from '../../../shared/protocol.ts';

const capacity = MAX_SEATS * (EMBER_COST + 1) + 2 * EMBERS_AFLOAT;
const duration = 0.46;
const circle = 2 * Math.PI;
const emberHeight = (x: number, z: number, time: number) => 1.36 + Math.sin(x + z + time * 1.65) * 0.16;

/** Flames, orbiting seeds, free embers and collections all share one billboard batch. */
export function fenLights(camera: Camera) {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const centers = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
  const styles = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('centerSize', centers);
  geometry.setAttribute('style', styles);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 centerSize, style;
      varying vec2 p;
      varying vec4 seed;
      void main() {
        vec4 center = viewMatrix * vec4(centerSize.xyz,1.);
        center.xy += position.xy * centerSize.w;
        gl_Position = projectionMatrix * center;
        p = position.xy;
        seed = style;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec4 seed;
      void main() {
        float r = length(p);
        if (r > 1.) discard;
        float spirit = max(seed.z,0.);
        float wild = max(-seed.z,0.);
        float height = mix(.24,.43,spirit);
        float y = p.y / height;
        float x = p.x + seed.w*.065*y*y;
        float d = length(vec2(x*(7.+clamp(y,-.7,1.)*3.),y));
        float core = 1.-smoothstep(.69,1.,d);
        float halo = pow(1.-r,3.3);
        vec3 warmth = vec3(1.7,.43,.043);
        vec3 cold = vec3(.14,1.08,1.25);
        vec3 tint = mix(warmth,cold,seed.x);
        vec3 heart = mix(vec3(4.,2.1,.47),vec3(.84,2.4,2.1),seed.x);
        float fleck = 1.-smoothstep(.016,.047,length(p-vec2(.10*seed.w,.33+.29*spirit)));
        vec3 fire = mix(tint,heart,clamp(1.2-d,0.,1.));
        float ash = 0.;
        if (wild > 0.) {
          // Two cold cinders trail the warm floating core, distinguishing it
          // from a distant village lamp even at the lowest render scale.
          vec2 trail = p - vec2(.11*seed.w,-.36);
          ash = 1.-smoothstep(.035,.088,length(trail));
          ash += 1.-smoothstep(.019,.059,length(p-vec2(.21*seed.w,-.56)));
          fire = mix(fire,cold*1.4,clamp(ash + .48*smoothstep(.12,.5,r),0.,1.));
        }
        gl_FragColor = vec4(fire,seed.y*min(1.,core + halo*.84 + fleck*.95 + ash));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const point = new Vector3();
  const target = new Vector3();
  let count = 0;
  const gathers = Array.from({ length: EMBERS_AFLOAT }, () => ({ from: new Vector3(), age: duration, id: '' }));
  let nextGather = 0;

  function mote(pos: Vector3, radius: number, cold: number, alpha: number, flame: number, curl: number) {
    centers.setXYZW(count, pos.x, pos.y, pos.z, radius);
    styles.setXYZW(count, cold, alpha, flame, curl);
    count++;
  }

  function collect(previous: View, view: View, time: number) {
    for (const old of previous.embers) {
      let stillThere = false;
      for (const current of view.embers) {
        if (current.id === old.id && Math.hypot(current.x - old.x, current.z - old.z) < 1) {
          stillThere = true;
          break;
        }
      }
      if (stillThere) continue;
      // Resolve simultaneous collections by proximity among wisps whose count rose.
      let nearest = Infinity;
      let id = '';
      for (const p of view.players) {
        if (p.status === 'living' || !p.pos) continue;
        const mine = p.id === view.self.id;
        const held = mine ? view.self.embers : p.embers ?? 0;
        const before = mine ? previous.self.embers : previous.players.find(other => other.id === p.id)?.embers ?? 0;
        const distance = (old.x - p.pos.x) ** 2 + (old.z - p.pos.z) ** 2;
        if (held > before && distance < nearest) {
          id = p.id;
          nearest = distance;
        }
      }
      if (!id) continue;
      const gather = gathers[nextGather]!;
      nextGather = (nextGather + 1) % EMBERS_AFLOAT;
      gather.age = 0;
      gather.id = id;
      gather.from.set(old.x, emberHeight(old.x, old.z, time), old.z);
    }
  }

  function begin(view: View, previous: View | null, time: number, dt: number) {
    count = 0;
    if (view.self.status === 'living' || view.phase === 'over') {
      if (mesh.visible) for (const gather of gathers) gather.age = duration;
      mesh.visible = false;
      return;
    }
    if (previous && view !== previous && view.round === previous.round) collect(previous, view, time);
    for (const e of view.embers) {
      const wave = Math.sin(time * 2 + e.x + e.z);
      point.set(e.x, emberHeight(e.x, e.z, time), e.z);
      const distance = point.distanceTo(camera.position);
      const size = MathUtils.clamp(distance * 0.046, 0.42, 1.26);
      const fade = MathUtils.smoothstep(distance, 0.32, 1.1) * (1 - MathUtils.smoothstep(distance, 30, 48));
      if (fade > 0) mote(point, size, 0.23 + wave * 0.2, fade, -1, wave);
    }
    // The local orbit passes just inside the lower edge of the field of view.
    const projection = camera.projectionMatrix.elements;
    for (let i = 0; i < Math.min(view.self.embers, EMBER_COST); i++) {
      const a = time * 0.72 + i * circle / EMBER_COST;
      const side = i % 2 ? 1 : -1;
      const x = side * (0.57 + Math.floor(i / 2) * 0.115 + Math.cos(a) * 0.031);
      point.set(x * 0.38 / projection[0], (-0.54 + Math.sin(a) * 0.057) * 0.38 / projection[5], -0.38);
      point.applyMatrix4(camera.matrixWorld);
      mote(point, 0.018 / projection[5], 0.64, 0.57, 0, Math.sin(a));
    }
    for (const g of gathers) {
      if (g.age >= duration) continue;
      g.age += dt;
      const f = MathUtils.smoothstep(g.age, 0, duration);
      const mine = g.id === view.self.id;
      if (mine) target.set(-0.14, -0.075, -0.39).applyMatrix4(camera.matrixWorld);
      else {
        const owner = view.players.find(p => p.id === g.id)?.pos;
        if (!owner) continue;
        target.set(owner.x, 2.2, owner.z);
      }
      point.lerpVectors(g.from, target, f);
      point.y += Math.sin(f * Math.PI) * 0.33;
      const size = Math.min(0.4, point.distanceTo(camera.position) * 0.16);
      mote(point, size * (1 - f * 0.7), f, 1 - f * f, 0, Math.sin(f * circle));
    }
  }

  function spirit(p: PlayerView, pos: Vector3, time: number, fade: number) {
    const phase = time * 2 + p.seat;
    const y = 2.14 + Math.sin(phase) * 0.1;
    point.set(pos.x, y, pos.z);
    const distance = point.distanceTo(camera.position);
    const alpha = fade * MathUtils.smoothstep(distance, 0.45, 1.35);
    if (alpha === 0) return;
    mote(point, 0.63 + Math.sin(phase * 1.9) * 0.036, 1, alpha, 1, Math.sin(phase * 1.6));
    const held = Math.min(p.embers ?? 0, EMBER_COST);
    for (let i = 0; i < held; i++) {
      const a = phase * 0.82 + i * circle / held;
      const rear = Math.sin(a);
      point.set(pos.x + 0.36 * Math.cos(a), y + Math.sin(2 * a) * 0.06 + rear * 0.12, pos.z + 0.36 * rear);
      mote(point, MathUtils.clamp(distance * 0.013, 0.14, 0.28), 0.21, alpha, 0, rear);
    }
  }

  function finish() {
    mesh.visible = count > 0;
    if (!mesh.visible) return;
    geometry.instanceCount = count;
    centers.needsUpdate = styles.needsUpdate = true;
  }
  return { mesh, begin, spirit, finish };
}
