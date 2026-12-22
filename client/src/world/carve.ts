import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, SRGBColorSpace, Vector3 } from 'three';

export type P = [number, number, number];
export const TAU = Math.PI * 2;
export const { sin, cos } = Math;
export function dice(seed: number) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
}
export const wood = 0x956548, bark = 0x603f32, iron = 0x3e3835, brass = 0xe5a154, flax = 0xb78e61;
export const enum Skin { Grain, Straw, Peat, Wax }

/** Longitudinal grain runs up each tile. Both ends and edges have padding for mipmaps. */
export function surfaces() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const rand = dice(431);
  for (let tile = 0; tile < 4; tile++) {
    ctx.save();
    ctx.translate(tile % 2 * 512, Math.floor(tile / 2) * 512);
    ctx.beginPath(); ctx.rect(0, 0, 512, 512); ctx.clip();
    ctx.fillStyle = ['#e4d9ca', '#c1afa0', '#c6c0ba', '#fff5e2'][tile]!;
    ctx.fillRect(0, 0, 512, 512);
    const knot = (x: number, y: number) => {
      const a = x - 240, b = y - 340;
      return a * 1.2 * Math.exp(-(a * a + 5 * b * b) / 15000);
    };
    for (let i = 0; i < 1700; i++) {
      const x = 512 * rand(), y = 640 * rand() - 128;
      ctx.globalAlpha = rand() * (tile === Skin.Wax ? 0.046 : 0.38);
      ctx.fillStyle = ctx.strokeStyle = rand() < 0.45 ? '#fffcef' : '#492d20';
      if (tile === Skin.Peat) {
        ctx.fillRect(x, y, rand() * 32, 1 + rand() * 11);
      } else {
        ctx.lineWidth = 1 + rand() ** 4 * (tile === Skin.Straw ? 16 : 6);
        ctx.beginPath();
        const l = rand() * 310;
        for (let a = 0; a <= l; a += 6) {
          const t = y + a;
          ctx.lineTo(x + (tile === Skin.Grain ? knot(x, t) + 5 * sin(t * .023 + x / 100) : a * .022), t);
        }
        ctx.stroke();
      }
    }
    if (tile === Skin.Grain) {
      for (let i = 1; i <= 6; i++) {
        ctx.beginPath(); ctx.ellipse(240, 340, 10 * i, 4 * i, -.05, 0, TAU);
        ctx.globalAlpha = .35 / i; ctx.strokeStyle = '#261711'; ctx.lineWidth = 8; ctx.stroke();
      }
      for (let i = 0; i < 17; i++) {
        const x = rand()*512, y = rand()*512;
        ctx.globalAlpha = .4;
        ctx.fillStyle = '#483022';
        ctx.beginPath();
        ctx.moveTo(x,y);
        ctx.lineTo(x+6,y+10);
        ctx.lineTo(x+rand()*17-10,y+rand()*157);
        ctx.fill();
      }
      const shade = ctx.createLinearGradient(0, 0, 512, 0);
      shade.addColorStop(0,'#251509ba'); shade.addColorStop(.086,'#25150912');
      shade.addColorStop(.87,'#25150900'); shade.addColorStop(1,'#25150992');
      ctx.globalAlpha = 1; ctx.fillStyle = shade; ctx.fillRect(0, 0, 512, 512);
    }
    ctx.restore();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace; map.anisotropy = 4;
  return map;
}

const tone = new Color();
const a = new Vector3(), b = new Vector3(), n = new Vector3();
const axis = new Vector3(), u = new Vector3(), v = new Vector3();

