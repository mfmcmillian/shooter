const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),ts=require('typescript')
const {rules,animation,best,fight}=require('./boss-bots.cjs')
const {BossGame,raySphere,MAX_HP,MAGAZINE,PLATE_HP,PLATE_BREAK,PYLON_HP,SAUCER_HP,SAUCER_OPEN,SAUCER_ACT,SAUCER_GONE,SAUCER_HOVER,BEAM_HITS,BEAM_SECONDS,BEAM_CONTACT,HURT,LANE_WIDTH}=rules
function step(g,time){for(let i=0;i<Math.ceil(time/.02);i++)g.tick(.02)}
/** A boss fight held in one state, with the saucers kept away, so one rule can be tested on its own. */
function staged(phase,state,seconds=60){const g=new BossGame(),events=[];g.onEvent=event=>events.push(event);g.start(true);g.phase=phase;g.hp=MAX_HP*(4-phase)/3-20;if(phase>1)g.plates=[0,0,0];g.saucerTimer=1e6;g.change(state,seconds);return Object.assign(g,{events})}
/** Fire `count` shots at one target, as fast as the gun allows, without running the magazine dry. */
function fire(g,target,count=1){for(let i=0;i<count;i++){g.ammo=MAGAZINE;g.reloadLeft=0;g.shoot(typeof target==='function'?target():target);step(g,.2)}}

// The opening: the roar, a breath, then his first strike, which four hits on the glowing hand break.
const g=new BossGame();g.start(true);step(g,3.6);assert.equal(g.state,'recover');step(g,.6);assert.equal(g.state,'windup')
const hp=g.hp;g.shoot('body');assert.equal(g.hp,hp-4,'Body fire always damages the boss');assert.equal(g.ammo,11)
step(g,.2);g.shoot(g.weak);assert.equal(g.hp,hp-14);assert.equal(g.stagger,1)
for(let i=0;i<3;i++){step(g,.2);g.shoot(g.weak)}assert.equal(g.state,'exposed');assert.equal(g.interrupts,1)
assert.equal(g.ammo,MAGAZINE,'A successful counter restores a magazine for the damage window');assert.equal(g.reloadLeft,0)
const clutch=new BossGame();clutch.start(true);clutch.change('windup',2);clutch.stagger=clutch.required-1;clutch.ammo=1;clutch.shoot(clutch.weak)
assert.equal(clutch.state,'exposed');assert.equal(clutch.ammo,MAGAZINE);assert.equal(clutch.reloadLeft,0,'Last-bullet counter must not trigger auto reload')
step(g,.2);const before=g.hp;g.shoot('head');assert.equal(g.hp,before-18)
g.reload();const ammo=g.ammo;step(g,.5);assert.equal(g.shoot('head'),false);assert.equal(g.ammo,ammo);step(g,.7);assert.equal(g.ammo,MAGAZINE)
const freeFire=new BossGame();freeFire.start(true);freeFire.change('recover',10)
freeFire.shoot('body');assert.equal(freeFire.hp,MAX_HP-4);step(freeFire,.2);freeFire.shoot('head');assert.equal(freeFire.hp,MAX_HP-13)
freeFire.change('exposed',3);step(freeFire,.2);freeFire.shoot('body');assert.equal(freeFire.hp,MAX_HP-24,'Stagger rewards sustained body fire')

// Act 1, the armour. His health stops at the end of the act while a plate stands; plates crack only
// while he is staggered; the last one to fall takes him into act 2 and gives the player vitals back.
{
  const a=staged(1,'recover'),floor=MAX_HP*2/3+1;a.hp=MAX_HP
  fire(a,'plate:0');assert.equal(a.plates[0],PLATE_HP,'A plate cannot be cracked while he is on his feet');assert.equal(a.hp,MAX_HP-4,'It is a body shot instead')
  a.hp=floor+5;a.change('exposed',60);fire(a,'head');assert.equal(a.hp,floor,'His health stops at the end of the act');assert.equal(a.phase,1)
  a.events.length=0;fire(a,'head');assert.equal(a.hp,floor);assert(a.events.includes('armor'),'Shots on the armour say so');assert.equal(a.feedback.includes('PLATES'),true)
  fire(a,'plate:0',PLATE_HP-1);assert.equal(a.plates[0],1);fire(a,'plate:0');assert.equal(a.plates[0],0)
  fire(a,'plate:1',PLATE_HP);assert.deepEqual(Array.from(a.plates),[0,0,PLATE_HP]);assert.equal(a.phase,1);assert.equal(a.hp,floor,'Two plates down is still act 1')
  a.health=50;fire(a,'plate:2',PLATE_HP)
  assert.equal(a.phase,2);assert.equal(a.state,'transition');assert.equal(a.hp,floor-PLATE_BREAK,'The last plate takes a piece of him with it')
  assert.equal(a.health,80,'A new act gives vitals back');assert.equal(a.events.filter(x=>x==='plate').length,3);assert.equal(a.events.filter(x=>x==='phase').length,1)
  assert.equal(a.shoot('head'),false,'He cannot be shot while he changes');a.health=95;a.phase=1;a.hp=MAX_HP;a.plates=[0,0,0];a.change('exposed',9);a.hp=floor+5;fire(a,'head');assert.equal(a.health,100,'Vitals never pass 100')
  // A plate hit also chips him, so cracking armour is never wasted fire.
  const chip=staged(1,'exposed');chip.hp=MAX_HP;fire(chip,'plate:1');assert.equal(chip.hp,MAX_HP-12);assert.equal(chip.plates[1],PLATE_HP-1)
}

