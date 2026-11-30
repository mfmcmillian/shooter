import { engine, Entity, Transform, AvatarModifierArea, AvatarModifierType, MeshRenderer, Material, MaterialTransparencyMode, VisibilityComponent, VirtualCamera, MainCamera, InputModifier, PrimaryPointerInfo, PointerLock, TouchScreenControls, UiCanvasInformation, inputSystem, InputAction, PointerEventType, Animator, GltfContainer, GltfContainerLoadingState, LoadingState, Billboard, BillboardMode, AssetLoad } from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { MessageBus } from '@dcl/sdk/message-bus'
import { getPlayer } from '@dcl/sdk/src/players'
import { isMobile } from '@dcl/sdk/platform'
import { CoopSession } from './coop-session'
import { BossGame, Target, Vec, HitKind, raySphere, clamp, LANE_WIDTH, PLATE_HP, PYLONS, PYLON_HP, SAUCER_HOVER, SAUCER_OPEN, SAUCER_ACT, BEAM_SECONDS, BEAM_CONTACT } from './boss-game'
import { setupBossUi, UI_IMAGES } from './boss-ui'
import { bossSockets } from './boss-sockets'
import { ALIEN_CLIP_SECONDS, ATTACK_CONTACT } from './alien-animation'
import {createObservation,updateObservation} from './observation'
import {createCaptureBay,updateCaptureBay} from './capture-bay'
import {createControlRoom,updateControlRoom,generatorPositions} from './control-room'
import {smooth,saturate,approach,aimStep,uiMetrics,dollyFor,safeInsets} from './presentation'
import {createWeapon,updateWeapon,muzzleAt} from './weapon'
import {intro,createIntro,startIntro,stopIntro,updateIntro} from './intro'
import {createFx,updateFx,stopFx,setFxEnabled,fxImpact,fxKill,fxShock,fxShatter,fxWisps,fxEmbers,fxAmbient,fxBlast,ImpactKind} from './fx'
import {createAtmosphere,updateAtmosphere,setAtmosphereEnabled,moodFor} from './atmosphere'
import {createAudio,updateAudio,stopAudio,playCue,say,setMuted,setMusicEnabled,setMusic,setSiren,setHeartbeat,setAmbience,musicEnergy,Cue,CUE_FILES} from './audio'
import {VOICE_LINES} from './voice-lines'
import {trackRun} from './leaderboard'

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
 * `safe` is how far in from each edge a phone wants controls kept; it is zero on a desktop.
 */
export const view={
  awaitingIntro:true,seated:false,intro:false,selectPlayers:false,coopLobby:false,
  paused:false,help:false,board:false,settings:false,safe:{top:0,left:0,right:0,bottom:0},
  muted:false,music:true,reduced:false,cinematic:true,
  aimX:.5,aimY:.5,width:1280,height:720,uiWidth:1920,uiHeight:1080,locked:false,mobile:false,
  hit:0,hitKind:'hit' as HitKind,hurt:0,shot:0,spread:0,hoverUi:false,target:false,critical:false,
  fade:0,cine:0,flash:0,perfect:0,comboPulse:0,clock:0,
  callout:'',calloutTime:0,calloutAge:0,impact:0,
  markX:0,markY:0,markSize:80,markVisible:false,markText:'',markNote:'',markUrgent:true,
  pops:[] as Pop[]
}
// A scene camera reads its field of view once, when it becomes active, so the lens is fixed and
// emphasis comes from moving the camera instead.
const FOV=60,HALF_FOV=Math.tan(FOV*Math.PI/360)
const LEAN_YAW=3,LEAN_PITCH=2,GUN_FOLLOW=.7
let origin=Vector3.create(8,2.7,2), rotation=Quaternion.fromEulerDegrees(-5.5,0,0),shownRoom=1
const minions:{root:Entity;active:boolean;hp:number;clip:string;speed:number;reaction:number;death:number}[]=[]
let camera:Entity,boss:Entity,model:Entity,leftWeak:Entity,rightWeak:Entity,flash:Entity,trace:Entity
let pendingShot=false,lockWanted=false,lastHitSerial=0
// A press that lands on a HUD button must not also fire the gun; the block lasts until the button is let go.
let fireBlock=false,lockedFor=0,frozen=false,briefed=false,helpResumes=false,controlsHidden=false
/**
 * The finger on the aim pad. `x`/`y` are the centre of the cell it landed in and `hx`/`hy` half that
 * cell; `live` means the client is also reporting where the finger is, so the aim can follow it exactly.
 */
const touch={down:false,live:false,x:.5,y:.5,hx:0,hy:0,tap:0}
const TAP_FIRE=.1
// How far the aim may be pulled onto a target on a touch screen, as 1-cos of the angle: about 8
// degrees when only the cell is known, 3.5 when the finger's position is.
const ASSIST_COARSE=1-Math.cos(8*Math.PI/180),ASSIST_FINE=1-Math.cos(3.5*Math.PI/180),TOUCH_REACH=1.3
let time=0,bossX=8,bossY=0,traceTime=0,lastStage=0,whooshIn=0,blastIn=0
let clip='Idle',clipTime=0,clipSpeed=1,previousState='',modelLoadState=-1
const sockets:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
const localSockets:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
let bossZ=11.6,shake=0,recoil=0,stumble=0,dolly=0,leanYaw=0,leanPitch=0,gunPitch=0,gunYaw=0
const debris:{entity:Entity;halo:Entity;active:boolean;hp:number}[]=[]
let seenGenerators=[4,4],lowVitals=false,tauntIn=0
/**
 * The Overseer fight's own props. These are plain glowing shapes for now, enough to play the fight
 * and judge its rules; each one is due to be replaced with made art.
 *
 * The armor plates sit on his chest and shoulders: `PLATE_AT` is each one's offset from his chest,
 * in metres, with -z toward the player, and `PLATE_WIDTH` how far across it is.
 */
