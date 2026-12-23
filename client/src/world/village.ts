import { BOARDWALKS, DOOR_WIDTH, LAMP_POST_RADIUS, LAMPS, PLACES, WALLS } from '../../../shared/layout.ts';
import type { Place, Rect } from '../../../shared/layout.ts';
import type { PlaceId } from '../../../shared/protocol.ts';
import { bark, brass, Carving, cos, flax, iron, sin, Skin, TAU, wood } from './carve.ts';
import type { P } from './carve.ts';
import { shallows } from './shallows.ts';

const floors = PLACES.map(place => place.floor);
const decks = [...floors, ...BOARDWALKS];

/** Subtract already laid floorboards at T joins and under the moothouse. */
function cut(r: Rect, other: Rect): Rect[] {
  const x0 = Math.max(r.x0,other.x0), z0 = Math.max(r.z0,other.z0);
  const x1 = Math.min(r.x1,other.x1), z1 = Math.min(r.z1,other.z1);
  if (x0 >= x1 || z0 >= z1) return [r];
  const parts: Rect[] = [];
  if (r.z0 < z0) parts.push({...r,z1:z0});
  if (r.z1 > z1) parts.push({...r,z0:z1});
  if (r.x0 < x0) parts.push({x0:r.x0,x1:x0,z0,z1});
  if (r.x1 > x1) parts.push({x0:x1,x1:r.x1,z0,z1});
  return parts;
}

function floor(c: Carving, r: Rect, indoor: boolean) {
  const across = r.x1 - r.x0 <= r.z1 - r.z0;
  const start = across ? r.z0 : r.x0, end = across ? r.z1 : r.x1;
  const n = Math.ceil((end-start)/.34), w = (end-start)/n;
  const point = (i: number, h: number, s: number): P => across ? [s,h,i] : [i,h,s];
  const lo = across ? r.x0 : r.z0, hi = across ? r.x1 : r.z1;
  const planks = indoor ? [0xad7750,0x9a6645,0x91634c,0xb07a59] : [0x846454,0x956b53,0x876c60,0xa47e62];
  for (let i = 0; i < n; i++) {
    const l = start + (i+.5)*w, h = -.075 - c.rand()*.007;
    for (let s = lo; s < hi;) {
      const to = hi - s <= 5 ? hi : s + 2.8 + c.rand()*1.6;
      c.beam(point(l,h,s+.006),point(l,h,to-.006),w-.014,.15,planks[Math.floor(c.rand()*planks.length)]!,Skin.Grain,1,(c.rand()-.5)*.026);
      for (const a of [s+.15,to-.15]) {
        if (c.rand() < .65) {
          const p = point(l+w*(c.rand()-.5)*.51,h+.077,a);
          c.box(...p,.043,.009,.045,iron,Skin.Peat,c.rand());
        }
      }
      s = to;
    }
  }
}

function rails(c: Carving, r: Rect) {
  for (const alongX of [true,false]) for (const sign of [-1,1]) {
    const edge = alongX ? (sign < 0 ? r.z0 : r.z1) : sign < 0 ? r.x0 : r.x1;
    const from = alongX ? r.x0 : r.z0, to = alongX ? r.x1 : r.z1;
    const out = edge + sign*.01;
    // At a corner bend two decks may share a length of the same outer edge.
    const overlap = decks.filter((d,i) => {
      const probe = i < decks.indexOf(r) ? edge : out;
      return alongX ? d.z0 <= probe && d.z1 >= probe : d.x0 <= probe && d.x1 >= probe;
    });
    let spans = [[from,to] as const];
    for (const rect of overlap) {
      const lo = alongX ? rect.x0 : rect.z0, hi = alongX ? rect.x1 : rect.z1;
      spans = spans.flatMap(([a,b]) => {
        if (lo >= b || hi <= a) return [[a,b] as const];
        const result: [number,number][] = [];
        if (a < lo) result.push([a,lo]);
        if (hi < b) result.push([hi,b]);
        return result;
      });
    }
    const at = (x: number, y: number, d = .074): P => alongX ? [x,y,edge+sign*d] : [edge+sign*d,y,x];
    for (const [lo,hi] of spans) {
      c.beam(at(lo,-.2,0),at(hi,-.2,0),.23,.31,bark);
      const n = Math.ceil((hi-lo)/3.3);
      for (let i = 0; i <= n; i++) {
        const x = lo + (hi-lo)*i/n, h = .97+c.rand()*.23;
        c.rod(at(x,-1.9),at(x,h),.17,.111,bark,6);
        c.rod(at(x,.79),at(x,.91),.125,.126,flax,7,Skin.Straw);
        if (!i) continue;
        const a = lo + (hi-lo)*(i-1)/n;
        if (i % 3 === 0) c.beam(at(a,.83),at(x,.86),.092,.133,wood);
        else c.cord(at(a,.85),at(x,.85),.15+c.rand()*.18,.047);
        c.beam(at(a,-1.38),at(x,-.23),.155,.165,bark);
      }
    }
  }
}

