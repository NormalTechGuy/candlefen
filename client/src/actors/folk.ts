import { Group } from 'three';
import { Carving, Rig } from './carving.ts';
import { lanternFrame } from './lantern.ts';

const leather = 0x403328;
const sole = 0x211f1c;
const buckle = 0x9e7c4b;
const flax = 0xb19f77;
const rush = 0x756548;
const shadow = 0x211f1d;
const hems = [0.46, 0.27, 0.4, 0.57, 0.35, 0.34, 0.53, 0.43, 0.29, 0.38];
const widths = [1.06, 0.87, 0.92, 1.1, 0.88, 0.95, 1.04, 0.91, 1.13, 0.99];
const heights = [0.97, 1.01, 1.07, 0.94, 1, 1.06, 0.96, 1.03, 0.98, 1.04];
// Old oilskin, overcape, lining, skin, hair and a single bright brooch inlay.
const dyes = [
  [0x645442, 0x927954, 0x35413c, 0xae6e4b, 0x786756, 0xe9b56a],
  [0x334746, 0x516863, 0x493832, 0xd4986d, 0x422f24, 0x9ac6ba],
  [0x583c32, 0x775044, 0x393634, 0x915139, 0x251f1c, 0xffcf86],
  [0x514b40, 0x746a58, 0x684e38, 0xe0aa80, 0x9c8e79, 0xd3bd90],
  [0x42483a, 0x606a4d, 0x46362c, 0x864c34, 0x27201c, 0xb1c87f],
  [0x343f4d, 0x53606b, 0x6e4a34, 0xb87c55, 0x453426, 0xa7bfcc],
  [0x574637, 0x80604a, 0x283f40, 0xd4a277, 0xb6aa94, 0xeda267],
  [0x3b3840, 0x605463, 0x745e43, 0x9c5d42, 0x33221c, 0xd99884],
  [0x2d4043, 0x46575b, 0x6f5c40, 0xc48965, 0xc6b699, 0xe3c78b],
  [0x625e4c, 0x897e63, 0x503b36, 0xa46647, 0x34271f, 0xbad0bc],
] as const;

