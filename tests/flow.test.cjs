const assert=require('node:assert/strict'),{load}=require('./helpers.cjs')
const no=()=>{},vec=(x=0,y=0,z=0)=>({x,y,z})
let next=10,system,playback='playing',pressed=false,track='',ambientRoom=-1
const calls=[],cues=[],moods=[]
const component=()=>{const values=new Map();return {create:(e,v={})=>values.set(e,v),createOrReplace:(e,v={})=>values.set(e,v),getMutable:e=>{if(!values.has(e))values.set(e,{position:vec(),rotation:{x:0,y:0,z:0,w:1},scale:vec(1,1,1)});return values.get(e)},getOrNull:e=>values.get(e),getMutableOrNull:e=>values.get(e),deleteFrom:e=>values.delete(e)}}
const ecs={engine:{PlayerEntity:1,CameraEntity:2,RootEntity:3,addEntity:()=>next++,getEntityOrNullByName:()=>next++,removeEntity:no,addSystem:f=>system=f},Transform:component(),MeshRenderer:{setBox:no,setPlane:no},Material:{Texture:{Common:x=>x},setPbrMaterial:no},MaterialTransparencyMode:{MTM_ALPHA_BLEND:1},VisibilityComponent:component(),VirtualCamera:component(),MainCamera:component(),InputModifier:{...component(),Mode:{Standard:x=>x}},PrimaryPointerInfo:component(),PointerLock:component(),UiCanvasInformation:component(),inputSystem:{isPressed:()=>pressed,isTriggered:()=>false},InputAction:{},PointerEventType:{},AudioSource:component(),Animator:{create:no,playSingleAnimation:no,getClip:()=>({})},GltfContainer:component(),GltfContainerLoadingState:component(),LoadingState:{FINISHED:1}}
ecs.Transform.create(1,{position:vec(8,.25,1)})
const math={Vector3:{Zero:()=>vec(),create:vec,add:(a,b)=>vec(a.x+b.x,a.y+b.y,a.z+b.z),subtract:(a,b)=>vec(a.x-b.x,a.y-b.y,a.z-b.z),scale:(a,k)=>vec(a.x*k,a.y*k,a.z*k),rotate:v=>v,normalize:v=>v,distance:()=>3},Quaternion:{create:(x,y,z,w)=>({x,y,z,w}),fromEulerDegrees:()=>({x:0,y:0,z:0,w:1}),fromLookAt:()=>({}),multiply:()=>({})},Color3:{create:()=>({})},Color4:{create:()=>({})}}
const presentation=load('src/presentation.ts'),animation=load('src/alien-animation.ts')
const boss=load('src/boss-game.ts',{'./alien-animation':animation})
const coop=load('src/coop-session.ts',{'./boss-game':boss})
const atmosphere=load('src/atmosphere.ts',{'@dcl/sdk/ecs':{},'@dcl/sdk/math':{},'./presentation':presentation})
const intro=new presentation.IntroTimeline()
const introApi={intro,createIntro:no,startIntro:()=>intro.start(),stopIntro:()=>intro.stop(),updateIntro:dt=>intro.tick(dt,playback==='done'?15.9:.1,playback!=='error',playback==='error')}
const runtime=load('src/bellkeeper.ts',{
 '@dcl/sdk/ecs':ecs,'@dcl/sdk/math':math,'@dcl/sdk/message-bus':{MessageBus:class {emit(){}on(){}}},'@dcl/sdk/src/players':{getPlayer:()=>({userId:'local',name:'Local'})},
 './coop-session':coop,'./boss-game':boss,'./boss-ui':{setupBossUi:no},'./boss-sockets':load('src/boss-sockets.ts'),'./alien-animation':animation,
 './observation':{createObservation:no,updateObservation:no},'./capture-bay':{createCaptureBay:no,updateCaptureBay:no},'./control-room':{createControlRoom:no,updateControlRoom:no,generatorPositions:[]},'./presentation':presentation,'./weapon':{createWeapon:no,updateWeapon:no,muzzleAt:()=>vec()},'./intro':introApi,
 '@dcl/sdk/platform':{isMobile:()=>false},
 './fx':{createFx:no,updateFx:no,stopFx:no,setFxEnabled:v=>calls.push('fx:'+v),fxImpact:no,fxKill:no,fxShock:no,fxShatter:no,fxAura:no,fxTrails:no,fxEmbers:no,fxAmbient:room=>{ambientRoom=room}},
 './atmosphere':{createAtmosphere:no,updateAtmosphere:(dt,mood)=>{moods.push(mood)},setAtmosphereEnabled:v=>calls.push('sky:'+v),moodFor:atmosphere.moodFor},
 './audio':{createAudio:no,updateAudio:no,stopAudio:()=>calls.push('stop'),playCue:c=>cues.push(c),setMuted:v=>calls.push('muted:'+v),setMusicEnabled:v=>calls.push('music:'+v),setMusic:t=>{track=t},setSiren:no}
})
runtime.main();ecs.Transform.deleteFrom(1);system(.02)
assert(runtime.view.awaitingIntro);assert(!runtime.view.intro)
ecs.Transform.create(1,{position:vec(8,.25,1)});system(.02)
assert(!runtime.view.awaitingIntro)
assert(runtime.view.intro);assert.equal(runtime.game.state,'idle')
playback='done';system(.02)
assert(!runtime.view.intro);assert(runtime.view.selectPlayers);assert.equal(runtime.game.state,'idle')
pressed=true;for(let i=0;i<100;i++)system(.02)
assert.equal(runtime.game.state,'idle');assert.equal(runtime.game.shots,0,'Holding fire cannot bypass player selection')
ecs.PointerLock.create(2,{isPointerLocked:false})
ecs.UiCanvasInformation.create(3,{width:1280,height:720})
ecs.PrimaryPointerInfo.create(3,{screenCoordinates:{x:960,y:540}})
system(.02)
assert.equal(runtime.view.aimX,.75)
assert.equal(runtime.view.aimY,.75,'Desktop preview pointer Y maps directly to the HUD')
assert.equal(runtime.view.uiWidth,1920,'HUD positions use the virtual canvas, not canvas pixels');assert.equal(runtime.view.uiHeight,1080)
// A captured cursor reports only movement: the reticle keeps its place and integrates the deltas.
ecs.PointerLock.createOrReplace(2,{isPointerLocked:true})
ecs.PrimaryPointerInfo.createOrReplace(3,{screenCoordinates:{x:640,y:360},screenDelta:{x:128,y:-72}})
system(.02)
assert(runtime.view.locked)
assert(Math.abs(runtime.view.aimX-.85)<1e-9,'Mouse right moves the reticle right')
assert(Math.abs(runtime.view.aimY-.65)<1e-9,'Mouse up moves the reticle up')
ecs.PrimaryPointerInfo.createOrReplace(3,{screenCoordinates:{x:640,y:360},screenDelta:{x:9000,y:9000}})
system(.02)
assert(runtime.view.aimX<1&&runtime.view.aimY<1,'The reticle cannot leave the frame')
ecs.PrimaryPointerInfo.createOrReplace(3,{screenCoordinates:{x:640,y:360},screenDelta:{x:0,y:0}})
assert.equal(track,'ship','The menu plays the ship theme')
ecs.PointerLock.createOrReplace(2,{isPointerLocked:false})
runtime.choosePlayers(1);assert.equal(runtime.game.state,'intro');assert(!runtime.view.selectPlayers)
pressed=false;system(.02)
assert.equal(ecs.PointerLock.getMutable(2).isPointerLocked,true,'Starting a run captures the cursor for aiming')
assert.equal(ambientRoom,1);assert.equal(moods[moods.length-1],'bay')
// Esc or a right-click frees the cursor; the scene must not grab it back every frame.
ecs.PointerLock.createOrReplace(2,{isPointerLocked:false});system(.02)
assert.equal(ecs.PointerLock.getMutable(2).isPointerLocked,false)
assert(!runtime.view.locked)
runtime.game.onEvent('combo');assert(cues.includes('combo'));assert(runtime.view.callout.startsWith('COMBO x'))
runtime.game.land(100,'kill');system(.02)
assert.equal(runtime.view.pops.length,1);assert.equal(runtime.view.pops[0].text,'+100');assert.equal(runtime.view.hitKind,'kill')
for(let i=0;i<60;i++)system(.02)
assert.equal(runtime.view.pops.length,0,'Score numbers expire')
runtime.toggleMute();assert(runtime.view.muted);assert(calls.includes('muted:true'));runtime.toggleMute()
runtime.toggleReduced();assert(calls.includes('fx:false'));runtime.toggleReduced();assert(calls.includes('fx:true'))
runtime.toggleCinematic();assert(calls.includes('sky:false'));runtime.toggleCinematic()
runtime.toggleMusic();assert(calls.includes('music:false'));runtime.toggleMusic()
pressed=true
runtime.leave();system(.02);assert(!runtime.view.seated);assert(!runtime.view.selectPlayers)
assert(calls.includes('stop'));assert.equal(track,'none');assert.equal(ambientRoom,0)
assert.equal(ecs.MainCamera.getMutable(2).virtualCameraEntity,undefined)
playback='playing';pressed=false;runtime.enter();runtime.skipIntro();system(.02)
assert(runtime.view.selectPlayers,'Skip routes to selection, not directly to gameplay')
runtime.choosePlayers(2);assert(runtime.view.coopLobby);assert.equal(runtime.game.state,'idle');assert.equal(runtime.coop.role,'off')
runtime.coop.host();assert.equal(runtime.coop.stage,'waiting');runtime.showPlayerSelect();assert.equal(runtime.coop.role,'off');assert(runtime.view.selectPlayers)
runtime.leave();runtime.enter();playback='error';system(.02)
assert.equal(intro.mode,'fallback');for(let i=0;i<810;i++)system(.02)
assert(runtime.view.selectPlayers,'Video failure fallback also reaches selection')
runtime.leave();assert(!runtime.view.intro);assert(!runtime.view.coopLobby)
console.log('PASS: runtime intro completion, skip/failure fallback, frozen player selection, solo start, co-op lobby/back, held-input isolation, camera cleanup, light-gun aim, cursor capture, hit feedback and settings.')
