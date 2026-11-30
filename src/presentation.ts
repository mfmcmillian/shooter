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