// Act 2 opens behind a shield. Nothing hurts him until both pylons are shot out, and he throws
// plasma the whole time. He raises it once more at half health, and never again.
{
  const s=staged(1,'exposed');s.plates=[0,0,1];s.hp=MAX_HP*2/3+1;fire(s,'plate:2');assert.equal(s.state,'transition')
  step(s,2.5);assert.equal(s.shielded,true);assert.deepEqual(Array.from(s.pylons),[PYLON_HP,PYLON_HP]);assert.equal(s.lane,0);assert(s.events.includes('shield'))
  assert.equal(s.attackKind,'barrage');assert.equal(s.vulnerable,false);assert(s.prompt.includes('PYLONS'))
  const held=s.hp;s.saucerTimer=1e6;fire(s,'head',3);fire(s,'body');assert.equal(s.hp,held,'The shield stops everything')
  step(s,1.5);assert.equal(s.state,'barrage');step(s,animation.NOVA_RELEASE);assert(s.debris.some(d=>d.active))
  fire(s,'pylon:0',PYLON_HP);assert.equal(s.pylons[0],0);assert.equal(s.shielded,true,'One pylon holds the shield');assert.equal(s.events.filter(x=>x==='pylon').length,1)
  s.events.length=0;fire(s,'pylon:0');assert(s.events.includes('armor'),'A dead pylon is scrap')
  s.ammo=3;fire(s,'pylon:1',PYLON_HP-1);s.ammo=1;s.shoot('pylon:1')
  assert.equal(s.shielded,false);assert.equal(s.state,'exposed');assert.equal(s.ammo,MAGAZINE,'Breaking the shield restores the magazine');assert(s.debris.every(d=>!d.active),'and clears his plasma')
  assert(s.events.includes('breach'));step(s,.2);fire(s,'head');assert.equal(s.hp,held-18)
  s.hp=MAX_HP/2+5;s.change('exposed',9);fire(s,'head');assert.equal(s.shielded,true,'He raises the shield again at half health');assert.equal(s.shields,2);assert.equal(s.state,'recover')
  fire(s,'pylon:0',PYLON_HP);fire(s,'pylon:1',PYLON_HP);assert.equal(s.shielded,false);fire(s,'head',4);assert.equal(s.shielded,false,'Twice is all');assert.equal(s.shields,2)
  // Pylons cannot be shot while the shield is down.
  const idle=staged(2,'recover');idle.events.length=0;fire(idle,'pylon:0');assert(idle.events.includes('armor'))
}

// Plasma: it winds up, fans out from where he stands, can be shot down, and hurts if it arrives.
{
  const b=staged(2,'recover');b.lane=1;b.attack=1;b.nextAttack();assert.equal(b.state,'barrage');assert.equal(b.debris.filter(d=>d.active).length,0)
  step(b,animation.NOVA_RELEASE-.04);assert(b.debris.every(d=>!d.active),'Nova must wind up before launching')
  step(b,.06);assert.equal(b.debris.filter(d=>d.active).length,3);assert(b.debris[1].startX>8+LANE_WIDTH-.5,'It leaves from where he is standing')
  step(b,.2);b.shoot(0);step(b,.2);b.shoot(0);assert.equal(b.debris[0].active,false)
  const h=b.health;step(b,4);assert.equal(b.health,h-2*HURT.plasma,'Unshot plasma damages the player')
  const five=staged(3,'recover');five.attack=2;five.nextAttack();assert.equal(five.state,'barrage');step(five,animation.NOVA_RELEASE+.02);assert.equal(five.debris.filter(d=>d.active).length,5,'Overdrive throws five')
}

// The eye beam: five hits on his head while it charges break it; unbroken, it sweeps across the player.
{
  const b=staged(2,'recover');b.attack=2;b.nextAttack();assert.equal(b.state,'beam');assert.equal(b.required,BEAM_HITS);assert(b.prompt.includes('HEAD'))
  const start=b.hp;fire(b,'left',2);assert.equal(b.stagger,0,'Only his head breaks the beam')
  fire(b,'head',BEAM_HITS-1);assert.equal(b.state,'beam');fire(b,'head');assert.equal(b.state,'exposed');assert.equal(b.interrupts,1);assert.equal(b.hp,start-8-BEAM_HITS*10)
  const m=staged(2,'recover');m.attack=2;m.nextAttack();step(m,3.02);assert.equal(m.state,'sweep');assert(m.events.includes('beam'));assert.equal(m.health,100)
  step(m,BEAM_CONTACT-.04);assert.equal(m.health,100,'No damage before the beam crosses');step(m,.06);assert.equal(m.health,100-HURT.beam)
  step(m,BEAM_SECONDS);assert.equal(m.state,'exposed');assert.equal(m.health,100-HURT.beam,'It crosses once');assert.equal(m.events.filter(x=>x==='impact').length,1)
}

