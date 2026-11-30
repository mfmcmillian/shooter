const assert=require('node:assert/strict'),{load}=require('./helpers.cjs')
const no=()=>{},vec=(x=0,y=0,z=0)=>({x,y,z})
let next=10,system,playback='playing',pressed=false,track='',ambientRoom=-1,mobile=false
const touchCalls=[]
const calls=[],cues=[],moods=[],lines=[],preloaded=[]
let deck=-1,heartbeat=false
const component=()=>{const values=new Map();return {create:(e,v={})=>values.set(e,v),createOrReplace:(e,v={})=>values.set(e,v),getMutable:e=>{if(!values.has(e))values.set(e,{position:vec(),rotation:{x:0,y:0,z:0,w:1},scale:vec(1,1,1)});return values.get(e)},getOrNull:e=>values.get(e),getMutableOrNull:e=>values.get(e),deleteFrom:e=>values.delete(e)}}
const hidden=[];const ecs={engine:{PlayerEntity:1,CameraEntity:2,RootEntity:3,addEntity:()=>next++,getEntityOrNullByName:()=>next++,removeEntity:no,addSystem:f=>system=f},Transform:component(),MeshRenderer:{setBox:no,setPlane:no,setSphere:no,setCylinder:no},Billboard:component(),BillboardMode:{BM_ALL:7},AssetLoad:{create:(e,v)=>preloaded.push(...v.assets)},AvatarModifierArea:{create:(e,v)=>hidden.push(v)},AvatarModifierType:{AMT_HIDE_AVATARS:0},Material:{Texture:{Common:x=>x},setPbrMaterial:no},MaterialTransparencyMode:{MTM_ALPHA_BLEND:1},VisibilityComponent:component(),VirtualCamera:component(),MainCamera:component(),InputModifier:{...component(),Mode:{Standard:x=>x}},PrimaryPointerInfo:component(),PointerLock:component(),TouchScreenControls:Object.fromEntries(['hideAll','hideJoystick','hideCrosshair','showDefault','showJoystick','showCrosshair'].map(k=>[k,()=>touchCalls.push(k)])),UiCanvasInformation:component(),inputSystem:{isPressed:()=>pressed,isTriggered:()=>false},InputAction:{},PointerEventType:{},AudioSource:component(),Animator:{create:no,createOrReplace:no,playSingleAnimation:no,getClip:()=>({})},GltfContainer:component(),GltfContainerLoadingState:component(),LoadingState:{FINISHED:1}}
ecs.Transform.create(1,{position:vec(8,.25,1)})
const math={Vector3:{Zero:()=>vec(),create:vec,add:(a,b)=>vec(a.x+b.x,a.y+b.y,a.z+b.z),subtract:(a,b)=>vec(a.x-b.x,a.y-b.y,a.z-b.z),scale:(a,k)=>vec(a.x*k,a.y*k,a.z*k),rotate:v=>v,normalize:v=>{const n=Math.hypot(v.x,v.y,v.z)||1;return vec(v.x/n,v.y/n,v.z/n)},dot:(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,distance:()=>3},Quaternion:{create:(x,y,z,w)=>({x,y,z,w}),fromEulerDegrees:()=>({x:0,y:0,z:0,w:1}),fromLookAt:()=>({}),multiply:()=>({})},Color3:{create:()=>({})},Color4:{create:()=>({})}}
const presentation=load('src/presentation.ts'),animation=load('src/alien-animation.ts')
const boss=load('src/boss-game.ts',{'./alien-animation':animation})
const coop=load('src/coop-session.ts',{'./boss-game':boss})
const atmosphere=load('src/atmosphere.ts',{'@dcl/sdk/ecs':{},'@dcl/sdk/math':{},'./presentation':presentation})
const intro=new presentation.IntroTimeline()
const introApi={intro,createIntro:no,startIntro:()=>intro.start(),stopIntro:()=>intro.stop(),updateIntro:dt=>intro.tick(dt,playback==='done'?29.9:.1,playback!=='error',playback==='error')}
const runtime=load('src/bellkeeper.ts',{
 '@dcl/sdk/ecs':ecs,'@dcl/sdk/math':math,'@dcl/sdk/message-bus':{MessageBus:class {emit(){}on(){}}},'@dcl/sdk/src/players':{getPlayer:()=>({userId:'local',name:'Local'})},
 './coop-session':coop,'./boss-game':boss,'./boss-ui':{setupBossUi:no,UI_IMAGES:[]},'./leaderboard':{trackRun:no},'./boss-sockets':load('src/boss-sockets.ts'),'./alien-animation':animation,'./voice-lines':load('src/voice-lines.ts'),
 './observation':{createObservation:no,updateObservation:no},'./capture-bay':{createCaptureBay:no,updateCaptureBay:no},'./control-room':{createControlRoom:no,updateControlRoom:no,generatorPositions:[]},'./presentation':presentation,'./weapon':{createWeapon:no,updateWeapon:no,muzzleAt:()=>vec()},'./intro':introApi,
 '@dcl/sdk/platform':{isMobile:()=>mobile},
 './fx':{createFx:no,updateFx:no,stopFx:no,setFxEnabled:v=>calls.push('fx:'+v),fxImpact:no,fxKill:no,fxShock:no,fxShatter:no,fxWisps:no,fxEmbers:no,fxBlast:no,fxAmbient:room=>{ambientRoom=room}},
 './atmosphere':{createAtmosphere:no,updateAtmosphere:(dt,mood)=>{moods.push(mood)},setAtmosphereEnabled:v=>calls.push('sky:'+v),moodFor:atmosphere.moodFor},
 './audio':{createAudio:no,updateAudio:no,stopAudio:()=>calls.push('stop'),playCue:c=>cues.push(c),setMuted:v=>calls.push('muted:'+v),setMusicEnabled:v=>calls.push('music:'+v),setMusic:t=>{track=t},setSiren:no,
  say:line=>lines.push(line),setHeartbeat:v=>{heartbeat=v},setAmbience:v=>{deck=v},musicEnergy:()=>0,CUE_FILES:['sounds/shot-1.ogg']}
})
runtime.main();ecs.Transform.deleteFrom(1);system(.02)
assert(runtime.view.awaitingIntro);assert(!runtime.view.intro)
ecs.Transform.create(1,{position:vec(8,.25,1)});system(.02)
assert(!runtime.view.awaitingIntro)
assert.deepEqual(touchCalls,['hideAll','hideJoystick','hideCrosshair'],'While the game has the screen, a phone\'s own joystick, buttons and crosshair are put away')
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
assert.equal(track,'menu','The menu has its own theme')
ecs.PointerLock.createOrReplace(2,{isPointerLocked:false})
runtime.choosePlayers(1);assert.equal(runtime.game.state,'intro');assert(!runtime.view.selectPlayers)
// The first run of a visit opens on the briefing, and the fight waits behind it.
assert(runtime.view.help&&runtime.view.paused,'The first run opens on the briefing')
{const held=runtime.game.timer;for(let i=0;i<30;i++)system(.02);assert.equal(runtime.game.timer,held,'The fight is held while the briefing is up');assert.equal(runtime.game.shots,0)}
assert.equal(ecs.PointerLock.getMutable(2).isPointerLocked,false,'The cursor stays free to press the button')
runtime.confirm();assert(!runtime.view.help&&!runtime.view.paused,'The main action dismisses the briefing and starts the fight')
pressed=false;system(.02)
assert.equal(ecs.PointerLock.getMutable(2).isPointerLocked,true,'Starting a run captures the cursor for aiming')
assert.equal(ambientRoom,1);assert.equal(moods[moods.length-1],'bay')
assert.equal(track,'ship');assert.equal(deck,1,'The capture bay has its own room tone')
assert.deepEqual(lines.slice(-2),['vo-breach','vo-security'],'The ship announces the breakout')
const fs=require('node:fs')
// A file ships only if it exists under exactly this name and .dclignore does not drop it. The ignore
// match is case-blind on purpose: on Windows a new file silently lands on an ignored file whose name
// differs only by case, and then never reaches the Explorer.
const ignored=fs.readFileSync('.dclignore','utf8').split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'))
  .map(l=>new RegExp('^'+l.replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'[^/]*')+'$','i'))
