import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Float32BufferAttribute, Group,
  HemisphereLight, InstancedMesh, MathUtils, Mesh, MeshBasicMaterial, MeshPhongMaterial, PCFShadowMap,
  HalfFloatType, PointLight, Points, ShaderMaterial, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { LAMP_RADIUS, LAMP_WARNING_SECONDS, MIN_SEATS } from '../../../shared/constants.ts';
import { LAMPS, PLACES, seatPosition, STATION_TABLES, WALLS } from '../../../shared/layout.ts';
import type { Phase, View } from '../../../shared/protocol.ts';
import type { CreateWorld, Settings } from '../contracts.ts';
import { Carving, dice, sin, Skin, surfaces } from './carve.ts';
import { fen } from './fen.ts';
import { Finish } from './finish.ts';
import { benches, chairs, furnish, greatCandle, tally, track } from './furnish.ts';
import type { Glow } from './furnish.ts';
import { boardwalks, house } from './village.ts';
import { PhoneResolution } from './resolution.ts';

const work = PLACES.flatMap(p=>p.station ? [new Vector2(p.station.x,p.station.z)] : []);

/** Red: contact shade, green: ember spill, blue: wet patches. World-space XY of the bake is XZ. */
function floorLight(texture:CanvasTexture,seats:number) {
  const canvas:HTMLCanvasElement=texture.image;
  const ctx=canvas.getContext('2d')!;
  ctx.setTransform(10,0,0,10,512,512); ctx.fillStyle='#ff0000'; ctx.fillRect(-52,-52,104,104);
  const pool=(x:number,z:number,w:number,h:number,color:string)=>{
    ctx.save(); ctx.translate(x,z); ctx.scale(w,h);
    const fade=ctx.createRadialGradient(0,0,0,0,0,1);
    fade.addColorStop(0,color); fade.addColorStop(1,'transparent');
    ctx.fillStyle=fade; ctx.fillRect(-1,-1,2,2); ctx.restore();
  };
  ctx.globalCompositeOperation='multiply';
  for (const w of WALLS) {
    const n=Math.ceil(Math.hypot(w.x1-w.x0,w.z1-w.z0)/.58);
    for(let i=0;i<=n;i++) pool(w.x0+(w.x1-w.x0)*i/n,w.z0+(w.z1-w.z0)*i/n,1.26,1.26,'#00000072');
  }
  for(let i=0;i<seats;i++) {
    const p=seatPosition(i,seats); pool(p.x,p.z,.87,.78,'#000000ea');
  }
  pool(0,0,2.44,2.44,'#000000ec');
  for(const l of LAMPS) pool(l.x,l.z,.59,.59,'#000000bf');
  for(const table of STATION_TABLES) {
    pool((table.x0+table.x1)/2,(table.z0+table.z1)/2,2.23,1.17,'#000000ed');
  }
  ctx.globalCompositeOperation='lighter';
  for (const p of PLACES) {
    if (!p.station) continue;
    const {x,z}=p.station;
    if(p.id==='smokehouse'||p.id==='chandlery') pool(x-Math.sign(x)*3.73,z+1.08*Math.sign(z),3.71,2.24,p.id==='smokehouse'?'#00ff00':'#006100');
    if(p.id==='peat-kiln') pool(x-3.41,z-.51,3.04,3.03,'#00ff00');
  }
  const rand=dice(721);
  for(let i=0;i<3300;i++) pool(rand()*88-44,rand()*88-44,.33+rand()*1.24,.146+rand()*.54,'#0000bb');
  ctx.globalCompositeOperation='source-over';
  texture.needsUpdate=true;
}