export function boardwalks() {
  const c = new Carving();
  for (const [i,d] of decks.entries()) {
    let pieces = [d];
    for (let j = 0; j < i; j++) pieces = pieces.flatMap(p => cut(p,decks[j]!));
    for (const rect of pieces) floor(c,rect,i < floors.length - 1);
    if (i >= floors.length || d === PLACES.find(p => p.id === 'ferry')!.floor) rails(c,d);
  }
  for (const {x,z} of LAMPS) {
    c.rod([x,-1.7,z],[x,1.75,z],LAMP_POST_RADIUS,LAMP_POST_RADIUS,bark);
    c.turn(x,1.53,z,LAMP_POST_RADIUS+.015,LAMP_POST_RADIUS+.021,.13,brass);
    c.turn(x,1.66,z,.14,.28,.125,iron,Skin.Grain,1,6);
    c.turn(x,2.31,z,.34,.079,.24,iron,Skin.Grain,1,6);
    c.turn(x,2.55,z,.084,0,.19,brass);
    for (let i=0; i < 4; i++) {
      const dx = cos(i*TAU/4)*.175, dz = sin(i*TAU/4)*.175;
      c.beam([x+dx,1.78,z+dz],[x+dx*1.3,2.32,z+dz*1.3],.032,.032,bronze);
    }
  }
  shallows(c);
  return c.geometry();
}

const bronze = 0x8a5941;
const houses: Record<PlaceId, {height:number; rise:number; hue:number; thatch:number}> = {
  moothouse: {height:4.3,rise:3.3,hue:0x945e43,thatch:0x835740},
  chandlery: {height:3.4,rise:2.7,hue:0xb47b4c,thatch:0xbc8a53},
  smokehouse: {height:3.5,rise:1.65,hue:0x684f43,thatch:0x63514a},
  'reed-loft': {height:5.3,rise:4.6,hue:0xa2794d,thatch:0xb69a59},
  'peat-kiln': {height:3.1,rise:3.2,hue:0x765349,thatch:0x563e34},
  ferry: {height:0,rise:0,hue:0,thatch:0},
};

function panel(c: Carving, wall: Rect, height: number, hue: number) {
  const alongX = wall.x1-wall.x0 > wall.z1-wall.z0;
  const from = alongX ? wall.x0 : wall.z0, to = alongX ? wall.x1 : wall.z1;
  const at = (s: number, h: number): P => alongX ? [s,h,(wall.z0+wall.z1)/2] : [(wall.x0+wall.x1)/2,h,s];
  const n = Math.ceil((to-from)/.385), w = (to-from)/n;
  const pane = (i: number) => n >= 9 && Math.abs(i-(n-1)/2) < (n > 20 ? 3.2 : 2.1);
  const upright = (i:number, y0:number, y1:number, width:number, depth:number, col:number) => {
    c.beam(at(i,y0),at(i,y1),width,depth,col,Skin.Grain,1,alongX ? 0 : Math.PI/2);
  };
  for (let i=0;i<n;i++) {
    const s = from+(i+.5)*w;
    if (pane(i)) {
      upright(s,-.14,1.26,w,.21,hue);
      upright(s,2.31,height,w,.21,hue);
      upright(s,1.26,2.31,.04,.048,bark);
      if (!pane(i-1) || !pane(i+1)) upright(s+(pane(i-1)?.5:-.5)*w,1.18,2.42,.114,.33,bark);
    } else upright(s,-.14,height,w,.216+c.rand()*.04,hue);
  }
  for (const h of [.21,height-.12]) c.beam(at(from,h),at(to,h),.328,.235,bark);
  if (n>=9) {
    const m = (from+to)/2, half = (n>20 ? 3.3 : 2.15)*w;
    for (const h of [1.26,2.31]) c.beam(at(m-half,h),at(m+half,h),.46,.127,bark);
    for (const dir of [-1,1]) c.beam(at(m+dir*half,1.29),at(m+dir*half*.38,2.27),.068,.064,wood);
  }
  for (const end of [from+.14,to-.14]) {
    upright(end,-1.88,height+.06,.28,.39,bark);
    for (const h of [.47,2.52]) upright(end,h,h+.12,.31,.414,bronze);
    c.beam(at(end,height-.99),at(end+(end<from+.16?1:-1)*Math.min(1.2,(to-from)*.4),height-.21),.385,.165,bark);
  }
}

