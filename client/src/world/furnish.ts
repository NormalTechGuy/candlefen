import { canStand, GREAT_CANDLE_RADIUS, PLACES, seatPosition, STATION_TABLES } from '../../../shared/layout.ts';
import type { Place } from '../../../shared/layout.ts';
import type { TraceView } from '../../../shared/protocol.ts';
import { bark, brass, Carving, cos, flax, iron, sin, Skin, TAU, wood } from './carve.ts';
import type { P } from './carve.ts';

export type Glow = [number, number, number, number];
const cream = 0xffe0a4;

/** Both the baked rail and the viewer's removable tally panel follow the same solid. */
export const benches=STATION_TABLES.map(table=>{
  const station=PLACES.find(p=>p.id===table.place)!.station!;
  const mid=(table.z0+table.z1)/2, side=Math.sign(mid-station.z);
  return {table,mid,side,rail:mid+side*.27};
});

function votive(c: Carving, glow: Glow[], x:number, y:number, z:number, size:number) {
  c.turn(x,y,z,.068,.061,size,cream,Skin.Wax,1.38,7);
  c.turn(x,y+size,z,.046,0,.15,0xffb84f,Skin.Wax,14,6);
  glow.push([x,y+size+.057,z,.58]);
}

function ring(c:Carving, x:number, z:number, r:number, w:number, hue:number, light:number, n = 36) {
  for (let i=0; i<n; i++) {
    const t = i*TAU/n, u = (i+1)*TAU/n;
    c.face([x+sin(t)*r,.009,z+cos(t)*r],[x+sin(u)*r,.009,z+cos(u)*r],
      [x+sin(u)*(r-w),.009,z+cos(u)*(r-w)],[x+sin(t)*(r-w),.009,z+cos(t)*(r-w)],hue,Skin.Wax,light);
  }
}

export function chairs(seats:number) {
  const c = new Carving(22);
  for (let i=0; i<seats; i++) {
    const {x,z,yaw} = seatPosition(i,seats);
    const at = (u:number,y:number,d:number):P => [x+cos(yaw)*u+sin(yaw)*d,y,z-sin(yaw)*u+cos(yaw)*d];
    for (const side of [-1,1]) {
      for (const back of [-1,1]) {
        c.beam(at(side*.31,0,back*.265),at(side*.236,.42,back*.213),.092,.112,bark);
      }
      c.beam(at(side*.273,.38,.24),at(side*.317,.86,.355),.085,.079,wood);
      c.turn(...at(side*.317,.86,.355),.057,.018,.105,brass);
    }
    c.beam(at(-.35,.74,.334),at(.35,.74,.334),.085,.185,wood);
    c.box(...at(0,.41,0),.73,.1,.636,wood,Skin.Grain,yaw);
    c.box(...at(0,.47,0),.602,.049,.546,0x984b36,Skin.Straw,yaw);
    c.box(...at(0,.743,.29),.075,.139,.043,brass,Skin.Wax,yaw,1.5);
  }
  return c.geometry();
}

export function greatCandle() {
  const c = new Carving();
  c.turn(0,0,0,.342,.314,1,cream,Skin.Wax,1.44,21);
  c.turn(0,.95,0,.319,.351,.053,cream,Skin.Wax,1.85,21);
  c.turn(0,1,0,.025,.019,.107,iron,Skin.Peat);
  for (let i=0;i<21;i++) {
    const a = TAU*i/21;
    c.rod([sin(a)*.32,1,cos(a)*.32],[sin(a)*.326,.845-c.rand()**2*.61,cos(a)*.326],.049,.015,cream,6,Skin.Wax,1.72);
  }
  return c.geometry();
}

