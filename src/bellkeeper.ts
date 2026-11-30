import { engine, Entity, Transform, MeshRenderer, Material, MaterialTransparencyMode, VisibilityComponent, VirtualCamera, MainCamera, InputModifier, PrimaryPointerInfo, PointerLock, UiCanvasInformation, inputSystem, InputAction, PointerEventType, Animator, GltfContainer, GltfContainerLoadingState, LoadingState } from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { MessageBus } from '@dcl/sdk/message-bus'
import { getPlayer } from '@dcl/sdk/src/players'
import { isMobile } from '@dcl/sdk/platform'
import { CoopSession } from './coop-session'
import { BossGame, Target, Vec, HitKind, raySphere, clamp } from './boss-game'
import { setupBossUi } from './boss-ui'
import { bossSockets } from './boss-sockets'
import { ALIEN_CLIP_SECONDS, ATTACK_CONTACT } from './alien-animation'
import {createObservation,updateObservation} from './observation'
import {createCaptureBay,updateCaptureBay} from './capture-bay'
import {createControlRoom,updateControlRoom,generatorPositions} from './control-room'
import {smooth,saturate,approach,aimStep,uiMetrics,dollyFor} from './presentation'
import {createWeapon,updateWeapon,muzzleAt} from './weapon'
import {intro,createIntro,startIntro,stopIntro,updateIntro} from './intro'
import {createFx,updateFx,stopFx,setFxEnabled,fxImpact,fxKill,fxShock,fxShatter,fxAura,fxTrails,fxEmbers,fxAmbient,ImpactKind} from './fx'
import {createAtmosphere,updateAtmosphere,setAtmosphereEnabled,moodFor} from './atmosphere'
import {createAudio,updateAudio,stopAudio,playCue,setMuted,setMusicEnabled,setMusic,setSiren,Cue} from './audio'

export const game=new BossGame()
let coopBus:MessageBus
export const coop=new CoopSession(game,p=>coopBus.emit('abducted-party-v1',p),()=>{
  const p=getPlayer();return {id:p?.userId?.toLowerCase()||'',name:p?.name||'Player'}
})
export type Pop={x:number;y:number;text:string;kind:HitKind;age:number}
export const POP_SECONDS=.85
/**
 * Everything the HUD draws. `width`/`height` are the real canvas in pixels; `uiWidth`/`uiHeight`
 * are the same canvas in the HUD's own units, which is what every on-screen position uses.
 */