/** Tiers of split straw with staggered courses and a turned-up lip. */
function roof(c: Carving, x: number, z: number, half: number, h: number, rise: number, color: number, hip: number, alongX: boolean) {
  const at = (a: number, b: number, y:number): P => alongX ? [x+a,y,z+b] : [x+b,y,z+a];
  const tiers = Math.ceil(rise/.96), lip = half+.83;
  const ends = hip === 1 ? 4 : 2;
  const ridge = lip*(1-hip);
  for (let k=0;k<ends;k++) {
    const sign = k%2 ? -1 : 1;
    const get = (t:number, s:number, d:number): P => {
      const a = (lip-hip*lip*t)*s, b = sign*lip*(1-t);
      const y = h-.38+t*(rise+.38)+d+.24*s**6*(1-t)-sin(t*Math.PI)*.22;
      return k < 2 ? at(a,b,y) : at(b,a,y);
    };
    for (let i=0;i<tiers;i++) {
      const t0 = i/tiers, t1 = (i+1)/tiers;
      const count = Math.ceil(2*lip*(1-hip*t0)/.55);
      for (let j=0;j<count;j++) {
        const s0 = 2*j/count-1, s1 = 2*(j+1)/count-1, t = t0-.026*c.rand();
        const p = get(t,s0,.11), q = get(t,s1,.11);
        const p1 = get(t,s0,-.135), q1 = get(t,s1,-.135);
        const bright = .79+c.rand()*.34;
        c.face(p,q,get(t1,s1,-.02),get(t1,s0,-.02),color,Skin.Straw,bright);
        c.face(p1,q1,q,p,color,Skin.Straw,bright*.68);
        c.face(p1,q1,get(t1,s1,-.145),get(t1,s0,-.145),color,Skin.Straw,bright*.62);
        if (i === 0) {
          const mid = get(t,(s0+s1)/2,.06);
          c.rod(mid,[mid[0]+.05,mid[1]-.25-c.rand()*.19,mid[2]],.085,0,color,4,Skin.Straw);
        }
      }
    }
    c.beam(at(-half-.55,sign*half,h-.28),at(half+.55,sign*half,h-.28),.24,.25,bark);
    for (let a=-half; a<=half; a+=half/2) {
      const end = Math.min(Math.abs(a),ridge)*Math.sign(a);
      c.beam(at(a,sign*(half+.31),h-.54),at(end,0,h+rise-.28),.17,.21,bark);
    }
  }
  for (const sign of [-1,1]) {
    if (hip === 0) {
      const n = Math.ceil(2*half/.35);
      for (let i=0;i<n;i++) {
        const off = half*((2*i+1)/n-1);
        c.beam(at(sign*half,off,h-.29),at(sign*half,off,h+rise-(rise+.38)*Math.abs(off)/lip),.16,2*half/n,wood,Skin.Grain,1,alongX?0:Math.PI/2);
      }
      for (const b of [-1,1]) c.beam(at(sign*lip,b*(lip+.05),h-.26),at(sign*lip,0,h+rise+.08),.23,.23,bark);
      c.beam(at(sign*half,-half,h-.09),at(sign*half,half,h-.09),.37,.27,bark);
      c.beam(at(sign*half,0,h-.05),at(sign*half,0,h+rise),.3,.3,bark);
      c.beam(at(sign*(lip-.93),0,h+rise),at(sign*(lip+.3),0,h+rise+.71),.21,.34,wood,Skin.Grain,.23);
    }
    c.beam(at(-half,sign*half*.52,h-.22),at(half,sign*half*.52,h-.22),.19,.28,bark);
  }
  if (ridge) c.rod(at(-ridge,0,h+rise),at(ridge,0,h+rise),.25,.23,bark);
}