// A failed interrupt commits to a visible swing before damage, exactly once.
const slam=new BossGame(),events=[];slam.onEvent=event=>events.push(event);slam.start(true);slam.change('windup',.1)
step(slam,.12);assert.equal(slam.state,'slam');assert.equal(slam.health,100)
step(slam,.64);assert.equal(slam.health,100,'No damage before the heavy strike connects')
step(slam,.1);assert.equal(slam.health,100-HURT.strike[1]);assert.equal(slam.state,'slam')
step(slam,1);assert.equal(slam.state,'exposed');assert.equal(events.filter(x=>x==='impact').length,1)
// Each blow that lands makes the next attack one hit easier to break, down to two; a counter resets it.
step(slam,3.2);assert.equal(slam.state,'windup');assert.equal(slam.required,3);assert.equal(slam.slips,1)
slam.slips=7;slam.nextAttack();assert.equal(slam.required,2);fire(slam,()=>slam.weak,2);assert.equal(slam.state,'exposed');assert.equal(slam.slips,0)
const leap=staged(2,'recover');leap.attack=3;leap.change('windup',.01);step(leap,.02)
assert.equal(leap.attackClip,'Leap');step(leap,.94);assert.equal(leap.health,100);step(leap,.06);assert.equal(leap.health,100-HURT.strike[2])
const counter=new BossGame();counter.start(true);counter.change('windup',3)
for(let i=0;i<4;i++){counter.shoot(counter.weak);step(counter,.2)}
assert.equal(counter.state,'exposed');assert.equal(counter.health,100);assert.equal(counter.interrupts,1)

// He moves to a new spot each time he recovers from being open, and never to the one he is on.
{
  const m=staged(1,'exposed',.1),spots=[m.lane]
  for(let i=0;i<8;i++){m.change('exposed',.02);step(m,.04);assert.equal(m.state,'recover');assert.notEqual(m.lane,spots[spots.length-1]);spots.push(m.lane)}
  assert.deepEqual([...new Set(spots)].sort(),[-1,0,1])
}

// Overdrive: an open core that pays the most, and blows that run straight into the next attack.
{
  const o=staged(3,'recover');const start=o.hp;fire(o,'core');assert.equal(o.hp,start-12);fire(o,'head');assert.equal(o.hp,start-21)
  o.change('exposed',9);fire(o,'core');assert.equal(o.hp,start-45,'The core pays most while he is staggered')
  const early=staged(2,'exposed');const was=early.hp;fire(early,'core');assert.equal(early.hp,was-11,'There is no core to hit before the last act')
  const chain=staged(3,'recover');chain.attack=0;chain.nextAttack();assert.equal(chain.attackKind,'strike');step(chain,2.42);assert.equal(chain.state,'slam')
  step(chain,animation.ALIEN_CLIP_SECONDS[chain.attackClip]+.02);assert.equal(chain.state,'recover','No opening after a blow lands in overdrive');assert.equal(chain.health,100-HURT.strike[3])
  step(chain,.4);assert.equal(chain.state,'windup','He swings again at once');assert.equal(chain.attackClip,'Leap')
  assert.deepEqual([4,5,6,7].map(n=>{chain.attack=n;return chain.attackKind}),['beam','strike','strike','barrage'])
}

