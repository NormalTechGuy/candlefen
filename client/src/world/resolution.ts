import type { WebGLRenderTarget } from 'three';

/** Fixed storage, variable live bottom-left rectangle. Scissors apply to clears as well as draws. */
export function region(target:WebGLRenderTarget,width:number,height:number) {
  target.viewport.set(0,0,width,height);
  target.scissor.copy(target.viewport);
  target.scissorTest=true;
}

const pixels=[820_000,1_180_000,1_650_000];
const floor=450_000;

/** Sample frame cadence in half-second windows. At 30 Hz we hold, rather than hunt for 60. */
export class PhoneResolution {
  private ceiling=0;
  private budget=0;
  private seconds=0;
  private frames=0;
  private slow=0;
  private fast=0;
  private settle=0;
  private retryAfter=8;
  private sinceIncrease=Infinity;
  private width=0;
  private height=0;
  private level=-1;
  ratio=1;

  resize(width:number,height:number,level:number,dpr:number) {
    const ceiling=Math.min(pixels[level]!,width*height*dpr*dpr);
    if(this.level!==level || ceiling!==this.ceiling || width!==this.width || height!==this.height) {
      this.level=level;
      this.width=width; this.height=height;
      this.budget=this.ceiling=ceiling;
      this.ratio=1;
      this.retryAfter=8; this.sinceIncrease=Infinity;
    }
    this.pause();
    return Math.min(dpr,Math.sqrt(ceiling/(width*height)));
  }

  pause() {
    this.seconds=this.frames=this.fast=this.slow=0;
    this.settle=.8;
  }

  /** True only when a new viewport is needed. The controller passes zero on resume. */
  sample(dt:number) {
    if(dt<=0 || dt>.25) { this.pause(); return false; }
    if(this.settle>0) { this.settle-=dt; return false; }
    this.sinceIncrease+=dt;
    this.seconds+=dt; this.frames++;
    if(this.seconds<.5) return false;
    const mean=this.seconds/this.frames;
    this.slow=mean>.040 ? this.slow+this.seconds : 0;
    this.fast=mean<.026 ? this.fast+this.seconds : 0;
    this.seconds=this.frames=0;
    if(this.slow>=2 && this.budget>floor) {
      this.budget=Math.max(floor,this.budget*.8);
      // A failed up-step means we're near the limit. Back off before trying it again.
      if(this.sinceIncrease<5) this.retryAfter=Math.min(60,this.retryAfter*2);
    } else if(this.fast>=this.retryAfter && this.budget<this.ceiling) {
      this.budget=Math.min(this.ceiling,this.budget*1.15);
      this.sinceIncrease=0;
    } else return false;
    this.ratio=Math.sqrt(this.budget/this.ceiling);
    this.pause();
    return true;
  }
}