export function house(c: Carving, place: Place) {
  if (!place.doors) return;
  const { x0,x1,z0,z1 } = place.floor;
  const x = (x0+x1)/2, z = (z0+z1)/2, half = x1-x;
  const {height:h,rise,hue,thatch} = houses[place.id];
  for (const wall of WALLS) {
    const a = (wall.x0+wall.x1)/2, b = (wall.z0+wall.z1)/2;
    if (a >= x0 && a <= x1 && b >= z0 && b <= z1) panel(c,wall,h,hue);
  }
  for (const door of place.doors) {
    const ew = door.side === 'e' || door.side === 'w';
    const at = (offset:number,y:number): P => ew ? [door.side==='e'?x1:x0,y,door.at+offset] : [door.at+offset,y,door.side==='s'?z1:z0];
    const w = DOOR_WIDTH/2;
    const outer = (offset:number,y:number,d:number):P => {
      const p=at(offset,y);
      if (ew) p[0]+=door.side==='e'?d:-d;
      else p[2]+=door.side==='s'?d:-d;
      return p;
    };
    // A projecting trade charm can be read even when viewed along the wall.
    const hook=w+.38;
    c.beam(outer(hook,2.69,.14),outer(hook,2.69,1.01),.089,.116,bark);
    c.beam(outer(hook,2.28,.14),outer(hook,2.69,.68),.062,.066,wood);
    c.rod(outer(hook,2.69,.887),outer(hook,2.34,.887),.019,.019,brass);
    if (place.id==='chandlery' || place.id==='moothouse') {
      for (let j=-1;j<=1;j++) {
        const p=outer(hook+j*.119,1.71+Math.abs(j)*.127,.887);
        c.turn(...p,.047,.057,2.39-p[1],0xffda93,Skin.Wax,1.42,6);
      }
      c.beam(outer(hook-.16,2.36,.887),outer(hook+.16,2.36,.887),.042,.058,brass);
    } else if (place.id==='smokehouse') {
      c.rod(outer(hook,2.37,.887),outer(hook+.12,1.91,.887),.039,.114,0xb96d48);
      c.rod(outer(hook+.12,1.91,.887),outer(hook-.06,1.57,.887),.111,.02,0xce9060);
    } else if (place.id==='reed-loft') {
      for(let j=-3;j<=3;j++) c.rod(outer(hook,2.37,.887),outer(hook+.081*j,1.61+c.rand()*.186,.887),.02,.041,flax,4,Skin.Straw);
    } else {
      c.turn(...outer(hook,1.77,.887),.115,.214,.39,iron,Skin.Peat);
      c.turn(...outer(hook,2.16,.887),.21,0,.21,0xff722c,Skin.Peat,3);
    }
    c.beam(at(-w,(h+2.5)/2),at(w,(h+2.5)/2),.216,h-2.5,hue);
    c.beam(at(-w-.43,2.55),at(w+.43,2.55),.49,.27,bark);
    c.beam(at(-w-.28,2.74),at(w+.28,2.74),.5,.044,brass);
    for (const d of [-1,1]) {
      c.beam(at(d*.3,2.79),at(0,3.065),.29,.074,brass);
      for (const y of [.49,1.9]) c.beam(at(d*(w+.13),y),at(d*(w+.13),y+.074),.247,.41,brass,Skin.Grain,1,ew?Math.PI/2:0);
    }
  }
  if (place.id === 'peat-kiln') {
    c.turn(x,h-.33,z,6.55,5.6,.55,thatch,Skin.Peat,1,16);
    for (let i=0;i<8;i++) {
      const t = i/8;
      const r = 5.62-4.64*t*t;
      c.turn(x,h+.215+i*.38,z,r+.08,5.62-4.64*(t+.125)**2,.39,i%2?thatch:0x674941,Skin.Peat,1,16);
      if (i%3 === 0) c.turn(x,h+.22+i*.38,z,r+.12,r+.12,.077,iron,Skin.Peat,1,16);
    }
    c.turn(x,h+rise,z,1.08,.8,.76,iron,Skin.Peat);
    c.turn(x,h+rise+.72,z,.96,1,.23,thatch,Skin.Peat);
  } else {
    const moot = place.id === 'moothouse';
    roof(c,x,z,half,h,rise,thatch,moot?1:0,place.id!=='smokehouse');
    if (moot) {
      c.turn(x,h+rise-.87,z,1.57,1.37,1.89,bark,Skin.Grain);
      for (let i=0;i<12;i++) {
        const t = i*TAU/12;
        c.box(x+1.44*sin(t),h+rise+.37,z+1.44*cos(t),.38,.77,.077,brass,Skin.Wax,t,3);
      }
      c.turn(x,h+rise+.95,z,2.24,.32,1.76,thatch,Skin.Straw);
      c.turn(x,h+rise+2.7,z,.16,0,1.8,brass);
    }
    if (place.id === 'chandlery') {
      // Paired wax vents rise like two snuffer cones on the ridge.
      for (const d of [-1,1]) {
        c.turn(x+d*2,h+rise-.51,z,.591,.48,1.26,wood,Skin.Grain,1,8);
        c.turn(x+d*2,h+rise+.75,z,.773,.051,1.14,thatch,Skin.Straw,1,8);
        c.turn(x+d*2,h+rise+1.81,z,.073,0,.38,brass);
      }
    }
    if (place.id === 'smokehouse') {
      c.turn(x+2,3.97,z-1.6,1.05,.58,3.7,0x60483f,Skin.Peat,1,8);
      c.turn(x+2,3.66,z-1.6,1.34,1.05,.34,iron,Skin.Peat,1,8);
      for (const y of [5.94,7.47]) c.turn(x+2,y,z-1.6,.822,.816,.21,iron,Skin.Peat,1,8);
    }
    if (place.id === 'reed-loft') {
      for (let i=-4;i<=4;i++) c.beam([x+i,3.78,z-4.34],[x+i,3.78,z+4.34],.2,.24,wood);
      for (let i=0;i<8;i++) c.beam([x-4.3,3.95,z+1+i*.41],[x+4.3,3.95,z+1+i*.41],.38,.14,wood);
    }
  }
}