/** Every hood is woven on the same form; the crown identifies its wearer at a distance. */
function crown(c: Carving, seat: number, cloth: number, trim: number): void {
  switch (seat) {
    case 0: // wide, wind-bitten brim
      c.shell(rush, [[0.085, 0.385, 0.36, 0, 0, 0.034], [0.105, 0.38, 0.35, 0, 0, 0.034], [0.24, 0.16, 0.16], [0.29, 0.075, 0.08]], 16);
      c.shell(flax, [[0.085, 0.39, 0.365, 0, 0, 0.034], [0.105, 0.387, 0.36, 0, 0, 0.034]], 16);
      c.shell(trim, [[0.194, 0.24, 0.23], [0.229, 0.193, 0.186]], 16);
      break;
    case 1: // two reed pens tucked in a knotted wrap
      c.knob(trim, 0, 0.11, 0.04, 0.214, 0.145, 0.204);
      c.shell(cloth, [[0.069, 0.228, 0.222, 0, 0, 0.025], [0.137, 0.222, 0.225, 0, 0, 0.023]]);
      for (let i = 0; i < 2; i++) {
        c.rod(rush, [0.17, 0.1, -0.1], [0.3 - 0.08 * i, 0.36 + i * 0.085, 0.12], 0.009);
        c.rod(flax, [0.24 - 0.04 * i, 0.23 + i * 0.034, 0], [0.35 - 0.11 * i, 0.42 + i * 0.09, 0.16], 0.042, 0.003);
      }
      c.knob(buckle, 0.186, 0.115, -0.119, 0.034, 0.034, 0.029);
      break;
    case 2: // oilskin folded to a ridge, one flap bound down against the wind
      c.shell(cloth, [[0.052, 0.229, 0.243], [0.158, 0.212, 0.226, -0.02, 0, -0.043],
        [0.245, 0.149, 0.193, -0.093, 0.054, -0.042], [0.269, 0.082, 0.175, -0.137, 0.071, -0.012]], 7);
      c.rod(trim, [-0.178, 0.27, 0.226], [-0.155, 0.266, -0.104], 0.04, 0.032);
      c.rod(leather, [-0.146, 0.237, -0.105], [-0.191, 0.04, -0.175], 0.025, 0.018);
      c.knob(buckle, -0.187, 0.074, -0.169, 0.032, 0.03, 0.018);
      for (let i = 0; i < 4; i++) {
        c.rod(i % 2 ? trim : rush, [-0.167, 0.209, 0.011 + i * 0.047], [-0.253, -0.094, 0.065 + i * 0.046], 0.03, 0.031);
      }
      break;
    case 3: // broad reed basket, laced round the middle
      c.shell(rush, [[0.065, 0.255, 0.238], [0.165, 0.26, 0.25], [0.235, 0.207, 0.21], [0.26, 0.14, 0.13]], 14);
      for (let i = 0; i < 4; i++) {
        const y = 0.086 + i * 0.026;
        c.shell(i === 1 ? trim : flax, [[y, 0.266, 0.256], [y + 0.013, 0.266, 0.256]], 14);
      }
      break;
    case 4: // freshly gathered rush heads tucked into the back of a picking hood
      c.shell(trim, [[0.075, 0.217, 0.228], [0.184, 0.19, 0.185], [0.236, 0.11, 0.1]]);
      for (let i = 0; i < 6; i++) {
        const y = 0.36 + 0.058 * Math.sin(i * 4);
        const x = 0.084 + i * 0.054;
        c.rod(i % 2 ? rush : flax, [0.046, 0.116, 0.163], [x, y, 0.186], 0.013, 0.007);
        c.knob(i % 2 ? buckle : rush, x, y, 0.186, 0.019, 0.052, 0.022, 6);
      }
      c.shell(cloth, [[0.07, 0.231, 0.279, 0, -0.011, 0.024], [0.166, 0.212, 0.262, 0, -0.01, 0.024]]);
      break;
    case 5: // a boatwright's rolled canvas, cross-stitched at the seam
      c.shell(cloth, [[0.071, 0.233, 0.245], [0.16, 0.205, 0.2], [0.321, 0.161, 0.177, 0, 0.067, -0.031], [0.34, 0.13, 0.142, 0, 0.071, -0.028]]);
      c.shell(trim, [[0.075, 0.246, 0.238], [0.144, 0.238, 0.241], [0.161, 0.21, 0.206]]);
      for (let i = 0; i < 4; i++) {
        const y = 0.17 + i * 0.032;
        c.rod(flax, [-0.087, y, -0.179 + i * 0.022], [-0.036, y + 0.028, -0.168 + i * 0.02], 0.005);
      }
      break;
    case 6: // net-mender's low wrap, spare cord coiled across the brow
      c.shell(cloth, [[0.055, 0.237, 0.252], [0.155, 0.234, 0.226, 0.02, 0, 0.022],
        [0.225, 0.188, 0.193, 0.032, 0.066, 0.027], [0.248, 0.112, 0.114, 0.044, 0.06]]);
      for (let i = 0; i < 3; i++) {
        const y = 0.085 + 0.024 * i;
        c.shell(i % 2 ? rush : flax, [[y, 0.26, 0.26, 0.011, 0, 0.049], [y + 0.016, 0.26, 0.26, 0.011, 0, 0.049]], 14);
      }
      for (let i = 0; i < 3; i++) {
        c.rod(trim, [0.186, 0.143, 0.01 + 0.056 * i], [0.282, -0.204 - i * 0.035, 0.089 + i * 0.07], 0.051, 0.069);
      }
      break;
    case 7: // cone with a split reed curtain
      c.shell(rush, [[0.087, 0.34, 0.322], [0.116, 0.344, 0.33], [0.41, 0.015, 0.015]], 16);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        c.rod(flax, [0.34 * Math.sin(a), 0.109, 0.325 * Math.cos(a)], [0, 0.42, 0], 0.009, 0.005);
      }
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
        c.rod(i % 2 ? rush : flax, [s * 0.295, 0.092, -0.11 + i * 0.05], [s * 0.27, -0.22 + i * 0.023, -0.11 + i * 0.05], 0.013);
      }
      break;
    case 8: // one side of a split willow eel trap, folded over the waterproof hood
      c.shell(cloth, [[0.069, 0.222, 0.224], [0.181, 0.214, 0.188], [0.225, 0.151, 0.174]]);
      for (let i = 0; i < 7; i++) {
        const z = -0.175 + i * 0.061;
        c.rod(rush, [-0.335, 0.247, z], [0.186, 0.148, z], 0.019, 0.013);
        c.rod(i % 2 ? flax : rush, [-0.335, 0.247, z], [-0.249, 0.035, z + 0.045], 0.016, 0.012);
      }
      for (let i = 0; i < 5; i++) {
        const x = -0.335 + i * 0.128;
        const y = 0.247 - 0.024 * i;
        c.rod(i % 2 ? rush : flax, [x, y + 0.016, -0.192], [x, y + 0.016, 0.227], 0.012);
      }
      c.rod(leather, [-0.274, 0.095, -0.173], [0.195, 0.087, -0.209], 0.023);
      c.rod(trim, [-0.335, 0.239, -0.19], [0.213, 0.137, -0.198], 0.024);
      break;
    case 9: // a deep aft-facing storm visor, with a doubled reed welt
      c.shell(cloth, [[0.073, 0.22, 0.242], [0.165, 0.202, 0.236, 0, 0.047], [0.24, 0.178, 0.25, 0, 0.135], [0.275, 0.132, 0.148, 0, 0.107]]);
      c.shell(trim, [[0.063, 0.24, 0.304, 0, 0.035, 0.012], [0.091, 0.246, 0.31, 0, 0.035, 0.009]]);
      for (const sign of [-1, 1]) {
        c.rod(rush, [sign * 0.207, 0.068, 0.159], [sign * 0.272, -0.209, 0.304], 0.044, 0.071);
        c.rod(flax, [sign * 0.19, 0.137, 0.068], [sign * 0.131, 0.247, 0.305], 0.014);
      }
  }
}

