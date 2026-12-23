import {
  AdditiveBlending, CanvasTexture, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Sprite, SpriteMaterial,
} from 'three';
import { Carving } from './carving.ts';
import type { SnuffMotion } from './snuff.ts';

const brass = 0xbb8948;
const bronze = 0x664328;
const black = 0x32281e;

export function haloTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, '#ffffffff');
  glow.addColorStop(0.28, '#ffffff62');
  glow.addColorStop(0.64, '#ffffff14');
  glow.addColorStop(1, '#ffffff00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

export function flame(halo: CanvasTexture, cold: boolean) {
  const root = new Group();
  const color = cold ? new Color(1.2, 3, 3.1) : new Color(5, 2.3, 0.45);
  const tongue = new Mesh(new CylinderGeometry(0.001, 0.024, 0.087, 7), new MeshBasicMaterial({ color }));
  const heart = new Mesh(new CylinderGeometry(0.024, 0.012, 0.031, 7), tongue.material);
  tongue.position.y = 0.072;
  heart.position.y = 0.015;
  const glow = new Sprite(new SpriteMaterial({
    map: halo, color: cold ? 0x8fe4f4 : 0xff982f, blending: AdditiveBlending, depthWrite: false,
  }));
  glow.position.y = 0.046;
  glow.scale.setScalar(0.47);
  root.add(tongue, heart, glow);
  return { root, tongue, glow };
}

export function lanternFrame() {
  const frame = new Carving();
  frame.shell(black, [[0, 0.083, 0.083], [0.012, 0.102, 0.102], [0.028, 0.097, 0.097], [0.037, 0.086, 0.086]], 12);
  frame.shell(brass, [[0.019, 0.102, 0.102], [0.026, 0.102, 0.102]], 12);
  frame.shell(bronze, [[0.099, 0.092, 0.092], [0.11, 0.096, 0.096], [0.118, 0.07, 0.07]], 12);
  frame.shell(brass, [[0.115, 0.027, 0.027], [0.128, 0.026, 0.026]], 8);
  frame.rod(black, [0, 0.124, 0], [0, 0.141, 0], 0.008);
  frame.shell(bronze, [[0.257, 0.11, 0.11], [0.271, 0.103, 0.103], [0.309, 0.041, 0.041], [0.321, 0.043, 0.043]], 12);
  frame.shell(brass, [[0.252, 0.111, 0.111], [0.26, 0.111, 0.111]], 12);
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) frame.rod(brass, [s * 0.064, 0.022, t * 0.062], [s * 0.067, 0.258, t * 0.068], 0.007);
    frame.rod(black, [s * 0.094, 0.224, 0], [s * 0.091, 0.345, 0], 0.009);
    frame.rod(black, [s * 0.091, 0.345, 0], [s * 0.045, 0.376, 0], 0.009);
    frame.knob(brass, s * 0.09, 0.232, 0, 0.018, 0.018, 0.014);
  }
  frame.rod(bronze, [-0.048, 0.376, 0], [0.048, 0.376, 0], 0.017);
  return frame;
}

function lantern(material: MeshLambertMaterial, halo: CanvasTexture) {
  const root = lanternFrame().mesh(material);
  const fire = flame(halo, false);
  fire.root.position.y = 0.14;
  root.add(fire.root);
  const oil = new Mesh(new CylinderGeometry(0.079, 0.079, 1, 12), new MeshBasicMaterial({ color: 0xeb9232 }));
  root.add(oil);
  const glass = new Mesh(new CylinderGeometry(0.083, 0.083, 0.218, 12, 1, true), new MeshLambertMaterial({
    transparent: true, opacity: 0.115, color: 0x56645d, depthWrite: false,
  }));
  glass.position.y = 0.144;
  root.add(glass);
  const graduations = new Carving();
  for (let i = 0; i <= 4; i++) {
    const y = 0.037 + i * 0.015;
    graduations.rod(black, [-0.057, y, 0.066], [-0.037 + (i % 2 ? 0 : 0.016), y, 0.086], 0.0028);
  }
  root.add(graduations.mesh(material));
  const smoke = new Sprite(new SpriteMaterial({ map: halo, color: 0x868076, depthWrite: false }));
  root.add(smoke);
  let burning = false;
  let extinguished = -Infinity;
  return {
    root,
    update(time: number, lit: boolean, fraction: number, reduced: boolean, night: boolean) {
      if (burning && !lit) extinguished = time;
      burning = lit;
      const age = time - extinguished;
      smoke.visible = night && !lit && age < 1.3;
      if (smoke.visible) {
        smoke.position.set(Math.sin(age * 5) * 0.013, 0.155 + age * 0.078, 0);
        smoke.scale.set(0.027 + age * 0.059, 0.071 + age * 0.092, 1);
        smoke.material.opacity = 0.48 * (1 - age / 1.3);
      }
      oil.material.color.setHex(lit ? 0xeb9232 : night ? 0x704325 : 0xb67a40);
      glass.material.opacity = lit ? 0.025 : 0.115;
      oil.scale.y = 0.062 * fraction;
      oil.position.y = 0.035 + oil.scale.y / 2;
      oil.visible = fraction > 0;
      fire.root.visible = lit;
      const pulse = reduced ? 1 : 1 + Math.sin(time * 12) * 0.055 + Math.sin(time * 23) * 0.075;
      fire.root.scale.y = pulse;
      fire.tongue.rotation.z = Math.sin(time * 6) * 0.15;
      fire.glow.material.opacity = 0.76 * pulse;
      return pulse;
    },
  };
}

