import {
  CanvasTexture, Color, Frustum, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, PointLight,
  ShaderMaterial, Sphere, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
} from 'three';
import type { Material, Object3D, PerspectiveCamera } from 'three';
import { LANTERN_OIL_SECONDS, MAX_SEATS } from '../../../shared/constants.ts';
import type { PlayerView, View } from '../../../shared/protocol.ts';
import { protectedByLamp } from '../../../shared/rules.ts';
import type { CreateActors } from '../contracts.ts';
import { fenLights } from './embers.ts';
import { haloTexture, hands } from './lantern.ts';
import { puppet } from './pose.ts';
import { separate } from './spacing.ts';
import { SnuffMotion } from './snuff.ts';

// All per-figure geometries and materials are local to one tree; the halo texture is shared.
function disposeTree(root: Object3D): void {
  const materials = new Set<Material>();
  const geometries = new Set<Mesh['geometry']>();
  root.traverse(obj => {
    if (obj instanceof Mesh) geometries.add(obj.geometry);
    if (obj instanceof Mesh || obj instanceof Sprite) materials.add(obj.material);
  });
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
  root.removeFromParent();
}

function label(name: string) {
  const canvas = document.createElement('canvas');
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '550 42px system-ui, sans-serif';
  canvas.width = Math.ceil(ctx.measureText(name).width) + 32;
  ctx.font = '550 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#09191b';
  ctx.strokeText(name, canvas.width / 2, 36);
  ctx.fillStyle = '#f4e4c5';
  ctx.fillText(name, canvas.width / 2, 36);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map: texture, depthWrite: false, fog: false }));
  return { sprite, texture, aspect: canvas.width / canvas.height };
}