function head(seat: number): Carving {
  const [coat, cape, trim, skin, hair] = dyes[seat]!;
  const c = new Carving();
  c.shell(coat, [[-0.215, 0.234, 0.199, 0, 0.035], [-0.02, 0.211, 0.212], [0.136, 0.193, 0.202], [0.195, 0.15, 0.144]]);
  c.knob(rush, 0, -0.01, -0.124, 0.191, 0.207, 0.118, 10);
  c.knob(shadow, 0, -0.02, -0.155, 0.17, 0.158, 0.106, 10);
  c.shell(cape, [[0.057, 0.19, 0.164, 0, -0.116], [0.095, 0.192, 0.17, 0, -0.112], [0.158, 0.146, 0.114, 0, -0.071]]);
  c.shell(rush, [[0.05, 0.192, 0.167, 0, -0.117], [0.063, 0.195, 0.169, 0, -0.116]]);
  // Cheek width, jaw, chin, nose and the resting line of the eyes.
  const features = [
    [0.13, 0.104, -0.129, 0.046, 0.009], [0.122, 0.082, -0.132, 0.022, 0.013],
    [0.117, 0.098, -0.161, 0.037, 0.011], [0.137, 0.105, -0.137, 0.034, 0.008],
    [0.129, 0.091, -0.128, 0.028, 0.012], [0.112, 0.082, -0.163, 0.051, 0.008],
    [0.125, 0.09, -0.153, 0.04, 0.01], [0.11, 0.075, -0.141, 0.027, 0.011],
    [0.144, 0.127, -0.144, 0.039, 0.009], [0.127, 0.108, -0.138, 0.031, 0.012],
  ] as const;
  const [cheek, jaw, chin, nose, lid] = features[seat]!;
  const older = seat === 0 || seat === 3 || seat === 6 || seat === 8;
  const beard = seat === 0 || seat === 5 || seat === 8;
  c.shell(skin, [[chin, jaw * 0.62, 0.062, 0, -0.185], [chin * 0.64, jaw, 0.085, 0, -0.185],
    [-0.033, cheek, 0.111, 0, -0.169], [0.055, cheek * 0.94, 0.115, 0, -0.166],
    [0.096, 0.088, 0.085, 0, -0.17]], 12);
  const gap = cheek * 0.414;
  const brow = older ? 0x725843 : hair;
  const crease = skin === 0x864c34 || seat === 2 ? 0x533122 : 0x855038;
  for (const side of [-1, 1]) {
    const x = side * gap;
    c.knob(shadow, x, -0.006, -0.265, 0.02, lid, 0.009, 6);
    c.knob(flax, x - 0.004, -0.004, -0.274, 0.004, 0.004, 0.002, 5);
    c.rod(brow, [x * 0.49, 0.025 + (seat % 3) * 0.003, -0.278], [x * 1.28, 0.024, -0.261], 0.006, 0.008);
    c.rod(brow, [x * 1.28, 0.024, -0.261], [x * 1.6, 0.013, -0.246], 0.008, 0.002);
    if (older || seat === 5) {
      c.rod(crease, [x * 0.88, -0.028, -0.269], [x * 1.51, -0.023, -0.252], 0.003, 0.002);
      c.rod(crease, [x * 1.41, -0.011, -0.255], [x * 1.76, -0.018, -0.242], 0.003, 0.001);
    }
    c.rod(flax, [side * 0.185, 0.066, -0.162], [side * 0.19, -0.149, -0.118], 0.006);
    const start = side * cheek * 0.93;
    c.knob(hair, start, 0.034, -0.205, 0.032, 0.062, 0.045, 6);
    if (seat === 1 || seat === 3 || seat === 7) {
      // One side plait, twin plaits, or a shorter streak of silver hair.
      const length = seat === 3 ? 3 : seat === 1 && side < 0 ? 2 : 7;
      for (let i = 0; i < length; i++) {
        const weave = (i % 2 ? 1 : -1) * 0.012;
        c.knob(hair, start + weave, -i * 0.036, -0.223 - i * 0.008, 0.028, 0.034, 0.033, 6);
      }
      if (length > 3) c.knob(trim, start, -0.232, -0.276, 0.028, 0.021, 0.026);
    } else if (seat === 4 || seat === 6 || seat === 9) {
      const length = seat === 9 ? 2 : 4;
      for (let i = 0; i < length; i++) {
        c.knob(hair, start + side * (i % 2) * 0.014, 0.012 - i * 0.042, -0.213 - i * 0.01, 0.033, 0.051, 0.041, 7);
      }
    } else if (seat !== 2) {
      c.rod(hair, [start, 0.034, -0.21], [start, -0.084, -0.224], 0.029, 0.018);
    }
  }
  if (seat === 4 || seat === 1 || seat === 6) {
    c.rod(hair, [-0.1, 0.066, -0.227], [0.075, 0.05, -0.277], 0.039, 0.009);
  }
  c.rod(skin, [0, 0.005, -0.272], [0, -0.055, -0.275 - nose], 0.012, 0.019 + nose * 0.12, 6);
  const mouth = chin * 0.616;
  if (beard) {
    const length = seat === 0 ? 0.21 : seat === 5 ? 0.174 : 0.154;
    c.shell(hair, [[-length, jaw * 0.59, 0.05, 0, -0.21], [chin * 0.77, jaw, 0.082, 0, -0.192],
      [mouth - 0.006, cheek * 0.85, 0.084, 0, -0.184]]);
    for (const s of [-1, 1]) {
      c.rod(hair, [0, mouth + 0.012, -0.277], [s * cheek * 0.7, mouth - 0.019, -0.242], 0.014, 0.009);
    }
  }
  for (const side of [-1, 1]) {
    c.rod(0x623b2f, [0, mouth, -0.271], [side * (0.031 + seat % 3 * 0.006), mouth + 0.003 * (seat % 4 - 1), -0.264], 0.004, 0.003);
  }
  crown(c, seat, cape, trim);
  return c;
}

