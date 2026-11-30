const assert=require('node:assert/strict'),fs=require('node:fs'),{spawnSync}=require('node:child_process'),{load,glb,worldBounds}=require('./helpers.cjs')
const presentation=load('src/presentation.ts'),{IntroTimeline,weaponPose}=presentation
const intro=new IntroTimeline();assert(!intro.active);intro.start();assert(intro.active)
intro.tick(.1,29.99,true);assert.equal(intro.mode,'loading','Ignore stale completion event from a previous viewing')
intro.tick(.1,.1,true);assert.equal(intro.mode,'playing');intro.tick(2,2.1,true);assert.equal(intro.mode,'playing')
intro.tick(28,29.9,true);assert.equal(intro.mode,'done');assert(!intro.active)
intro.start();intro.tick(8);assert.equal(intro.mode,'fallback');intro.tick(6.6);assert.equal(intro.fallbackShot,1);intro.tick(20);assert.equal(intro.fallbackShot,4);intro.tick(3.5);assert.equal(intro.mode,'done')
intro.start();intro.tick(.1,0,false,true);assert.equal(intro.mode,'fallback');intro.skip();assert.equal(intro.mode,'done')
intro.start();intro.tick(.1,.1,true);intro.tick(60,.1,false);assert.equal(intro.mode,'done','Buffering must never trap the player')
intro.start();intro.stop();assert.equal(intro.mode,'idle');assert.equal(intro.elapsed,0)
intro.start();intro.tick(3,3,true);assert.equal(intro.mode,'playing','A delayed first playback event must not trigger a false fallback');intro.stop()
const rest=weaponPose(0,0,1.15),shot=weaponPose(.09,0,1.15),reload=weaponPose(0,.575,1.15)
assert(shot.z<rest.z&&shot.pitch<rest.pitch);assert(reload.y<rest.y&&reload.roll<0)
assert.deepEqual(JSON.parse(JSON.stringify(weaponPose(0,1.15,1.15))),JSON.parse(JSON.stringify(rest)),'Reload begins without a pose discontinuity')
assert.deepEqual(JSON.parse(JSON.stringify(weaponPose(0,0,1.15))),JSON.parse(JSON.stringify(rest)))
for(let i=0;i<=115;i++){const p=weaponPose(.09,i/100,1.15);assert(Object.values(p).every(Number.isFinite));assert(p.z>=.5&&p.y>-.5)}
// Headless runtime integration: playback teardown, fallback, mute, replay, weapon reset.
let id=1,videoState,resetCount=0
const component=()=>{const m=new Map();return {create:(e,v={})=>m.set(e,v),createOrReplace:(e,v)=>m.set(e,v),getMutable:e=>m.get(e),getMutableOrNull:e=>m.get(e)||null,deleteFrom:e=>m.delete(e),values:m}}
const ecs={engine:{addEntity:()=>id++},Transform:component(),VisibilityComponent:component(),GltfContainer:component(),VideoPlayer:component(),MeshRenderer:{setPlane:()=>{}},Material:{Texture:{Video:x=>x,Common:x=>x},setBasicMaterial:()=>{}},VideoState:{VS_PLAYING:4,VS_ERROR:1},videoEventsSystem:{getVideoState:()=>videoState},Animator:component()}
ecs.Animator.getClip=(e,n)=>ecs.Animator.getMutable(e).states.find(s=>s.clip===n)
ecs.Animator.playSingleAnimation=(e,n)=>{ecs.Animator.getClip(e,n).playing=true}
ecs.Animator.stopAllAnimations=e=>{resetCount++;ecs.Animator.getMutable(e).states.forEach(s=>s.playing=false)}
const math={Vector3:{create:(x,y,z)=>({x,y,z}),add:(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),rotate:v=>v},Quaternion:{fromEulerDegrees:(x,y,z)=>({x,y,z}),multiply:(_,q)=>q}}
const runtime=load('src/intro.ts',{'@dcl/sdk/ecs':ecs,'@dcl/sdk/math':math,'./presentation':presentation});runtime.createIntro();runtime.startIntro(false)
const o={x:8,y:2,z:1},q={};runtime.updateIntro(.1,o,q,16/9,true);assert.equal([...ecs.VideoPlayer.values.values()][0].volume,0)
videoState={state:1,currentOffset:0,timestamp:1};runtime.updateIntro(.1,o,q,16/9,false);assert.equal(runtime.intro.mode,'fallback');assert.equal([...ecs.VideoPlayer.values.values()][0].playing,false)
runtime.stopIntro();assert.equal(ecs.VideoPlayer.values.size,0);assert(!runtime.intro.active)
runtime.startIntro(false);runtime.updateIntro(.1,o,q,16/9,false);assert.equal(runtime.intro.mode,'loading','Stale errors from the previous attempt must be ignored');runtime.stopIntro()
const weapon=load('src/weapon.ts',{'@dcl/sdk/ecs':ecs,'@dcl/sdk/math':math,'./presentation':presentation,'./boss-game':{RELOAD_TIME:1.15}});const w=weapon.createWeapon();weapon.updateWeapon(o,q,true,0,1.15);assert(ecs.Animator.getClip(w,'Animation').playing);weapon.updateWeapon(o,q,false,0,.5);assert(!ecs.Animator.getClip(w,'Animation').playing);assert(resetCount>0)
// New content must contain animation, finite geometry, and no accidental unrelated avatars.
for(const file of ['models/weapon-pistol.glb','models/observation/boss-arena.glb']){
 const j=glb(file);assert(j.animations.some(a=>a.name==='Animation'));assert(j.nodes.every(n=>!n.name?.includes('Avatar')))
 for(const a of j.accessors){assert(a.count>0);if(a.min)assert([...a.min,...a.max].every(Number.isFinite))}
 assert(fs.statSync(file).size<2*1024*1024)
}
// The reactor ring stands in the rear window, and its energy line is the node the scene recolours with the fight.
assert(glb('models/observation/boss-arena.glb').nodes.some(n=>n.name==='ArenaEnergy'))
assert(glb('models/observation/boss-arena.glb').nodes.some(n=>n.name==='Reactor armor'),'The reactor ring is part of the command deck')
const arenaBounds=worldBounds(glb('models/observation/boss-arena.glb'))
for(const axis of [0,2])assert(arenaBounds.min[axis]>=0&&arenaBounds.max[axis]<=16,'The arena is built in room coordinates, 0 to 16; tests/runtime.test.cjs checks where the scene puts it')
assert(arenaBounds.min[1]>=0&&arenaBounds.max[1]<9)
const gun=glb('models/weapon-pistol.glb'),muzzle=gun.nodes.find(n=>n.name==='Muzzle emitter')
assert(gun.nodes.some(n=>n.name==='Pilot firing hand'),'First-person hand must be in the shipped model')
assert(muzzle,'Muzzle position is an asset/runtime contract')
assert(Math.abs(weapon.muzzleOffset.z-(rest.z-muzzle.translation[2]))<.001)
assert(Math.abs(weapon.muzzleOffset.y-(rest.y+muzzle.translation[1]))<.001)
const cellIndex=gun.nodes.findIndex(n=>/^Energy cell(?:\.[0-9]+)?$/.test(n.name||''))
assert(gun.animations[0].channels.some(c=>c.target.node===cellIndex&&c.target.path==='translation'),'Reload must animate the exported energy cell')
const triangleCount=j=>j.meshes.reduce((n,m)=>n+m.primitives.reduce((n,p)=>n+j.accessors[p.indices].count/3,0),0)
assert(triangleCount(gun)<8000,'First-person weapon triangle budget')
assert(triangleCount(glb('models/observation/boss-arena.glb'))<15000,'Boss dressing triangle budget')
for(let i=0;i<5;i++)assert(fs.existsSync(`images/intro-breakout-${i}.jpg`),'Playback failure fallback frame must ship')
const sprite=fs.readFileSync('images/muzzle-burst.png');assert.equal(sprite.readUInt32BE(16),256);assert.equal(sprite.readUInt32BE(20),256);assert.equal(sprite[25],6,'Muzzle sprite must retain RGBA transparency')
const probe=spawnSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json','videos/abducted-intro.mp4'],{encoding:'utf8'});assert.equal(probe.status,0,probe.stderr)
const media=JSON.parse(probe.stdout),video=media.streams.find(s=>s.codec_type==='video');assert.equal(video.codec_name,'h264');assert.equal(video.width,1280);assert.equal(video.height,720);assert(media.streams.some(s=>s.codec_type==='audio'));assert(Math.abs(Number(media.format.duration)-30)<.2)
assert.equal(video.r_frame_rate,'24/1');assert.equal(Number(video.nb_frames),720,'The shipped intro must contain all four shots and the title card')
assert.equal(media.streams.find(s=>s.codec_type==='audio').channels,2)
// Full motion and stereo audio have an 8 MB delivery budget for the 30-second intro.
assert(fs.statSync('videos/abducted-intro.mp4').size<8*1024*1024)
console.log('PASS: intro playback, stale replay, skip, failure fallback, buffering watchdog, mute/teardown, recoil/reload/reset, GLB content and encoded video.')