/** A wave goes over the eyes as the last flame gutters; no wound or body. */
function waterVeil() {
  const age = { value: 0 };
  const edge = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { age, edge }, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `varying vec2 st;
      void main() { st = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `varying vec2 st;
      uniform float age, edge;
      void main() {
        float x = st.x * 13.;
        float wave = .04*sin(x+age*6.) + .012*sin(x*2.2-age*8.);
        float depth = smoothstep(.0,.57,age)*1.2 - .08 + wave - st.y;
        if (edge > 0.) {
          vec2 p = abs(st * 2. - 1.);
          float tide = .022*sin(st.y*14.+age*9.) + wave + .007*sin(st.x*63.-age*7.);
          depth = dot(p*p, p*p) - 1.17 + edge * (.5 + tide*2.6);
        }
        float rim = exp(-(edge > 0. ? 36. : 105.)*abs(depth));
        vec3 water = vec3(.003,.015,.018) + vec3(.09,.24,.21)*rim;
        float opacity = edge > 0. ? .9 * edge : .97 * (1.-smoothstep(.68,1.75,age));
        gl_FragColor = vec4(water, smoothstep(-.02,.04,depth)*opacity);
        #include <colorspace_fragment>
      }`,
  });
  const sheet = new Mesh(new PlaneGeometry(2, 2), material);
  sheet.frustumCulled = false;
  sheet.visible = false;
  sheet.renderOrder = 100;
  return { sheet, age, edge };
}

class Person {
  readonly root = new Group();
  readonly model;
  readonly tag;
  fade = 0;
  readonly pos: Vector3;
  readonly screen = new Vector3();
  halfWidth = 0;
  halfHeight = 0;
  depth = 0;

  constructor(readonly seat: number, readonly name: string) {
    this.model = puppet(seat);
    this.pos = this.model.root.position;
    this.tag = label(name);
    this.root.add(this.model.root, this.tag.sprite);
  }
}

export const createActors: CreateActors = (game, scene, camera) => {
  const halo = haloTexture();
  const people = new Map<string, Person>();
  const first = hands(halo);
  const lights = fenLights(camera);
  scene.add(lights.mesh);
  const veil = waterVeil();
  const snuff = new SnuffMotion();
  camera.add(first.rig, first.free, first.spark, veil.sheet);
  const handLight = new PointLight(0xffb559, 0, 5.2);
  const near = [new PointLight(0xffbc60, 0, 5), new PointLight(0xffbc60, 0, 5)];
  const contacts = new InstancedMesh(new PlaneGeometry(1.76, 1.45).rotateX(-Math.PI / 2), new MeshBasicMaterial({
    map: halo, color: 0x090704, transparent: true, opacity: 1.45, depthWrite: false,
  }), MAX_SEATS);
  contacts.frustumCulled = false;
  const contact = new Matrix4();
  scene.add(handLight, ...near, contacts);
  const flameColor = new Color(0xffb559);
  const coldColor = new Color(0x78cdda);
  const delta = new Vector3();
  const prior = new Vector3();
  const forward = new Vector3();
  const right = new Vector3();
  const cameraBody = { seat: 0, pos: camera.position };
  const bodies: (typeof cameraBody)[] = [];
  const tags: Person[] = [];
  let aimed: Person | null = null;
  const priority = (a: Person, b: Person) => Number(b === aimed) - Number(a === aimed) || a.depth - b.depth;
  const clip = new Matrix4();
  const frustum = new Frustum();
  const bounds = new Sphere(new Vector3(), 1.4);
  let frameParity = 0;
  const lastForward = new Vector3();
  let firstNear: Person | null;
  let secondNear: Person | null;
  let lastView: View | null = null;
  let time = 0;
  let stride = 0;
  let sway = 0;
  let tilt = 0;
  let work = 0;
  let gutter = 0;
  let drowning = false;
  const unsubscribe = game.onMessage(msg => {
    snuff.receive(msg);
    if (msg.t === 'event' && msg.event.kind === 'snuffed-you') {
      drowning = true;
      veil.age.value = 0;
      gutter = 0.5;
    }
  });

  function drop(id: string, actor: Person): void {
    actor.tag.texture.dispose();
    disposeTree(actor.root);
    people.delete(id);
  }

  function record(view: View, at: number): void {
    for (const [id, actor] of people) {
      const p = view.players.find(player => player.id === id);
      if (!p || p.seat !== actor.seat || p.name !== actor.name || id === view.self.id) drop(id, actor);
    }
    for (const p of view.players) {
      if (p.id === view.self.id) continue;
      let actor = people.get(p.id);
      if (!actor && p.pos) {
        actor = new Person(p.seat, p.name);
        people.set(p.id, actor);
        scene.add(actor.root);
      }
      actor?.model.record(p, view, at);
    }
    lastView = view;
  }

  function updateHands(dt: number, view: View, self: PlayerView | undefined): void {
    const wisp = view.self.status !== 'living';
    const roaming = view.phase === 'day' || view.phase === 'night';
    const reduced = game.settings.reducedFlicker;
    snuff.update(dt);
    if (drowning || snuff.water > 0) veil.age.value += dt;
    if (drowning && veil.age.value > 1.75) drowning = false;
    veil.edge.value = snuff.water;
    veil.sheet.visible = drowning || snuff.water > 0;
    first.spark.visible = snuff.flame > 0 && roaming && !wisp;
    gutter = Math.max(0, gutter - dt);
    first.rig.visible = roaming && (!wisp || gutter > 0);
    first.free.visible = roaming && !wisp;
    const lit = view.phase === 'night' && self?.lantern === true && view.self.oil > 0 && !wisp;
    handLight.visible = view.phase === 'night';
    handLight.intensity = 0;
    // A flying camera can get arbitrarily close to walls. Keep a soft,
    // range-limited fill without the singularity of a real point source.
    handLight.decay = wisp && gutter === 0 ? 0 : 2;
    if (handLight.visible && wisp && gutter === 0) {
      handLight.position.copy(camera.position);
      handLight.color.copy(coldColor);
      handLight.intensity = 0.36;
    }
    if (!first.rig.visible) return;
    const distance = Math.min(0.32, camera.position.distanceTo(prior));
    prior.copy(camera.position);
    stride += distance * 3.7;
    sway = Math.min(1, sway * Math.exp(-dt * 9) + distance * 4);
    tilt += (Math.min(0.15, Math.max(-0.15, forward.x * lastForward.z - forward.z * lastForward.x)) * 1.2 - tilt) * (1 - Math.exp(-dt * 13));
    lastForward.copy(forward);
    work += (Number(self?.working === true) - work) * (1 - Math.exp(-dt * 9));
    const bob = game.settings.headBob ? sway : 0;
    const perspective = camera as PerspectiveCamera;
    const f = Math.tan(perspective.fov * Math.PI / 360) / 0.727;
    const aspect = Math.min(1.25, perspective.aspect / 1.55);
    // A near-field view model keeps the metalwork clear of walls at collision distance.
    // During the victim's half-second gutter the camera has already gained
    // its longer wisp clipping plane. Keep the last flame in view as it dies.
    const rigDepth = wisp ? 2 : 1;
    const scale = f * 0.36 * rigDepth;
    first.rig.scale.setScalar(scale);
    first.free.scale.setScalar(scale);
    first.rig.position.set((0.46 * aspect + tilt * 0.21 + bob * 0.013 * Math.cos(stride)) * scale,
      (-0.425 + bob * 0.011 * Math.sin(2 * stride) + Math.sin(time * 1.9) * 0.004 - work * 0.048) * scale, -0.269 * rigDepth);
    first.rig.rotation.z = tilt + bob * 0.034 * Math.sin(stride) + 0.009 * Math.sin(time * 2.2);
    first.free.position.set((-0.415 * aspect + work * 0.2) * scale,
      (-0.42 + bob * Math.sin(stride) * 0.022 + work * (0.121 + 0.036 * Math.sin(time * 6.8))) * scale, -0.193 - work * 0.043);
    first.free.rotation.set(-0.16 + work * 0.17, -0.19, -0.28);
    first.closeOverFlame(snuff, scale);
    const pulse = first.light.update(time, lit || gutter > 0, view.self.oil / LANTERN_OIL_SECONDS, reduced, view.phase === 'night');
    if (lit || gutter > 0) {
      const strength = gutter > 0 ? gutter * 2 * (reduced ? 1 : 0.7 + 0.3 * Math.sin(time * 29)) : 1;
      handLight.color.copy(flameColor);
      handLight.intensity = 3.9 * pulse * strength;
      handLight.position.set(0.09, -0.06, -0.18).multiplyScalar(rigDepth);
      camera.localToWorld(handLight.position);
    } else if (first.spark.visible) {
      handLight.color.copy(flameColor);
      handLight.intensity = 0.54 * snuff.flame;
      handLight.position.copy(first.spark.position);
      camera.localToWorld(handLight.position);
    }
  }

  // Prioritise the seat in the sightline, then nearer names. These rectangles
  // are in projected coordinates, so FOV and text-scale changes are included.
  function arrangeNames(view: View) {
    tags.sort(priority);
    const moot = view.phase === 'moot';
    const voting = moot && !game.pointerLocked && view.self.status === 'living';
    const projection = camera.projectionMatrix.elements;
    const em = Math.max(16, Math.min(20, innerWidth * 0.01)) * game.settings.textScale;
    const inset = Math.max(12, Math.min(36, innerWidth * 0.02));
    const side = inset * 2 / innerWidth;
    const bottom = -1 + 2 * (inset + 5.5 * em) / innerHeight;
    const left = 1 - 2 * (inset + 13 * em) / innerHeight;
    const right = 1 - 2 * (inset + 10 * em) / innerHeight;
    for (let i = 0; i < tags.length; i++) {
      const actor = tags[i]!;
      const { sprite, aspect } = actor.tag;
      const focused = actor === aimed;
      const size = (0.079 + 0.026 * actor.depth) * game.settings.textScale * (focused ? 1.2 : 1);
      sprite.scale.set(aspect * size, size, 1);
      sprite.material.opacity *= moot && !focused ? 0.53 : 1;
      sprite.material.depthTest = !moot || view.self.status !== 'living';
      actor.halfHeight = projection[5] * size / (2 * actor.depth);
      actor.halfWidth = projection[0] * size * aspect / (2 * actor.depth);
      const screen = actor.screen.copy(sprite.position).add(actor.root.position).project(camera);
      const outer = voting ? 0.36 : 1;
      if (focused) screen.x = Math.max(actor.halfWidth - outer, Math.min(outer - actor.halfWidth, screen.x));
      else if (Math.abs(screen.x) + actor.halfWidth > outer) {
        sprite.visible = false;
        continue;
      }
      let top = 1;
      if (screen.x - actor.halfWidth < -0.4 + side) top = left;
      if (screen.x + actor.halfWidth > 0.36 - side) top = Math.min(top, right);
      const y = Math.max(bottom + actor.halfHeight, Math.min(top - actor.halfHeight, screen.y));
      if (top - bottom < 2 * actor.halfHeight || (!focused && Math.abs(y - screen.y) > 0.15)) {
        sprite.visible = false;
        continue;
      }
      if (focused || y !== screen.y) {
        screen.y = y;
        sprite.position.copy(screen).unproject(camera).sub(actor.root.position);
      }
      for (let j = 0; j < i; j++) {
        const front = tags[j]!;
        if (!front.tag.sprite.visible) continue;
        const horizontal = Math.abs(screen.x - front.screen.x) - actor.halfWidth - front.halfWidth;
        const vertical = Math.abs(screen.y - front.screen.y) - actor.halfHeight - front.halfHeight;
        const gap = Math.max(horizontal, vertical);
        if (gap <= 0) {
          sprite.visible = false;
          break;
        }
        sprite.material.opacity *= Math.min(1, gap / 0.018);
      }
    }
  }

  return {
    update(dt, view) {
      time += dt;
      const at = performance.now();
      lights.begin(view, lastView, time, dt);
      if (view !== lastView) record(view, at);
      camera.getWorldDirection(forward);
      right.set(-forward.z, 0, forward.x).normalize();
      tags.length = 0;
      aimed = null;
      let bestAim = 0.03;
      const moot = view.phase === 'moot';
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      frameParity ^= 1;
      let a = Infinity;
      let b = Infinity;
      firstNear = secondNear = null;
      contacts.count = 0;
      const castLight = game.settings.quality !== 'low';
      let self: PlayerView | undefined;
      // Separate at render time, not snapshot time: a fast runner can cover
      // almost a body width in the remote interpolation delay.
      bodies.length = 0;
      for (const p of view.players) {
        if (p.id === view.self.id) {
          self = p;
          cameraBody.seat = p.seat;
          if (p.status === 'living') bodies.push(cameraBody);
          continue;
        }
        const actor = people.get(p.id);
        if (!actor) continue;
        actor.model.sample(at);
        if (p.pos && p.status === 'living') bodies.push(actor);
      }
      for (const p of view.players) {
        const actor = people.get(p.id);
        if (!actor) continue;
        const { model, tag, pos } = actor;
        const spirit = p.status !== 'living';
        if (spirit && view.self.status === 'living') {
          actor.root.visible = false;
          continue;
        }
        actor.fade = Math.max(0, Math.min(1, actor.fade + dt * (p.pos ? 7 : -6)));
        if (p.status !== 'living' || moot) actor.root.position.set(0, 0, 0);
        else if (p.pos) separate(actor.root.position, actor, bodies, right, dt, model.workStep);
        bounds.center.set(pos.x, 1.18, pos.z).add(actor.root.position);
        actor.root.visible = actor.fade > 0 && frustum.intersectsSphere(bounds);
        if (!actor.root.visible) continue;
        model.root.visible = !spirit;
        if (!spirit) model.animate(p, time, dt, bounds.center.distanceToSquared(camera.position) > 144, p.seat % 2 === frameParity);
        model.material.opacity = actor.fade;
        if (model.material.transparent !== (actor.fade < 1)) {
          model.material.transparent = actor.fade < 1;
          model.material.needsUpdate = true;
        }
        if (!spirit) {
          contact.makeScale(actor.fade, 1, actor.fade).setPosition(bounds.center.x, 0.019, bounds.center.z);
          contacts.setMatrixAt(contacts.count++, contact);
        }
        if (spirit) lights.spirit(p, pos, time, actor.fade);
        tag.sprite.position.copy(pos);
        tag.sprite.position.y = spirit ? 2.67 : 1.73 * model.height + (view.phase === 'moot' ? 0.22 : 0.53);
        delta.copy(tag.sprite.position).add(actor.root.position).sub(camera.position);
        const distance = delta.length();
        // The cosmetic separation must never reveal a name across the edge of a lamp's pool.
        const recognised = view.phase !== 'night' || view.self.status !== 'living' || p.lantern ||
          (p.pos !== null && protectedByLamp(view.litLamps, p.pos));
        actor.depth = delta.dot(forward);
        tag.sprite.visible = recognised && (moot || distance < 8) && actor.depth > 0.1 && view.phase !== 'lobby';
        if (tag.sprite.visible) {
          tag.sprite.material.opacity = actor.fade * (moot ? 1 : Math.min(1, (8 - distance) * 1.6));
          tags.push(actor);
          if (moot && !spirit) {
            delta.subVectors(bounds.center, camera.position);
            const error = 1 - delta.dot(forward) / delta.length();
            if (error < bestAim) {
              aimed = actor;
              bestAim = error;
            }
          }
        }
        model.spill.w = 0;
        if (!model.lamp.visible || spirit) continue;
        delta.set(0, 0.19, 0).applyMatrix4(model.lamp.matrixWorld);
        model.root.localToWorld(delta);
        model.spill.set(delta.x, delta.y, delta.z, 1.15);
        if (!castLight || distance > 16) continue;
        if (distance < a) {
          b = a;
          secondNear = firstNear;
          a = distance;
          firstNear = actor;
        } else if (distance < b) {
          b = distance;
          secondNear = actor;
        }
      }
      lights.finish();
      if (tags.length) arrangeNames(view);
      for (let i = 0; i < near.length; i++) {
        const light = near[i]!;
        light.visible = castLight;
        if (!castLight) continue;
        const holder = i === 0 ? firstNear : secondNear;
        light.intensity = holder ? 3.6 * holder.fade : 0;
        if (holder) {
          const spill = holder.model.spill;
          light.position.set(spill.x, spill.y, spill.z);
          spill.w = 0;
        }
      }
      if (contacts.count) contacts.instanceMatrix.needsUpdate = true;
      updateHands(dt, view, self);
    },
    dispose() {
      unsubscribe();
      for (const [id, actor] of people) drop(id, actor);
      for (const light of [...near, handLight]) {
        light.removeFromParent();
        light.dispose();
      }
      contacts.dispose();
      disposeTree(contacts);
      disposeTree(lights.mesh);
      disposeTree(first.rig);
      disposeTree(first.free);
      disposeTree(first.spark);
      disposeTree(veil.sheet);
      halo.dispose();
    },
  };
};
