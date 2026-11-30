import { engine, Entity, Transform, MeshRenderer, Material, MaterialTransparencyMode, VisibilityComponent, VirtualCamera, MainCamera, InputModifier, PrimaryPointerInfo, PointerLock, UiCanvasInformation, inputSystem, InputAction, PointerEventType, AudioSource, Animator, GltfContainer, GltfContainerLoadingState, LoadingState } from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { MessageBus } from '@dcl/sdk/message-bus'
import { getPlayer } from '@dcl/sdk/src/players'
import { CoopSession } from './coop-session'
import { BossGame, Target, Vec, raySphere, clamp } from './boss-game'
import { setupBossUi } from './boss-ui'
import { bossSockets } from './boss-sockets'
import { ALIEN_CLIP_SECONDS, ATTACK_CONTACT } from './alien-animation'
import {createObservation,updateObservation} from './observation'
import {createCaptureBay,updateCaptureBay} from './capture-bay'
import {createControlRoom,updateControlRoom,generatorPositions} from './control-room'
import {smooth} from './presentation'
import {createWeapon,updateWeapon,muzzleOffset} from './weapon'
import {intro,createIntro,startIntro,stopIntro,updateIntro} from './intro'

export const game=new BossGame()
let coopBus:MessageBus
export const coop=new CoopSession(game,p=>coopBus.emit('abducted-party-v1',p),()=>{
  const p=getPlayer();return {id:p?.userId?.toLowerCase()||'',name:p?.name||'Player'}
})
export const view={awaitingIntro:true,seated:false,intro:false,selectPlayers:false,coopLobby:false,muted:false,aimX:.5,aimY:.5,width:1280,height:720,hit:0,hurt:0,shot:0,hoverUi:false,target:false,fade:0,callout:'',calloutTime:0,impact:0,markX:0,markY:0,markSize:80,markVisible:false}
let origin=Vector3.create(8,2.7,2), rotation=Quaternion.fromEulerDegrees(-5.5,0,0),shownRoom=1
const minions:{root:Entity;active:boolean;hp:number;clip:string;reaction:number;death:number}[]=[]
let camera:Entity,boss:Entity,model:Entity,leftWeak:Entity,rightWeak:Entity,flash:Entity,trace:Entity
let pendingShot=false
let time=0,bossX=8,bossY=0,audioIndex=0,traceTime=0,lastStage=0
let clip='Idle',clipTime=0,clipSpeed=1,previousState='',modelLoadState=-1
const sockets:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
const localSockets:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
let bossZ=11.6,shake=0,recoil=0,stumble=0,shockLife=0,shockOrigin=Vector3.Zero(),cameraFov=60
const fragments:{entity:Entity;life:number;velocity:Vec;spin:number}[]=[],shockRing:Entity[]=[]
const audio:Entity[]=[],debris:Entity[]=[],sparks:{entity:Entity;life:number;velocity:Vec}[]=[]
const gold=Color4.create(.55,1,.08,1),red=Color4.create(.75,.12,1,1),stone=Color4.create(.38,.5,.55,1),cyan=Color4.create(.08,.9,1,1)
function named(name:string) {const e=engine.getEntityOrNullByName(name);if(e===null)throw new Error(`Missing scene entity: ${name}`);return e}
// Group roots must propagate visibility; otherwise inactive-room walls still render.
function visible(entity:Entity,value:boolean) {VisibilityComponent.createOrReplace(entity,{visible:value,propagateToChildren:true})}
function material(e:Entity,c:Color4,glow=.65) {Material.setPbrMaterial(e,{albedoColor:c,roughness:.65,emissiveColor:{r:c.r,g:c.g,b:c.b},emissiveIntensity:Math.max(.65,glow)})}
function box(p:Vec,s:Vec,c:Color4) {const e=engine.addEntity();Transform.create(e,{position:p,scale:s});MeshRenderer.setBox(e);material(e,c);return e}
function sound(name:string) {
  if(view.muted)return
  const e=audio[audioIndex++%audio.length]
  AudioSource.createOrReplace(e,{audioClipUrl:`sounds/${name}.wav`,playing:true,loop:false,volume:name==='shot'?.3:.55})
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
  playBossClip('Idle');previousState='';bossZ=11.6;shake=0;recoil=0;stumble=0;view.calloutTime=0;shockLife=0
  for(const piece of fragments){piece.life=0;visible(piece.entity,false)}
  for(const e of shockRing)visible(e,false)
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
  InputModifier.deleteFrom(engine.PlayerEntity);view.seated=false;view.hoverUi=false;game.stop();view.hit=0;view.hurt=0;view.shot=0;view.calloutTime=0;view.impact=0;view.markVisible=false;traceTime=0;shake=0
  for(const e of audio){const a=AudioSource.getMutableOrNull(e);if(a)a.playing=false}
  console.log('BELLKEEPER: exited; camera and movement restored')
}
export function toggleMute() {view.muted=!view.muted;if(view.muted)for(const e of audio){const a=AudioSource.getMutableOrNull(e);if(a)a.playing=false}}
function burst(p:Vec) {
  for(let i=0;i<sparks.length;i++) {const s=sparks[i];s.life=.2+i*.015;s.velocity=Vector3.create(Math.sin(i*2.4)*2,Math.cos(i*1.7)*2,Math.cos(i*2.4)*2);Transform.getMutable(s.entity).position=p;visible(s.entity,true)}
}
export function main() {
  coopBus=new MessageBus()
  coopBus.on('abducted-party-v1',(packet,sender)=>coop.receive(packet,sender.toLowerCase()))
  coop.onStart=()=>{view.selectPlayers=false;view.coopLobby=false;view.hoverUi=false;view.aimX=.5;view.aimY=.5}
  coop.onDisconnect=()=>{view.selectPlayers=true;view.coopLobby=false;view.hoverUi=false}
  camera=named('Game camera');VirtualCamera.createOrReplace(camera,{fov:60});Transform.getMutable(camera).rotation=rotation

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
  for(const name of ['Approach entrance','Approach chapel']){const e=engine.getEntityOrNullByName(name);if(e!==null)engine.removeEntity(e)}
  for(let i=0;i<6;i++){const e=engine.addEntity();Transform.create(e,{position:origin});audio.push(e)}
  for(let i=0;i<6;i++){const e=box(origin,Vector3.create(.6,.6,.6),stone);visible(e,false);debris.push(e)}
  for(let i=0;i<10;i++){const e=box(origin,Vector3.create(.045,.045,.14),gold);material(e,gold,2);visible(e,false);sparks.push({entity:e,life:0,velocity:Vector3.Zero()})}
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
    if(event==='hit'){view.hit=.15;if(game.room===3)recoil=.13}
    if(event==='shot'){view.shot=.09;pendingShot=true}
    if(event==='armor'){callout('ARMORED',.35)}
    if(event==='impact'){shake=.55;view.impact=.16;shockwave();shatter(false);callout(game.attackClip==='Leap'?'LEAP IMPACT':'HEAVY IMPACT',.7)}
    if(event==='interrupt'&&game.room===3){playBossClip('Hit');stumble=1;shake=.18;shatter(true);callout('ATTACK BROKEN!',1.1)}
    if(event==='phase'&&game.room===3){playBossClip('Hit');stumble=1.3;shake=.35;shatter(true);callout(game.phase===2?'ARMOR SHATTERED':'OVERDRIVE',1.6);console.log(`BELLKEEPER: phase ${game.phase}`)}
    if(event==='interrupt'&&game.room===2){shake=.2;callout(game.state==='shield'?'SHIELD CORES EXPOSED':'GENERATOR DISABLED',1)}
    if(event==='phase'&&game.room===2){shake=.3;callout('LOCKDOWN LIFTED',1.5)}
    if(event==='win'){shockwave();shatter(true);shake=.2;callout('CONTAINMENT BROKEN',2);console.log(`BELLKEEPER: victory score=${game.score}`)}
  }
  coop.install()
  setupBossUi();engine.addSystem(update)
  console.log('BELLKEEPER: scene ready; 3-phase boss, direct gunfire, 12-round magazine')
}
function update(raw:number) {
  const dt=Math.min(raw,.05);time+=dt;view.hit=Math.max(0,view.hit-dt);view.hurt=Math.max(0,view.hurt-dt);view.shot=Math.max(0,view.shot-dt);traceTime=Math.max(0,traceTime-dt)
  shake=Math.max(0,shake-dt);recoil=Math.max(0,recoil-dt);stumble=Math.max(0,stumble-dt);view.calloutTime=Math.max(0,view.calloutTime-dt);view.impact=Math.max(0,view.impact-dt)
  if(inputSystem.isTriggered(InputAction.IA_SECONDARY,PointerEventType.PET_DOWN)&&view.seated)leave()
  else if(inputSystem.isTriggered(InputAction.IA_PRIMARY,PointerEventType.PET_DOWN)) {if(intro.active)skipIntro();else if(!view.seated||game.state==='won'||game.state==='lost')enter();else if(!view.selectPlayers&&!view.coopLobby)reloadWeapon()}
  if(view.selectPlayers||view.coopLobby){
    if(inputSystem.isTriggered(InputAction.IA_ACTION_3,PointerEventType.PET_DOWN))choosePlayers(1)
    else if(inputSystem.isTriggered(InputAction.IA_ACTION_4,PointerEventType.PET_DOWN))choosePlayers(2)
  }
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
  const canvas=UiCanvasInformation.getOrNull(engine.RootEntity)
  if(canvas){view.width=canvas.width;view.height=canvas.height}
  const info=PrimaryPointerInfo.getOrNull(engine.RootEntity),locked=PointerLock.getOrNull(engine.CameraEntity)?.isPointerLocked??true
  // The locked Explorer cursor sits at center. Only an unlocked cursor has absolute coordinates.
  const cursor=locked?undefined:info?.screenCoordinates
  view.aimX=cursor?cursor.x/view.width:.5
  view.aimY=cursor?cursor.y/view.height:.5
  const halfFov=Math.tan(cameraFov*Math.PI/360)
  const dir=Vector3.normalize(Vector3.rotate(Vector3.create(
    (view.aimX*2-1)*(view.width/view.height)*halfFov,
    (1-view.aimY*2)*halfFov,
    1
  ),rotation))
  animateBoss(dt)
  // Project the actual animated hit socket through the same camera used for aiming.
  const threat=game.enemies.filter(e=>e.active&&!e.attackDone&&(e.mode==='attack'||e.mode==='rush'&&e.progress>.72)).sort((a,b)=>b.progress-a.progress)[0]
  const mark=game.room<3&&threat?{x:threat.x,y:2.5,z:threat.z}:sockets[game.state==='windup'?(game.weak==='left'?1:2):0]
  const local=Vector3.rotate(Vector3.subtract(mark,origin),Quaternion.create(-rotation.x,-rotation.y,-rotation.z,rotation.w))
  const focal=view.height/(2*Math.tan(cameraFov*Math.PI/360))
  view.markVisible=local.z>.1&&(game.room<3?!!threat:game.state==='windup'||game.state==='exposed'||game.state==='final')
  if(view.markVisible){view.markX=view.width/2+local.x/local.z*focal;view.markY=view.height/2-local.y/local.z*focal;view.markSize=clamp(focal*(game.state==='windup'?.96:1.3)/local.z,38,180)}
  let target:Target=null,distance=14
  const offer=(value:Target,p:Vec,r:number)=>{const d=raySphere(origin,dir,p,r);if(d<distance){target=value;distance=d}}
  game.debris.forEach((d,i)=>{if(d.active)offer(i,d,.55)})
  game.enemies.forEach((e,i)=>{if(e.active){offer(`enemy:${i}`,{x:e.x,y:1.1,z:e.z},.6);offer(`enemy:${i}`,{x:e.x,y:2,z:e.z},.4)}})
  if(game.room===2&&(game.state==='wave'||game.state==='shield'))generatorPositions.forEach((p,i)=>{if(game.generators[i]>0)offer(`generator:${i}`,p,.5)})
  if(game.room===3&&game.active)offer('head',sockets[0],.65)
  if(game.state==='windup')offer(game.weak,sockets[game.weak==='left'?1:2],.48)
  if(game.room===3&&target===null){const d=raySphere(origin,dir,sockets[3],1.4);if(d<distance){target='body';distance=d}}
  coop.tick(dt,fireHeld,target)
  view.target=target!==null
  if(view.seated&&fireHeld&&coop.role!=='guest')game.shoot(target)
  if(view.seated&&pendingShot) {
    pendingShot=false
    const impact=Vector3.add(origin,Vector3.scale(dir,distance)),muzzle=Vector3.add(origin,Vector3.rotate(muzzleOffset,rotation))
    const t=Transform.getMutable(trace);t.position=Vector3.scale(Vector3.add(muzzle,impact),.5);t.rotation=Quaternion.fromLookAt(muzzle,impact);t.scale=Vector3.create(.015,.015,Vector3.distance(muzzle,impact));traceTime=.045
    if(target!==null)burst(impact)
  }
  updateWeapon(origin,rotation,view.seated&&!view.intro&&game.active&&game.state!=='travel'&&!(game.room===3&&game.state==='intro'),view.shot,game.reloadLeft);
  visible(flash,view.seated&&view.shot>0);visible(trace,view.seated&&traceTime>0)
  const flashTransform=Transform.getMutable(flash),burstSize=.14+.18*Math.min(1,view.shot/.09)
    flashTransform.position=Vector3.add(origin,Vector3.rotate(muzzleOffset,rotation))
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
    }else if(m.active&&e.hp<=0){m.death=1.6;play('Death')}
    visible(m.root,e.active||m.death>0)
    m.active=e.active;m.hp=e.hp
  })
  game.debris.forEach((d,i)=>{
    visible(debris[i],d.active)
    if(!d.active)return
    const t=Transform.getMutable(debris[i]);t.position=Vector3.create(d.x,d.y,d.z);t.rotation=Quaternion.fromEulerDegrees(d.age*90,i*30+d.age*80,20)
    material(debris[i],d.hp===1?gold:stone,d.hp===1?.5:0)
  })
  sparks.forEach(s=>{if(s.life<=0)return;s.life-=dt;const t=Transform.getMutable(s.entity);t.position=Vector3.add(t.position,Vector3.scale(s.velocity,dt));if(s.life<=0)visible(s.entity,false)})
  updateBossEffects(dt)
}
function callout(text:string,duration:number){view.callout=text;view.calloutTime=duration}
function shatter(bronze:boolean) {
  if(fragments.length===0)for(let i=0;i<12;i++){const e=box(Vector3.Zero(),Vector3.create(.22,.3,.12),gold);fragments.push({entity:e,life:0,velocity:Vector3.Zero(),spin:i*37})}
  for(let i=0;i<fragments.length;i++){
    const p=fragments[i],angle=i*2.4;p.life=1.3+(i%3)*.2
    p.velocity=Vector3.create(Math.cos(angle)*3.5,2+(i%4)*.6,Math.sin(angle)*2.5-1)
    Transform.getMutable(p.entity).position=Vector3.create(bossX,bronze?4.2:.8,bossZ-.5)
    material(p.entity,bronze?Color4.create(.35,.12,.7,1):cyan,.7);visible(p.entity,true)
  }
}
function shockwave(){
  if(shockRing.length===0)for(let i=0;i<16;i++)shockRing.push(box(Vector3.Zero(),Vector3.create(.5,.05,.08),gold))
  shockLife=.65;shockOrigin=Vector3.create(bossX,.66,bossZ-1)
}
function updateBossEffects(dt:number){
  for(const p of fragments){if(p.life<=0)continue;p.life-=dt;p.velocity.y-=7*dt;const t=Transform.getMutable(p.entity);t.position=Vector3.add(t.position,Vector3.scale(p.velocity,dt));t.rotation=Quaternion.fromEulerDegrees(time*160+p.spin,time*120,p.spin);if(p.life<=0||t.position.y<.25){p.life=0;visible(p.entity,false)}}
  shockLife=Math.max(0,shockLife-dt)
  shockRing.forEach((e,i)=>{visible(e,view.seated&&game.room===3&&shockLife>0);if(shockLife<=0)return;const angle=i*Math.PI/8,radius=.7+(1-shockLife/.65)*4;const t=Transform.getMutable(e);t.position=Vector3.add(shockOrigin,Vector3.create(Math.sin(angle)*radius,0,Math.cos(angle)*radius));t.rotation=Quaternion.fromEulerDegrees(0,angle*180/Math.PI,0);t.scale=Vector3.create(radius*.4,.035,.065)})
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
    else if(game.state==='windup'){playBossClip('Menace',ALIEN_CLIP_SECONDS.Menace/game.stateDuration);callout('BREAK THE ATTACK!',.8)}
    else if(game.state==='slam')playBossClip(game.attackClip)
    else if(game.state==='barrage')playBossClip('Nova')
    else if(game.state==='transition')playBossClip('Nova',ALIEN_CLIP_SECONDS.Nova/game.stateDuration)
    else if(game.state==='final'){playBossClip('Run');callout('FINISH HIM!',1.2);shake=.25}
    else if(game.state==='intro')playBossClip(game.room===3?'Menace':'Idle')
    else if(game.state==='idle')playBossClip('Idle')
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
    Transform.getMutable(weak).position=localSockets[index]
    visible(weak,shownRoom===3&&charging)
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
  const kick=view.seated?shake:0
  const desiredFov=game.state==='exposed'?55:game.state==='windup'?58:game.state==='slam'?64:game.state==='final'?66:60
  cameraFov+=(desiredFov+kick*4-cameraFov)*(1-Math.exp(-6*dt))
  origin=Vector3.add(pose.p,Vector3.create(Math.sin(time*65)*kick*.09,Math.sin(time*79)*kick*.07,0));rotation=Quaternion.fromEulerDegrees(pose.pitch+Math.sin(time*58)*kick*1.8,pose.yaw,Math.sin(time*47)*kick)
  VirtualCamera.getMutable(camera).fov=cameraFov
  if(view.seated){const t=Transform.getMutable(camera);t.position=origin;t.rotation=rotation}
  for(const e of audio)Transform.getMutable(e).position=origin
}