function chamber(c:Carving, glow: Glow[]) {
  // The empty chair has no place in the ring: it looks in from the eastern wall.
  c.box(5.83,.47,0,.72,.133,.99,bark);
  for (const d of [-1,1]) {
    c.beam([5.51,0,d*.426],[5.51,.54,d*.426],.141,.14,wood);
    c.beam([6.11,0,d*.426],[6.21,1.67,d*.426],.154,.147,bark);
    c.turn(6.21,1.67,d*.426,.091,.012,.196,brass);
    c.beam([6.12,1.67,d*.426],[6.12,1.97,0],.133,.14,wood);
    c.beam([6.071,1.41,d*.19],[6.071,1.15,0],.063,.047,brass);
    c.beam([6.071,1.41,d*.19],[6.071,1.67,0],.063,.047,brass);
  }
  c.box(6.17,1.18,0,.15,1.01,.72,0x573328);
  ring(c,0,0,3.47,.071,brass,1.3); ring(c,0,0,3.3,.022,brass,1);
  ring(c,0,0,1.32,.069,brass,1);
  c.turn(0,.014,0,GREAT_CANDLE_RADIUS,GREAT_CANDLE_RADIUS-.024,.142,bark);
  c.turn(0,.158,0,GREAT_CANDLE_RADIUS-.029,.557,.161,brass,Skin.Peat);
  c.turn(0,.32,0,.592,.671,.093,iron); c.turn(0,.416,0,.664,.46,.071,cream,Skin.Wax);
  for (let i=0;i<16;i++) {
    const t=i*TAU/16;
    const at = (r:number,h:number):P => [sin(t)*r,h,cos(t)*r];
    c.face(at(1.54,.013),[sin(t+.049)*1.77,.013,cos(t+.049)*1.77],at(i%2 ? 2.24:2.91,.013),[sin(t-.049)*1.77,.013,cos(t-.049)*1.77],brass,Skin.Peat,1.43);
    if (i%2 === 0) votive(c,glow,...at(GREAT_CANDLE_RADIUS-.099,.17),.154+c.rand()*.12);
    c.beam(at(2.7,3.19),[sin(t+TAU/16)*2.7,3.19,cos(t+TAU/16)*2.7],.169,.134,bark);
    if (i%4 === 0) c.rod(at(2.7,3.2),at(1.28,6.54),.037,.037,iron,5);
    else votive(c,glow,...at(2.7,3.25),.18+c.rand()*.3);
  }
  for (const sign of [-1,1]) {
    for (const dz of [-4,0,4]) {
      c.beam([sign*6.48,.84,dz-1.51],[sign*6.48,.84,dz+1.51],.7,.124,wood);
      for (let i=0;i<8;i++) votive(c,glow,sign*(6.26+c.rand()*.37),.907,dz-1.2+i*.338,.166+c.rand()*.516);
    }
    for (const side of [-1,1]) {
      const x = sign*3.52, z = side*6.68;
      c.box(x,2.42,z,1.28,2.88,.069,0x963e2e,Skin.Straw);
      c.face([x-.64,.98,z],[x+.64,.98,z],[x,.49,z],null,0x963e2e,Skin.Straw);
      for (const d of [-1,1]) {
        c.beam([x,1.61,z],[x+d*.436,2.32,z],.096,.061,brass);
        c.beam([x+d*.436,2.32,z],[x,3.37,z],.096,.061,brass);
      }
      c.turn(x,1.96,z-side*.061,.107,0,.76,brass,Skin.Wax);
    }
  }
}

function sheaf(c: Carving, x:number,y:number,z:number,h:number) {
  c.turn(x,y,z,.281,.167,h*.48,flax,Skin.Straw);
  c.turn(x,y+h*.48,z,.167,.33,h*.42,0xb7934c,Skin.Straw);
  c.turn(x,y+h*.47,z,.195,.196,.136,0x993c29,Skin.Grain);
  for (let j=0;j<14;j++) {
    const t = c.rand()*TAU, a = h*(.84+c.rand()*.37);
    c.beam([x+.125*sin(t),y+h*.5,z+.125*cos(t)],[x+.38*sin(t),y+a,z+.38*cos(t)],.057,.041,j%2?0xb49958:0xe1c27b,Skin.Straw,.37);
    if (j%3===0) c.turn(x+.38*sin(t),y+a,z+.38*cos(t),.033,.014,.23,0xe9ac4c,Skin.Straw,1,5);
  }
}