// Saucers, from act 2: one comes to the window on its own clock, can be shot down while it hangs
// there, and otherwise beams a guard in. In overdrive it fires on the player as well.
{
  const v=staged(2,'recover');v.saucerTimer=.1;step(v,.2)
  assert.deepEqual(v.saucers.map(s=>s.active),[true,false]);assert.equal(v.saucers[0].hp,SAUCER_HP);assert(v.events.includes('saucer'))
  fire(v,'saucer:0');assert.equal(v.saucers[0].hp,SAUCER_HP,'It cannot be hit until it has arrived')
  step(v,SAUCER_ACT-.4);assert.equal(v.enemies.filter(e=>e.active).length,0);step(v,.3)
  const guard=v.enemies.find(e=>e.active);assert(guard,'A guard is beamed in');assert.equal(guard.mode,'spot');assert(v.events.includes('drop'));assert(v.debris.every(d=>!d.active))
  step(v,SAUCER_GONE-SAUCER_ACT);assert.equal(v.saucers[0].active,false,'Then it leaves')
  v.saucerTimer=1e6;step(v,3.4);assert.equal(guard.mode,'attack');assert.equal(v.health,100);step(v,animation.ATTACK_CONTACT.Heavy+.1);assert.equal(v.health,100-HURT.guard,'The guard it left strikes')
  // Shot down in time, it leaves no guard and gives vitals back.
  v.clearEnemies();step(v,2);v.saucerTimer=.1;step(v,.2+SAUCER_OPEN);assert.deepEqual(v.saucers.map(s=>s.active),[false,true],'They take turns')
  v.health=50;fire(v,'saucer:1',SAUCER_HP-1);assert.equal(v.saucers[1].active,true);fire(v,'saucer:1')
  assert.equal(v.saucers[1].active,false);assert.equal(v.health,60);assert(v.events.includes('downed'));step(v,SAUCER_ACT+1);assert.equal(v.enemies.filter(e=>e.active).length,0)
  // It comes to the side he is not standing on.
  const side=staged(2,'recover');side.lane=-1;side.saucerTimer=.1;step(side,.2);assert.equal(side.saucers[1].active,true)
  const over=staged(3,'recover');over.saucerTimer=.1;step(over,.2+SAUCER_ACT)
  assert.equal(over.debris.filter(d=>d.active).length,2,'In overdrive it fires two bolts');assert.equal(over.debris.find(d=>d.active).startX,SAUCER_HOVER[0].x);assert(over.enemies.find(e=>e.active).fast)
  // None in act 1, and a guard on the deck can be shot whatever he is doing.
  const none=staged(1,'recover');none.saucerTimer=0;step(none,3);assert(none.saucers.every(s=>!s.active))
  const deck=staged(2,'exposed');Object.assign(deck.enemies[0],{active:true,hp:2,age:1,lane:0});fire(deck,'skull:0');assert.equal(deck.enemies[0].active,false);assert.equal(deck.kills,1)
  // A new act clears everything loose in the room.
  const clear=staged(2,'exposed');Object.assign(clear.enemies[0],{active:true,hp:2,age:1});clear.saucers[0].active=true;clear.debris[0].active=true;clear.hp=MAX_HP/3+5;clear.shields=2
  fire(clear,'head');assert.equal(clear.phase,3);assert(clear.enemies.every(e=>!e.active)&&clear.saucers.every(s=>!s.active)&&clear.debris.every(d=>!d.active))
}

const loss=new BossGame();loss.start(true);step(loss,120);assert.equal(loss.state,'lost');assert.equal(loss.health,0)
const final=new BossGame();final.start(true);final.phase=3;final.plates=[0,0,0];final.hp=145;final.change('exposed',5);final.shoot('head');assert.equal(final.state,'final');step(final,7);assert.equal(final.state,'lost')