// Inlaid trade marks cut into oblong pieces of bog oak. Each pair is a point
// measured from the pin, not a rotation of the same stamped token.
const marks: [number, number][][][] = [
  [[[-2, 4], [2, 4], [3, 2], [-3, -1], [-2, -4], [2, -4]], [[0, 5], [0, 2]]], // eel and wick
  [[[0, -5], [0, 0], [-3, 4]], [[0, -1], [2, 3], [2, 5]]], // split reed
  [[[-1, 5], [-3, -2], [-1, -4], [2, -4], [3, -2], [-1, 5]]], // wax drip
  [[[-3, 4], [2, 2], [2, -1], [-2, -2], [-3, 1], [0, 2], [3, -4]]], // hitch
  [[[-3, -3], [-3, 1], [-1, 4], [1, 4], [3, 0], [3, -3]], [[-2, -2], [1, -2]]], // kiln
  [[[-4, 2], [-2, -3], [2, -3], [4, 2]], [[-3, 0], [3, 0]]], // boat rib
  [[[-1, -5], [0, 0], [-4, 2]], [[0, 0], [0, 5]], [[0, 0], [4, 2]]], // heron print
  [[[0, 5], [0, 0]], [[-3, 0], [2, 0], [2, -3], [0, -5], [-3, -3], [-3, 0]]], // peat spade
  [[[-4, -2], [-2, 3], [1, 4], [3, -2], [-4, -2]], [[0, -2], [0, -5]]], // bell
  [[[-3, 4], [1, 4], [1, -3], [-1, -4], [-3, -3], [-3, -1]]], // hook
];