function dippingRack(c: Carving, x:number,z:number,smoke:boolean,dx:number) {
  const x0 = x-1.72, x1 = x+1.72;
  for (const a of [x0,x1]) c.beam([a,0,z],[a,2.86,z],.106,.106,bark);
  c.beam([x0-.12,2.67,z],[x1+.12,2.67,z],.136,.14,wood);
  c.cord([x0,2.52,z],[x1,2.52,z],.15,.026);
  for (let i=0;i<10;i++) {
    const px = x0+.212+i*.331, y = 2.52-.15*sin(i*.314), l = .433+c.rand()*.612;
    c.rod([px,2.63,z],[px,y-.25,z],.013,.013,flax,4);
    if (smoke) {
      const t = c.rand()-.5, col = i%2?0x925032:0x543733;
      const a:P = [px,y-.15,z], b:P = [px+t*.21,y-l*.63,z+.084], d:P = [px-t*.18,y-l,z];
      c.rod(a,b,.022,.083,col); c.rod(b,d,.083,.059,col);
      c.rod(d,[d[0]-.048,d[1]-.21,z-.06],.06,.026,col);
      c.turn(d[0],d[1],z+dx*.059,.018,.018,.033,brass);
    } else {
      for (const s of [-1,1]) {
        c.rod([px,y-.15,z],[px+s*.067,y-.267,z],.011,.01,flax,4);
        c.turn(px+s*.067,y-l,z,.057,.038,l-.25,i%3?cream:brass,Skin.Wax,1.5,7);
      }
    }
  }
}

function boat(c:Carving, x:number,z:number) {
  for (let i=-4; i<=4; i++) c.beam([x-2.32,-.91,z+i*.18],[x+2.32,-.91,z+i*.18],.176,.085,wood);
  for (const d of [-1,1]) {
    c.box(x+2.33*d,-.657,z,.12,.61,1.72,bark);
    for (let i=0;i<3;i++) c.beam([x-2.46,-.85+.182*i,z+d*(.84+.038*i)],[x+2.46,-.85+.182*i,z+d*(.84+.038*i)],.117,.173,i===2?0xb05c3e:bark);
    c.beam([x+d*1.29,-.56,z-.83],[x+d*1.29,-.56,z+.83],.356,.105,wood);
    c.cord([x+2*d,-.39,z-.89],[x+2*d,.76,z-1.95],.22,.033);
  }
  const tip:P = [x-1.64,2.39,z+.38];
  c.rod([x-1.54,-.92,z+.31],tip,.081,.051,wood);
  c.cord(tip,[x+2.28,-.32,z+.82],.29,.024);
  c.face(tip,[x-1.61,.414,z+.38],[x+.947,.296,z+.65],null,0xb79064,Skin.Straw);
  c.face([x-1.61,.414,z+.38],[x+.947,.296,z+.65],[x-.32,.062,z+.488],null,0xad5637,Skin.Straw);
  c.rod([x-1.98,-.21,z+.5],[x+1.82,-.02,z-.57],.044,.045,wood);
  c.beam([x+1.82,-.02,z-.57],[x+2.55,.04,z-.74],.26,.066,flax);
}

