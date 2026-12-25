import { ShaderMaterial, Vector2, Vector4, WebGLRenderTarget } from 'three';
import type { TextureDataType, WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { region } from './resolution.ts';

const vertexShader = `varying vec2 st;
void main(){st=uv; gl_Position=vec4(position.xy,0.,1.);}`;

/** Quarter-resolution highlight separation and a broader eighth-resolution halo. */
export class Finish extends Pass {
  private fine = new WebGLRenderTarget(1,1,{depthBuffer:false});
  private wide = new WebGLRenderTarget(1,1,{depthBuffer:false});
  private sceneArea=new Vector4();
  private fineArea=new Vector4();
  private wideArea=new Vector4();
  private step = new Vector2();
  private spread = new ShaderMaterial({
    depthTest:false, depthWrite:false, vertexShader, precision:'highp',
    uniforms:{image:{value:this.fine.texture},stepSize:{value:this.step},bright:{value:1},area:{value:this.sceneArea}},
    fragmentShader:`varying vec2 st; uniform sampler2D image;uniform vec2 stepSize; uniform float bright;
    #ifdef PHONE
      uniform vec4 area;
      vec3 tap(vec2 uv) {return texture2D(image,clamp(uv,area.zw,area.xy-area.zw)).rgb;}
    #else
      vec3 tap(vec2 uv) {return texture2D(image,uv).rgb;}
    #endif
    void main(){
      vec2 p=st;
      #ifdef PHONE
        p*=area.xy;
      #endif
      vec3 c=tap(p)*4.;
      for(int i=0;i<4;i++){
        vec2 d=vec2(i<2?1.:-1.,i%2==0?1.:-1.)*stepSize;
        c+=tap(p+d)*2.;
        c+=tap(p+d*vec2(2.,0.))*.5;
        c+=tap(p+d*vec2(0.,2.))*.5;
      }
      c*=.0625;
      c*=mix(1.,smoothstep(.47,1.75,max(c.r,max(c.g,c.b))),bright);
      gl_FragColor=vec4(min(c,vec3(4.)),1.);
    }`,
  });
  private grade = new ShaderMaterial({
    depthTest:false,depthWrite:false,vertexShader,precision:'highp',
    uniforms:{image:{value:this.fine.texture},bloom:{value:this.wide.texture},time:{value:0},
      sceneArea:{value:this.sceneArea},wideArea:{value:this.wideArea}},
    fragmentShader:`varying vec2 st;uniform sampler2D image,bloom;uniform float time;
    #ifdef PHONE
      uniform vec4 sceneArea,wideArea;
    #endif
    void main(){
      #ifdef PHONE
        vec3 c=texture2D(image,clamp(st*sceneArea.xy,sceneArea.zw,sceneArea.xy-sceneArea.zw)).rgb;
      #else
        vec3 c=texture2D(image,st).rgb;
      #endif
      vec2 stepSize=1.36/vec2(textureSize(bloom,0));
      vec3 glow=vec3(0.);
      for(int i=0;i<4;i++){
        vec2 d=vec2(i<2?1.:-1.,i%2==0?1.:-1.)*stepSize;
        #ifdef PHONE
          glow+=texture2D(bloom,clamp(st*wideArea.xy+d,wideArea.zw,wideArea.xy-wideArea.zw)).rgb;
        #else
          glow+=texture2D(bloom,st+d).rgb;
        #endif
      }
      vec2 p=st-.5;
      c=(c+glow*.063)*(1.1-.83*dot(p,p));
      c=c*(1.+.22*c)/(1.+c);
      // Compress only the brightest highlights; retain hue when a wisp brushes a lit wall.
      float peak=max(c.r,max(c.g,c.b));
      float shoulder=max(0.,peak-.72);
      c*=1.-shoulder*shoulder/((.28+shoulder)*max(peak,.001));
      c=mix(vec3(dot(c,vec3(.22,.68,.1))),c,1.055);
      gl_FragColor=vec4(max(vec3(.0008),c),1.);
      #include <colorspace_fragment>
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy+time,vec2(.06711,.00583))));
      gl_FragColor.rgb+=(grain-.5)*.018;
    }`,
  });
  private quad = new FullScreenQuad(this.spread);
  private seconds = 0;

  constructor(private readonly touch:boolean,type:TextureDataType) {
    super();
    this.fine.texture.type=this.wide.texture.type=type;
    if (touch) {
      // The grade always goes straight to the screen. Leave the unused swap target unallocated.
      this.needsSwap=false;
      this.spread.defines.PHONE=this.grade.defines.PHONE=1;
    }
  }

  viewport(scene:WebGLRenderTarget,width:number,height:number) {
    region(scene,width,height);
    region(this.fine,Math.ceil(width/4),Math.ceil(height/4));
    region(this.wide,Math.ceil(width/8),Math.ceil(height/8));
    // xy is the live fraction, zw is half a texel in the underlying allocation.
    const bounds=(area:Vector4,t:WebGLRenderTarget)=>{
      area.set(t.viewport.z/t.width,t.viewport.w/t.height,.5/t.width,.5/t.height);
    };
    bounds(this.sceneArea,scene); bounds(this.fineArea,this.fine); bounds(this.wideArea,this.wide);
  }

  override setSize(w:number,h:number) {
    this.fine.setSize(Math.ceil(w/4),Math.ceil(h/4));
    this.wide.setSize(Math.ceil(w/8),Math.ceil(h/8));
  }

  override render(renderer:WebGLRenderer, write:WebGLRenderTarget, read:WebGLRenderTarget, dt:number) {
    this.seconds+=dt;
    if(this.touch) this.seconds%=64;
    const u=this.spread.uniforms;
    this.quad.material=this.spread;
    u.image!.value=read.texture; u.bright!.value=1;
    u.area!.value=this.sceneArea;
    this.step.set(1.17/read.width,1.17/read.height);
    renderer.setRenderTarget(this.fine); this.quad.render(renderer);
    u.image!.value=this.fine.texture; u.bright!.value=0;
    u.area!.value=this.fineArea;
    this.step.set(1.49/this.fine.width,1.49/this.fine.height);
    renderer.setRenderTarget(this.wide); this.quad.render(renderer);
    this.grade.uniforms.image!.value=read.texture; this.grade.uniforms.time!.value=this.seconds;
    this.quad.material=this.grade;
    renderer.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(renderer);
  }

  override dispose() {
    this.quad.dispose(); this.grade.dispose(); this.spread.dispose(); this.fine.dispose(); this.wide.dispose();
  }
}