/** Flat-shaded faces are batched directly into one indexed mesh, including baked contact shade. */
export class Carving {
  private pos: number[] = [];
  private norm: number[] = [];
  private tint: number[] = [];
  private uv: number[] = [];
  private index: number[] = [];
  readonly rand: () => number;
  constructor(seed = 23) { this.rand = dice(seed); }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.norm, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.tint, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    this.pos = []; this.norm = []; this.tint = []; this.uv = []; this.index = [];
    return g;
  }

  face(p: P, q: P, r: P, s: P | null, color: number, tile = Skin.Grain, light = 1, base = 1) {
    a.fromArray(p); b.fromArray(q).sub(a); n.fromArray(r).sub(a).cross(b).normalize().negate();
    tone.setHex(color).multiplyScalar(light);
    const off = this.pos.length / 3;
    const x = tile % 2 * .5 + .012, y = tile < 2 ? .512 : .012;
    const reverse = (off & 8) !== 0;
    for (let i = 0; i < (s ? 4 : 3); i++) {
      const pt = i === 0 ? p : i === 1 ? q : i === 2 ? r : s!;
      this.pos.push(pt[0], pt[1], pt[2]); this.norm.push(n.x, n.y, n.z);
      const f = i < 2 ? base : 1;
      this.tint.push(tone.r * f, tone.g * f, tone.b * f);
      this.uv.push(x + (i === 1 || i === 2 ? .476 : 0), y + ((i < 2) === reverse ? .476 : 0));
    }
    this.index.push(off, off + 1, off + 2);
    if (s) this.index.push(off, off + 2, off + 3);
  }

  /** Cross section is perpendicular to the shaft. Width is horizontal on inclined beams. */
  beam(p: P, q: P, width: number, depth = width, color = wood, tile = Skin.Grain, taper = 1, twist = 0, brightness = 1) {
    axis.fromArray(q).sub(a.fromArray(p)).normalize();
    if (Math.abs(axis.y) > .99) u.set(1, 0, 0);
    else u.set(-axis.z, 0, axis.x);
    v.crossVectors(axis, u).normalize(); u.crossVectors(v, axis).normalize();
    if (twist) { u.applyAxisAngle(axis, twist); v.crossVectors(axis, u); }
    u.multiplyScalar(width / 2); v.multiplyScalar(depth / 2);
    function corner(c: P, i: number, j: number): P {
      return [c[0] + u.x*i + v.x*j, c[1] + u.y*i + v.y*j, c[2] + u.z*i + v.z*j];
    }
    const l = brightness * (.83 + .32 * this.rand());
    const e = corner(p,-1,-1), f = corner(p,1,-1), g = corner(p,1,1), h = corner(p,-1,1);
    const j = corner(q,-taper,-taper), k = corner(q,taper,-taper), m = corner(q,taper,taper), o = corner(q,-taper,taper);
    const ao = p[1] < .05 && q[1] > .8 ? .4 : .87;
    this.face(e,f,k,j,color,tile,l,ao); this.face(f,g,m,k,color,tile,l,ao);
    this.face(g,h,o,m,color,tile,l,ao); this.face(h,e,j,o,color,tile,l,ao);
    this.face(h,g,f,e,color,tile,l*.75); this.face(j,k,m,o,color,tile,l*.8);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color = wood, tile = Skin.Grain, yaw = 0, light = 1) {
    this.beam([x,y-h/2,z],[x,y+h/2,z],w,d,color,tile,1,yaw,light);
  }

  /** Tapered log, pottery, cord or turned metal. */
  rod(p: P, q: P, radius: number, tip: number, color = wood, sides = 7, tile = Skin.Grain, light = 1) {
    axis.fromArray(q).sub(a.fromArray(p)).normalize();
    u.set(Math.abs(axis.y) > .99 ? 1 : 0, Math.abs(axis.y) > .99 ? 0 : 1, 0);
    v.crossVectors(axis, u).normalize(); u.crossVectors(v, axis);
    const at = (c: P, i: number, size: number): P => {
      const x = size*cos(i*TAU/sides), z = size*sin(i*TAU/sides);
      return [c[0]+u.x*x+v.x*z,c[1]+u.y*x+v.y*z,c[2]+u.z*x+v.z*z];
    };
    let last = at(p,0,radius), end = at(q,0,tip);
    for (let i = 1; i <= sides; i++) {
      const next = at(p,i,radius), top = at(q,i,tip);
      this.face(last,next,top,tip ? end : null,color,tile,light,.7);
      if (tip) this.face(end,top,q,null,color,tile,light);
      this.face(next,last,p,null,color,tile,light*.65);
      last = next; end = top;
    }
  }

  turn(x: number, y: number, z: number, bottom: number, top: number, height: number, color: number, tile = Skin.Grain, light = 1, sides = 12) {
    this.rod([x,y,z],[x,y+height,z],bottom,top,color,sides,tile,light);
  }

  cord(p: P, q: P, sag: number, radius = .023, color = flax) {
    let last = p;
    for (let i = 1; i <= 6; i++) {
      const t = i / 6;
      const next: P = [p[0]+t*(q[0]-p[0]), p[1]+t*(q[1]-p[1])-4*sag*t*(1-t), p[2]+t*(q[2]-p[2])];
      this.beam(last,next,radius,radius,color);
      last = next;
    }
  }
}