export function furnish(c:Carving, place:Place, glow: Glow[]) {
  if (!place.station) { chamber(c,glow); return; }
  const {x,z} = place.station, {x0,x1,z1} = place.floor;
  const {table,mid,side:sz,rail}=benches.find(b=>b.table.place===place.id)!;
  const sx = x>(x0+x1)/2 ? 1 : -1;
  const xw = x+sx*1.46, zw = z+sz*1.42;
  // Open chevrons, not a second protection ring around the bench.
  for (const d of [-1,1]) for (const e of [-1,1]) {
    const tip:P=[x+d*.91,.009,z];
    const end:P=[x+d*.46,.009,z+e*.47];
    c.face(tip,end,[end[0]-.061*d,.009,end[2]],[tip[0]-.115*d,.009,z],brass,Skin.Wax,2.4);
  }
  const halfDepth=(table.z1-table.z0)/2;
  for (const a of [-1,1]) {
    const end=a<0?table.x0:table.x1;
    const strip=mid+a*(halfDepth+.01)/2;
    c.box(end-a*.23,.397,mid,.159,.794,.47,bark);
    c.beam([table.x0,.822,strip],[table.x1,.822,strip],halfDepth-.01,.123,wood);
    c.beam([end-a*.19,.044,mid],[end-a*.69,.773,mid],.084,.098,bark);
  }
  for (let i=0;i<3;i++) votive(c,glow,x-sx*.94,.885,z+sz*(.64+i*.211),.148+.312*c.rand());
  // The tally hangs above the oath-knot. Only the lower, worn edge bears old scars.
  for (const d of [-1,1]) {
    c.beam([x+d*1.18,.86,rail],[x+d*1.18,2.67,rail],.094,.124,bark);
    c.turn(x+d*1.18,2.55,rail,.097,.017,.21,brass);
    c.beam([x,1.99,rail],[x+.177*d,1.719,rail],.041,.046,brass,Skin.Wax,1,0,4);
    c.beam([x+.177*d,1.719,rail],[x,1.51,rail],.041,.046,brass,Skin.Wax,1,0,4);
  }
  c.beam([x-1.29,2.31,rail],[x+1.29,2.31,rail],.112,.606,0x603c2f);
  c.beam([x-1.2,2.61,rail],[x+1.2,2.61,rail],.155,.064,wood);
  c.beam([x-1.21,2.01,rail],[x+1.21,2.01,rail],.143,.078,bark);
  for (let j=0;j<12;j++) {
    const px=x-1.02+.17*j, h=2.135+c.rand()*.087;
    c.beam([px,h,rail-sz*.059],[px+.107,h-.066,rail-sz*.059],.011,.032,0x302726);
    if (j%3===1) c.beam([px-.06,h-.067,rail-sz*.06],[px+.185,h+.038,rail-sz*.06],.011,.021,0x8e7764);
  }
  c.turn(x,1.648,rail,.052,0,.207,cream,Skin.Wax,8);
  glow.push([x,1.72,rail,.64]);
  switch (place.id) {
    case 'chandlery': {
      dippingRack(c,x-sx*3.76,zw,false,-sz);
      for (let j=0;j<3;j++) {
        const p = z+sz*(-3.65+j*1.36);
        c.beam([xw,2.18,p-.62],[xw,2.18,p+.62],.41,.11,wood);
        for (let k=0;k<7;k++) {
          const h = .16+c.rand()*.482;
          c.turn(xw,2.238,p-.533+.17*k,.067,.057,h,cream,Skin.Wax,1.32,6);
          if (k===5) votive(c,glow,xw+.194,2.238,p-.043,.41);
        }
      }
      for (let i=0;i<3;i++) {
        const px = x-sx*(2.57+1.21*i);
        c.turn(px,0,zw,.377,.494,.82,bronzePot,Skin.Peat);
        c.turn(px,.82,zw,.44,.44,.014,brass,Skin.Wax,2.4);
        votive(c,glow,xw,.007,z-sz*i*.53,.453+c.rand()*.6);
      }
      c.turn(x,.887,z+sz*.84,.32,.379,.346,iron,Skin.Peat);
      c.turn(x,1.234,z+sz*.84,.31,.31,.012,cream,Skin.Wax,2.4);
      for (let i=0;i<8;i++) c.turn(x+sx*(.54+c.rand()*.36),.885,z+sz*(.59+c.rand()*.41),.071,.059,.43*c.rand()+.093,cream,Skin.Wax);
      break;
    }
    case 'smokehouse': {
      dippingRack(c,x-sx*3.76,zw,true,-sz);
      for (let i=0;i<3;i++) {
        const p=z+1.62+i*1.74;
        c.turn(xw,.01,p,.48,.56,.54,bark);
        c.turn(xw,.54,p,.56,.451,.61,wood);
        for (const h of [.129,.896]) c.turn(xw,h,p,.519,.519,.092,iron);
        c.turn(xw,1.15,p,.454,.454,.034,flax);
        c.beam([xw-.21,1.12,p-.14],[xw+.28,2.29,p+.082],.081,.114,flax);
      }
      for (let i=0;i<3;i++) {
        const px = x-sx*(2.57+1.21*i);
        c.turn(px,.018,zw,.496,.442,.61,iron,Skin.Peat);
        c.turn(px,.63,zw,.388,.4,.031,0xff671c,Skin.Peat,5);
        glow.push([px,.78,zw,1.31]);
        for (let j=0;j<6;j++) c.beam([px-.42,.71,zw-.378+.149*j],[px+.42,.71,zw-.378+.149*j],.061,.049,iron);
      }
      for (let i=0;i<4;i++) {
        const p = z+sz*(.569+i*.137);
        c.rod([x-.59,.947,p],[x+.314,.947,p+.035],.018,.079,0x82adab,7,Skin.Wax);
        c.rod([x+.314,.947,p+.035],[x+.56,.947,p-.07],.079,.055,0xb88950);
      }
      c.box(x+.758,1.046,z+sz*.93,.088,.31,.44,0xb6bdbd,Skin.Peat);
      c.box(x+.758,1.2,z+sz*.59,.071,.089,.44,bark);
      break;
    }
    case 'reed-loft': {
      for (let i=0;i<8;i++) sheaf(c,x-sx*(1.76+i*.689),.007,zw-c.rand()*.37,1.41+c.rand()*1.46);
      for (let i=0;i<5;i++) sheaf(c,xw,.007,z-sz*(.2+i*.632),1.77+c.rand());
      for (let j=0;j<2;j++) c.beam([xw-.11,.02,z-5.5+j*.632],[xw+.297,4.28,z-5.5+j*.632],.12,.12,wood);
      for (let j=0;j<13;j++) c.beam([xw-.11+j*.031,.18+j*.312,z-5.5],[xw-.11+j*.031,.18+j*.312,z-4.87],.076,.081,flax);
      sheaf(c,x+.61,.882,z+sz*.938,.76);
      for (let i=0;i<14;i++) {
        const s = z+.586+c.rand()*.425;
        c.rod([x-.636,.918,s],[x+.34,1.005,s+.137],.035,.025,flax,4);
      }
      break;
    }
    case 'peat-kiln': {
      const px = x-3.41;
      c.turn(px,.004,zw,1.335,1.25,1.67,0x754d3f,Skin.Peat);
      c.turn(px,1.68,zw,1.25,.606,1.32,0x684a42,Skin.Peat);
      c.turn(px,2.99,zw,.607,.46,1.55,iron,Skin.Peat);
      const front = zw-1.342;
      c.box(px,.795,front,1.54,1.18,.148,iron,Skin.Peat);
      c.box(px,.783,front-.09,1.29,.927,.07,0xff8d26,Skin.Peat,0,8);
      for (let j=-3;j<=3;j++) c.box(px+j*.194,.829,front-.15,.069,1.15,.082,iron);
      for (let j=0;j<18;j++) c.box(px+c.rand()*1.21-.6,.374+c.rand()*.34,front-.187,.21,.176,.21,0x5c251a,Skin.Peat,c.rand());
      glow.push([px,.794,front-.27,3.53]);
      for (let j=0;j<11;j++) {
        const a=Math.PI*j/10;
        c.rod([px+.73*cos(a),1.23+.63*sin(a),front-.077],[px+.73*cos(a),1.23+.63*sin(a),front+.35],.123,.187,0x8c5741,6,Skin.Peat);
      }
      for (let j=0;j<37;j++) {
        const work = j<9;
        c.box(work?x+j%3*.33-.27:xw,work?.973+Math.floor(j/3)*.166:.11+Math.floor((j-9)/5)*.215,
          work?z+.867:z-(j-9)%5*.522-1,.326,work?.157:.21,.491,j%2?0x73473a:0x513d38,Skin.Peat,c.rand()*.169);
      }
      c.beam([x-.582,.976,z+.622],[x-.4,1.16,z+1.34],.067,.076,iron);
      break;
    }
    case 'ferry': {
      boat(c,x-2.27,z1+1.98);
      for (const a of [-1,1]) {
        c.rod([a*4.84,-2,z1-.24],[a*4.84,4.4,z1-.24],.203,.149,bark);
        c.beam([a*4.84,3.36,z1-.24],[a*3.53,4.04,z1-.24],.138,.196,wood);
      }
      c.beam([-5.43,4.03,z1-.24],[5.43,4.03,z1-.24],.23,.266,wood);
      c.cord([-4.84,3.74,z1-.24],[4.84,3.74,z1-.24],.94,.048);
      for (let j=0;j<18;j++) {
        const t = (j+.5)/18, px = (t-.5)*9.68, h = 3.74-3.76*t*(1-t);
        c.face([px-.191,h,z1-.25],[px+.191,h,z1-.25],[px+.091,h-.365-c.rand()*.41,z1-.25],null,j%3===0?0xdfac61:0x9e4936,Skin.Straw);
      }
      c.turn(x,.892,z+.832,.314,.372,.384,wood);
      for (let j=0;j<4;j++) c.turn(x,.93+.104*j,z+.832,.374,.38,.041,iron);
      c.turn(x,1.279,z+.832,.328,.328,.01,0x63564b,Skin.Peat);
      for (let i=0;i<4;i++) c.rod([x+.659,.927,z+.524+i*.164],[x+.713,1.24,z+1.202+i*.066],.035,.098,flax);
      break;
    }
  }
}
const bronzePot = 0x89482a;

