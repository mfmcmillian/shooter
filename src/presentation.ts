/** Pure presentation math, shared by runtime and tests. Units are seconds/meters/degrees. */
export const INTRO_SECONDS=16
export const saturate=(v:number)=>Math.max(0,Math.min(1,v))
export const smooth=(v:number)=>{const t=saturate(v);return t*t*(3-2*t)}
export function weaponPose(shotLeft:number,reloadLeft:number,reloadDuration:number){
 const recoil=saturate(shotLeft/.09)
 const progress=reloadLeft>0?1-reloadLeft/reloadDuration:0
 const dip=reloadLeft>0?Math.sin(Math.PI*saturate(progress)):0
 return {x:.34+dip*.05,y:-.30-dip*.16,z:.65-recoil*.09,pitch:-recoil*9+dip*25,yaw:180,roll:dip*-32}
}
export class IntroTimeline {
 mode:'idle'|'loading'|'playing'|'fallback'|'done'='idle'
 elapsed=0;fallbackTime=0
 get active(){return this.mode!=='idle'&&this.mode!=='done'}
 get fallbackShot(){return Math.min(3,Math.floor(this.fallbackTime/4))}
 start(){this.mode='loading';this.elapsed=0;this.fallbackTime=0}
 stop(){this.mode='idle';this.elapsed=0;this.fallbackTime=0}
 skip(){if(this.active)this.mode='done'}
 tick(dt:number,offset=0,playing=false,error=false){
  if(!this.active)return
  this.elapsed+=Math.max(0,dt)
  if(this.mode==='fallback'){this.fallbackTime+=Math.max(0,dt);if(this.fallbackTime>=INTRO_SECONDS)this.mode='done';return}
  if(error||(this.mode==='loading'&&this.elapsed>=8)){this.mode='fallback';return}
  // Ignore the previous video's terminal offset while a replay is loading.
  if(playing&&offset<INTRO_SECONDS-.5)this.mode='playing'
  if(this.mode==='playing'&&offset>=INTRO_SECONDS-.15||this.elapsed>=45)this.mode='done'
 }
}


/** The UI is laid out on a virtual canvas that is contain-fitted inside the real one (react-ecs UiScaleSystem). */
export function uiMetrics(canvasWidth:number,canvasHeight:number,mobile=false){
 const virtualWidth=mobile?1600:1920,virtualHeight=mobile?720:1080
 const scale=Math.max(1e-4,Math.min(canvasWidth/virtualWidth,canvasHeight/virtualHeight))
 return {scale,width:canvasWidth/scale,height:canvasHeight/scale}
}
/** Light-gun reticle: mouse deltas move it while the pointer is captured; it never leaves the frame. */
export const AIM_MARGIN=.03
export function aimStep(value:number,deltaPixels:number,canvasPixels:number,sensitivity=1){
 if(!(canvasPixels>0)||!Number.isFinite(deltaPixels))return value
 return Math.max(AIM_MARGIN,Math.min(1-AIM_MARGIN,value+deltaPixels/canvasPixels*sensitivity))
}
/** Exponential smoothing that is independent of frame rate. */
export const approach=(value:number,target:number,rate:number,dt:number)=>value+(target-value)*(1-Math.exp(-rate*dt))
/** Overshoot-and-settle scale for callouts: 0 at spawn, about 1.12 near a third of the way, then 1. */
export function pop(t:number){const x=saturate(t);const c=1.70158;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2)}
/** Camera pull along its own forward axis. The lens stays fixed: a scene camera reads its fov only when it is activated. */
export function dollyFor(state:string,windup=0){
 return state==='exposed'?.45:state==='windup'?.12*windup:state==='slam'?-.35:state==='final'?-.3:state==='dying'||state==='won'?.9:0
}