function coatBody(seat: number): Carving {
  const [coat, cape, trim] = dyes[seat]!;
  const c = new Carving();
  const hem = -hems[seat]! + 0.11;
  const tilt = (seat % 3 - 1) * 0.048;
  const flare = 0.345 + (seat % 4) * 0.013;
  c.shell(trim, [[hem - 0.04, flare, 0.254, 0, 0, tilt], [0.18, 0.23, 0.185]], 12);
  c.shell(coat, [[hem, flare, 0.271, 0, 0, tilt], [0.119, 0.24, 0.195], [0.455, 0.323, 0.224], [0.543, 0.293, 0.194]], 12);
  c.shell(cape, [[hem, flare + 0.004, 0.274, 0, 0, tilt], [hem + 0.017, flare, 0.274, 0, 0, tilt]], 12);
  c.rod(ledger, [0.038, hem, -0.262], [0.038, 0.132, -0.19], 0.012);
  c.shell(leather, [[0.067, 0.269, 0.221, 0, 0, -0.02], [0.151, 0.258, 0.211, 0, 0, -0.02]], 12);
  c.knob(buckle, 0.026, 0.107, -0.214, 0.058, 0.041, 0.013);
  c.knob(sole, 0.026, 0.107, -0.224, 0.036, 0.023, 0.008);
  const side = seat % 2 ? 1 : -1;
  c.knob(leather, side * 0.244, 0.019, -0.132, 0.094, 0.114, 0.069);
  c.knob(rush, side * 0.244, 0.061, -0.168, 0.096, 0.057, 0.049);
  c.knob(buckle, side * 0.244, 0.039, -0.209, 0.016, 0.016, 0.009);
  for (let i = 0; i < 3; i++) c.knob(buckle, 0.035, 0.187 + i * 0.066, -0.205 - i * 0.005, 0.015, 0.015, 0.014);
  const edge = 0.243 + seat % 4 * 0.037;
  c.shell(trim, [[edge - 0.036, 0.461, 0.285, 0, 0.014, tilt], [0.49, 0.319, 0.208]], 12);
  c.shell(cape, [[edge, 0.466, 0.305, 0, 0, tilt], [0.508, 0.413, 0.253], [0.616, 0.191, 0.2]], 12);
  c.shell(coat, [[edge, 0.47, 0.307, 0, 0, tilt], [edge + 0.02, 0.465, 0.305, 0, 0, tilt]], 12);
  c.shell(trim, [[0.503, 0.302, 0.271, 0, 0, -0.045], [0.621, 0.245, 0.236, 0, 0, 0.023], [0.664, 0.205, 0.19]], 12);
  for (const s of [-1, 1]) {
    c.rod(rush, [s * 0.193, 0.573, -0.205], [0, 0.445, -0.285], 0.012);
    c.rod(coat, [s * 0.29, 0.528, -0.162], [s * 0.316, edge + s * tilt * 0.72, -0.223], 0.007);
  }
  c.shell(ledger, [[0.359, 0.043, 0.021, 0.005, -0.289], [0.401, 0.085, 0.029, 0, -0.287],
    [0.496, 0.078, 0.027, 0, -0.277, 0.006], [0.52, 0.034, 0.016, -0.009, -0.269]], 6);
  for (const path of marks[seat]!) {
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1]!;
      const [u, v] = path[i]!;
      c.rod(dyes[seat]![5], [x * 0.011, 0.437 + y * 0.012, -0.31 + 0.001 * y],
        [u * 0.011, 0.437 + v * 0.012, -0.31 + 0.001 * v], 0.008, 0.007, 5);
    }
  }
  return c;
}
const ledger = 0x63412d;