/** Two banks of five. The dark lip and splintered pale facets read as cuts, not paint. */
export function tally(count:number) {
  const c=new Carving(632);
  c.beam([-1.104,0,-.014],[1.104,0,-.014],.026,.521,0x71452e);
  for(const x of [-1.052,1.052]) for(const y of [-.187,.187]) {
    c.rod([x,y,0],[x,y,.028],.032,.024,brass,6,Skin.Wax);
  }
  for (let i=0;i<count;i++) {
    const x=(i-4.5)*.191+(i<5?-.071:.071), y=.157+c.rand()*.072;
    const p:P=[x-.04,-y+.022,.005], q:P=[x+.057,.295,.005];
    const a:P=[x-.07,.028,.005], b:P=[x+.064,.044,.005];
    const groove:P=[x+.009,.027,.014];
    c.face(p,b,q,a,0x2d1913,Skin.Grain);
    c.face([x-.031,-y+.029,.009],groove,[x+.047,.282,.009],[x-.046,.034,.009],0xf5c680,Skin.Grain,1.61);
    c.face([x-.031,-y+.029,.009],[x+.047,.033,.009],[x+.047,.282,.009],groove,0xffe4b6,Skin.Wax,1.34);
    c.face([x+.014,.258,.011],[x+.098,.258,.011],[x+.073,.295,.011],null,0xffdfa1,Skin.Grain,1.36);
  }
  return c.geometry();
}