// Whole fights, played through the rules by stand-in players (tests/boss-bots.cjs).
const win=fight()
assert.equal(win.state,'won');assert.equal(win.hp,0);assert(win.acts.slice(1).every(seconds=>seconds>8),'All three acts are fought');assert.equal(win.health,100,'Perfect play is never hit')
for(const state of ['windup','exposed','barrage','beam','final'])assert(win.seen.has(state),'A perfect fight passes through '+state)
assert.equal(win.shields,2);assert(win.plates.every(h=>h===0));assert(win.interrupts>=6)
const idealSeconds=win.elapsed;assert(idealSeconds>60&&idealSeconds<120,'Perfect play takes '+idealSeconds.toFixed(0)+' s')
// An ordinary player: two shots in three on target, and half a second behind every change.
const ordinary=[7,11,23,31].map(seed=>fight({accuracy:.65,reaction:.45,seed}))
assert(ordinary.every(o=>o.state==='won'),'An ordinary player wins: '+ordinary.map(o=>o.state+' '+o.hp).join(', '))
const ordinarySeconds=ordinary.reduce((sum,o)=>sum+o.elapsed,0)/ordinary.length
assert(ordinarySeconds>140&&ordinarySeconds<220,'An ordinary fight lasts about three minutes: '+ordinarySeconds.toFixed(0)+' s')
assert(ordinary.some(o=>o.seen.has('sweep'))&&ordinary.every(o=>o.seen.has('slam')),'An ordinary player gets hit by the things a perfect one breaks')
assert(ordinary.every(o=>o.health<100),'and pays for it')
// Someone who cannot yet aim loses, but not before the fight has shown them its second act.
const novice=fight({accuracy:.45,reaction:.8});assert.equal(novice.state,'lost');assert(novice.acts[2]>0,'A novice reaches act 2')
const best0=win.best;win.start(true);assert.equal(win.hp,MAX_HP);assert.equal(win.ammo,MAGAZINE);assert.equal(win.best,best0);assert.equal(win.finalUsed,false)
assert.deepEqual(Array.from(win.plates),[PLATE_HP,PLATE_HP,PLATE_HP]);assert.equal(win.shielded,false);assert.equal(win.shields,0);assert.equal(win.lane,0);assert.equal(win.slips,0)
win.stop();assert.equal(win.state,'idle');assert(win.debris.every(d=>!d.active))
assert.equal(raySphere({x:0,y:0,z:0},{x:0,y:0,z:1},{x:0,y:0,z:5},1),4)
assert.equal(raySphere({x:0,y:0,z:0},{x:0,y:0,z:1},{x:0,y:0,z:-5},1),Infinity)
const campaign=new BossGame();campaign.start();const rooms=new Set(),travels=new Set()
for(let i=0;i<20000&&campaign.state!=='won'&&campaign.state!=='lost';i++){
  campaign.tick(.02);rooms.add(campaign.room)
  if(campaign.state==='travel'){travels.add(campaign.room);assert.equal(campaign.shoot('body'),false)}
  const target=best(campaign);if(target!==null)campaign.shoot(target)
}
assert.equal(campaign.state,'won');assert.equal(rooms.size,3);assert.equal(travels.size,2);assert(campaign.health>0)
const firstRoomLoss=new BossGame();firstRoomLoss.start();step(firstRoomLoss,200);assert.equal(firstRoomLoss.state,'lost')
campaign.stop();assert.equal(campaign.room,1);assert(campaign.enemies.every(e=>!e.active))
const c=JSON.parse(fs.readFileSync('assets/scene/main.composite')),tr=c.components.find(x=>x.name==='core::Transform').data,names=c.components.find(x=>x.name==='core-schema::Name').data,nodes=c.components.find(x=>x.name==='inspector::Nodes').data[0].json.value
for(const[id,{json:t}]of Object.entries(tr)){assert(names[id]);assert(nodes.some(n=>n.entity===+id));assert.equal(nodes.filter(n=>n.children.includes(+id)).length,1);if(!t.parent)assert(t.position.x>=0&&t.position.x<=16&&t.position.z>=0&&t.position.z<=16)}
const retired=Object.keys(names).filter(id=>+id>=518&&+id<=580).length
assert(retired>0)
// The world entity budget is measured against the real runtime in effects.test.cjs.
let observationTriangles=0
for(const name of ['ufo','chamber']){
  const bytes=fs.readFileSync('models/observation/'+name+'.glb'),asset=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  const triangles=asset.meshes.reduce((sum,m)=>sum+m.primitives.reduce((n,p)=>n+asset.accessors[p.indices].count/3,0),0)
  observationTriangles+=triangles*(name==='ufo'?2:1)
  assert((asset.images||[]).every(image=>Number.isInteger(image.bufferView)),'Scenery textures must be embedded')
}
assert(observationTriangles<3000,'The two saucers in the window and the chamber stay within their mesh budget')
const labBytes=fs.readFileSync('models/observation/meshy-lab-props.glb')
const labAsset=JSON.parse(labBytes.toString('utf8',20,20+labBytes.readUInt32LE(12)))
assert.equal(labAsset.nodes.filter(n=>n.name?.includes(' installed ')).length,8,'All eight background props are exported')
assert.deepEqual(labAsset.nodes[labAsset.scenes[0].nodes[0]].scale,[1,1,-1],'Scene-space GLB positions must account for Explorer Z conversion')
assert(labAsset.animations.some(a=>a.name==='Animation'&&a.channels.length>=10),'Status lights and rotors retain their animation')
assert(labBytes.length<4*1024*1024,'Background models stay below their download budget')
assert(labAsset.nodes.every(n=>!n.name?.includes('Avatar')),'Export must not accidentally include unrelated Blender scenes')
// Captives must be genuine DCL avatars, remain inside their tubes, and unload between rooms.
const transforms=new Map(),avatars=new Map(),visibility=new Map();let nextNpc=1
const component=map=>({create:(id,v)=>map.set(id,v),createOrReplace:(id,v)=>map.set(id,v),getMutable:id=>map.get(id),deleteFrom:id=>map.delete(id)})
const tankMaterials=new Map(),tankMeshes=new Set()
const ecsMock={engine:{addEntity:()=>nextNpc++},Transform:component(transforms),AvatarShape:component(avatars),VisibilityComponent:component(visibility),GltfContainer:component(new Map()),MeshRenderer:{setCylinder:id=>tankMeshes.add(id),setBox:id=>tankMeshes.add(id)},Material:{setPbrMaterial:(id,pbr)=>tankMaterials.set(id,{material:{$case:'pbr',pbr}}),getMutable:id=>tankMaterials.get(id)},MaterialTransparencyMode:{MTM_ALPHA_BLEND:2,MTM_OPAQUE:0}}
const mathMock={Vector3:{create:(x,y,z)=>({x,y,z}),Zero:()=>({x:0,y:0,z:0}),One:()=>({x:1,y:1,z:1})},Quaternion:{fromEulerDegrees:(x,y,z)=>({x,y,z})},Color3:{create:(r,g,b)=>({r,g,b})},Color4:{create:(r,g,b,a)=>({r,g,b,a})}}
ecsMock.TextureWrapMode={TWM_REPEAT:0,TWM_CLAMP:1}; const bay={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/capture-bay.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:bay,Math,require:name=>name.endsWith('/ecs')?ecsMock:mathMock})
const ambient=new Map();ecsMock.AudioSource=component(ambient);ecsMock.Animator=component(new Map());ecsMock.Material.Texture={Common:options=>options}
const tankLights=new Map();ecsMock.LightSource={...component(tankLights),Type:{Point:v=>v}}
ecsMock.Material.setBasicMaterial=(id,basic)=>tankMaterials.set(id,{material:{$case:'unlit',basic}})
bay.createCaptureBay();bay.updateCaptureBay(.1,1);assert.equal(avatars.size,4)
assert.equal(tankMeshes.size,35,'Four tubes, floor, window walls and upper lab panels');for(const id of tankMeshes)assert.equal(visibility.get(id).visible,true)
const starPanels=[...tankMaterials.values()].filter(m=>m.material.basic?.texture?.src==='images/observation-stars.jpg');assert.equal(starPanels.length,0,'No capture-bay window looks into space')
const labZones=[...tankMaterials.values()].filter(m=>m.material.basic?.texture?.src==='images/lab-zones-atlas.jpg')
assert.equal(labZones.length,0,'Painted equipment is replaced by real models')
for(const slot of bay.CAPTIVE_SLOTS){
  assert(slot.x-.9>=0&&slot.x+.9<=16&&slot.z+.9<16,'Tank fits the parcel')
  assert(slot.yaw===180?slot.z-.9>13:slot.yaw===90?slot.x+.9<2.15:slot.x-.9>13.85,'Tank stays beyond its observation window')
}
const liquid=[...tankMaterials.values()].filter(m=>m.material.pbr?.albedoColor?.a===.22)
assert.equal(liquid.length,4);assert(liquid.every(m=>m.material.pbr.emissiveColor.g>m.material.pbr.emissiveColor.r&&m.material.pbr.emissiveColor.g>m.material.pbr.emissiveColor.b),'Liquid glows green')
bay.updateCaptureBay(.1,1,true);assert([...ambient.values()][0].playing);bay.updateCaptureBay(.1,1,false);assert(![...ambient.values()][0].playing,'Mute stops the ambient hum');bay.updateCaptureBay(.1,3,true);assert(![...ambient.values()][0].playing,'Other rooms are silent');bay.updateCaptureBay(.1,1)
for(let i=0;i<400;i++){bay.updateCaptureBay(.05,1);for(const id of avatars.keys()){const t=transforms.get(id);assert.equal(t.position.y,0,'Avatar local transform stays still');const rig=transforms.get(t.parent);assert(rig.position.y>=1.73&&rig.position.y<=1.97,'Bobbing stays inside fluid');assert(bay.CAPTIVE_SLOTS.some(slot=>slot.x===rig.position.x&&slot.z===rig.position.z))}}
bay.updateCaptureBay(.1,2);assert.equal(avatars.size,0);bay.updateCaptureBay(.1,3);assert.equal(avatars.size,0);bay.updateCaptureBay(.1,1);assert.equal(avatars.size,4,'Restart restores the captives')
bay.updateCaptureBay(.1,1,false);assert([...ambient.values()].every(s=>!s.playing),'Mute stops every lab layer')
bay.updateCaptureBay(.1,3,true);assert([...ambient.values()].every(s=>!s.playing),'Lab sounds stop outside capture bay');assert([...tankLights.values()].every(l=>!l.active),'Tank lights stop outside capture bay')
bay.updateCaptureBay(.1,1,true);assert.equal(tankLights.size,4);assert([...tankLights.values()].every(l=>l.active))
const captureBytes=fs.readFileSync('models/observation/capture-bay.glb'),captureModel=JSON.parse(captureBytes.toString('utf8',20,20+captureBytes.readUInt32LE(12)))
assert.equal(captureModel.materials.find(m=>m.name==='Tank cyan glass').alphaMode,'BLEND','Glass must not hide avatars')
const windowBytes=fs.readFileSync('models/observation/capture-window-room.glb'),windowModel=JSON.parse(windowBytes.toString('utf8',20,20+windowBytes.readUInt32LE(12)))
assert(!windowModel.nodes.some(n=>/^(Lab rear wall|Lab flank)/.test(n.name||'')),'Opaque walls cannot cover the window band')
assert.equal(windowModel.nodes.filter(n=>/^Space (rear|flank|upper|lower)/.test(n.name||'')).length,5,'Space shell surrounds the window openings')
assert(windowModel.images.length>=2,'Dome wall and starfield textures are embedded')
assert(!Object.values(names).some(n=>n.json.value==='Heart'),'No legacy heart target')
// Characters: three guard variants and the Overseer, each one skinned mesh with the clips the runtime plays.
const clipSeconds=model=>Object.fromEntries(model.animations.map(clip=>[clip.name,Math.max(...clip.samplers.map(s=>model.accessors[s.input].max[0]))]))
const triangles=model=>model.meshes.reduce((sum,m)=>sum+m.primitives.reduce((n,p)=>n+model.accessors[p.indices].count/3,0),0)
const readGlb=file=>{const glb=fs.readFileSync(file);assert.equal(glb.toString('utf8',0,4),'glTF');return [JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12))),glb.length]}
const runtimeSource=fs.readFileSync('src/bellkeeper.ts','utf8')
for(const color of ['cyan','violet','green']){
  const [model,bytes]=readGlb('models/guard-'+color+'.glb'),seconds=clipSeconds(model)
  assert.deepEqual(Object.keys(seconds).sort(),['Death','Heavy','Hit','Idle','Run','Stand','Walk'])
  assert.equal(model.skins.length,1);assert(triangles(model)<=3300,'Four guards share the screen with a room and the gun');assert(bytes<1.5*1024*1024)
  assert(model.images.every(i=>Number.isInteger(i.bufferView)));assert(model.materials[0].emissiveTexture,'Armour trim glows')
  // The rules time the guard's blow and the hit flinch against these clips.
  for(const clip of ['Heavy','Hit','Death'])assert(Math.abs(seconds[clip]-animation.ALIEN_CLIP_SECONDS[clip])<.002,clip+' duration matches gameplay')
}
{
  const [model,bytes]=readGlb('models/boss-overseer.glb'),seconds=clipSeconds(model)
  const clips=runtimeSource.match(/const BOSS_CLIPS=\[([^\]]+)\]/)[1].split(',').map(c=>c.replace(/'/g,''))
  assert.deepEqual(Object.keys(seconds).sort(),[...clips].sort(),'The Overseer ships exactly the clips the runtime plays')
  assert.equal(model.skins.length,1);assert(triangles(model)<=18000);assert(bytes<3*1024*1024);assert(model.materials[0].emissiveTexture)
  for(const clip of ['Menace','Heavy','Leap','Nova','Hit'])assert(Math.abs(seconds[clip]-animation.ALIEN_CLIP_SECONDS[clip])<.002,clip+' duration matches gameplay')
  // Gunfire is tested against the baked socket table, so it must cover every frame of every clip.
  const {bossSockets}=require('./helpers.cjs').load('src/boss-sockets.ts')
  for(const clip of clips){
    const frames=bossSockets[clip];assert(frames,'No sockets for '+clip)
    assert(Math.abs((frames.length-1)/30-seconds[clip])<.002,clip+' sockets match the clip length')
    for(const frame of frames){assert.equal(frame.length,4);for(const point of frame)assert(point.length===3&&point.every(Number.isFinite))}
  }
  const [head,left,right,chest]=bossSockets.Idle[0]
  assert(head[1]>1.7&&head[1]<2&&chest[1]>1&&chest[1]<head[1],'Head above chest, at the height the camera frames')
  assert(left[0]<0&&right[0]>0,'Socket 1 is the hand on the left of the screen')
  // The slam lands when the rules say it does: the striking hand is at its lowest near the contact time.
  const low=clip=>{const ys=bossSockets[clip].map(f=>Math.min(f[1][1],f[2][1]));return ys.indexOf(Math.min(...ys))/30}
  assert(Math.abs(low('Heavy')-animation.ATTACK_CONTACT.Heavy)<.2,'Heavy contact at '+low('Heavy'))
  assert(Math.abs(low('Leap')-animation.ATTACK_CONTACT.Leap)<.35,'Leap contact at '+low('Leap'))
}
assert.equal(c.components.find(x=>x.name==='core::GltfContainer').data['641'].json.src,'models/boss-overseer.glb','The scene file loads the Overseer')
assert.deepEqual(c.components.find(x=>x.name==='core::Animator').data['641'].json.states.map(s=>s.clip),runtimeSource.match(/const BOSS_CLIPS=\[([^\]]+)\]/)[1].split(',').map(n=>n.replace(/'/g,'')),'Scene file and runtime agree on the clips')
const corpse=new BossGame();corpse.start();step(corpse,3.5);const victim=corpse.enemies.findIndex(e=>e.active)
corpse.shoot('enemy:'+victim);step(corpse,.2);corpse.shoot('enemy:'+victim)
assert(corpse.enemies[victim].respawn>1.5,'Reserve the enemy while its death animation plays')
for(const room of [1,2]){
  const approach=new BossGame();approach.start();approach.room=room;approach.change('wave',0);approach.spawned=approach.waveTotal
  const alien=approach.enemies[0];Object.assign(alien,{active:true,age:0,hp:3,lane:0,fast:false,hitPause:0,attackDone:false})
  step(approach,.5);assert.equal(alien.mode,'enter')
  step(approach,.7);assert.equal(alien.mode,'spot')
  step(approach,1);assert.equal(alien.mode,'rush')
  const distance=()=>Math.hypot(alien.x-(room===1?8:2),alien.z-(room===1?1.5:7))
  const previous=distance();step(approach,2);assert(distance()<previous,'Charge approaches the camera in both rooms')
  step(approach,1.4);assert.equal(alien.mode,'attack');assert.equal(approach.health,100,'Windup cannot damage early')
  approach.shoot('enemy:0');step(approach,.5);assert.equal(approach.health,100,'Hit reaction delays the strike')
  step(approach,.8);assert.equal(approach.health,85,'Heavy contact damages once');assert(alien.attackDone)
  step(approach,.4);assert.equal(approach.health,85,'Attack recovery cannot deal repeated damage')
}
console.log(`PASS: body damage, headshots, counters, armour plates, shield and pylons, plasma, eye beam, saucers, overdrive chain, loss, final attack, victory, reset, ray hits and composite. Perfect fight ${idealSeconds.toFixed(0)} s, ordinary fight ${ordinarySeconds.toFixed(0)} s.`)









// Room 2 must stay locked until BOTH cores are destroyed; armor cannot be bypassed early.
const lock=new BossGame();lock.start();lock.room=2;lock.change('wave',0);lock.spawned=8;lock.enemies.forEach(e=>e.active=false)
lock.shoot('generator:0');assert.equal(lock.generators[0],4)
step(lock,.2);assert.equal(lock.state,'shield');assert.equal(lock.ammo,12)
for(let i=0;i<4;i++){lock.shoot('generator:0');step(lock,.2)}
assert.equal(lock.generators[0],0);assert.equal(lock.state,'shield');step(lock,10);assert.equal(lock.room,2)
lock.shoot('generator:0');step(lock,.2);assert.equal(lock.generators[0],0)
for(let i=0;i<4;i++){lock.shoot('generator:1');step(lock,.2)}
assert.equal(lock.state,'travel');step(lock,5);assert.equal(lock.room,3)
lock.start();assert.deepEqual(Array.from(lock.generators),[4,4])
const controlBytes=fs.readFileSync('models/observation/control-room.glb'),controlAsset=JSON.parse(controlBytes.toString('utf8',20,20+controlBytes.readUInt32LE(12)))
assert(controlBytes.length<250000,'Control shell stays compact')
for(const a of controlAsset.accessors){assert(a.count>0);if(a.min)assert([...a.min,...a.max].every(Number.isFinite),'No invalid mesh bounds')}
assert(controlAsset.meshes[0].primitives.reduce((n,p)=>n+controlAsset.accessors[p.indices].count/3,0)<4000)
console.log('PASS: control room armored cores, two-generator lock, boss transition, replay reset and geometry bounds.')
// Production control props: shared meshes, embedded textures and scanline animation.
const detailedBytes=fs.readFileSync('models/observation/control-room-v2.glb'),detailed=JSON.parse(detailedBytes.toString('utf8',20,20+detailedBytes.readUInt32LE(12)))
assert(detailedBytes.length<3*1024*1024)
assert.equal(detailed.nodes.filter(n=>n.name.startsWith('Detailed security rack')).length,7)
assert.equal(detailed.nodes.filter(n=>n.name.startsWith('Shield generator housing')).length,0,'Standalone generators must not be duplicated in the shell')
assert(detailed.images.length>=1&&detailed.images.every(i=>Number.isInteger(i.bufferView)))
assert(detailed.animations.some(a=>a.name==='Animation'))
for(const a of detailed.accessors){assert(a.count>0);if(a.min)assert([...a.min,...a.max].every(Number.isFinite))}
const roomRuntime=fs.readFileSync('src/control-room.ts','utf8')
assert(roomRuntime.includes('control-room-v2.glb'));assert(roomRuntime.includes('control-blast-door-v2.glb'))
console.log('PASS: detailed control assets, seven racks, two generators, embedded textures and scanline clip.')

const loadGlb=name=>{const b=fs.readFileSync('models/observation/'+name+'.glb');return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)))}
const reactorV2=loadGlb('control-reactor-v2'),harnessV2=loadGlb('control-power-harness-v2')
assert(reactorV2.nodes.some(n=>n.name==='CoreGlow'),'Runtime material override must reference an exported core node')
assert(reactorV2.animations.some(a=>a.name==='Animation'))
assert(harnessV2.animations[0].channels.filter(c=>c.target.path==='weights').length>=8,'Hoses need actual exported flex animation')
assert(harnessV2.animations[0].channels.filter(c=>c.target.path==='scale').length>=8,'Spark flashes must survive export')
assert(roomRuntime.includes('control-reactor-v2.glb'));assert(!roomRuntime.includes('MeshRenderer.setSphere'))
assert(!roomRuntime.includes('shield=block'),'The barrier must not obscure the detailed blast door')
console.log('PASS: standalone modeled reactors, rotating core, flexing hoses, sparks, unobscured blast door.')
// Objective UI must follow the actual phase, including the departure after both cores fall.
const hud=new BossGame();hud.start();hud.defeated=3;assert.equal(hud.objectiveProgress,.5)
hud.room=2;hud.change('shield',0);hud.generators=[0,2];assert.equal(hud.objectiveProgress,.75);assert(hud.objectiveLabel.includes('1 / 2'))
hud.generators=[0,0];hud.change('travel',4.8);assert.equal(hud.objectiveProgress,1);assert(hud.objectiveLabel.includes('2 / 2'))
hud.room=3;hud.hp=MAX_HP/2;assert.equal(hud.objectiveProgress,.5)
hud.elapsed=125.9;assert.equal(hud.runTime,'2:05');hud.health=80;hud.shots=10;hud.hits=9;assert.equal(hud.rank,'S')
hud.health=55;hud.hits=7;assert.equal(hud.rank,'A');hud.start();assert.equal(hud.runTime,'0:00')
console.log('PASS: objective HUD, generator departure progress, results timing/rank and replay reset.')
