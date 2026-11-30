import {engine,Entity,Transform,GltfContainer,Animator,VisibilityComponent,LightSource,AudioSource,TextShape,GltfNodeModifiers} from '@dcl/sdk/ecs'
import {Vector3,Quaternion} from '@dcl/sdk/math'
import {BossGame,clamp} from './boss-game'
export const generatorPositions=[{x:12.2,y:1.9,z:4.5},{x:12.2,y:1.9,z:9.5}]
const all:Entity[]=[],doors:Entity[]=[],cores:Entity[]=[],labels:Entity[]=[]
let doorSign:Entity,shell:Entity,shield:Entity,operator:Entity,clock=0,lastShown=false,operatorWalking=false
/**
 * The room's alarm lamp, at the middle of the floor. It is an entity of its own so that the command deck can
 * borrow it (see observation.ts): this room owns it in every room but the deck.
 */
export let alarmLamp:Entity
const ALARM_AT={x:8,y:0,z:7}
function entity(x:number,y:number,z:number){const e=engine.addEntity();Transform.create(e,{position:Vector3.create(x,y,z)});all.push(e);return e}
function model(e:Entity,src:string){GltfContainer.create(e,{src,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})}
function label(x:number,y:number,z:number,text:string,size:number){const e=entity(x,y,z);Transform.getMutable(e).rotation=Quaternion.fromEulerDegrees(0,90,0);TextShape.create(e,{text,fontSize:size,textColor:{r:.7,g:.85,b:.9,a:1}});return e}
export function createControlRoom(){
 // The shell and its cable harness are built with the door wall at model +x. The Explorer mirrors a
 // model's X, so both are turned half a turn to put that wall, and the cables, at the east end.
 shell=entity(8,0,7);model(shell,'models/observation/control-room-v2.glb');Transform.getMutable(shell).rotation=Quaternion.fromEulerDegrees(0,180,0);Animator.create(shell,{states:[{clip:'Animation',playing:true,loop:true,speed:1}]})
 alarmLamp=engine.addEntity();Transform.create(alarmLamp,{position:{...ALARM_AT}})
 LightSource.create(alarmLamp,{type:LightSource.Type.Point({}),color:{r:1,g:.3,b:.04},intensity:300,range:12,shadow:false,active:false})
 AudioSource.create(shell,{audioClipUrl:'sounds/abducted-beam-hum.mp3',loop:true,playing:false,volume:.07,global:true})
 for(const z of [6.38,7.62]){const e=entity(14.5,2.55,z);model(e,'models/observation/control-blast-door-v2.glb');if(z>7)Transform.getMutable(e).scale=Vector3.create(1,1,-1);doors.push(e)}
 shield=entity(8,0,7);model(shield,'models/observation/control-power-harness-v2.glb');Transform.getMutable(shield).rotation=Quaternion.fromEulerDegrees(0,180,0);Animator.create(shield,{states:[{clip:'Animation',playing:true,loop:true,speed:1}]})
 for(const p of generatorPositions){const e=entity(12.8,.8,p.z);model(e,'models/observation/control-reactor-v2.glb');Transform.getMutable(e).rotation=Quaternion.fromEulerDegrees(0,270,0);Animator.create(e,{states:[{clip:'Animation',playing:true,loop:true,speed:1}]});cores.push(e);labels.push(label(p.x-.35,3,p.z,'SHIELDED',2))}
 doorSign=label(14.05,4.9,7,'OVERSEER  /  ACCESS SEALED',2.4)
 operator=entity(11.4,.75,7);model(operator,'models/guard-cyan.glb');Transform.getMutable(operator).rotation=Quaternion.fromEulerDegrees(0,90,0)
 Animator.create(operator,{states:[{clip:'Stand',playing:true,loop:true,speed:1},{clip:'Walk',playing:false,loop:true,speed:1}]})
 for(const [x,z,yaw]of [[10.5,6.4,90],[10.5,7.6,90]]){const e=entity(x,.75,z);model(e,'models/observation/lab-console.glb');Transform.getMutable(e).rotation=Quaternion.fromEulerDegrees(0,yaw,0);Animator.create(e,{states:[{clip:'Animation',playing:true,loop:true,speed:.8}]})}
 for(const e of all)VisibilityComponent.createOrReplace(e,{visible:false,propagateToChildren:true})
}
export function updateControlRoom(dt:number,room:number,game:BossGame,audioEnabled:boolean){
 clock+=dt;const shown=room===2
 if(shown!==lastShown){for(const e of all)VisibilityComponent.createOrReplace(e,{visible:shown,propagateToChildren:true});if(shown)Transform.getMutable(alarmLamp).position={...ALARM_AT};lastShown=shown}
 // On the command deck the lamp is on loan and the deck drives it.
 const light=LightSource.getMutable(alarmLamp);if(room!==3)light.active=shown
 AudioSource.getMutable(shell).playing=shown&&audioEnabled
 if(!shown){for(const e of all){const a=Animator.getMutableOrNull(e);if(a)for(const state of a.states)state.playing=false}return}
 for(const e of all){if(e===operator||cores.includes(e))continue;const a=Animator.getMutableOrNull(e);if(a)for(const state of a.states)state.playing=true}
 const alarm=game.room===2&&game.state!=='intro'&&game.state!=='travel',pulse=.5+.5*Math.sin(clock*6)
 light.color=alarm?{r:1,g:.06,b:.025}:{r:1,g:.5,b:.12};light.intensity=alarm?180+pulse*220:230
 const open=game.room===2&&game.state==='travel'?clamp((4.8-game.timer)/1.5,0,1):0
 doors.forEach((e,i)=>{Transform.getMutable(e).position.z=6.38+i*1.24+(i===0?-1:1)*open*open*(3-2*open)*1.3})
 TextShape.getMutable(doorSign).text=open>0?'OVERSEER  /  ACCESS GRANTED':'OVERSEER  /  ACCESS SEALED'
 // Keep a slow residual sway after shutdown; never freeze a spark mid-flash.
 Animator.getClip(shield,'Animation').speed=game.generators.some(h=>h>0)?1:.35
 cores.forEach((e,i)=>{
  const exposed=game.state==='shield',alive=game.generators[i]>0
  const color=alive?(exposed?{r:1,g:.3,b:.025}:{r:.02,g:.6,b:.9}):{r:.025,g:.035,b:.04}
  GltfNodeModifiers.createOrReplace(e,{modifiers:[{path:'CoreGlow',material:{material:{$case:'pbr',pbr:{albedoColor:{...color,a:1},emissiveColor:color,emissiveIntensity:alive?1+pulse:0,metallic:.3,roughness:.35}}}}]})
  Animator.getClip(e,'Animation').playing=alive
  const label=TextShape.getMutable(labels[i]);label.text=!alive?'OFFLINE':exposed?`SHOOT  ${game.generators[i]}/4`:'SHIELDED'
 })
 // Operator spots the player, then retreats behind the command desk as guards arrive.
 const t=Transform.getMutable(operator);const detect=game.state==='intro'?clamp((2.2-game.timer)/1.2,0,1):1
 t.rotation=Quaternion.fromEulerDegrees(0,90+detect*180,0)
 const walking=game.room===2&&game.state==='wave'&&game.timer>-3
 if(walking!==operatorWalking||!Animator.getClip(operator,walking?'Walk':'Stand').playing){Animator.playSingleAnimation(operator,walking?'Walk':'Stand',true);operatorWalking=walking}
 t.position.z=walking?7+clamp(-game.timer/3,0,1)*3.5:7
 if(walking)t.rotation=Quaternion.fromEulerDegrees(0,0,0)
 VisibilityComponent.getMutable(operator).visible=game.state==='intro'||walking
}