const PLATE_AT=[Vector3.create(0,-.12,-.56),Vector3.create(-.62,.34,-.26),Vector3.create(.62,.34,-.26)]
const PLATE_WIDTH=[.74,.5,.5]
const PLATE_REACH=[.46,.36,.36]
/** Where a guard beamed in by saucer `i` lands, and how long the column of light stays after it. */
const DROP_AT=[Vector3.create(5.4,.45,6.3),Vector3.create(10.6,.45,6.3)],DROP_SECONDS=.9
type Glow={entity:Entity;halo:Entity;active:boolean;hp:number}
const plateGlow:Entity[]=[],plateSpots:Vec[]=[Vector3.Zero(),Vector3.Zero(),Vector3.Zero()]
const pylons:Glow[]=[],tethers:Entity[]=[],saucerGlow:Glow[]=[],columns:Entity[]=[]
let bubble:Entity,beamGlow:Glow,beamRay:Entity,core:Glow,coreSpot:Vec=Vector3.Zero()
let seenPylons=[0,0],seenSaucers=[false,false],seenPlates=[0,0,0],dropTime=[0,0],facing=0
const shown=new Map<Entity,boolean>(),looks=new Map<Entity,string>()
const gold=Color4.create(.55,1,.08,1),cyan=Color4.create(.08,.9,1,1)
const plasma=Color4.create(.72,.22,1,1),molten=Color4.create(1,.6,.12,1)
const amber=Color4.create(1,.8,.2,1),danger=Color4.create(1,.08,.12,1)
const GUARDS=['cyan','violet','green','cyan']
const BOSS_CLIPS=['Idle','Run','Menace','Heavy','Leap','Nova','Hit','Roar','Death']
const glowTexture=Material.Texture.Common({src:'images/fx-glow.png'})
function named(name:string) {const e=engine.getEntityOrNullByName(name);if(e===null)throw new Error(`Missing scene entity: ${name}`);return e}
// Group roots must propagate visibility; otherwise inactive-room walls still render.
// The phone client was seen drawing the children of a hidden parent (the boss's model, an orb's halo),
// so the drawn children listed in `drawnWith` are hidden and shown by name as well.
const drawnWith=new Map<Entity,Entity[]>()
function visible(entity:Entity,value:boolean) {
  VisibilityComponent.createOrReplace(entity,{visible:value,propagateToChildren:true})
  const more=drawnWith.get(entity);if(more)for(const e of more)VisibilityComponent.createOrReplace(e,{visible:value})
}
function material(e:Entity,c:Color4,glow=.65) {Material.setPbrMaterial(e,{albedoColor:c,roughness:.65,emissiveColor:{r:c.r,g:c.g,b:c.b},emissiveIntensity:Math.max(.65,glow)})}
function box(p:Vec,s:Vec,c:Color4) {const e=engine.addEntity();Transform.create(e,{position:p,scale:s});MeshRenderer.setBox(e);material(e,c);return e}
function sound(name:Cue) {playCue(name)}
/** A plasma orb: a bright core inside a soft halo that always faces the camera. */
function orb() {
  const core=engine.addEntity();Transform.create(core,{position:origin});MeshRenderer.setSphere(core)
  const halo=engine.addEntity();Transform.create(halo,{parent:core,scale:Vector3.create(2.7,2.7,2.7)});MeshRenderer.setPlane(halo)
  Billboard.create(halo,{billboardMode:BillboardMode.BM_ALL});drawnWith.set(core,[halo])
  return {entity:core,halo,active:false,hp:-1}
}
/** A soft glow that faces the camera: the look of every orb's halo and of an open armor plate. */
function sprite(e:Entity,c:Color4,bright:boolean) {
  Material.setPbrMaterial(e,{texture:glowTexture,emissiveTexture:glowTexture,albedoColor:c,emissiveColor:Color3.create(c.r,c.g,c.b),emissiveIntensity:bright?2.6:1.8,directIntensity:0,metallic:0,roughness:1,castShadows:false,transparencyMode:MaterialTransparencyMode.MTM_ALPHA_BLEND})
}
function tint(piece:{entity:Entity;halo:Entity},c:Color4,bright:boolean) {material(piece.entity,c,bright?3.2:2.2);sprite(piece.halo,c,bright)}
function tintOrb(piece:{entity:Entity;halo:Entity},cracked:boolean) {tint(piece,cracked?molten:plasma,cracked)}
/** `visible`, but only sent when it changes: these props are set every frame. */
function show(entity:Entity,on:boolean) {if(shown.get(entity)!==on){shown.set(entity,on);visible(entity,on)}}
/** Give an entity a look by name, and only touch its material when the name changes. */
function look(entity:Entity,name:string,apply:()=>void) {if(looks.get(entity)!==name){looks.set(entity,name);apply()}}
/** See-through light: a shield, a beam's sheath, a column of light. */
function glass(e:Entity,c:Color4,alpha:number,glow:number) {
  Material.setPbrMaterial(e,{albedoColor:Color4.create(c.r,c.g,c.b,alpha),emissiveColor:Color3.create(c.r,c.g,c.b),emissiveIntensity:glow,directIntensity:0,metallic:0,roughness:1,castShadows:false,transparencyMode:MaterialTransparencyMode.MTM_ALPHA_BLEND})
}
/** Stretch a box from one point to another. */
function span(e:Entity,from:Vec,to:Vec,width:number) {
  const t=Transform.getMutable(e)
  t.position=Vector3.scale(Vector3.add(from,to),.5);t.rotation=Quaternion.fromLookAt(from,to);t.scale=Vector3.create(width,width,Vector3.distance(from,to))
}
const menuOpen=()=>view.selectPlayers||view.coopLobby
const closeOverlays=()=>{view.paused=false;view.help=false;view.board=false;view.settings=false;helpResumes=false;touch.down=false;touch.tap=0}
function resetFeel(){
  shake=0;recoil=0;stumble=0;dolly=0;leanYaw=0;leanPitch=0;whooshIn=0;blastIn=0;traceTime=0
  view.hit=0;view.hurt=0;view.shot=0;view.spread=0;view.calloutTime=0;view.impact=0;view.flash=0;view.perfect=0;view.comboPulse=0
  view.pops.length=0;view.markVisible=false;lastHitSerial=0;lowVitals=false;tauntIn=0
}
export function enter(bossOnly=false) {
  const p=Transform.getOrNull(engine.PlayerEntity)?.position
  if(!p||p.x<0||p.x>16||p.z<0||p.z>16)return
  pendingShot=false;coop.leave();view.selectPlayers=false;view.coopLobby=false;closeOverlays()
  view.awaitingIntro=false
  view.seated=true;view.aimX=.5;view.aimY=.5;view.hoverUi=false
  Transform.getMutable(camera).rotation=rotation
  MainCamera.createOrReplace(engine.CameraEntity,{virtualCameraEntity:camera})
  InputModifier.createOrReplace(engine.PlayerEntity,{mode:InputModifier.Mode.Standard({disableAll:true})})
  playBossClip('Idle');previousState='';bossZ=11.6;bossX=8;facing=0;resetFeel()
  stopIntro();view.intro=!bossOnly
  if(bossOnly)game.start(true);else{game.stop();startIntro(view.muted)}
  lastStage=0;console.log('ABDUCTED: run started')
  updateCamera()
}
export function skipIntro(){if(intro.active)intro.skip()}
function finishIntro(){stopIntro();view.intro=false;showPlayerSelect();sound('intro-alarm-tail')}
export function showPlayerSelect(){
  coop.leave();game.stop();view.selectPlayers=true;view.coopLobby=false;view.hoverUi=false;view.aimX=.5;view.aimY=.5
  closeOverlays()
}
/** Back to the main screen from a run or its results, still in the game's camera. */
export function toMenu(){
  if(!view.seated||intro.active)return
  pendingShot=false;showPlayerSelect();resetFeel();stopFx()
}
export function choosePlayers(count:1|2){
  if(!view.seated||(!view.selectPlayers&&!view.coopLobby)||coop.stage==='countdown')return
  if(count===2&&view.coopLobby)return
  view.selectPlayers=false;view.hoverUi=false;view.settings=false
  if(count===1){
    coop.leave();view.coopLobby=false;game.start()
    // The first run of a visit opens on the briefing, with the game held until it is dismissed.
    if(!briefed){briefed=true;view.help=true;view.paused=true;helpResumes=true}
  }
  else{view.coopLobby=true;game.stop()}
}
export function reloadWeapon(){if(!menuOpen()&&!view.paused&&!view.help)coop.requestReload()}
/**
 * Pause a fight. A solo run stops dead; a co-op run cannot, because the other player is still in
 * it, so there the menu opens over a game that carries on.
 */