/** Light the exact protection disc, including plank intersections beyond a doorway. */
function wetTimber(lamps:Vector3[], field:CanvasTexture, darkness:{value:number}) {
  const material = new MeshPhongMaterial({
    vertexColors:true,map:surfaces(),side:DoubleSide,specular:0x33271f,shininess:29,precision:'highp',
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.lamps={value:lamps}; shader.uniforms.work={value:work};
    shader.uniforms.field={value:field}; shader.uniforms.darkness=darkness;
    shader.vertexShader=`varying vec3 timber;\n`+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec4 local=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        local=instanceMatrix*local;
      #endif
      timber=(modelMatrix*local).xyz;
    `);
    shader.fragmentShader=`varying vec3 timber;uniform sampler2D field;uniform float darkness;uniform vec3 lamps[${lamps.length}];uniform vec2 work[${work.length}];\n`+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 glow=max(vec3(0.),vColor.rgb-vec3(1.1));
      float ground=1.-smoothstep(.035,.22,abs(timber.y));
      vec3 localLight=texture2D(field,vec2(.5)+timber.xz*vec2(10.,-10.)/1024.).rgb;
      float wet=localLight.b*ground;
      // At night the bench inlays and ember spill are not protection cues.
      float decor=1.-darkness;
      outgoingLight+=glow*vec3(.65,.55,.45)*mix(1.,.34*(1.-ground),darkness);
      outgoingLight+=localLight.g*(1.-smoothstep(1.36,3.5,timber.y))*mix(1.,.09*(1.-ground),darkness)*vec3(1.,.28,.061)*(diffuseColor.rgb*2.44+.034);
      if(decor>0.) for(int i=0;i<${work.length};i++) {
        vec3 gap=timber-vec3(work[i].x,1.26,work[i].y);
        float d2=dot(gap,gap);
        outgoingLight+=diffuseColor.rgb*vec3(1.,.57,.23)*1.27*decor/(1.+d2*d2*.136);
      }
      for(int i=0;i<${lamps.length};i++) {
        vec3 lamp=lamps[i];
        vec2 delta=timber.xz-lamp.xy;
        float d2=dot(delta,delta);
        if(lamp.z==0. || d2>${(LAMP_RADIUS+.11)**2}) continue;
        float d=sqrt(d2);
        // Negative strength is only the cold, collapsing outline of an extinguished wick.
        float radius=${LAMP_RADIUS}*(lamp.z<0.?-lamp.z:1.);
        float pool=1.-smoothstep(radius-.21,radius+.025,d);
        float ring=1.-smoothstep(.038,.097,abs(d-radius));
        if(lamp.z<0.) {
          outgoingLight+=vec3(.056,.112,.142)*ground*(-lamp.z)*(ring+.22*pool);
        } else {
          float wash=pool*(.33+1.96/(1.+d2*.37))*(1.-smoothstep(2.1,4.3,timber.y));
          float twist=sin(dot(delta,vec2(11.,14.)));
          outgoingLight+=vec3(1.,.51,.154)*(lamp.z*wash*diffuseColor.rgb+max(.64,lamp.z)*ring*ground*(.49+.063*twist));
        }
      }
      float grazing=1.-abs(normalize(cameraPosition-timber).y);
      outgoingLight*=mix(1.,localLight.r,ground*.87)*(1.-wet*.27);
      outgoingLight+=wet*grazing*grazing*fogColor*.25;
      #include <opaque_fragment>
    `);
  };
  return material;
}

function coronas(glow:Glow[]) {
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(glow.flatMap(([x,y,z])=>[x,y,z]),3));
  g.setAttribute('radius',new Float32BufferAttribute(glow.map(p=>p[3]),1));
  const uniforms = {scale:{value:1},time:{value:0},night:{value:0},kindle:{value:new Float32Array(LAMPS.length)}};
  const points = new Points(g,new ShaderMaterial({
    transparent:true,blending:AdditiveBlending,depthWrite:false,uniforms,precision:'highp',
    vertexShader:`attribute float radius;uniform float scale,time,night,kindle[${LAMPS.length}];varying vec3 light;
    void main(){
      vec4 mv=modelViewMatrix*vec4(position,1.);
      float d=-mv.z;
      bool far=radius==.715;
      float wave=.76+.24*sin(time*2.1+position.x*11.);
      light=(far?vec3(.65,.94,.61):vec3(1.,.424,.086))*wave;
      int lamp=gl_VertexID-${glow.length-1-LAMPS.length};
      if(far) {mv.y+=wave*.5; light*=.48+night;}
      else if(lamp>=0 && lamp<${LAMPS.length}) light=mix(light,vec3(.29,1.03,1.52),kindle[lamp]);
      else light*=1.-.65*night;
      light*=exp(-.0012*d*d)*smoothstep(.37,1.84,d);
      if(radius<=0.) light=vec3(0.);
      gl_PointSize=clamp(radius*scale*projectionMatrix[1][1]/max(.1,d),2.,max(2.,scale*.68));
      gl_Position=projectionMatrix*mv;
      gl_Position.z-=.001;
    }`,
    fragmentShader:`varying vec3 light;
    void main(){
      float d=length(gl_PointCoord-.5)*2.;
      float a=max(0.,exp(-d*5.)-.007)+1.2*exp(-d*31.);
      gl_FragColor=vec4(light,a*.61);
    }`,
  }));
  points.frustumCulled=false;
  return {points,uniforms};
}