export function track(trace:TraceView) {
  const c = new Carving();
  if (trace.taken) {
    // Water wiped into arcs and crossing tool scrapes: no heading, footprint or material survives.
    for(let j=0;j<4;j++) {
      const r=.186+.062*j, start=j*2.23;
      for(let i=0;i<15;i++) {
        const t=start+i*.251, u=t+.264, w=.012+.073*sin(i*.21);
        const at=(a:number,d:number):P=>[sin(a)*d,.011+.002*j,cos(a)*d*.84];
        c.face(at(t,r),at(u,r),at(u,r+w),at(t,r+w),j%2?0x273539:0x374040,Skin.Wax);
        if(i%5<2) c.face(at(t,r+w),at(u,r+w),at(u,r+w+.014),at(t,r+w+.011),0x94bab9,Skin.Wax,1.27);
      }
    }
    for(const d of [-1,1]) for(let j=0;j<3;j++) {
      const z=(j-1)*.074, w=.238+c.rand()*.084;
      const h=.024+j*.002+d*.001;
      c.face([-w,h,z-d*w],[0,h,z+.031],[w,h,z+d*w],[0,h,z-.031],0xc1a986,Skin.Grain,1.07);
    }
    return c.geometry();
  }
  const a=sin(trace.heading), b=cos(trace.heading);
  const supported=(x:number,z:number)=>canStand(trace.x+b*x+a*z,trace.z-a*x+b*z);
  // Close to an edge, lay the trail up to the scene rather than out over open water.
  const start=supported(0,-1.32) ? -.144 : supported(0,1.32) ? 1.269 : .66;
  for (let i=0;i<5;i++) {
    const s = i%2 ? 1 : -1, x=s*.113, z=start-i*.343;
    if (!supported(x,z) || !supported(x,z+.135)) continue;
    const shine = 1-i*.089;
    for (const t of [0,.164]) {
      const w = t ? .053:.079;
      c.box(x,.018,z+t,w*2,.015,t?.09:.163,0x172929,Skin.Peat,-s*.14);
      c.box(x+s*(w-.009),.028,z+t,.021,.009,t?.085:.14,0x91e2dd,Skin.Wax,-s*.14,shine*2.46);
      if(!t) c.box(x,.028,z-.081,.116,.009,.024,0x91e2dd,Skin.Wax,-s*.14,shine*1.36);
    }
    for (let j=0;j<4;j++) c.turn(x+s*(.094+.148*c.rand()),.011,z+c.rand()*.16,.014,.02,.008,0x83b8b0,Skin.Wax,shine,5);
  }
  for (let i=0;i<21;i++) {
    const t = c.rand()*TAU, r = c.rand()**2*.495;
    let x = r*cos(t), z = r*sin(t);
    if(!supported(x,z)) { x=-x; z=-z; }
    const y = .016+.064*Math.max(0,1-r*6)*c.rand();
    switch (trace.residue) {
      case 'beeswax': c.turn(x,y,z,.079,.058,.047+c.rand()*.055,0xffc85f,Skin.Wax,2.15,6); break;
      case 'eel-scale': c.face([x-.065,y,z],[x,y+.051,z-.095],[x+.064,y,z],[x,y,z+.062],i%2 ? 0x8fffe5:0x699fcc,Skin.Wax,2.85); break;
      case 'reed-pollen': c.rod([x,y,z],[x+.092*sin(t),y+.133,z+.137*cos(t)],.024,.011,0xe6df76,4,Skin.Straw,3); break;
      case 'peat-ash': c.box(x,y+.025,z,.077,.061,.085,i%3 ? 0x695655:0xff794b,Skin.Peat,t,1.86); break;
      case 'river-silt': c.turn(x,y,z,.129,.064,.032,i%2?0x947564:0xbab4a8,Skin.Peat,2.92,9); break;
    }
  }
  return c.geometry();
}