export function makeFolk(seat: number) {
  const [coat, cape, trim] = dyes[seat]!;
  const rig = new Rig();
  const hips = new Group();
  hips.scale.set(0.84 * widths[seat]!, heights[seat]!, 0.86);
  const body = rig.attach(coatBody(seat), hips);
  const hood = rig.attach(head(seat), body);
  hood.position.set(0, 0.796, -0.015);
  hood.scale.set(1.03 / widths[seat]!, 0.94, 1);
  const sleeve = new Carving();
  sleeve.shell(coat, [[-0.307, 0.102, 0.105], [-0.193, 0.128, 0.134], [0.012, 0.105, 0.102]]);
  const cuff = new Carving();
  cuff.shell(coat, [[-0.244, 0.088, 0.084], [-0.125, 0.116, 0.115], [0.036, 0.095, 0.098]]);
  cuff.shell(cape, [[-0.248, 0.106, 0.097], [-0.166, 0.116, 0.113]]);
  cuff.shell(trim, [[-0.223, 0.115, 0.104], [-0.207, 0.114, 0.107]]);
  cuff.knob(leather, 0, -0.296, -0.016, 0.063, 0.073, 0.073);
  cuff.knob(rush, -0.048, -0.289, -0.063, 0.029, 0.047, 0.037);
  const thigh = new Carving();
  thigh.shell(trim, [[-0.414, 0.097, 0.099], [-0.18, 0.125, 0.131], [0.078, 0.124, 0.13]]);
  const boot = new Carving();
  boot.shell(leather, [[-0.348, 0.082, 0.087], [-0.123, 0.103, 0.111], [0.035, 0.091, 0.087]]);
  boot.shell(sole, [[-0.143, 0.115, 0.123], [-0.069, 0.12, 0.123]]);
  boot.shell(rush, [[-0.094, 0.122, 0.124], [-0.077, 0.122, 0.124]]);
  boot.shell(sole, [[-0.421, 0.102, 0.17, 0, -0.053], [-0.383, 0.105, 0.182, 0, -0.06], [-0.338, 0.094, 0.157, 0, -0.053], [-0.291, 0.084, 0.094]]);
  const finger = new Carving();
  finger.rod(leather, [0, -0.323, -0.063], [0, -0.433, -0.071], 0.022, 0.013);
  const limbs = [-1, 1].map(sign => {
    const shoulder = rig.attach(sleeve, body);
    const elbow = rig.attach(cuff, shoulder, sign < 0);
    const hip = rig.attach(thigh, hips);
    const knee = rig.attach(boot, hip);
    shoulder.position.set(sign * 0.328, 0.469, 0);
    elbow.position.y = -0.281;
    hip.position.x = sign * 0.138;
    knee.position.y = -0.4;
    knee.scale.set(0.91, 1, 0.93);
    const index = rig.attach(finger, elbow);
    return { sign, shoulder, elbow, hip, knee, index };
  });
  // One bundled length of wick: the same portable work at every station.
  const tow = new Carving();
  tow.shell(0xe9c37a, [[-1.18, 0.048, 0.056], [-0.92, 0.026, 0.032],
    [-0.5, 0.048, 0.041], [-0.08, 0.03, 0.03], [0.16, 0.057, 0.039]], 6);
  tow.shell(rush, [[-0.56, 0.05, 0.043], [-0.45, 0.05, 0.043]], 6);
  const wick = rig.attach(tow, body);
  const metal = lanternFrame();
  metal.shell(0xffffee, [[0.14, 0.019, 0.019], [0.173, 0.035, 0.035], [0.25, 0.003, 0.003]], 7);
  metal.shell(0xb06528, [[0.03, 0.077, 0.077], [0.095, 0.077, 0.077]], 8);
  const lamp = rig.attach(metal, limbs[0]!.elbow);
  const { mesh: root, material, spill, silhouette, lanternCount } = rig.finish(lamp);
  return { root, material, spill, silhouette, lanternCount, lamp, hips, body, hood, limbs, wick, height: heights[seat]! };
}