export function hands(halo: CanvasTexture) {
  const material = new MeshLambertMaterial({ vertexColors: true, emissive: 0x20140c });
  // The near-field rig is smaller than the world model. Keep inverse-square
  // lights from blowing out the knuckles when the flame is close to the lens.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 limit = diffuseColor.rgb * vec3(1.8,1.4,1.1) + totalEmissiveRadiance;
      outgoingLight = limit * outgoingLight / (limit + outgoingLight) + diffuseColor.rgb * .026;
      #include <opaque_fragment>`);
  };
  const rig = new Group();
  const light = lantern(material, halo);
  light.root.rotation.y = -0.31;
  rig.add(light.root);
  const forearm = new Carving();
  forearm.rod(0x634535, [0.23, -0.068, 0.38], [0.155, 0.241, 0.112], 0.098, 0.066, 10);
  forearm.rod(0x987047, [0.179, 0.153, 0.196], [0.155, 0.24, 0.112], 0.083, 0.078, 10);
  forearm.rod(bronze, [0.164, 0.209, 0.142], [0.16, 0.223, 0.124], 0.084, 0.081, 10);
  forearm.rod(bronze, [0.177, 0.157, 0.195], [0.174, 0.172, 0.179], 0.087, 0.086, 10);
  forearm.knob(brass, 0.099, 0.181, 0.164, 0.014, 0.014, 0.014);
  forearm.knob(brass, 0.109, 0.147, 0.211, 0.014, 0.014, 0.014);
  forearm.knob(0x503323, 0.118, 0.268, 0.058, 0.067, 0.074, 0.074);
  forearm.rod(0x976044, [0.114, 0.273, 0.093], [0.071, 0.305, 0.061], 0.028, 0.023);
  forearm.rod(0x845033, [0.071, 0.305, 0.061], [0.066, 0.294, 0.03], 0.023, 0.019);
  for (let i = 0; i < 4; i++) {
    const y = 0.23 + 0.022 * i;
    forearm.rod(i % 2 ? 0x6a422a : 0x77492d, [0.083, y, 0.012], [0.143, y, 0.029], 0.015, 0.017);
  }
  rig.add(forearm.mesh(material));
  const left = new Carving();
  left.rod(0x634535, [-0.22, -0.35, 0.305], [0, -0.018, 0], 0.116, 0.067, 10);
  left.rod(0x987047, [-0.061, -0.11, 0.085], [-0.013, -0.038, 0.018], 0.093, 0.08, 10);
  left.rod(bronze, [-0.06, -0.109, 0.084], [-0.054, -0.1, 0.075], 0.095, 0.092, 10);
  left.rod(bronze, [-0.023, -0.053, 0.032], [-0.017, -0.044, 0.023], 0.086, 0.084, 10);
  left.knob(brass, -0.005, -0.05, 0.117, 0.014, 0.014, 0.014);
  left.knob(0x623e2c, 0.01, 0.011, -0.035, 0.082, 0.058, 0.087);
  const knuckles = new Carving();
  const tips = new Carving();
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.031;
    const tip = -0.076 + Math.abs(i - 2) * 0.008;
    const rise = 0.021 + i * 0.007;
    knuckles.rod(0x794b32, [x, 0, 0], [x * 1.18, rise, tip], 0.019, 0.017);
    tips.rod(0x8a5236, [x * 1.18, rise - 0.031, tip + 0.07], [x * 1.29, rise - 0.057, tip + 0.026], 0.017, 0.013);
  }
  const free = left.mesh(material);
  const fingers = knuckles.mesh(material);
  const ends = tips.mesh(material);
  const thumbShape = new Carving();
  thumbShape.rod(0x946044, [0, 0, 0], [0.056, 0.031, -0.05], 0.031, 0.023);
  const thumb = thumbShape.mesh(material);
  fingers.position.set(0, 0.02, -0.062);
  ends.position.set(0, 0.031, -0.07);
  thumb.position.set(0.06, 0.009, -0.021);
  free.add(fingers, thumb);
  fingers.add(ends);
  const spark = flame(halo, false).root;
  function closeOverFlame({ reach, grasp, flame }: SnuffMotion, scale: number) {
    fingers.rotation.x = -grasp * 1.56;
    ends.rotation.x = -grasp * 1.32;
    thumb.rotation.y = grasp * 1.58;
    if (reach > 0) {
      free.position.x += (-0.091 * scale - free.position.x) * reach;
      free.position.y += ((-0.15 + grasp * 0.046) * scale - free.position.y) * reach;
      free.position.z -= 0.026 * reach;
      free.rotation.x += reach * 1.14;
      free.rotation.z += reach * 0.57;
    }
    if (flame > 0) {
      spark.position.set(-0.059 * scale, -0.079 * scale, -0.243);
      spark.scale.setScalar(scale * flame);
    }
  }
  return { rig, free, light, spark, closeOverFlame };
}