const ships=file=>fs.existsSync(file)&&fs.readdirSync(require('path').dirname(file)).includes(require('path').basename(file))&&!ignored.some(r=>r.test(file))
for(const file of preloaded)assert(ships(file),'Preloading a file that is not shipped: '+file)
const named=new Set()
for(const f of fs.readdirSync('src'))for(const m of fs.readFileSync('src/'+f,'utf8').matchAll(/['"`]((?:models|sounds|images|videos|fonts)\/[\w\-./]+\.\w+)['"`]/g))named.add(m[1])
assert(named.size>40,'Expected to find the asset paths the scene code names')
for(const file of named)assert(ships(file),'Scene code names a file that is not shipped: '+file)
assert(preloaded.includes('models/boss-overseer.glb')&&preloaded.includes('sounds/vo-boss-intro.ogg'))
runtime.game.health=20;system(.02);assert(heartbeat);assert.equal(lines[lines.length-1],'vo-low');system(.02);assert.equal(lines.filter(l=>l==='vo-low').length,1,'The warning is said once')
runtime.game.health=100;system(.02);assert(!heartbeat)
// Esc or a right-click frees the cursor; the scene must not grab it back every frame.
ecs.PointerLock.createOrReplace(2,{isPointerLocked:false});system(.02)
assert.equal(ecs.PointerLock.getMutable(2).isPointerLocked,false)
assert(!runtime.view.locked)
assert(!runtime.view.paused,'A cursor the client never held on to is left free, and the fight goes on')
// Held for a while and then let go is the player pressing Esc: the fight pauses, and resuming asks for the cursor back.
ecs.PointerLock.createOrReplace(2,{isPointerLocked:true});for(let i=0;i<40;i++)system(.02)
ecs.PointerLock.createOrReplace(2,{isPointerLocked:false});system(.02)
assert(runtime.view.paused,'Letting go of a captured cursor pauses the fight')
{const at=runtime.game.elapsed,shots=runtime.game.shots;pressed=true;for(let i=0;i<20;i++)system(.02);pressed=false
 assert.equal(runtime.game.elapsed,at,'A paused solo fight does not advance');assert.equal(runtime.game.shots,shots,'Nothing fires while paused')}
runtime.resume();system(.02)
assert(!runtime.view.paused);assert.equal(ecs.PointerLock.getMutable(2).isPointerLocked,true,'Resuming captures the cursor again')
{const at=runtime.game.elapsed;system(.02);assert(runtime.game.elapsed>at,'A resumed fight runs again')}
// A press on a button must not also pull the trigger: the shot waits until the button is let go.
{const shots=runtime.game.shots;runtime.game.state='wave';runtime.game.cooldown=0;pressed=true;runtime.uiClick();system(.02);assert.equal(runtime.game.shots,shots,'The click that pressed a button fires nothing')
 pressed=false;system(.02);pressed=true;runtime.game.cooldown=0;system(.02);assert.equal(runtime.game.shots,shots+1,'The next press fires');pressed=false}
runtime.game.onEvent('combo');assert(cues.includes('combo'));assert(runtime.view.callout.startsWith('COMBO x'))
runtime.game.land(100,'kill');system(.02)
assert.equal(runtime.view.pops.length,1);assert.equal(runtime.view.pops[0].text,'+100');assert.equal(runtime.view.hitKind,'kill')
for(let i=0;i<60;i++)system(.02)
assert.equal(runtime.view.pops.length,0,'Score numbers expire')
runtime.toggleMute();assert(runtime.view.muted);assert(calls.includes('muted:true'));runtime.toggleMute()
runtime.toggleReduced();assert(calls.includes('fx:false'));runtime.toggleReduced();assert(calls.includes('fx:true'))
runtime.toggleCinematic();assert(calls.includes('sky:false'));runtime.toggleCinematic()
runtime.toggleMusic();assert(calls.includes('music:false'));runtime.toggleMusic()
// [F] steps back one screen at a time, and every step has a button that calls the same thing.
runtime.back();assert(runtime.view.paused,'Back in a fight pauses it')
runtime.openHelp();assert(runtime.view.help);runtime.back();assert(!runtime.view.help&&runtime.view.paused,'Back closes the briefing and returns to the pause menu')
runtime.back();assert(runtime.view.selectPlayers&&!runtime.view.paused&&runtime.game.state==='idle','Back from the pause menu is the main screen')
runtime.toggleSettings();assert(runtime.view.settings);runtime.confirm();assert(!runtime.view.settings&&runtime.game.state==='idle','The main action closes the settings before it starts a run')
runtime.confirm();assert(runtime.game.state!=='idle'&&!runtime.view.help&&!runtime.view.paused,'The main action on the main screen starts a solo run, and the briefing is shown only once')
pressed=true
runtime.leave();system(.02);assert(!runtime.view.seated);assert(!runtime.view.selectPlayers)
assert.deepEqual(touchCalls.slice(-3),['showDefault','showJoystick','showCrosshair'],'Leaving the game gives a phone its own controls back')
assert(calls.includes('stop'));assert.equal(track,'none');assert.equal(ambientRoom,0);assert.equal(deck,0)
assert.equal(ecs.MainCamera.getMutable(2).virtualCameraEntity,undefined)
playback='playing';pressed=false;runtime.enter();runtime.skipIntro();system(.02)
assert(runtime.view.selectPlayers,'Skip routes to selection, not directly to gameplay')
runtime.choosePlayers(2);assert(runtime.view.coopLobby);assert.equal(runtime.game.state,'idle');assert.equal(runtime.coop.role,'off')
runtime.coop.host();assert.equal(runtime.coop.stage,'waiting');runtime.showPlayerSelect();assert.equal(runtime.coop.role,'off');assert(runtime.view.selectPlayers)
assert(hidden.length===1&&hidden[0].modifiers.includes(0)&&hidden[0].excludeIds.length===0,'Every avatar in the scene is hidden')
// A run, and its results, lead back to the main screen with the player still held by the game's camera.
runtime.choosePlayers(1);assert.notEqual(runtime.game.state,'idle');runtime.toMenu()
assert(runtime.view.seated&&runtime.view.selectPlayers&&!runtime.view.intro,'A run returns to the main screen');assert.equal(runtime.game.state,'idle')
assert.notEqual(ecs.MainCamera.getMutable(2).virtualCameraEntity,undefined,'The main screen keeps the game camera')
runtime.leave();runtime.enter();playback='error';system(.02)
assert.equal(intro.mode,'fallback');for(let i=0;i<1510;i++)system(.02)
assert(runtime.view.selectPlayers,'Video failure fallback also reaches selection')
// On a phone: no cursor to capture, the client's margins become the HUD's, and a touch on the aim pad is a shot.
mobile=true;pressed=false
ecs.UiCanvasInformation.createOrReplace(3,{width:3200,height:1440,interactableArea:{top:0,left:600,right:0,bottom:0},screenInsetArea:{top:0,left:120,right:120,bottom:42}})
ecs.PrimaryPointerInfo.createOrReplace(3,{screenCoordinates:{x:0,y:0}})
runtime.choosePlayers(1);system(.02)
assert(runtime.view.mobile&&!runtime.view.locked,'A phone has no cursor to capture')
assert.equal(runtime.view.uiWidth,1600);assert.equal(runtime.view.uiHeight,720)
assert.deepEqual({...runtime.view.safe},{top:0,left:300,right:60,bottom:21},'The HUD keeps clear of the notch and of the phone\'s own column of controls')
// Nothing to shoot yet, so the aim goes exactly where the finger does: the cell, then the finger itself.
runtime.touchAim(.25,.25,.03125,.0625);system(.02)
assert.equal(runtime.view.aimX,.25);assert.equal(runtime.view.aimY,.25,'A touch aims at the cell it lands in when the client reports no position for it')
ecs.PrimaryPointerInfo.createOrReplace(3,{screenCoordinates:{x:832,y:374}})
pressed=true;runtime.touchAim(.25,.25,.03125,.0625);system(.02)
assert.equal(runtime.view.aimX,.26,'Once the client reports the finger inside that cell, the aim follows the finger')
pressed=false;system(.02);ecs.PrimaryPointerInfo.createOrReplace(3,{screenCoordinates:{x:0,y:0}})
for(let i=0;i<400&&runtime.game.state!=='wave';i++)system(.05)
assert.equal(runtime.game.state,'wave')
{
 runtime.game.ammo=12;runtime.game.reloadLeft=0;runtime.game.cooldown=0
 const before=runtime.game.shots
 for(let i=0;i<10;i++)system(.02)
 assert.equal(runtime.game.shots,before,'Nothing fires until the aim pad is touched')
 runtime.touchAim(.75,.75,.03125,.0625);system(.02)
 assert.equal(runtime.game.shots,before+1,'A tap on the aim pad is a shot, even if the client holds nothing down for it')
 for(let i=0;i<30;i++)system(.02)
 assert.equal(runtime.game.shots,before+1,'A tap is one shot')
 pressed=true;runtime.touchAim(.75,.75,.03125,.0625);for(let i=0;i<30;i++)system(.02)
 assert(runtime.game.shots>=before+3,'A finger held on the pad keeps firing')
 pressed=false;system(.02);const after=runtime.game.shots;for(let i=0;i<30;i++)system(.02)
 assert.equal(runtime.game.shots,after,'Lifting the finger stops it')
 // The buttons a phone has instead of keys.
 runtime.game.ammo=3;runtime.reloadWeapon();assert(runtime.game.reloadLeft>0,'The reload button reloads')
 runtime.pause();assert(runtime.view.paused,'The pause button pauses');runtime.touchAim(.5,.5,.03125,.0625);system(.02);assert.equal(runtime.game.shots,after,'A touch does not fire into a paused fight')
 runtime.confirm();assert(!runtime.view.paused)
}
mobile=false;runtime.toMenu();system(.02)
runtime.leave();assert(!runtime.view.intro);assert(!runtime.view.coopLobby)
console.log('PASS: runtime intro completion, skip/failure fallback, frozen player selection, solo start, co-op lobby/back, held-input isolation, camera cleanup, light-gun aim, cursor capture, pause and resume, the briefing, back and confirm, touch aim and fire, phone margins and controls, hit feedback, settings, voice lines, room tone, heartbeat and preloading.')
