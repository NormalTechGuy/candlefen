import { bark, cos, flax, sin, Skin, TAU, wood } from './carve.ts';
import type { Carving, P } from './carve.ts';

export const waterLevel = -1.23;

// Long peat hummocks. The reed instances follow the same axes as their banks.
export const islands = [
  [-49, -12, 5, .8], [-36, -38, 4, 2.5], [-9, -45, 6, .17], [13, -32, 5, 2.13],
  [46, -26, 4.7, 1.3], [43, 6, 5.4, .35], [33, 45, 5, .64], [11, 51, 3.8, 2.6],
  [-18, 38, 4.4, 1.5], [-46, 24, 4.8, 1.88], [-44, 18, 3.2, 2.1], [-4, -28, 3, .51],
] as const;

/** Merged into the walk mesh. No extra calls or lights out on the open fen. */
export function shallows(c:Carving) {
  for(const [x,z,r,yaw] of islands) {
    const shore:P[]=[];
    const crest:P=[x+.18*r*cos(yaw),waterLevel+.46,z+.18*r*sin(yaw)];
    for(let j=0;j<13;j++) {
      const a=j*TAU/13, u=cos(a)*r*(.88+.22*c.rand()), v=sin(a)*r*(.31+.16*c.rand());
      shore.push([x+u*cos(yaw)-v*sin(yaw),waterLevel-.098-c.rand()*.087,z+u*sin(yaw)+v*cos(yaw)]);
    }
    for(const [j,p] of shore.entries()) {
      const q=shore[(j+1)%shore.length]!;
      c.face(q,p,crest,null,j%3?0x524734:0x65543c,Skin.Peat,1,.36);
    }
    c.rod([x,waterLevel+.11,z],[x-.64,waterLevel+.58,z+.25],.34,.19,0x453832,5,Skin.Peat);
  }

  // Stumps of failed crossings, in pairs that still mark the width of a lost walk.
  for(const [x,z,yaw,n] of [[-46,-31,.38,5],[-24,31,.49,5],[16,47,-.8,6],[43,23,2.24,5],
    [14,-41,.07,6],[-12,-33,.39,5],[48,-16,1.74,5],[-52,5,1.24,4]] as const) {
    for(const d of [-1,1]) {
      let last:P|undefined;
      for(let j=0;j<n;j++) {
        const u=2.72*j, v=d*(1.17+c.rand()*.21);
        const px=x+u*cos(yaw)-v*sin(yaw), pz=z+u*sin(yaw)+v*cos(yaw);
        const h=waterLevel+.32+c.rand()**2*2.16;
        const tip:P=[px+c.rand()*.56-.28,h,pz+c.rand()*.45-.22];
        c.rod([px,waterLevel-.31,pz],tip,.217,.148,0x554035,5);
        if (j%3===0) {
          c.rod([tip[0],h-.19,tip[2]],tip,.181,.162,flax,5,Skin.Straw);
          c.beam(tip,[tip[0]+.114,h+.37,tip[2]-.04],.117,.124,bark,Skin.Grain,.13);
        }
        if (last && j===2) c.cord(last,tip,.571,.034,bark);
        if (last && j===n-1) c.beam(last,tip,.17,.188,wood);
        last=tip;
      }
    }
  }

  // A collapsed gable, one pitch stripped to the ribs. The ridge itself enters the water.
  const wreck=(along:number,across:number,h:number):P=>[
    -21+along*.85-across*.527,waterLevel+h+along*.29-across*.077,-37+along*.527+across*.85,
  ];
  c.rod(wreck(-5.7,0,1.42),wreck(5.2,0,1.42),.17,.23,bark);
  for (const sign of [-1,1]) {
    for (let i=-4;i<=4;i++) c.beam(wreck(i,0,1.38),wreck(i,sign*3.95,-1.21),.206,.196,bark);
    for (let row=0;row<3;row++) {
      const outer=1.16*(3-row),inner=outer-1.16;
      for(let i=-8;i<=7;i++) {
        if (sign<0 && i>0 && i<6 && row<2 || c.rand()<.129) continue;
        const a=i*.549,b=a+.548,edge=outer+.18*c.rand();
        const p=wreck(a,sign*edge,1.73-edge*.684),q=wreck(b,sign*edge,1.73-edge*.684);
        const hue=i%3===0 ? 0x81704d:0x695c45;
        c.face(p,q,wreck(b,sign*inner,1.54-inner*.684),wreck(a,sign*inner,1.54-inner*.684),hue,Skin.Straw);
        c.face(p,q,wreck(b,sign*edge,1.53-edge*.684),wreck(a,sign*edge,1.53-edge*.684),bark,Skin.Straw);
      }
    }
    c.beam(wreck(4.37,sign*3.7,-1.03),wreck(4.37,-sign*.56,1.998),.26,.251,wood);
    c.beam(wreck(4,sign*2.55,-1.3),wreck(4,sign*2.55,-.2),.24,.23,bark);
  }
  c.beam(wreck(4,-3.47,-.38),wreck(4,3.47,-.38),.21,.24,bark);
  c.beam(wreck(4,0,-1.93),wreck(4,0,1.56),.29,.32,wood);
  for(let i=-7;i<=7;i++) {
    if(i===3 || i===4 || i===-2) continue;
    const r=i*.397;
    c.beam(wreck(4,r,-.51-c.rand()*.92),wreck(4,r,1.43-Math.abs(r)*.682),.15,.389,0x704936,Skin.Grain,1,.55);
  }
}