export const view={
  awaitingIntro:true,seated:false,intro:false,selectPlayers:false,coopLobby:false,
  muted:false,music:true,reduced:false,cinematic:true,
  aimX:.5,aimY:.5,width:1280,height:720,uiWidth:1920,uiHeight:1080,locked:false,mobile:false,
  hit:0,hitKind:'hit' as HitKind,hurt:0,shot:0,spread:0,hoverUi:false,target:false,critical:false,
  fade:0,cine:0,flash:0,perfect:0,comboPulse:0,clock:0,
  callout:'',calloutTime:0,calloutAge:0,impact:0,
  markX:0,markY:0,markSize:80,markVisible:false,
  pops:[] as Pop[]
}
// A scene camera reads its field of view once, when it becomes active, so the lens is fixed and
// emphasis comes from moving the camera instead.
const FOV=60,HALF_FOV=Math.tan(FOV*Math.PI/360)
const LEAN_YAW=3,LEAN_PITCH=2,GUN_FOLLOW=.7
let origin=Vector3.create(8,2.7,2), rotation=Quaternion.fromEulerDegrees(-5.5,0,0),shownRoom=1
const minions:{root:Entity;active:boolean;hp:number;clip:string;reaction:number;death:number}[]=[]
let camera:Entity,boss:Entity,model:Entity,leftWeak:Entity,rightWeak:Entity,flash:Entity,trace:Entity
let pendingShot=false,lockWanted=false,lastHitSerial=0
let time=0,bossX=8,bossY=0,traceTime=0,lastStage=0,whooshIn=0,blastIn=0
let clip='Idle',clipTime=0,clipSpeed=1,previousState='',modelLoadState=-1
const sockets:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
const localSockets:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
let bossZ=11.6,shake=0,recoil=0,stumble=0,dolly=0,leanYaw=0,leanPitch=0,gunPitch=0,gunYaw=0
const debris:{entity:Entity;active:boolean;hp:number}[]=[]
let seenGenerators=[4,4]
const gold=Color4.create(.55,1,.08,1),stone=Color4.create(.38,.5,.55,1),cyan=Color4.create(.08,.9,1,1)
function named(name:string) {const e=engine.getEntityOrNullByName(name);if(e===null)throw new Error(`Missing scene entity: ${name}`);return e}
// Group roots must propagate visibility; otherwise inactive-room walls still render.
function visible(entity:Entity,value:boolean) {VisibilityComponent.createOrReplace(entity,{visible:value,propagateToChildren:true})}
function material(e:Entity,c:Color4,glow=.65) {Material.setPbrMaterial(e,{albedoColor:c,roughness:.65,emissiveColor:{r:c.r,g:c.g,b:c.b},emissiveIntensity:Math.max(.65,glow)})}
function box(p:Vec,s:Vec,c:Color4) {const e=engine.addEntity();Transform.create(e,{position:p,scale:s});MeshRenderer.setBox(e);material(e,c);return e}
function sound(name:Cue) {playCue(name)}
const menuOpen=()=>view.selectPlayers||view.coopLobby
function resetFeel(){
  shake=0;recoil=0;stumble=0;dolly=0;leanYaw=0;leanPitch=0;whooshIn=0;blastIn=0;traceTime=0
  view.hit=0;view.hurt=0;view.shot=0;view.spread=0;view.calloutTime=0;view.impact=0;view.flash=0;view.perfect=0;view.comboPulse=0
  view.pops.length=0;view.markVisible=false;lastHitSerial=0
}
export function enter(bossOnly=false) {
  const p=Transform.getOrNull(engine.PlayerEntity)?.position
  if(!p||p.x<0||p.x>16||p.z<0||p.z>16)return
  pendingShot=false;coop.leave();view.selectPlayers=false;view.coopLobby=false
  view.awaitingIntro=false
  view.seated=true;view.aimX=.5;view.aimY=.5;view.hoverUi=false
  Transform.getMutable(camera).rotation=rotation
  MainCamera.createOrReplace(engine.CameraEntity,{virtualCameraEntity:camera})
  InputModifier.createOrReplace(engine.PlayerEntity,{mode:InputModifier.Mode.Standard({disableAll:true})})
  playBossClip('Idle');previousState='';bossZ=11.6;resetFeel()
  stopIntro();view.intro=!bossOnly
  if(bossOnly)game.start(true);else{game.stop();startIntro(view.muted)}
  lastStage=0;console.log('ABDUCTED: run started')
  updateCamera()
}
export function skipIntro(){if(intro.active)intro.skip()}
function finishIntro(){stopIntro();view.intro=false;showPlayerSelect();sound('intro-alarm-tail')}
export function showPlayerSelect(){
  coop.leave();game.stop();view.selectPlayers=true;view.coopLobby=false;view.hoverUi=false;view.aimX=.5;view.aimY=.5
}
export function choosePlayers(count:1|2){
  if(!view.seated||(!view.selectPlayers&&!view.coopLobby)||coop.stage==='countdown')return
  if(count===2&&view.coopLobby)return
  view.selectPlayers=false;view.hoverUi=false
  if(count===1){coop.leave();view.coopLobby=false;game.start()}
  else{view.coopLobby=true;game.stop()}
}
export function reloadWeapon(){if(!view.selectPlayers&&!view.coopLobby)coop.requestReload()}
export function leave() {
  coop.leave();view.selectPlayers=false;view.coopLobby=false
  stopIntro();view.intro=false
  const main=MainCamera.getMutableOrNull(engine.CameraEntity);if(main)main.virtualCameraEntity=undefined
  InputModifier.deleteFrom(engine.PlayerEntity);view.seated=false;view.hoverUi=false;game.stop();resetFeel()
  stopAudio();stopFx()
  console.log('BELLKEEPER: exited; camera and movement restored')
}
export function toggleMute() {view.muted=!view.muted;setMuted(view.muted)}
export function toggleMusic() {view.music=!view.music;setMusicEnabled(view.music)}
/** Reduced effects: no particles, no screen flashes, a third of the camera shake. */
export function toggleReduced() {view.reduced=!view.reduced;setFxEnabled(!view.reduced)}
/** Scene sky, fog and key light on, or the Explorer's own lighting. */
export function toggleCinematic() {view.cinematic=!view.cinematic;setAtmosphereEnabled(view.cinematic)}
export function uiClick() {sound('click')}
function impactKind(target:Target):ImpactKind {
  if(typeof target==='number')return 'armor'
  if(target===null||target==='body')return 'boss'
  if(target==='left'||target==='right')return 'weak'
  if(target==='head')return game.vulnerable?'crit':'boss'
  if(target.startsWith('skull'))return 'crit'
  if(target.startsWith('generator'))return game.state==='shield'?'weak':'armor'
  return 'flesh'
}
/** True for the spots that pay extra, so the reticle can say so before the shot. */
function isCritical(target:Target) {
  if(typeof target!=='string')return false
  return target.startsWith('skull')||target==='left'||target==='right'||(target==='head'&&game.vulnerable)||(target.startsWith('generator')&&game.state==='shield')
}
export function main() {
  coopBus=new MessageBus()
  coopBus.on('abducted-party-v1',(packet,sender)=>coop.receive(packet,sender.toLowerCase()))
  coop.onStart=()=>{view.selectPlayers=false;view.coopLobby=false;view.hoverUi=false;view.aimX=.5;view.aimY=.5}
  coop.onDisconnect=()=>{view.selectPlayers=true;view.coopLobby=false;view.hoverUi=false}
  camera=named('Game camera');VirtualCamera.createOrReplace(camera,{fov:FOV});Transform.getMutable(camera).rotation=rotation
  // The component must exist before the scene can ask for the cursor to be captured or released.
  PointerLock.createOrReplace(engine.CameraEntity,{isPointerLocked:false})

  // Old prototype panels must not sit in front of the replacement window room.
  for(const name of ['Entrance far wall','Entrance side 3','Entrance side 13','Entrance door','Entrance door seam','Entrance title']){
    const e=engine.getEntityOrNullByName(name);if(e!==null)engine.removeEntity(e)
  }
  for(const name of ['Chapel far wall','Chapel side 2.7','Chapel side 11.3','Chapel door','Chapel door seam','Chapel title']){
    const e=engine.getEntityOrNullByName(name);if(e!==null)engine.removeEntity(e)
  }
  boss=named('Bellkeeper');model=named('Bellkeeper model');leftWeak=named('Weak left');rightWeak=named('Weak right')
  createObservation()
  createCaptureBay()
  createControlRoom()
  createIntro()
  createAtmosphere()
  createFx()
  createAudio()
  for(const name of ['Approach entrance','Approach chapel']){const e=engine.getEntityOrNullByName(name);if(e!==null)engine.removeEntity(e)}
  for(let i=0;i<6;i++){const e=box(origin,Vector3.create(.6,.6,.6),stone);visible(e,false);debris.push({entity:e,active:false,hp:-1})}
  createWeapon()
  flash=engine.addEntity();Transform.create(flash,{position:origin});MeshRenderer.setPlane(flash)
    const burstTexture=Material.Texture.Common({src:'images/muzzle-burst.png'})
    Material.setPbrMaterial(flash,{texture:burstTexture,emissiveTexture:burstTexture,emissiveColor:Color3.create(1,1,1),emissiveIntensity:1.5,directIntensity:0,metallic:0,roughness:1,castShadows:false,transparencyMode:MaterialTransparencyMode.MTM_ALPHA_BLEND})
    visible(flash,false)
  trace=box(origin,Vector3.create(.025,.025,1),cyan);material(trace,cyan,1.2);visible(trace,false)
  for(let i=0;i<4;i++) {
    const root=engine.addEntity();Transform.create(root,{position:Vector3.create(8,0,7)})
    const color=['violet','cyan','green','violet'][i]
    GltfContainer.create(root,{src:`models/Invader_${color}.glb`,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
    Animator.create(root,{states:['Idle','Walk','Run','Heavy','Hit','Death'].map(clip=>({clip,playing:false,loop:clip==='Idle'||clip==='Walk'||clip==='Run',speed:1}))})
    minions.push({root,active:false,hp:0,clip:'',reaction:0,death:0});visible(root,false)
  }
  game.onEvent=(event)=>{
    sound(event)
    if(event==='hurt'){view.hurt=.65;shake=Math.max(shake,.65)}
    if(event==='hit'&&game.room===3)recoil=.13
    if(event==='crit'&&game.room===3)recoil=.2
    if(event==='kill')shake=Math.max(shake,.1)
    if(event==='combo'){view.comboPulse=.6;callout(`COMBO x${game.multiplier}`,.9)}
    if(event==='perfect')view.perfect=.7
    if(event==='shot'){view.shot=.09;view.spread=1;pendingShot=true}
    if(event==='armor'){callout('ARMORED',.35)}
    if(event==='impact'){shake=.55;view.impact=.16;fxShock(Vector3.create(bossX,.7,bossZ-1));callout(game.attackClip==='Leap'?'LEAP IMPACT':'HEAVY IMPACT',.7)}
    if(event==='interrupt'&&game.room===3){playBossClip('Hit');stumble=1;shake=.18;fxShatter(sockets[3]);callout('ATTACK BROKEN',1.1)}
    if(event==='phase'&&game.room===3){playBossClip('Hit');stumble=1.3;shake=.35;view.flash=.35;fxShatter(sockets[3],true);sound('explosion');callout(game.phase===2?'ARMOR SHATTERED':'OVERDRIVE',1.6);console.log(`BELLKEEPER: phase ${game.phase}`)}
    if(event==='interrupt'&&game.room===2){
      shake=.2
      const down=game.generators.findIndex((h,i)=>h===0&&seenGenerators[i]>0)
      if(down<0)callout('SHIELD CORES EXPOSED',1)
      else{fxShatter(generatorPositions[down]);sound('explosion');callout('GENERATOR DISABLED',1)}
    }
    if(event==='phase'&&game.room===2){shake=.3;callout('LOCKDOWN LIFTED',1.5)}
    if(event==='win'){fxShatter(sockets[3],true);shake=.2;callout('CONTAINMENT BROKEN',2);console.log(`BELLKEEPER: victory score=${game.score}`)}
  }
  coop.install()
  setupBossUi();engine.addSystem(update)
  console.log('BELLKEEPER: scene ready; 3-phase boss, direct gunfire, 12-round magazine')
}
/** Runs once per logical state change, for cues that belong to the moment rather than to a shot. */
function onState(state:string) {
  if(state==='travel'){sound('door');whooshIn=1.4}
  if(state==='dying'){sound('explosion');view.flash=.4;shake=.4;blastIn=.55;fxShatter(sockets[3],true)}
}
function update(raw:number) {
  const dt=Math.min(raw,.05);time+=dt;view.clock=time
  view.hit=Math.max(0,view.hit-dt);view.hurt=Math.max(0,view.hurt-dt);view.shot=Math.max(0,view.shot-dt);traceTime=Math.max(0,traceTime-dt)
  view.spread=approach(view.spread,0,9,dt);view.flash=Math.max(0,view.flash-dt);view.perfect=Math.max(0,view.perfect-dt);view.comboPulse=Math.max(0,view.comboPulse-dt)
  shake=Math.max(0,shake-dt);recoil=Math.max(0,recoil-dt);stumble=Math.max(0,stumble-dt);view.impact=Math.max(0,view.impact-dt)
  if(view.calloutTime>0){view.calloutTime=Math.max(0,view.calloutTime-dt);view.calloutAge+=dt}
  for(let i=view.pops.length-1;i>=0;i--){view.pops[i].age+=dt;if(view.pops[i].age>=POP_SECONDS)view.pops.splice(i,1)}
  if(whooshIn>0){whooshIn-=dt;if(whooshIn<=0&&game.state==='travel')sound('whoosh')}
  if(blastIn>0&&game.state==='dying'){blastIn-=dt;if(blastIn<=0){blastIn=.6;shake=Math.max(shake,.22);sound('explosion');fxShatter(sockets[Math.floor(time*7)%4])}}
  if(inputSystem.isTriggered(InputAction.IA_SECONDARY,PointerEventType.PET_DOWN)&&view.seated)leave()
  else if(inputSystem.isTriggered(InputAction.IA_PRIMARY,PointerEventType.PET_DOWN)) {if(intro.active)skipIntro();else if(!view.seated||game.state==='won'||game.state==='lost')enter();else if(!view.selectPlayers&&!view.coopLobby)reloadWeapon()}
  if(menuOpen()){
    if(inputSystem.isTriggered(InputAction.IA_ACTION_3,PointerEventType.PET_DOWN))choosePlayers(1)
    else if(inputSystem.isTriggered(InputAction.IA_ACTION_4,PointerEventType.PET_DOWN))choosePlayers(2)
  }
  if(view.seated&&inputSystem.isTriggered(InputAction.IA_ACTION_5,PointerEventType.PET_DOWN))toggleMute()
  const player=Transform.getOrNull(engine.PlayerEntity)?.position
  if(view.awaitingIntro)enter()
  if(view.seated&&player&&(player.x<0||player.x>16||player.z<0||player.z>16))leave()
  const fireHeld=inputSystem.isPressed(InputAction.IA_POINTER)&&!view.hoverUi&&!view.selectPlayers&&!view.coopLobby
  if(coop.role!=='guest'){
    if(coop.role==='off'||coop.stage==='playing')game.tick(dt)
  }
  updateCamera(dt)
  updateIntro(raw,origin,rotation,view.width/view.height,view.muted)
  if(view.intro&&intro.mode==='done')finishIntro()
  view.mobile=isMobile()
  const canvas=UiCanvasInformation.getOrNull(engine.RootEntity)
  if(canvas&&canvas.width>0&&canvas.height>0){view.width=canvas.width;view.height=canvas.height}
  const ui=uiMetrics(view.width,view.height,view.mobile);view.uiWidth=ui.width;view.uiHeight=ui.height
  // Capture the cursor for combat and hand it back for menus. This is a request made once per
  // change, so Esc or a right-click still frees the cursor mid-fight.
  const wantLock=!view.mobile&&view.seated&&!view.intro&&!menuOpen()&&game.active
  if(wantLock!==lockWanted){lockWanted=wantLock;view.hoverUi=false;PointerLock.getMutable(engine.CameraEntity).isPointerLocked=wantLock}
  const info=PrimaryPointerInfo.getOrNull(engine.RootEntity)
  view.locked=!view.mobile&&(PointerLock.getOrNull(engine.CameraEntity)?.isPointerLocked??false)
  // Light-gun aim. A captured cursor reports no position, only movement, so the reticle integrates
  // it; a free cursor or a touch reports where it is, so the reticle goes there.
  if(view.locked){
    const delta=info?.screenDelta
    if(delta){view.aimX=aimStep(view.aimX,delta.x,view.width);view.aimY=aimStep(view.aimY,delta.y,view.height)}
  }else{
    const at=info?.screenCoordinates
    if(at){view.aimX=saturate(at.x/view.width);view.aimY=saturate(at.y/view.height)}
  }
  const aimLocal=Vector3.create((view.aimX*2-1)*(view.width/view.height)*HALF_FOV,(1-view.aimY*2)*HALF_FOV,1)
  const dir=Vector3.normalize(Vector3.rotate(aimLocal,rotation))
  gunYaw=Math.atan(aimLocal.x)*180/Math.PI*GUN_FOLLOW;gunPitch=-Math.atan(aimLocal.y)*180/Math.PI*GUN_FOLLOW
  animateBoss(dt)
  // Project the actual animated hit socket through the same camera used for aiming.
  const threat=game.enemies.filter(e=>e.active&&!e.attackDone&&(e.mode==='attack'||e.mode==='rush'&&e.progress>.72)).sort((a,b)=>b.progress-a.progress)[0]
  const mark=game.room<3&&threat?{x:threat.x,y:2.5,z:threat.z}:sockets[game.state==='windup'?(game.weak==='left'?1:2):0]
  const local=Vector3.rotate(Vector3.subtract(mark,origin),Quaternion.create(-rotation.x,-rotation.y,-rotation.z,rotation.w))
  const focal=view.uiHeight/(2*HALF_FOV)
  view.markVisible=local.z>.1&&(game.room<3?!!threat:game.state==='windup'||game.state==='exposed'||game.state==='final')
  if(view.markVisible){view.markX=view.uiWidth/2+local.x/local.z*focal;view.markY=view.uiHeight/2-local.y/local.z*focal;view.markSize=clamp(focal*(game.state==='windup'?.96:1.3)/local.z,56,270)}
  let target:Target=null,distance=14
  const offer=(value:Target,p:Vec,r:number)=>{const d=raySphere(origin,dir,p,r);if(d<distance){target=value;distance=d}}
  game.debris.forEach((d,i)=>{if(d.active)offer(i,d,.55)})
  game.enemies.forEach((e,i)=>{if(e.active){offer(`enemy:${i}`,{x:e.x,y:1.1,z:e.z},.6);offer(`skull:${i}`,{x:e.x,y:2,z:e.z},.36)}})
  if(game.room===2&&(game.state==='wave'||game.state==='shield'))generatorPositions.forEach((p,i)=>{if(game.generators[i]>0)offer(`generator:${i}`,p,.5)})
  if(game.room===3&&game.active)offer('head',sockets[0],.65)
  if(game.state==='windup')offer(game.weak,sockets[game.weak==='left'?1:2],.48)
  if(game.room===3&&target===null){const d=raySphere(origin,dir,sockets[3],1.4);if(d<distance){target='body';distance=d}}
  coop.tick(dt,fireHeld,target)
  view.target=target!==null;view.critical=isCritical(target)
  if(view.seated&&fireHeld&&coop.role!=='guest')game.shoot(target)
  const muzzle=Vector3.add(origin,Vector3.rotate(muzzleAt(gunPitch,gunYaw),rotation))
  if(view.seated&&pendingShot) {
    pendingShot=false
    const impact=Vector3.add(origin,Vector3.scale(dir,distance))
    const t=Transform.getMutable(trace);t.position=Vector3.scale(Vector3.add(muzzle,impact),.5);t.rotation=Quaternion.fromLookAt(muzzle,impact);t.scale=Vector3.create(.015,.015,Vector3.distance(muzzle,impact));traceTime=.045
    if(target!==null)fxImpact(impact,impactKind(target))
  }
  if(game.hitSerial<lastHitSerial)lastHitSerial=game.hitSerial
  if(game.hitSerial!==lastHitSerial){
    lastHitSerial=game.hitSerial
    if(view.seated){
      view.hit=.2;view.hitKind=game.hitKind
      // Score numbers fan out from the reticle so a burst of hits stays legible.
      const n=view.pops.length
      if(n>=6)view.pops.shift()
      view.pops.push({x:view.aimX*view.uiWidth+46+(n%3)*16,y:view.aimY*view.uiHeight-54-(n%2)*22,text:`+${game.hitPoints}`,kind:game.hitKind,age:0})
    }
  }
  updateWeapon(origin,rotation,view.seated&&!view.intro&&game.active&&game.state!=='travel'&&!(game.room===3&&game.state==='intro'),view.shot,game.reloadLeft,gunPitch,gunYaw)
  visible(flash,view.seated&&view.shot>0);visible(trace,view.seated&&traceTime>0)
  const flashTransform=Transform.getMutable(flash),burstSize=.14+.18*Math.min(1,view.shot/.09)
    flashTransform.position=muzzle
    flashTransform.rotation=Quaternion.multiply(rotation,Quaternion.fromEulerDegrees(0,0,(game.shots%8)*45))
    flashTransform.scale=Vector3.create(burstSize,burstSize,1)
  game.enemies.forEach((e,i)=>{
    const m=minions[i]
    const play=(name:string,speed=1)=>{m.clip=name;Animator.playSingleAnimation(m.root,name,true);const state=Animator.getClip(m.root,name);if(state)state.speed=speed}
    m.death=Math.max(0,m.death-dt);m.reaction=Math.max(0,m.reaction-dt)
    if(!view.seated||game.state==='intro'||game.state==='idle'){m.death=0;m.active=false;m.reaction=0;visible(m.root,false);return}
    if(e.active){
      if(!m.active){m.death=0;m.reaction=0;play(e.fast?'Run':'Walk')}
      else if(e.hp<m.hp){m.reaction=.42;play('Hit',ALIEN_CLIP_SECONDS.Hit/.42)}
      else if(m.reaction===0){
        const desired=e.mode==='attack'?'Heavy':e.mode==='spot'?'Idle':e.mode==='enter'?'Walk':'Run'
        if(m.clip!==desired)play(desired)
      }
      const t=Transform.getMutable(m.root)
      t.position=Vector3.create(e.x,.22,e.z)
      t.rotation=Quaternion.fromEulerDegrees(0,e.yaw,0)
    }else if(m.active&&e.hp<=0){m.death=1.6;play('Death');fxKill(Vector3.create(e.x,1.5,e.z))}
    visible(m.root,e.active||m.death>0)
    m.active=e.active;m.hp=e.hp
  })
  const trails:Vec[]=[]
  game.debris.forEach((d,i)=>{
    const piece=debris[i]
    if(piece.active!==d.active){
      visible(piece.entity,d.active)
      if(!d.active&&d.hp<=0&&view.seated)fxKill(Vector3.create(d.x,d.y,d.z))
      piece.active=d.active;piece.hp=-1
    }
    if(!d.active)return
    trails.push(d)
    const t=Transform.getMutable(piece.entity);t.position=Vector3.create(d.x,d.y,d.z);t.rotation=Quaternion.fromEulerDegrees(d.age*90,i*30+d.age*80,20)
    if(piece.hp!==d.hp){piece.hp=d.hp;material(piece.entity,d.hp===1?gold:stone,d.hp===1?.5:0)}
  })
  seenGenerators=[...game.generators]
  updateEffects(dt,trails)
}
function callout(text:string,duration:number){view.callout=text;view.calloutTime=duration;view.calloutAge=0}
/** Particles, sky, music: everything that follows the game state without changing it. */
function updateEffects(dt:number,trails:Vec[]) {
  const playing=view.seated&&!view.intro,mood=moodFor(shownRoom,game.state,game.phase)
  const tense=mood==='danger'||mood==='overdrive'||(game.room===2&&game.state==='shield')
  fxAmbient(playing?shownRoom:0,tense)
  fxTrails(playing?trails:[])
  fxAura(playing&&game.state==='windup'?sockets[game.weak==='left'?1:2]:null)
  const hurtGenerator=game.room===2&&shownRoom===2&&game.state==='shield'?generatorPositions[game.generators.findIndex(h=>h>0&&h<4)]:undefined
  const failing=game.room===3&&shownRoom===3&&game.active&&game.phase>=2&&game.state!=='intro'
  fxEmbers(!playing?null:hurtGenerator?{x:hurtGenerator.x,y:hurtGenerator.y+.4,z:hurtGenerator.z}:failing?sockets[3]:null)
  updateFx(dt)
  updateAtmosphere(dt,mood,shownRoom===3)
  const bossFight=shownRoom===3&&game.state!=='idle'
  setMusic(playing?(bossFight?'boss':'ship'):'none',menuOpen()?.7:game.state==='won'||game.state==='lost'?.55:game.state==='travel'?.75:1)
  setSiren(playing&&game.state==='final')
  updateAudio(dt)
  const cinematic=playing&&((game.room===3&&game.state==='intro')||game.state==='travel'||game.state==='dying')
  view.cine=approach(view.cine,cinematic?1:0,5,dt);if(view.cine<.002)view.cine=0
}
function playBossClip(name:string,speed=1) {
  clip=name;clipTime=0;clipSpeed=speed
  Animator.playSingleAnimation(model,name,true)
  const state=Animator.getClip(model,name);if(state)state.speed=speed
}
function animateBoss(dt:number) {
  visible(boss,shownRoom===3)
  const defeated=game.state==='dying'||game.state==='won'
  const load=GltfContainerLoadingState.getOrNull(model)?.currentState
  if(load!==undefined&&load!==modelLoadState){modelLoadState=load;console.log(`BELLKEEPER: animated model loading=${load}`);if(load===LoadingState.FINISHED)console.log('BELLKEEPER: animated model loaded successfully')}
  if(game.state!==previousState) {
    if(game.state==='dying')playBossClip('Death')
    else if(game.state==='windup'){playBossClip('Menace',ALIEN_CLIP_SECONDS.Menace/game.stateDuration);callout('BREAK THE ATTACK',.8)}
    else if(game.state==='slam')playBossClip(game.attackClip)
    else if(game.state==='barrage')playBossClip('Nova')
    else if(game.state==='transition')playBossClip('Nova',ALIEN_CLIP_SECONDS.Nova/game.stateDuration)
    else if(game.state==='final'){playBossClip('Run');callout('FINISH IT',1.2);shake=.25}
    else if(game.state==='intro')playBossClip(game.room===3?'Menace':'Idle')
    else if(game.state==='idle')playBossClip('Idle')
    if(view.seated)onState(game.state)
    previousState=game.state
  }
  if(game.state==='final'&&game.timer<=ATTACK_CONTACT.Leap&&clip!=='Leap')playBossClip('Leap')
  clipTime+=dt*clipSpeed
  const duration=(bossSockets[clip].length-1)/30
  if(clip==='Idle'||clip==='Run')clipTime%=duration
  else if(clipTime>=duration&&clip!=='Death'&&game.state!=='windup')playBossClip('Idle')
  const windup=game.state==='windup'?clamp(1-game.timer/game.stateDuration,0,1):0
  const desiredZ=defeated?bossZ:game.state==='final'?11.6-3.4*clamp(1-game.timer/game.stateDuration,0,1):game.state==='slam'?8.8:game.state==='windup'?11.6-windup*.9:stumble>0?12.3:11.6
  bossZ+=(desiredZ-bossZ)*Math.min(1,dt*(game.state==='slam'?15:stumble>0?8:3))
  bossX=8;bossY=.6
  const root=Transform.getMutable(boss);root.position=Vector3.create(bossX,bossY,bossZ);root.rotation=Quaternion.fromEulerDegrees(0,0,recoil>0?Math.sin(recoil*60)*1.4:0)
  const frames=bossSockets[clip],f=Math.min(clipTime*30,frames.length-1),a=Math.floor(f),b=Math.min(a+1,frames.length-1)
  for(let i=0;i<4;i++) {
    const local=frames[a][i].map((v,j)=>(v+(frames[b][i][j]-v)*(f-a))*2.6)
    localSockets[i]=Vector3.create(local[0],local[1],local[2])
    sockets[i]=Vector3.add(root.position,Vector3.rotate(localSockets[i],root.rotation))
  }
  for(const [side,weak,index] of [['left',leftWeak,1],['right',rightWeak,2]] as const) {
    const charging=game.state==='windup'&&game.weak===side
    visible(weak,shownRoom===3&&charging)
    if(!charging)continue
    Transform.getMutable(weak).position=localSockets[index]
    material(weak,gold,2+Math.sin(time*12))
  }
  if(lastStage!==game.phase){lastStage=game.phase;console.log(`BELLKEEPER: hp=${game.hp}, phase=${game.phase}`)}
}
function updateCamera(dt=1/60) {
  const preset=(room:number)=>room===1?{p:Vector3.create(8,2.1,1.5),yaw:0,pitch:-2}:room===2?{p:Vector3.create(2,2.1,7),yaw:90,pitch:-2}:{p:Vector3.create(8,2.7,2),yaw:0,pitch:-5.5}
  let room=game.room,pose=preset(room);view.fade=0
  if(game.state==='travel') {
    const t=clamp(1-game.timer/4.8,0,1)
    view.fade=t<.46?clamp((t-.33)/.13,0,1):t<.6?1:clamp((.8-t)/.2,0,1)
    if(t<.5){const a=t*2;pose.p=Vector3.add(pose.p,Vector3.rotate(Vector3.create(0,0,a*2.7),Quaternion.fromEulerDegrees(0,pose.yaw,0)));pose.yaw-=a*a*70}
    else {room++;pose=preset(room);const a=(t-.5)*2;pose.yaw+=(1-a)*35;pose.p.y+=Math.sin(a*Math.PI)*.07}
  }
  if(room===3&&game.state==='intro'){const reveal=smooth(1-game.timer/game.stateDuration);pose.p.z=1.2+.8*reveal;pose.p.y=2.45+.25*reveal}
  if(shownRoom!==room){shownRoom=room;view.aimX=.5;view.aimY=.5}
  updateObservation(dt,room,game.state,game.phase)
  updateCaptureBay(dt,room,view.seated&&!view.intro&&!view.muted)
  updateControlRoom(dt,room,game,view.seated&&!view.muted)
  const kick=view.seated?shake*(view.reduced?.3:1):0,aiming=view.seated&&game.combat
  // Push in on an opening, pull back from a hit: the lens cannot zoom, so the camera travels.
  const windup=game.state==='windup'?clamp(1-game.timer/game.stateDuration,0,1):0
  dolly=approach(dolly,view.seated&&room===3&&game.room===3?dollyFor(game.state,windup):0,game.state==='slam'?9:4,dt)
  // The view leans a little toward the reticle, and the muzzle climbs a touch with each shot.
  leanYaw=approach(leanYaw,aiming?(view.aimX-.5)*LEAN_YAW:0,6,dt)
  leanPitch=approach(leanPitch,aiming?(view.aimY-.5)*LEAN_PITCH:0,6,dt)
  const climb=view.reduced?0:saturate(view.shot/.09)*.3,breath=view.seated&&!view.reduced?Math.sin(time*1.15)*.012:0
  const yaw=pose.yaw+leanYaw
  const forward=Vector3.rotate(Vector3.create(0,0,dolly),Quaternion.fromEulerDegrees(0,yaw,0))
  origin=Vector3.add(Vector3.add(pose.p,forward),Vector3.create(Math.sin(time*65)*kick*.09,Math.sin(time*79)*kick*.07+breath,0))
  rotation=Quaternion.fromEulerDegrees(pose.pitch+leanPitch-climb+Math.sin(time*58)*kick*1.8,yaw,Math.sin(time*47)*kick)
  if(view.seated){const t=Transform.getMutable(camera);t.position=origin;t.rotation=rotation}
}