export function pause(){if(view.seated&&!view.intro&&!menuOpen()&&game.active){view.paused=true;view.settings=false}}
export function resume(){closeOverlays()}
export function openHelp(){view.help=true;view.board=false;helpResumes=false}
/** The leaderboard opens in the briefing's place, so everything that closes or waits for one does the same for the other. */
export function openBoard(){view.help=true;view.board=true;helpResumes=false}
export function closeHelp(){
  if(!view.help)return
  view.help=false;view.board=false
  if(helpResumes){helpResumes=false;view.paused=false}
}
export function toggleSettings(){view.settings=!view.settings}
/** One step back, wherever the player is: the same thing [F] does. */
export function back(){
  if(!view.seated)return
  if(view.help)closeHelp()
  else if(view.settings)view.settings=false
  else if(intro.active)leave()
  else if(view.paused)toMenu()
  else if(view.coopLobby)showPlayerSelect()
  else if(view.selectPlayers)leave()
  else if(game.active)pause()
  else toMenu()
}
/** The main action, wherever the player is: the same thing [E] does. */
export function confirm(){
  if(intro.active)skipIntro()
  else if(!view.seated)enter()
  else if(view.help)closeHelp()
  else if(view.settings)view.settings=false
  else if(view.paused)resume()
  else if(game.state==='won'||game.state==='lost')toMenu()
  else if(view.coopLobby){if(coop.role==='off')coop.host()}
  else if(view.selectPlayers)choosePlayers(1)
  else reloadWeapon()
}
/** A finger went down on the aim pad, in the cell centred on (`x`,`y`). */
export function touchAim(x:number,y:number,hx:number,hy:number){
  touch.down=true;touch.live=false;touch.x=x;touch.y=y;touch.hx=hx;touch.hy=hy;touch.tap=TAP_FIRE
  view.aimX=x;view.aimY=y
}
export function touchEnd(){touch.down=false}
/** Stop or restart everything that plays on its own clock, so a paused fight holds its pose. */
function setFrozen(on:boolean){
  if(frozen===on)return
  frozen=on
  const state=Animator.getClip(model,clip);if(state)state.speed=on?0:clipSpeed
  for(const m of minions){if(m.clip==='')continue;const s=Animator.getClip(m.root,m.clip);if(s)s.speed=on?0:m.speed}
}
export function leave() {
  coop.leave();view.selectPlayers=false;view.coopLobby=false;closeOverlays()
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
export function uiClick() {fireBlock=true;sound('click')}
export function uiHover() {sound('hover')}
function impactKind(target:Target):ImpactKind {
  if(typeof target==='number')return 'armor'
  if(target===null||target==='body')return 'boss'
  if(target==='left'||target==='right')return 'weak'
  if(target==='head')return game.state==='beam'?'weak':game.vulnerable?'crit':'boss'
  if(target==='core')return 'crit'
  if(target.startsWith('plate')||target.startsWith('pylon'))return 'weak'
  if(target.startsWith('saucer'))return 'armor'
  if(target.startsWith('skull'))return 'crit'
  if(target.startsWith('generator'))return game.state==='shield'?'weak':'armor'
  return 'flesh'
}
/** True for the spots that pay extra, so the reticle can say so before the shot. */
function isCritical(target:Target) {
  if(typeof target!=='string')return false
  if(target==='core'||target.startsWith('plate')||target.startsWith('pylon')||target.startsWith('saucer'))return true
  return target.startsWith('skull')||target==='left'||target==='right'||(target==='head'&&(game.vulnerable||game.state==='beam'))||(target.startsWith('generator')&&game.state==='shield')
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
  boss=named('Bellkeeper');model=named('Bellkeeper model');leftWeak=named('Weak left');rightWeak=named('Weak right');drawnWith.set(boss,[model])
  // The composite names the same model and clips; setting them here keeps the runtime and BOSS_CLIPS in step.
  GltfContainer.createOrReplace(model,{src:'models/boss-overseer.glb',visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
  Animator.createOrReplace(model,{states:BOSS_CLIPS.map(clip=>({clip,playing:clip==='Idle',loop:clip==='Idle'||clip==='Run',speed:1}))})
  // Fetch every character, image and sound up front, so nothing pops in or lands late mid-fight.
  AssetLoad.create(engine.addEntity(),{assets:[
    'models/boss-overseer.glb',...GUARDS.slice(0,3).map(c=>`models/guard-${c}.glb`),'models/weapon-pistol.glb',
    'images/fx-explosion.png','images/fx-glow.png','images/fx-star.png','images/fx-smoke.png','images/muzzle-burst.png',
    'images/abducted-metal.png','images/ship-panels-neutral.jpg','images/lab-equipment-ivory.jpg','images/observation-stars.jpg','images/observation-earth.png','images/sky-deep-space.jpg',
    ...UI_IMAGES,
    ...CUE_FILES,...Object.keys(VOICE_LINES).map(line=>`sounds/${line}.ogg`),
    'sounds/music-menu.ogg','sounds/music-ship.ogg','sounds/music-boss.ogg'
  ]})
  // Nobody's avatar belongs in the shot: the game is played through its own camera, and visitors arrive
  // standing in front of it. The box covers all four parcels and stays inside the scene's 46 m height limit,
  // which an avatar area has to.
  const curtain=engine.addEntity();Transform.create(curtain,{position:Vector3.create(16,20,16)})
  AvatarModifierArea.create(curtain,{area:Vector3.create(32,40,32),modifiers:[AvatarModifierType.AMT_HIDE_AVATARS],excludeIds:[]})
  createObservation()
  createCaptureBay()
  createControlRoom()
  createIntro()
  createAtmosphere()
  createFx()
  createAudio()
  for(const name of ['Approach entrance','Approach chapel']){const e=engine.getEntityOrNullByName(name);if(e!==null)engine.removeEntity(e)}
  for(let i=0;i<6;i++){const piece=orb();tintOrb(piece,false);visible(piece.entity,false);debris.push(piece)}
  createFightProps()
  createWeapon()
  flash=engine.addEntity();Transform.create(flash,{position:origin});MeshRenderer.setPlane(flash)
    const burstTexture=Material.Texture.Common({src:'images/muzzle-burst.png'})
    Material.setPbrMaterial(flash,{texture:burstTexture,emissiveTexture:burstTexture,emissiveColor:Color3.create(1,1,1),emissiveIntensity:1.5,directIntensity:0,metallic:0,roughness:1,castShadows:false,transparencyMode:MaterialTransparencyMode.MTM_ALPHA_BLEND})
    visible(flash,false)
  trace=box(origin,Vector3.create(.025,.025,1),cyan);material(trace,cyan,1.2);visible(trace,false)
  for(let i=0;i<4;i++) {
    const root=engine.addEntity();Transform.create(root,{position:Vector3.create(8,0,7)})
    GltfContainer.create(root,{src:`models/guard-${GUARDS[i]}.glb`,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
    Animator.create(root,{states:['Idle','Walk','Run','Heavy','Hit','Death'].map(clip=>({clip,playing:false,loop:clip==='Idle'||clip==='Walk'||clip==='Run',speed:1}))})
    minions.push({root,active:false,hp:0,clip:'',speed:1,reaction:0,death:0});visible(root,false)
  }
  game.onEvent=(event)=>{
    sound(event)
    if(event==='hurt'){
      view.hurt=.65;shake=Math.max(shake,.65)
      // The Overseer gloats now and then when a blow lands.
      if(game.room===3&&game.active&&tauntIn<=0){say('vo-boss-taunt',.5);tauntIn=25}
    }
    if(event==='hit'&&game.room===3)recoil=.13
    if(event==='crit'&&game.room===3)recoil=.2
    if(event==='kill')shake=Math.max(shake,.1)
    if(event==='combo'){view.comboPulse=.6;callout(`COMBO x${game.multiplier}`,.9);if(game.multiplier>=4)sound('combo-max')}
    if(event==='perfect')view.perfect=.7
    if(event==='shot'){view.shot=.09;view.spread=1;pendingShot=true}
    if(event==='armor'){callout(game.shielded?'SHIELDED':'ARMORED',.35)}
    if(event==='impact'){
      shake=.55;view.impact=.16
      if(game.state==='sweep'){view.flash=.25;callout('BEAM IMPACT',.7)}
      else{fxShock(Vector3.create(bossX,.7,bossZ-1));callout(game.attackClip==='Leap'?'LEAP IMPACT':'HEAVY IMPACT',.7)}
    }
    if(event==='plate'){
      const i=game.plates.findIndex((h,n)=>h===0&&seenPlates[n]>0),left=game.plates.filter(h=>h>0).length
      if(i>=0){fxShatter(plateSpots[i]);fxBlast(plateSpots[i],true)}
      shake=Math.max(shake,.22);if(left>0)callout('ARMOR PLATE DOWN',1.1)
    }
    if(event==='shield'){shake=Math.max(shake,.25);view.flash=.2;callout('SHIELD UP',1.6)}
    if(event==='pylon'){
      const i=game.pylons.findIndex((h,n)=>h===0&&seenPylons[n]>0)
      if(i>=0){fxShatter(PYLONS[i]);fxBlast(PYLONS[i],true)}
      shake=Math.max(shake,.2);if(game.shielded)callout('PYLON DESTROYED',1)
    }
    if(event==='breach'){playBossClip('Hit');stumble=1.2;shake=.35;view.flash=.25;fxShatter(sockets[3],true);sound('explosion');callout('SHIELD DOWN',1.3)}
    if(event==='saucer')callout('SAUCER INBOUND',1.2)
    if(event==='drop'){
      const i=game.saucers.findIndex(s=>s.active&&s.acted);if(i>=0)dropTime[i]=DROP_SECONDS
      callout(game.phase===3?'INCOMING FIRE':'SECURITY BEAMED IN',.9)
    }
    if(event==='downed'){
      const i=game.saucers.findIndex((s,n)=>!s.active&&seenSaucers[n])
      if(i>=0){fxShatter(SAUCER_HOVER[i],true);fxBlast(SAUCER_HOVER[i],true)}
      shake=Math.max(shake,.3);callout('SAUCER DOWN',1.2)
    }
    if(event==='beam'){shake=Math.max(shake,.3)}
    if(event==='interrupt'&&game.room===3){playBossClip('Hit');stumble=1;shake=.18;fxShatter(sockets[3]);callout('ATTACK BROKEN',1.1)}
    if(event==='phase'&&game.room===3){playBossClip('Hit');stumble=1.3;shake=.35;view.flash=.35;fxShatter(sockets[3],true);fxBlast(sockets[3],true);sound('explosion');callout(game.phase===2?'ARMOR SHATTERED':'OVERDRIVE',1.6)
      say(game.phase===2?'vo-boss-phase2':'vo-boss-phase3',.5,true);if(game.phase===2)say('vo-armor',.4);console.log(`BELLKEEPER: phase ${game.phase}`)}
    if(event==='interrupt'&&game.room===2){
      shake=.2
      const down=game.generators.findIndex((h,i)=>h===0&&seenGenerators[i]>0)
      if(down<0){callout('SHIELD CORES EXPOSED',1);say('vo-cores')}
      else{fxShatter(generatorPositions[down]);fxBlast(generatorPositions[down],true);sound('explosion');sound('generator-down');callout('GENERATOR DISABLED',1);say('vo-generator',.3)}
    }
    if(event==='phase'&&game.room===2){shake=.3;callout('LOCKDOWN LIFTED',1.5);say('vo-lifted',.3,true)}
    if(event==='lose')say('vo-lose',.8,true)
    if(event==='win'){fxShatter(sockets[3],true);shake=.2;callout('CONTAINMENT BROKEN',2);say('vo-win',1,true);console.log(`BELLKEEPER: victory score=${game.score}`)}
  }
  coop.install()
  setupBossUi();engine.addSystem(update)
  console.log('BELLKEEPER: scene ready; 3-phase boss, direct gunfire, 12-round magazine')
}
/** Runs once per logical state change, for cues that belong to the moment rather than to a shot. */
function onState(state:string) {
  if(state==='travel'){sound('door');whooshIn=1.4;if(game.room===1)say('vo-bay-clear',.4,true)}
  if(state==='dying'){sound('explosion');sound('boss-death');view.flash=.4;shake=.4;blastIn=.55;fxShatter(sockets[3],true);fxBlast(sockets[3],true)}
  if(state==='intro'){
    if(game.room===1){say('vo-breach',.5,true);say('vo-security',.3)}
    else if(game.room===2)say('vo-lockdown',.4,true)
    // The Overseer roars first and speaks once the roar has died away.
    else{sound('roar');shake=Math.max(shake,.5);say('vo-boss-intro',2.2,true)}
  }
  if(state==='barrage')sound('barrage')
  if(state==='slam')sound('whoosh')
  if(state==='final')say('vo-boss-final',0,true)
}
function update(raw:number) {
  const dt=Math.min(raw,.05);time+=dt;view.clock=time
  trackRun(game.room,game.elapsed,game.state,coop.role==='off'?1:2)
  view.hit=Math.max(0,view.hit-dt);view.hurt=Math.max(0,view.hurt-dt);view.shot=Math.max(0,view.shot-dt);traceTime=Math.max(0,traceTime-dt)
  view.spread=approach(view.spread,0,9,dt);view.flash=Math.max(0,view.flash-dt);view.perfect=Math.max(0,view.perfect-dt);view.comboPulse=Math.max(0,view.comboPulse-dt)
  shake=Math.max(0,shake-dt);recoil=Math.max(0,recoil-dt);stumble=Math.max(0,stumble-dt);view.impact=Math.max(0,view.impact-dt)
  if(view.calloutTime>0){view.calloutTime=Math.max(0,view.calloutTime-dt);view.calloutAge+=dt}
  for(let i=view.pops.length-1;i>=0;i--){view.pops[i].age+=dt;if(view.pops[i].age>=POP_SECONDS)view.pops.splice(i,1)}
  if(whooshIn>0){whooshIn-=dt;if(whooshIn<=0&&game.state==='travel')sound('whoosh')}
  if(blastIn>0&&game.state==='dying'){blastIn-=dt;if(blastIn<=0){blastIn=.6;shake=Math.max(shake,.22);sound('explosion');const at=sockets[Math.floor(time*7)%4];fxShatter(at);fxBlast(at,true)}}
  // [F] steps back one screen: a fight pauses, a paused fight or its results go to the main screen, the
  // main screen lets go of the player. [E] is the main action on whatever is showing. Every one of these
  // also has a button on screen, because a phone has neither key.
  if(inputSystem.isTriggered(InputAction.IA_SECONDARY,PointerEventType.PET_DOWN))back()
  else if(inputSystem.isTriggered(InputAction.IA_PRIMARY,PointerEventType.PET_DOWN))confirm()
  if(menuOpen()&&!view.help&&!view.settings){
    if(inputSystem.isTriggered(InputAction.IA_ACTION_3,PointerEventType.PET_DOWN))choosePlayers(1)
    else if(inputSystem.isTriggered(InputAction.IA_ACTION_4,PointerEventType.PET_DOWN))choosePlayers(2)
  }
  if(view.seated&&inputSystem.isTriggered(InputAction.IA_ACTION_5,PointerEventType.PET_DOWN))toggleMute()
  const player=Transform.getOrNull(engine.PlayerEntity)?.position
  if(view.awaitingIntro)enter()
  if(view.seated&&player&&(player.x<0||player.x>16||player.z<0||player.z>16))leave()
  view.mobile=isMobile()
  // While the game has the screen, the phone's own joystick, buttons and crosshair are in the way.
  if(view.seated!==controlsHidden){
    controlsHidden=view.seated
    if(controlsHidden){TouchScreenControls.hideAll();TouchScreenControls.hideJoystick();TouchScreenControls.hideCrosshair()}
    else{TouchScreenControls.showDefault();TouchScreenControls.showJoystick();TouchScreenControls.showCrosshair()}
  }
  // On a phone the aim pad holds the pointer action down for as long as a finger is on it. Should a
  // client not do that, each touch still fires for a moment, so a tap is always a shot.
  const pointer=inputSystem.isPressed(InputAction.IA_POINTER)
  if(!pointer)fireBlock=false
  touch.tap=Math.max(0,touch.tap-dt)
  if(!pointer&&touch.tap<=0)touch.down=false
  const canFire=view.seated&&!menuOpen()&&!view.paused&&!view.help
  const fireHeld=canFire&&(view.mobile?touch.tap>0||(touch.down&&pointer):pointer&&!fireBlock&&!view.hoverUi)
  setFrozen(view.seated&&view.paused&&coop.role==='off')
  // `live` is the game's own clock: it stops while a solo run is paused.
  const live=frozen?0:dt
  if(coop.role!=='guest'&&!frozen){
    if(coop.role==='off'||coop.stage==='playing')game.tick(dt)
  }
  updateCamera(dt)
  updateIntro(raw,origin,rotation,view.width/view.height,view.muted)
  if(view.intro&&intro.mode==='done')finishIntro()
  const canvas=UiCanvasInformation.getOrNull(engine.RootEntity)
  if(canvas&&canvas.width>0&&canvas.height>0){view.width=canvas.width;view.height=canvas.height}
  const ui=uiMetrics(view.width,view.height,view.mobile);view.uiWidth=ui.width;view.uiHeight=ui.height
  // A phone reports the notch and its own left-hand column of controls; a desktop's report is for a
  // layout this HUD does not use, so there the margins stay at zero.
  view.safe=safeInsets(view.mobile?[canvas?.interactableArea,canvas?.screenInsetArea]:[],ui.scale,view.width,view.height)
  // Capture the cursor for combat and hand it back for menus. This is a request made once per
  // change, so Esc or a right-click still frees the cursor mid-fight.
  const wantLock=!view.mobile&&view.seated&&!view.intro&&!menuOpen()&&game.active&&!view.paused
  if(wantLock!==lockWanted){lockWanted=wantLock;lockedFor=0;view.hoverUi=false;PointerLock.getMutable(engine.CameraEntity).isPointerLocked=wantLock}
  const info=PrimaryPointerInfo.getOrNull(engine.RootEntity)
  view.locked=!view.mobile&&(PointerLock.getOrNull(engine.CameraEntity)?.isPointerLocked??false)
  // A cursor that was captured and has come free means the player pressed Esc: that is a pause. One
  // that never stayed captured means the client would not capture it, and the game plays with it free.
  if(wantLock){
    if(view.locked)lockedFor+=dt
    else{if(lockedFor>.5)pause();lockedFor=0}
  }
  // Light-gun aim. A captured cursor reports no position, only movement, so the reticle integrates
  // it; a free cursor reports where it is, so the reticle goes there. A finger aims at the cell it
  // pressed, and at its exact position once the client is seen to be reporting one inside that cell.
  if(view.mobile){
    const at=info?.screenCoordinates
    if(touch.down){
      if(at){
        const px=at.x/view.width,py=at.y/view.height
        if(!touch.live&&Math.abs(px-touch.x)<=touch.hx*1.6&&Math.abs(py-touch.y)<=touch.hy*1.6)touch.live=true
        if(touch.live){view.aimX=saturate(px);view.aimY=saturate(py)}
      }
      if(!touch.live){view.aimX=touch.x;view.aimY=touch.y}
    }
  }else if(view.locked){
    const delta=info?.screenDelta
    if(delta){view.aimX=aimStep(view.aimX,delta.x,view.width);view.aimY=aimStep(view.aimY,delta.y,view.height)}
  }else if(!view.paused&&!view.help){
    const at=info?.screenCoordinates
    if(at){view.aimX=saturate(at.x/view.width);view.aimY=saturate(at.y/view.height)}
  }
  const aspect=view.width/view.height,inverse=Quaternion.create(-rotation.x,-rotation.y,-rotation.z,rotation.w)
  const aimRay=()=>{const local=Vector3.create((view.aimX*2-1)*aspect*HALF_FOV,(1-view.aimY*2)*HALF_FOV,1);return {local,dir:Vector3.normalize(Vector3.rotate(local,rotation))}}
  animateBoss(live)
  // Project the actual animated hit socket through the same camera used for aiming.
  updateFightProps(live)
  // The command deck's floor in front of the platform is higher than the other rooms' floors.
  const lift=game.room===3?.23:0
  const threat=game.enemies.filter(e=>e.active&&!e.attackDone&&(e.mode==='attack'||e.mode==='rush'&&e.progress>.72)).sort((a,b)=>b.progress-a.progress)[0]
  // One box on the HUD names the thing that most needs shooting: a guard about to strike, the attack
  // that can be broken, a saucer about to act, a pylon, and last whatever is open on him.
  let mark:Vec|null=null,markReach=1.3
  const left=`${Math.max(0,game.timer).toFixed(1)} s`,flag=(at:Vec,size:number,text:string,note:string,urgent:boolean)=>{mark=at;markReach=size;view.markText=text;view.markNote=note;view.markUrgent=urgent}
  if(threat)flag({x:threat.x,y:2.5+lift,z:threat.z},1.3,'ATTACKING','SHOOT TO STOP',true)
  else if(game.room===3&&game.active){
    const saucer=game.saucers.findIndex(s=>s.active&&!s.acted&&s.age>=SAUCER_OPEN),pylon=game.pylons.findIndex(h=>h>0)
    if(game.state==='windup')flag(sockets[game.weak==='left'?1:2],.96,`BREAK  ${game.required-game.stagger}`,left,true)
    else if(game.state==='beam')flag(sockets[0],1.15,`BREAK  ${game.required-game.stagger}`,left,true)
    else if(saucer>=0)flag(SAUCER_HOVER[saucer],2.2,'SAUCER',`${Math.max(0,SAUCER_ACT-game.saucers[saucer].age).toFixed(1)} s`,true)
    else if(game.shielded&&pylon>=0)flag(PYLONS[pylon],1.25,'PYLON',`${game.pylons[pylon]} / ${PYLON_HP}`,false)
    else if(game.state==='exposed'||game.state==='final'){
      const plate=game.phase===1?game.plates.findIndex(h=>h>0):-1
      if(plate>=0)flag(plateSpots[plate],1.05,'ARMOR',left,false)
      else if(game.phase===3)flag(coreSpot,1.05,'CORE',left,false)
      else flag(sockets[0],1.3,'SHOOT',left,false)
    }
  }
  const local=Vector3.rotate(Vector3.subtract(mark??origin,origin),inverse)
  const focal=view.uiHeight/(2*HALF_FOV)
  view.markVisible=mark!==null&&local.z>.1
  if(view.markVisible){view.markX=view.uiWidth/2+local.x/local.z*focal;view.markY=view.uiHeight/2-local.y/local.z*focal;view.markSize=clamp(focal*markReach/local.z,56,270)}
  let target:Target=null,distance=14
  const spots:{value:Target;p:Vec;r:number}[]=[]
  const offer=(value:Target,p:Vec,r:number)=>{spots.push({value,p,r})}
  game.debris.forEach((d,i)=>{if(d.active)offer(i,d,.55)})
  game.enemies.forEach((e,i)=>{if(e.active){offer(`enemy:${i}`,{x:e.x,y:1.1+lift,z:e.z},.6);offer(`skull:${i}`,{x:e.x,y:2+lift,z:e.z},.36)}})
  if(game.room===2&&(game.state==='wave'||game.state==='shield'))generatorPositions.forEach((p,i)=>{if(game.generators[i]>0)offer(`generator:${i}`,p,.5)})
  if(game.room===3&&game.active){
    offer('head',sockets[0],.65)
    if(game.shielded)game.pylons.forEach((h,i)=>{if(h>0)offer(`pylon:${i}`,PYLONS[i],.6)})
    if(game.phase===1&&game.vulnerable)game.plates.forEach((h,i)=>{if(h>0)offer(`plate:${i}`,plateSpots[i],PLATE_REACH[i])})
    if(game.phase===3)offer('core',coreSpot,.5)
    game.saucers.forEach((s,i)=>{if(s.active&&s.age>=SAUCER_OPEN)offer(`saucer:${i}`,SAUCER_HOVER[i],i===0?1.05:.8)})
  }
  if(game.state==='windup')offer(game.weak,sockets[game.weak==='left'?1:2],.48)
  let ray=aimRay()
  // A fingertip covers what it points at, so on a touch screen the aim settles on the target nearest
  // to it and the reticle moves there to show what will be hit.
  const cone=view.mobile&&(touch.down||touch.tap>0)?(touch.live?ASSIST_FINE:ASSIST_COARSE):0
  if(cone>0){
    let best=cone,pick:Vec|null=null
    for(const s of spots){const off=1-Vector3.dot(Vector3.normalize(Vector3.subtract(s.p,origin)),ray.dir);if(off<best){best=off;pick=s.p}}
    if(pick){
      const at=Vector3.rotate(Vector3.subtract(pick,origin),inverse)
      if(at.z>.1){view.aimX=saturate((at.x/at.z/(aspect*HALF_FOV)+1)/2);view.aimY=saturate((1-at.y/at.z/HALF_FOV)/2);ray=aimRay()}
    }
  }
  const dir=ray.dir,reach=view.mobile?TOUCH_REACH:1
  gunYaw=Math.atan(ray.local.x)*180/Math.PI*GUN_FOLLOW;gunPitch=-Math.atan(ray.local.y)*180/Math.PI*GUN_FOLLOW
  for(const s of spots){const d=raySphere(origin,dir,s.p,s.r*reach);if(d<distance){target=s.value;distance=d}}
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
    const play=(name:string,speed=1)=>{m.clip=name;m.speed=speed;Animator.playSingleAnimation(m.root,name,true);const state=Animator.getClip(m.root,name);if(state)state.speed=speed}
    m.death=Math.max(0,m.death-live);m.reaction=Math.max(0,m.reaction-live)
    if(!view.seated||game.state==='intro'||game.state==='idle'){m.death=0;m.active=false;m.reaction=0;visible(m.root,false);return}
    if(e.active){
      if(!m.active){m.death=0;m.reaction=0;play(e.fast?'Run':'Walk')}
      else if(e.hp<m.hp){m.reaction=.42;play('Hit',ALIEN_CLIP_SECONDS.Hit/.42)}
      else if(m.reaction===0){
        const desired=e.mode==='attack'?'Heavy':e.mode==='spot'?'Idle':e.mode==='enter'?'Walk':'Run'
        if(m.clip!==desired){play(desired);if(desired==='Heavy'&&view.seated)sound('snarl')}
      }
      const t=Transform.getMutable(m.root)
      t.position=Vector3.create(e.x,.22+lift,e.z)
      t.rotation=Quaternion.fromEulerDegrees(0,e.yaw,0)
    }else if(m.active&&e.hp<=0){m.death=1.6;play('Death');fxKill(Vector3.create(e.x,1.5+lift,e.z))}
    visible(m.root,e.active||m.death>0)
    m.active=e.active;m.hp=e.hp
  })
  const trails:Vec[]=[]
  game.debris.forEach((d,i)=>{
    const piece=debris[i]
    if(piece.active!==d.active){
      visible(piece.entity,d.active)
      if(!d.active&&d.hp<=0&&view.seated){const at=Vector3.create(d.x,d.y,d.z);fxKill(at);fxBlast(at);sound('orb-pop')}
      piece.active=d.active;piece.hp=-1
    }
    if(!d.active)return
    trails.push(d)
    const t=Transform.getMutable(piece.entity),size=.62*(1+.08*Math.sin(time*14+i*2))
    t.position=Vector3.create(d.x,d.y,d.z);t.scale=Vector3.create(size,size,size)
    if(piece.hp!==d.hp){piece.hp=d.hp;tintOrb(piece,d.hp===1)}
  })
  seenGenerators=[...game.generators];seenPylons=[...game.pylons];seenPlates=[...game.plates];seenSaucers=game.saucers.map(s=>s.active)
  updateEffects(dt,trails)
}
function callout(text:string,duration:number){view.callout=text;view.calloutTime=duration;view.calloutAge=0}
/** Particles, sky, music: everything that follows the game state without changing it. */
function updateEffects(dt:number,trails:Vec[]) {
  const playing=view.seated&&!view.intro,mood=moodFor(shownRoom,game.state,game.phase)
  const tense=mood==='danger'||mood==='overdrive'||(game.room===2&&game.state==='shield')
  fxAmbient(playing?shownRoom:0,tense)
  fxWisps(!playing?null:game.state==='windup'?sockets[game.weak==='left'?1:2]:game.state==='beam'?sockets[0]:null,playing?trails:[])
  const hurtGenerator=game.room===2&&shownRoom===2&&game.state==='shield'?generatorPositions[game.generators.findIndex(h=>h>0&&h<4)]:undefined
  const failing=game.room===3&&shownRoom===3&&game.active&&game.phase>=2&&game.state!=='intro'
  fxEmbers(!playing?null:hurtGenerator?{x:hurtGenerator.x,y:hurtGenerator.y+.4,z:hurtGenerator.z}:failing?sockets[3]:null)
  updateFx(dt)
  updateAtmosphere(dt,mood,shownRoom===3)
  const bossFight=shownRoom===3&&game.state!=='idle',over=game.state==='won'||game.state==='lost',menu=menuOpen()||over
  setMusic(!playing?'none':menu?'menu':bossFight?'boss':'ship',over?.7:menu?.9:view.paused?.45:game.state==='travel'?.75:1)
  setSiren(playing&&game.state==='final')
  setAmbience(playing&&game.active?shownRoom:0)
  // Close to death: a heartbeat under everything, and one warning from the ship.
  const low=playing&&game.active&&game.health<=30
  setHeartbeat(low)
  if(low&&!lowVitals)say('vo-low')
  lowVitals=low;tauntIn=Math.max(0,tauntIn-dt)
  updateAudio(dt)
  const cinematic=playing&&((game.room===3&&game.state==='intro')||game.state==='travel'||game.state==='dying')
  view.cine=approach(view.cine,cinematic?1:0,5,dt);if(view.cine<.002)view.cine=0
}
function createFightProps() {
  for(let i=0;i<3;i++){
    const glow=engine.addEntity();Transform.create(glow,{parent:boss});MeshRenderer.setPlane(glow);Billboard.create(glow,{billboardMode:BillboardMode.BM_ALL});plateGlow.push(glow);show(glow,false)
  }
  for(let i=0;i<2;i++){
    const pylon=orb();Transform.getMutable(pylon.entity).position=PYLONS[i];pylons.push(pylon);show(pylon.entity,false)
    const tether=engine.addEntity();Transform.create(tether,{position:PYLONS[i]});MeshRenderer.setBox(tether);glass(tether,cyan,.75,3);tethers.push(tether);show(tether,false)
    const charge=orb();Transform.getMutable(charge.entity).position=Vector3.create(SAUCER_HOVER[i].x,SAUCER_HOVER[i].y-.7,SAUCER_HOVER[i].z-.25);saucerGlow.push(charge);show(charge.entity,false)
    const column=engine.addEntity();Transform.create(column,{position:Vector3.create(DROP_AT[i].x,DROP_AT[i].y+1.8,DROP_AT[i].z)});MeshRenderer.setCylinder(column);glass(column,cyan,.3,2.4);columns.push(column);show(column,false)
  }
  bubble=engine.addEntity();Transform.create(bubble,{position:origin});MeshRenderer.setSphere(bubble);glass(bubble,cyan,.18,1.4);show(bubble,false)
  beamGlow=orb();tint(beamGlow,danger,true);show(beamGlow.entity,false)
  beamRay=engine.addEntity();Transform.create(beamRay,{position:origin});MeshRenderer.setBox(beamRay);material(beamRay,danger,4);show(beamRay,false)
  core=orb();tint(core,molten,true);show(core.entity,false)
}
/** Place and light the fight's props from the rules' state. Runs after the boss has been posed. */
function updateFightProps(dt:number) {
  const here=view.seated&&shownRoom===3&&game.room===3&&game.active&&game.state!=='intro'
  const root=Transform.getMutable(boss),chest=localSockets[3],size=(e:Entity,s:number)=>{Transform.getMutable(e).scale=Vector3.create(s,s,s)}
  // Armour plates: dull while he is on his feet, lit and shootable while he is staggered.
  const open=game.phase===1&&game.vulnerable
  plateGlow.forEach((glow,i)=>{
    const local=Vector3.add(chest,PLATE_AT[i]),standing=here&&game.phase===1&&game.plates[i]>0
    plateSpots[i]=Vector3.add(root.position,Vector3.rotate(local,root.rotation))
    // Nothing is drawn for a plate while he is on his feet. Once he is staggered a glow pulses on
    // each one still standing to mark it as a target, and turns from amber to orange as it cracks.
    show(glow,standing&&open);if(!standing||!open)return
    const cracked=game.plates[i]<=PLATE_HP/2
    const t=Transform.getMutable(glow),s=PLATE_WIDTH[i]*2.1*(1+.1*Math.sin(time*14+i))
    t.position=Vector3.add(local,Vector3.create(0,0,-.14));t.scale=Vector3.create(s,s,s)
    look(glow,cracked?'cracked':'whole',()=>sprite(glow,cracked?molten:amber,true))
  })
  // The shield: a bubble around him, fed by a line of light from each pylon still standing.
  const shielded=here&&game.shielded
  show(bubble,shielded)
  if(shielded){const t=Transform.getMutable(bubble),s=5.8*(1+.015*Math.sin(time*6));t.position=Vector3.create(bossX,bossY+2.5,bossZ);t.scale=Vector3.create(s,s,s)}
  pylons.forEach((p,i)=>{
    const up=shielded&&game.pylons[i]>0
    show(p.entity,up);show(tethers[i],up);if(!up)return
    size(p.entity,.75*(1+.1*Math.sin(time*9+i*2)))
    if(p.hp!==game.pylons[i]){p.hp=game.pylons[i];tint(p,p.hp<=2?molten:cyan,p.hp<=2)}
    span(tethers[i],PYLONS[i],sockets[3],.06+.02*Math.sin(time*20+i))
  })
  // The beam: a light that grows at his eyes while it charges, then a ray that sweeps across the player.
  const charging=here&&game.state==='beam',firing=here&&game.state==='sweep'
  show(beamGlow.entity,charging||firing);show(beamRay,firing)
  if(charging||firing){
    const k=charging?clamp(1-game.timer/game.stateDuration,0,1):1,eyes=Vector3.add(sockets[0],Vector3.create(0,0,-.45))
    Transform.getMutable(beamGlow.entity).position=eyes;size(beamGlow.entity,(.2+.4*k)*(1+.1*Math.sin(time*30)))
    if(firing){
      const t=game.stateDuration-game.timer
      span(beamRay,eyes,Vector3.create(clamp(8+(t-BEAM_CONTACT)/BEAM_SECONDS*15,.6,15.4),1.9,3.2),.26+.05*Math.sin(time*40))
    }
  }
  // The open core, in the last act.
  coreSpot=Vector3.add(sockets[3],Vector3.create(0,0,-.55))
  const bared=here&&game.phase===3&&game.state!=='transition'
  show(core.entity,bared)
  if(bared){Transform.getMutable(core.entity).position=coreSpot;size(core.entity,.42*(1+(game.vulnerable?.18:.08)*Math.sin(time*(game.vulnerable?18:7))))}
  // Saucers: a charge that swells under the hull until it acts, then a column of light where the guard lands.
  game.saucers.forEach((s,i)=>{
    const glow=saucerGlow[i],charge=here&&s.active&&!s.acted&&s.age>=SAUCER_OPEN
    show(glow.entity,charge)
    if(charge){
      size(glow.entity,(.3+.8*clamp((s.age-SAUCER_OPEN)/(SAUCER_ACT-SAUCER_OPEN),0,1))*(1+.08*Math.sin(time*16)))
      if(glow.hp!==s.hp){glow.hp=s.hp;tint(glow,s.hp<=2?molten:cyan,s.hp<=2)}
    }
    dropTime[i]=here?Math.max(0,dropTime[i]-dt):0
    const warning=here&&s.active&&!s.acted&&s.age>=SAUCER_ACT-1.2,landing=dropTime[i]>0
    show(columns[i],warning||landing)
    if(warning||landing){const w=landing?.7*dropTime[i]/DROP_SECONDS+.1:.16+.04*Math.sin(time*24);Transform.getMutable(columns[i]).scale=Vector3.create(w,3.6,w)}
  })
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
    // The beam borrows two clips until it has its own: the menace pose held while it charges, the roar while it fires.
    else if(game.state==='beam'){playBossClip('Menace',ALIEN_CLIP_SECONDS.Menace/game.stateDuration);callout('BREAK THE BEAM',.9)}
    else if(game.state==='sweep')playBossClip('Roar',(bossSockets.Roar.length-1)/30/BEAM_SECONDS)
    else if(game.state==='barrage')playBossClip('Nova')
    else if(game.state==='transition')playBossClip('Nova',ALIEN_CLIP_SECONDS.Nova/game.stateDuration)
    else if(game.state==='final'){playBossClip('Run');callout('FINISH IT',1.2);shake=.25}
    else if(game.state==='intro')playBossClip(game.room===3?'Roar':'Idle')
    else if(game.state==='idle')playBossClip('Idle')
    if(view.seated)onState(game.state)
    previousState=game.state
  }
  if(game.state==='final'&&game.timer<=ATTACK_CONTACT.Leap&&clip!=='Leap')playBossClip('Leap')
  clipTime+=dt*clipSpeed
  const duration=(bossSockets[clip].length-1)/30
  if(clip==='Idle'||clip==='Run')clipTime%=duration
  else if(clipTime>=duration&&clip!=='Death'&&game.state!=='windup'&&game.state!=='beam')playBossClip('Idle')
  const windup=game.state==='windup'?clamp(1-game.timer/game.stateDuration,0,1):0
  const desiredZ=defeated?bossZ:game.state==='final'?11.6-3.4*clamp(1-game.timer/game.stateDuration,0,1):game.state==='slam'?8.8:game.state==='windup'?11.6-windup*.9:stumble>0?12.3:11.6
  bossZ+=(desiredZ-bossZ)*Math.min(1,dt*(game.state==='slam'?15:stumble>0?8:3))
  // He runs to whichever of his three spots the rules have him on, then turns back to face the player.
  const gap=defeated||game.room!==3?0:8+game.lane*LANE_WIDTH-bossX,moving=Math.abs(gap)>.04
  bossX+=Math.sign(gap)*Math.min(Math.abs(gap),6.5*dt);bossY=.6
  if(moving&&clip==='Idle')playBossClip('Run',1.5)
  else if(!moving&&clip==='Run'&&game.state!=='final')playBossClip('Idle')
  // His model faces -z, so a negative yaw turns him toward +x.
  facing=approach(facing,moving?-Math.sign(gap)*55:Math.atan2(bossX-8,bossZ-2)*180/Math.PI,moving?14:8,dt)
  const root=Transform.getMutable(boss);root.position=Vector3.create(bossX,bossY,bossZ);root.rotation=Quaternion.fromEulerDegrees(0,facing,recoil>0?Math.sin(recoil*60)*1.4:0)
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
  updateObservation(dt,room,game.state,game.phase,view.reduced?0:musicEnergy(),game.saucers)
  updateCaptureBay(dt,room,view.seated&&!view.intro&&!view.muted)
  updateControlRoom(dt,room,game,view.seated&&!view.muted)
  const kick=view.seated?shake*(view.reduced?.3:1):0,aiming=view.seated&&game.combat
  // Push in on an opening, pull back from a hit: the lens cannot zoom, so the camera travels.
  const windup=game.state==='windup'||game.state==='beam'?clamp(1-game.timer/game.stateDuration,0,1):0
  dolly=approach(dolly,view.seated&&room===3&&game.room===3?dollyFor(game.state,windup):0,game.state==='slam'||game.state==='sweep'?9:4,dt)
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
