import {
  BackSide, Camera, FogExp2, Group, InstancedMesh, Matrix4, Mesh,
  PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import type { Material, Scene, TextureDataType, WebGLRenderer } from 'three';
import { region } from './resolution.ts';
import { BOARDWALKS, LAMPS, PLACES } from '../../../shared/layout.ts';
import { bark, Carving, cos, dice, sin, Skin, TAU } from './carve.ts';
import type { P } from './carve.ts';
import type { Glow } from './furnish.ts';
import { islands, waterLevel } from './shallows.ts';

const pier = PLACES.find(p=>p.id==='ferry')!.floor;
const occupied = [...BOARDWALKS,...PLACES.map(p => p.floor),{...pier,z1:pier.z1+3.16}];

function copse(material: Material, glow:Glow[]) {
  const rand = dice(941);
  const matrix = new Matrix4();
  const patches: InstancedMesh[] = [];
  for (let k=0;k<4;k++) {
    const c = new Carving(22+k);
    const tree = k < 2;
    if (tree) {
      const branch = (p:P, length:number, theta:number, slant:number, radius:number, depth:number) => {
        const dx = sin(theta)*slant*length, dz = cos(theta)*slant*length;
        const q:P = [p[0]+dx,p[1]+length*Math.sqrt(1-slant**2),p[2]+dz];
        c.rod(p,q,radius,depth ? radius*.71 : 0,0x493c36,depth>2?6:4);
        if (!depth) return;
        branch(q,length*.77,theta+(rand()-.5)*2.71,rand()*.53,radius*.71,depth-1);
        branch(q,length*(.49+rand()*.41),theta+1.3+rand(),.61+rand()*.38,radius*.54,depth-1);
        if (depth===2 && rand()<.5) c.rod(q,[q[0]+.08,q[1]-length,q[2]],.056,0,0x475244,4,Skin.Straw);
      };
      branch([0,-.37,0],1.75+rand(),k+1,.24,.413,4);
      for (let i=0;i<6;i++) c.rod([0,.85,0],[sin(i)*.83,-.23,cos(i)*.83],.16,.26,bark,5);
    } else {
      for (let j=0;j<24;j++) {
        const x = rand()*1.6-.8,z = rand()*1.6-.8,h = .61+rand()*1.68, d = .07+rand()*.412;
        const t = rand()*TAU, tip:P = [x+sin(t)*d,h,z+cos(t)*d];
        const col = [0x7a7540,0x677247,0x887451,0x665c39][j%4]!;
        if (j%6===0) {
          // A full-width stem meets the seed head even when seen edge-on from the water.
          c.face([x-.031,-.11,z],[x+.031,-.11,z],[tip[0]+.017,h,tip[2]],[tip[0]-.017,h,tip[2]],col,Skin.Straw,1,.38);
          c.face([x,-.11,z+.031],[x,-.11,z-.031],[tip[0],h,tip[2]-.017],[tip[0],h,tip[2]+.017],col,Skin.Straw,1,.38);
          c.rod(tip,[tip[0]+.03,h+.31,tip[2]],.036,.024,0x99582c,4);
        } else {
          c.face([x-.052,-.11,z],[x+.052,-.11,z],tip,null,col,Skin.Straw,1,.38);
          c.face([x,-.11,z+.048],[x,-.11,z-.048],tip,null,col,Skin.Straw,1,.38);
        }
      }
      for (let i=0;i<4;i++) c.turn(rand()*2-.9,.03+rand()*.028,rand()*2-.9,.18,.21,.018,0x55633a,Skin.Peat,1,7);
    }
    const count = tree?52:321;
    const mesh = new InstancedMesh(c.geometry(),material,count);
    mesh.receiveShadow = true;
    for (let i=0;i<count;) {
      let x = (rand()-.5)*(tree?148:106), z = (rand()-.5)*(tree?148:106);
      // Cluster a share of the existing reed budget on peat instead of adding instances.
      if(!tree && i%5===0) {
        const [cx,cz,r,yaw]=islands[(i/5+k*5)%islands.length]!;
        const u=(rand()-.5)*r*1.48, v=(rand()-.5)*r*.45;
        x=cx+u*cos(yaw)-v*sin(yaw); z=cz+u*sin(yaw)+v*cos(yaw);
      } else {
        const gap = tree ? 4.14 : .79;
        if (occupied.some(r=>x>r.x0-gap && x<r.x1+gap && z>r.z0-gap && z<r.z1+gap)) continue;
        if(tree && (x+21)**2+(z+37)**2<51) continue;
      }
      const s = tree ? .59+rand()*1.41 : .51+rand()*.81;
      matrix.makeRotationY(rand()*TAU).scale(new Vector3(s,s,s)).setPosition(x,waterLevel,z);
      mesh.setMatrixAt(i++,matrix);
      if (!tree && rand()<.09) glow.push([x,waterLevel+1.5+rand(),z,.715]);
    }
    patches.push(mesh);
  }
  return patches;
}

const noise = `
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 a=floor(p),b=fract(p); b=b*b*(3.-2.*b);
  return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
}`;

const vertex = `varying vec3 vPos;
void main(){
  vPos=(modelMatrix*vec4(position,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(vPos,1.);
}`;

export function fen(scene:Scene, root:Group, camera:Camera, renderer:WebGLRenderer, material:Material,
                    glow:Glow[], lamps:Vector3[], touch:boolean, type:TextureDataType) {
  const time = {value:0};
  const fog = new FogExp2(0x739e99,.042);
  scene.fog = fog; scene.background = fog.color;
  const uniforms = { time, air:{value:fog.color}, density:{value:fog.density}, night:{value:0} };
  const patches = copse(material,glow);
  root.add(...patches);
  const sky = new Mesh(new SphereGeometry(98,32,16),new ShaderMaterial({
    side:BackSide, depthWrite:false, uniforms, precision:'highp',
    vertexShader:`varying vec3 vPos;
    void main(){
      vPos=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(vPos,1.);
      gl_Position.z=gl_Position.w;
    }`,
    fragmentShader:`uniform float time,night;uniform vec3 air;varying vec3 vPos;
    ${noise}
    void main(){
      vec3 v=normalize(vPos-cameraPosition);
      vec2 p=v.xz/(max(.0,v.y)+.165)*1.8+vec2(time*.008,0.);
      float h=smoothstep(-.02,.62,v.y);
      float bank=.6*noise(p)+.29*noise(p*2.6)+.11*noise(p*7.);
      float sun=length(v-normalize(vec3(-.55,.415,-.7)));
      vec3 disk=vec3(1.,.83,.56)*(.27*exp(-sun*3.)+1.14*(1.-smoothstep(.043,.047,sun)));
      vec3 sky=air*mix(vec3(1.),vec3(.18,.36,.5)+bank,h);
      gl_FragColor=vec4(sky+disk*(1.-bank*.73)*mix(1.,.087,night),1.);
    }`,
  }));
  sky.frustumCulled=false; sky.renderOrder=-20; root.add(sky);
  const mirror = new Camera(); mirror.matrixAutoUpdate=false;
  const reflect = new Matrix4().makeScale(1,-1,1).setPosition(0,2*waterLevel,0);
  const flip = new Matrix4().makeScale(1,-1,1);
  const target = new WebGLRenderTarget(1,1,{type});
  const area=new Vector4();
  const project = new Matrix4();
  const water = new Mesh(new PlaneGeometry(252,252),new ShaderMaterial({
    precision:'highp',defines:touch?{PHONE:1}:{},
    uniforms:{...uniforms,mirror:{value:target.texture},project:{value:project},lamps:{value:lamps},detail:{value:1},area:{value:area}},
    vertexShader:vertex,fragmentShader:`
    uniform sampler2D mirror;
    uniform mat4 project;
    uniform vec4 area;
    uniform vec3 air,lamps[${LAMPS.length}];
    uniform float time,night,density,detail;
    varying vec3 vPos;
    ${noise}
    void main(){
      vec2 p=vPos.xz;
      vec3 eye=cameraPosition-vPos;
      float d=length(eye), angle=1.-max(0.,eye.y/d);
      float a=noise(p*vec2(.72,2.39)+time*.13);
      float b=noise(p*vec2(2.,6.1)-time*.19);
      float ripple=(a-.5)*.54+(b-.5)*.46;
      if(detail>.7) ripple+=.14*(noise(p*vec2(5.1,15.4)+time*.34)-.5);
      vec4 q=project*vec4(vPos,1.);
      vec2 uv=q.xy/q.w*.5+.5;
      vec2 warp=vec2(.013*(b-.5),.054*ripple)*min(1.,22./d);
      #ifdef PHONE
        vec2 lookup=clamp((uv+warp)*area.xy,area.zw,area.xy-area.zw);
      #else
        vec2 lookup=clamp(uv+warp,.001,.999);
      #endif
      vec3 reflection=detail>0.?texture2D(mirror,lookup).rgb:air*(.31+ripple*.47);
      vec3 col=mix(air*vec3(.022,.071,.073),reflection*vec3(.53,.72,.71),.08+pow(angle,3.)*.67);
      col+=air*.26*smoothstep(.267,.49,ripple);
      for (int i=0;i<${LAMPS.length};i++) {
        vec3 l=lamps[i]; vec2 delta=p-l.xy;
        float glint=max(0.,dot(normalize(delta+.001),normalize(eye.xz)));
        col+=vec3(1.,.41,.089)*max(0.,l.z)*(.043+pow(glint,23.)*(.25+b*b))/(1.+dot(delta,delta)*.83);
      }
      // A sunken back breaks the reflection for a few seconds, beyond the outer walks.
      float pass=mod(time+13.,83.);
      if(pass<18.) {
        float side=mod(floor((time+13.)/83.),2.)*2.-1.;
        vec2 body=p-vec2(side*45.,(pass-9.)*7.);
        body.x+=sin(time+body.y*.39)*1.49;
        float back=length(body*vec2(.49,.101));
        col*=.19+.81*smoothstep(.64,1.15,back);
        col+=air*.24*(1.-smoothstep(.0,.19,abs(back-1.+ripple*.12)));
      }
      gl_FragColor=vec4(mix(air,col,exp(-d*d*density*density)),1.);
    }`,
  }));
  water.rotation.x=-Math.PI/2; water.position.y=waterLevel; root.add(water);
  const clouds = new InstancedMesh(new PlaneGeometry(1,1),new ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,precision:'highp',vertexShader:`
      uniform float time; varying vec2 st; varying float fade;
      void main(){
        vec3 p=instanceMatrix[3].xyz;
        float j=float(gl_InstanceID);
        bool smoke=j<12.;
        float t=fract(j*.134+time*.094);
        if(smoke) p+=vec3(t*t*4.,t*5.,sin(j+t*1.7)*.64);
        else p+=vec3(8.*sin(j+time*.031),.15*sin(time*.21+j),5.*cos(j+time*.035));
        vec4 mv=viewMatrix*vec4(p,1.);
        mv.xy+=position.xy*(smoke?vec2(.93+t*4.):vec2(21.,2.1+sin(j)));
        gl_Position=projectionMatrix*mv;
        st=uv; fade=smoke?-sin(t*3.14)*.27:.196*smoothstep(1.,8.,-mv.z);
      }`,fragmentShader:`
      varying vec2 st; varying float fade;uniform vec3 air;uniform float time;
      ${noise}
      void main(){
        float v=1.-smoothstep(.04,.5,length(st-.5));
        float f=noise(st*vec2(6.,3.)+time*.045);
        gl_FragColor=vec4(air*(fade<0.?.21:1.18),abs(fade)*v*(.61+f));
      }`,
  }),156);
  const rand = dice(614), m = new Matrix4();
  const smoke = PLACES.find(p=>p.id==='smokehouse')!.floor;
  for (let i=0;i<156;i++) {
    if (i<12) m.makeTranslation((smoke.x0+smoke.x1)/2+2,7.59,(smoke.z0+smoke.z1)/2-1.6);
    else m.makeTranslation(rand()*112-56,-.84+rand()*.841,rand()*112-56);
    clouds.setMatrixAt(i,m);
  }
  clouds.frustumCulled = false; root.add(clouds);
  let detail = 1;
  return {
    fog,
    size(w:number,h:number,level:number) {
      detail = level;
      water.material.uniforms.detail!.value=level*.5;
      target.setSize(Math.max(1,Math.floor(w*level*.24)),Math.max(1,Math.floor(h*level*.24)));
      clouds.count = [48,96,156][level]!;
      for (const mesh of patches) mesh.count = Math.floor(mesh.instanceMatrix.count*[.36,.71,1][level]!);
    },
    viewport(width:number,height:number) {
      const w=Math.max(1,Math.floor(width*detail*.24)), h=Math.max(1,Math.floor(height*detail*.24));
      region(target,w,h);
      area.set(w/target.width,h/target.height,.5/target.width,.5/target.height);
    },
    render(seconds:number,night:number) {
      uniforms.night.value=night; time.value=seconds; uniforms.density.value=fog.density;
      camera.updateWorldMatrix(true,false);
      sky.position.setFromMatrixPosition(camera.matrixWorld);
      if (!detail) return;
      mirror.matrix.multiplyMatrices(reflect,camera.matrixWorld).multiply(flip);
      mirror.matrixWorldNeedsUpdate=true; mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      project.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      water.visible=false;
      const previous=renderer.getRenderTarget();
      // Reuse the last sun depth map here; only the main view needs to update it.
      const shadows=renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate=false;
      renderer.setRenderTarget(target); renderer.render(scene,mirror); renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate=shadows;
      water.visible=true;
    },
    dispose() { target.dispose(); },
  };
}
