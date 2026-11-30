import {engine,Entity,Transform,MeshRenderer,Material,VideoPlayer,VideoState,videoEventsSystem,VisibilityComponent} from '@dcl/sdk/ecs'
import {Vector3,Quaternion} from '@dcl/sdk/math'
import {IntroTimeline} from './presentation'
export const intro=new IntroTimeline()
// One still and one caption for each shot of the video, shown in its place if it cannot play.
const shots=['intro-breakout-0','intro-breakout-1','intro-breakout-2','intro-breakout-3','intro-breakout-4']
export const introCaptions=['YOU WERE TAKEN IN THE NIGHT.','YOU WOKE ABOARD THEIR SHIP. SUBJECT 07.','THE INVASION OF EARTH BEGINS.','CONTAINMENT HAS FAILED. FIGHT YOUR WAY OUT.','CUT THE POWER. BRING DOWN THE OVERSEER.']
let screen:Entity,lastShot=-1,ignoredTimestamp:number|undefined
export function createIntro(){screen=engine.addEntity();Transform.create(screen);MeshRenderer.setPlane(screen);VisibilityComponent.create(screen,{visible:false})}
export function startIntro(muted:boolean){
 intro.start();lastShot=-1;ignoredTimestamp=videoEventsSystem.getVideoState(screen)?.timestamp
 VideoPlayer.createOrReplace(screen,{src:'videos/abducted-intro.mp4',playing:true,loop:false,position:0,volume:muted?0:.65,spatial:false})
 Material.setBasicMaterial(screen,{texture:Material.Texture.Video({videoPlayerEntity:screen}),castShadows:false})
}
export function stopIntro(){intro.stop();VisibilityComponent.getMutable(screen).visible=false;VideoPlayer.deleteFrom(screen)}
export function updateIntro(dt:number,origin:Vector3,rotation:Quaternion,aspect:number,muted:boolean){
 if(!intro.active)return
 const current=videoEventsSystem.getVideoState(screen)
 const event=current&&current.timestamp!==ignoredTimestamp?current:undefined
 intro.tick(dt,event?.currentOffset??0,event?.state===VideoState.VS_PLAYING,event?.state===VideoState.VS_ERROR)
 const video=VideoPlayer.getMutableOrNull(screen);if(video){video.volume=muted?0:.65;video.playing=intro.active&&intro.mode!=='fallback'}
 if(intro.mode==='fallback'&&lastShot!==intro.fallbackShot){lastShot=intro.fallbackShot;Material.setBasicMaterial(screen,{texture:Material.Texture.Common({src:`images/${shots[lastShot]}.jpg`}),castShadows:false})}
 const t=Transform.getMutable(screen);t.position=Vector3.add(origin,Vector3.rotate(Vector3.create(0,0,.8),rotation));t.rotation=rotation;t.scale=Vector3.create(1.05*Math.max(aspect,16/9),1.05,1)
 VisibilityComponent.getMutable(screen).visible=intro.active
}