const dawn = new Color(0x80aaa7), dusk = new Color(0x806554), midnight = new Color(0x143038);
const skyDay = new Color(0xc7ece9), skyMoot = new Color(0xffcc8d), skyNight = new Color(0x81adca);
const lightDay = new Color(0xffeac0), lightMoot = new Color(0xff9f4a), lightNight = new Color(0x8bc7da);

export const createWorld: CreateWorld = (game,scene,camera,renderer) => {
  const root = new Group(); root.name='Candlefen'; scene.add(root);
  const initialFog=scene.fog, initialBackground=scene.background;
  const lamps = LAMPS.map(l=>new Vector3(l.x,l.z,1));
  const bake=document.createElement('canvas'); bake.width=bake.height=1024;
  const field=new CanvasTexture(bake);
  floorLight(field,MIN_SEATS);
  const darkness={value:0};
  const wood = wetTimber(lamps,field,darkness);
  const glow:Glow[]=[];
  function build(geometry:BufferGeometry,shadow=true) {
    const mesh = new Mesh(geometry,wood);
    mesh.castShadow=shadow; mesh.receiveShadow=true; root.add(mesh);
    return mesh;
  }
  build(boardwalks());
  for (const [i,place] of PLACES.entries()) {
    const c=new Carving(45+i);
    house(c,place); furnish(c,place,glow); build(c.geometry());
  }
  // Either extension makes RGBA16F renderable in WebGL 2. Linear half-float sampling is core.
  const gl=renderer.getContext();
  const type=gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float')
    ? HalfFloatType : UnsignedByteType;
  const phone=game.touch ? new PhoneResolution() : null;
  const ground = fen(scene,root,camera,renderer,wood,glow,lamps,game.touch,type);
  const chairRing = build(chairs(MIN_SEATS));
  let seats=MIN_SEATS;
  const candle = build(greatCandle()); candle.position.y=.486;
  const flameShape = new Carving();
  flameShape.turn(0,0,0,.068,.126,.132,0xffdd8c,Skin.Wax,4);
  flameShape.rod([0,.132,0],[.047,.512,0],.126,0,0xff893f,9,Skin.Wax,3.8);
  const flame = new Mesh(flameShape.geometry(),new MeshBasicMaterial({vertexColors:true}));
  root.add(flame);
  const greatLight = new PointLight(0xffad57,22,11,1.74);
  const lantern = new PointLight(0xffad55,5,5.4);
  const skyLight = new HemisphereLight(0xc7ece9,0x8a6350,1.7);
  const sun = new DirectionalLight(0xffeac0,1.65);
  sun.position.set(-38,58,-47);
  Object.assign(sun.shadow.camera,{left:-60,right:60,top:60,bottom:-60,near:.5,far:169});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias=-.00033; sun.shadow.normalBias=.056; sun.shadow.radius=2;
  root.add(greatLight,lantern,skyLight,sun);
  const glass = new Carving(); glass.turn(0,1.78,0,.162,.218,.531,0xffffff,Skin.Wax,1,6);
  const glazing = glass.geometry();
  const lanterns=LAMPS.map(l=>{
    const bulb = new Mesh(glazing,new MeshBasicMaterial());
    bulb.position.set(l.x,0,l.z); root.add(bulb);
    glow.push([l.x,2.06,l.z,2.24]);
    return {bulb,seconds:0,lit:false,collapse:0,flare:0};
  });
  glow.push([0,1,0,1.96]);
  const aura = coronas(glow); root.add(aura.points);
  const auraPositions = aura.points.geometry.getAttribute('position');
  const auraSizes = aura.points.geometry.getAttribute('radius');
  const cold = new Color(0x493727), hot = new Color(0xffbf56).multiplyScalar(4.62);
  const catchLight=new Color(0x7eeeff).multiplyScalar(3.91);
  let wasNight=false;
  const offEvent = game.onMessage(msg=>{
    if (msg.t==='event' && msg.event.kind==='flicker') {
      const id=msg.event.lamp;
      const lamp=lanterns[LAMPS.findIndex(l=>l.id===id)];
      if (lamp) lamp.seconds=LAMP_WARNING_SECONDS;
    }
  });
  const traces = new Map<string,{mesh:Mesh;taken:boolean}>();
  const notches=build(tally(0),false);
  notches.visible=false;
  let tallyCount=0;
  let tallyPlace:View['notches']=null;
  const composer = new EffectComposer(renderer,new WebGLRenderTarget(1,1,{type}));
  const first = new RenderPass(scene,camera), finish = new Finish(game.touch,type);
  composer.addPass(first); composer.addPass(finish);
  const oldPixelRatio = renderer.getPixelRatio(), oldShadow = renderer.shadowMap.enabled, oldType=renderer.shadowMap.type;
  const size = renderer.getSize(new Vector2());
  let quality:Settings['quality'] = game.settings.quality;
  function viewport(ratio:number) {
    const target=composer.readBuffer;
    const w=Math.max(1,Math.floor(target.width*ratio)), h=Math.max(1,Math.floor(target.height*ratio));
    finish.viewport(target,w,h);
    ground.viewport(w,h);
    aura.uniforms.scale.value=h*.5;
  }
  function resize(width:number,height:number) {
    size.set(width,height);
    const level = quality==='high'?2:quality==='medium'?1:0;
    if (phone) {
      const ratio=phone.resize(width,height,level,window.devicePixelRatio);
      const w=Math.floor(width*ratio), h=Math.floor(height*ratio);
      if(renderer.domElement.width!==w || renderer.domElement.height!==h || renderer.getPixelRatio()!==ratio) {
        renderer.setDrawingBufferSize(width,height,ratio);
      }
      composer.setPixelRatio(1); composer.setSize(w,h);
      ground.size(w,h,level);
      viewport(phone.ratio);
    } else {
      const ratio = Math.min(window.devicePixelRatio,[.72,.94,1.35][level]!);
      renderer.setPixelRatio(ratio); renderer.setSize(width,height,false);
      composer.setPixelRatio(ratio); composer.setSize(width,height);
      ground.size(width*ratio,height*ratio,level);
      aura.uniforms.scale.value=height*ratio*.5;
    }
    renderer.shadowMap.enabled=level>0; renderer.shadowMap.type=PCFShadowMap;
    renderer.shadowMap.needsUpdate=level>0;
    sun.castShadow=level>0;
    const pixels = (level===2?4096:2048)/(phone?2:1);
    if (pixels!==sun.shadow.mapSize.x || (phone && !level && sun.shadow.map)) {
      sun.shadow.map?.dispose(); sun.shadow.map=null;
      sun.shadow.mapSize.set(pixels,pixels);
    }
  }
  resize(size.x,size.y);
  function restore() {
    // Three recreates its GL state and uploads retained CPU geometry and canvas textures on use.
    // Restore the logical target regions before the first draw, including a reduced phone viewport.
    renderer.shadowMap.needsUpdate=true;
    resize(size.x,size.y);
  }
  renderer.domElement.addEventListener('webglcontextrestored',restore);
  const offSettings = game.onSettings(settings=>{
    if (quality===settings.quality) return;
    quality=settings.quality; resize(size.x,size.y);
  });
  let phase:Phase='lobby', seconds=0, wax=.28, targetWax=.28;
  let night=0,moot=0,startNight=0,startMoot=0,fade=3;
  let view:View|null=null;
  return {
    resize,
    update(_dt,next) {
      view=next;
      if (phase!==next.phase) {
        phase=next.phase; fade=0; startNight=night; startMoot=moot;
        phone?.pause();
      }
      if (next.seats!==seats) {
        seats=next.seats; chairRing.geometry.dispose(); chairRing.geometry=chairs(seats);
        floorLight(field,seats);
      }
      targetWax=phase==='lobby'?.28:MathUtils.clamp(next.wax/Math.max(next.waxGoal,1),0,1);
      const cuts=next.notches;
      if (cuts?.place!==tallyPlace?.place) {
        tallyPlace=cuts;
        const bench=cuts && benches.find(b=>b.table.place===cuts.place);
        notches.visible=!!bench;
        if (bench) {
          const {table,side,rail}=bench;
          notches.position.set((table.x0+table.x1)/2,2.31,rail-side*.069);
          notches.rotation.y=side<0?0:Math.PI;
        }
      }
      if (cuts && cuts.count!==tallyCount) {
        tallyCount=cuts.count;
        notches.geometry.dispose(); notches.geometry=tally(tallyCount);
      }
      for (const [id,{mesh}] of traces) if (!next.traces.some(t=>t.id===id)) {
        mesh.removeFromParent(); mesh.geometry.dispose(); traces.delete(id);
      }
      for (const t of next.traces) {
        const old=traces.get(t.id);
        if (old?.taken===t.taken) continue;
        const shape=track(t);
        const mesh=old?.mesh ?? build(shape,false);
        if (old) { mesh.geometry.dispose(); mesh.geometry=shape; }
        mesh.position.set(t.x,0,t.z); mesh.rotation.y=t.taken?0:t.heading;
        traces.set(t.id,{mesh,taken:t.taken});
      }
    },
    render(dt) {
      if(phone?.sample(dt)) viewport(phone.ratio);
      seconds+=dt; fade+=dt;
      const t=MathUtils.smoothstep(fade,0,3);
      night=MathUtils.lerp(startNight,phase==='night'?1:0,t);
      moot=MathUtils.lerp(startMoot,phase==='moot'?1:0,t);
      const dark=night+.37*moot;
      ground.fog.color.copy(dawn).lerp(dusk,moot).lerp(midnight,night);
      ground.fog.density=.039+.009*night+.017*moot;
      skyLight.color.copy(skyDay).lerp(skyMoot,moot).lerp(skyNight,night);
      skyLight.intensity=1.84-1.59*night-.77*moot;
      sun.color.copy(lightDay).lerp(lightMoot,moot).lerp(lightNight,night); sun.intensity=1.78-1.57*dark;
      wax=MathUtils.damp(wax,targetWax,3.4,dt);
      const shimmer=game.settings.reducedFlicker?.016:.07;
      const fire=1+shimmer*(sin(seconds*7.4)+sin(seconds*14.9)*.51);
      // The holder sinks during deliberation to keep the opposite seated face visible.
      candle.scale.y=MathUtils.lerp(.401+.583*wax,.226+.167*wax,moot);
      flame.position.y=candle.position.y+candle.scale.y*1.033;
      flame.scale.setScalar(MathUtils.lerp(.54+.62*wax,.29+.17*wax,moot)*fire);
      flame.rotation.z=sin(seconds*3.9)*.126;
      greatLight.position.y=flame.position.y+.33;
      darkness.value=night;
      greatLight.intensity=(16+wax*9+21*moot)*(1.-night)*fire;
      auraPositions.setY(glow.length-1,flame.position.y+.11);
      auraPositions.needsUpdate=true;
      aura.uniforms.time.value=seconds; aura.uniforms.night.value=night;
      let closest=Infinity;
      for (let i=0;i<lamps.length;i++) {
        const r=lamps[i]!, l=lanterns[i]!;
        l.seconds=Math.max(0,l.seconds-dt);
        const on=!view || view.litLamps.includes(LAMPS[i]!.id);
        if (l.lit && !on && phase==='night') l.collapse=.92;
        if (!l.lit && on && wasNight && phase==='night') l.flare=.51;
        l.lit=on;
        l.collapse=on?0:Math.max(0,l.collapse-dt);
        l.flare=on?Math.max(0,l.flare-dt):0;
        const flare=MathUtils.smoothstep(l.flare,0,.51);
        aura.uniforms.kindle.value[i]=flare;
        if (!on) l.seconds=0;
        let power=on?1:0;
        if (l.seconds>0) power=game.settings.reducedFlicker ? 1-.27*sin(l.seconds*Math.PI/LAMP_WARNING_SECONDS) : .62+.33*sin(16*l.seconds)+.045*sin(43*l.seconds);
        if (Math.max(0,r.z)!==power) {
          auraSizes.setX(glow.length-1-lamps.length+i,2.24*power); auraSizes.needsUpdate=true;
        }
        // Protection returns before the wick warms. Only the glass and its halo change colour.
        r.z=on?power:-MathUtils.smoothstep(l.collapse,0,.92);
        l.bulb.material.color.copy(cold);
        if (!on) continue;
        const d=(r.x-camera.position.x)**2+(r.y-camera.position.z)**2;
        const proximity=MathUtils.smoothstep(d+(camera.position.y-2.05)**2,.17,2.89);
        l.bulb.material.color.lerp(hot,power).lerp(catchLight,flare).multiplyScalar(.157+.843*proximity);
        if (d<closest) {
          closest=d; lantern.position.set(r.x,2.05,r.y); lantern.intensity=power*6.2;
        }
      }
      wasNight=phase==='night';
      if (closest===Infinity) lantern.intensity=0;
      ground.render(seconds,night); composer.render(dt);
    },
    dispose() {
      renderer.domElement.removeEventListener('webglcontextrestored',restore);
      offEvent(); offSettings(); root.removeFromParent();
      scene.fog=initialFog; scene.background=initialBackground;
      ground.dispose(); first.dispose(); finish.dispose(); composer.dispose();
      root.traverse(node=>{
        if (node instanceof InstancedMesh) node.dispose();
        if (node instanceof Mesh || node instanceof Points) {
          if (node.geometry!==glazing) node.geometry.dispose();
          if (node.material!==wood) node.material.dispose();
        }
      });
      wood.map?.dispose(); wood.dispose(); field.dispose(); glazing.dispose(); sun.dispose(); lantern.dispose(); greatLight.dispose();
      renderer.shadowMap.enabled=oldShadow; renderer.shadowMap.type=oldType; renderer.setPixelRatio(oldPixelRatio);
    },
  };
};
