const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),ts=require('typescript')
const source=ts.transpileModule(fs.readFileSync('src/boss-game.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
const animation={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/alien-animation.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:animation})
const e={};vm.runInNewContext(source,{exports:e,Math,Array,Infinity,require:()=>animation});const {BossGame,raySphere,MAX_HP,MAGAZINE}=e
function step(g,time){for(let i=0;i<Math.ceil(time/.02);i++)g.tick(.02)}
const g=new BossGame();g.start(true);step(g,3.6);assert.equal(g.state,'recover');step(g,.6);assert.equal(g.state,'windup')
const hp=g.hp;g.shoot('body');assert.equal(g.hp,hp-4,'Body fire always damages the boss');assert.equal(g.ammo,11)
step(g,.2);g.shoot(g.weak);assert.equal(g.hp,hp-14);assert.equal(g.stagger,1)
for(let i=0;i<3;i++){step(g,.2);g.shoot(g.weak)}assert.equal(g.state,'exposed');assert.equal(g.interrupts,1)
assert.equal(g.ammo,MAGAZINE,'A successful counter restores a magazine for the damage window');assert.equal(g.reloadLeft,0)
const clutch=new BossGame();clutch.start(true);clutch.change('windup',2);clutch.stagger=clutch.required-1;clutch.ammo=1;clutch.shoot(clutch.weak)
assert.equal(clutch.state,'exposed');assert.equal(clutch.ammo,MAGAZINE);assert.equal(clutch.reloadLeft,0,'Last-bullet counter must not trigger auto reload')
step(g,.2);const before=g.hp;g.shoot('head');assert.equal(g.hp,before-18)
g.reload();const ammo=g.ammo;step(g,.5);assert.equal(g.shoot('head'),false);assert.equal(g.ammo,ammo);step(g,.7);assert.equal(g.ammo,MAGAZINE)
g.hp=MAX_HP*2/3+5;g.change('exposed',4);g.shoot('head');assert.equal(g.phase,2);assert.equal(g.state,'transition')
g.attack=1;g.nextAttack();assert.equal(g.state,'barrage');assert.equal(g.debris.filter(d=>d.active).length,0)
step(g,animation.NOVA_RELEASE-.04);assert(g.debris.every(d=>!d.active),'Nova must wind up before launching')
step(g,.06);assert.equal(g.debris.filter(d=>d.active).length,3)
step(g,.2);g.shoot(0);step(g,.2);g.shoot(0);assert.equal(g.debris[0].active,false)
const h=g.health;step(g,4);assert(g.health<h,'Unshot debris damages player')
const loss=new BossGame();loss.start(true);step(loss,120);assert.equal(loss.state,'lost');assert.equal(loss.health,0)
const final=new BossGame();final.start(true);final.phase=3;final.hp=145;final.change('exposed',5);final.shoot('head');assert.equal(final.state,'final');step(final,7);assert.equal(final.state,'lost')
const win=new BossGame();win.start(true);let sawBarrage=false,sawFinal=false;const phases=new Set()
for(let i=0;i<20000&&win.state!=='won'&&win.state!=='lost';i++) {
  win.tick(.02);phases.add(win.phase);sawBarrage ||= win.state==='barrage';sawFinal ||= win.state==='final'
  const projectile=win.debris.findIndex(d=>d.active)
  const target=projectile>=0?projectile:win.state==='windup'?win.weak:'head'
  if(target!==null)win.shoot(target)
  else if(win.state==='recover')win.reload()
}
assert.equal(win.state,'won');assert.equal(win.hp,0);assert.equal(phases.size,3);assert(sawBarrage);assert(sawFinal)
assert(win.health>0);const idealSeconds=win.elapsed;const best=win.best;win.start(true);assert.equal(win.hp,MAX_HP);assert.equal(win.ammo,MAGAZINE);assert.equal(win.best,best);assert.equal(win.finalUsed,false);win.stop();assert.equal(win.state,'idle');assert(win.debris.every(d=>!d.active))
assert.equal(raySphere({x:0,y:0,z:0},{x:0,y:0,z:1},{x:0,y:0,z:5},1),4)
assert.equal(raySphere({x:0,y:0,z:0},{x:0,y:0,z:1},{x:0,y:0,z:-5},1),Infinity)
// A failed interrupt commits to a visible swing before damage, exactly once.
const slam=new BossGame(),events=[];slam.onEvent=event=>events.push(event);slam.start(true);slam.change('windup',.1)
step(slam,.12);assert.equal(slam.state,'slam');assert.equal(slam.health,100)
step(slam,.64);assert.equal(slam.health,100,'No damage before the heavy strike connects')
step(slam,.1);assert.equal(slam.health,75);assert.equal(slam.state,'slam')
step(slam,1);assert.equal(slam.state,'exposed');assert.equal(events.filter(x=>x==='impact').length,1)
const leap=new BossGame();leap.start(true);leap.phase=2;leap.attack=3;leap.change('windup',.01);step(leap,.02)
assert.equal(leap.attackClip,'Leap');step(leap,.94);assert.equal(leap.health,100);step(leap,.06);assert.equal(leap.health,75)
const counter=new BossGame();counter.start(true);counter.change('windup',3)
for(let i=0;i<4;i++){counter.shoot(counter.weak);step(counter,.2)}
assert.equal(counter.state,'exposed');assert.equal(counter.health,100);assert.equal(counter.interrupts,1)
const freeFire=new BossGame();freeFire.start(true);freeFire.change('recover',10)
freeFire.shoot('body');assert.equal(freeFire.hp,MAX_HP-4);step(freeFire,.2);freeFire.shoot('head');assert.equal(freeFire.hp,MAX_HP-13)
freeFire.change('exposed',3);step(freeFire,.2);freeFire.shoot('body');assert.equal(freeFire.hp,MAX_HP-24,'Stagger rewards sustained body fire')
const campaign=new BossGame();campaign.start();const rooms=new Set(),travels=new Set()
for(let i=0;i<20000&&campaign.state!=='won'&&campaign.state!=='lost';i++){
  campaign.tick(.02);rooms.add(campaign.room)
  if(campaign.state==='travel'){travels.add(campaign.room);assert.equal(campaign.shoot('body'),false)}
  const minion=campaign.enemies.findIndex(e=>e.active),d=campaign.debris.findIndex(d=>d.active)
  const target=minion>=0?`enemy:${minion}`:d>=0?d:campaign.state==='shield'?`generator:${campaign.generators.findIndex(h=>h>0)}`:campaign.room===3?(campaign.state==='windup'?campaign.weak:'head'):null
  if(target!==null)campaign.shoot(target);else if(campaign.state==='recover')campaign.reload()
}
assert.equal(campaign.state,'won');assert.equal(rooms.size,3);assert.equal(travels.size,2);assert(campaign.health>0)
const firstRoomLoss=new BossGame();firstRoomLoss.start();step(firstRoomLoss,200);assert.equal(firstRoomLoss.state,'lost')
campaign.stop();assert.equal(campaign.room,1);assert(campaign.enemies.every(e=>!e.active))
const c=JSON.parse(fs.readFileSync('assets/scene/main.composite')),tr=c.components.find(x=>x.name==='core::Transform').data,names=c.components.find(x=>x.name==='core-schema::Name').data,nodes=c.components.find(x=>x.name==='inspector::Nodes').data[0].json.value
for(const[id,{json:t}]of Object.entries(tr)){assert(names[id]);assert(nodes.some(n=>n.entity===+id));assert.equal(nodes.filter(n=>n.children.includes(+id)).length,1);if(!t.parent)assert(t.position.x>=0&&t.position.x<=16&&t.position.z>=0&&t.position.z<=16)}
const retired=Object.keys(names).filter(id=>+id>=518&&+id<=580).length
assert(Object.keys(tr).length-retired-6+12+65+28+11+6+20+2+21+6+8<200,'Include native window walls and dimensional lab in entity budget')
let observationTriangles=0
for(const name of ['earth','escort','chamber']){
  const bytes=fs.readFileSync('models/observation/'+name+'.glb'),asset=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  const triangles=asset.meshes.reduce((sum,m)=>sum+m.primitives.reduce((n,p)=>n+asset.accessors[p.indices].count/3,0),0)
  observationTriangles+=triangles*(name==='escort'?2:1)
  assert((asset.images||[]).every(image=>Number.isInteger(image.bufferView)),'Scenery textures must be embedded')
  if(name==='earth'){assert.equal(asset.materials[0].alphaMode,'BLEND');assert(asset.materials[0].extensions.KHR_materials_unlit,'Planet must not depend on room lighting')}
}
assert(observationTriangles<1100,'Window scenery and chamber stay within their mesh budget')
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
for(const color of ['violet','cyan','green']){
  const glb=fs.readFileSync('models/Invader_'+color+'.glb');assert.equal(glb.toString('utf8',0,4),'glTF')
  const model=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
  assert.deepEqual(model.animations.map(a=>a.name).sort(),['Death','Heavy','Hit','Idle','Leap','Menace','Nova','Run','Walk'])
  assert.equal(model.meshes.length,1);assert(model.nodes.some(n=>n.name==='CustomAlien'))
  assert(model.images.every(i=>Number.isInteger(i.bufferView)))
  for(const clip of model.animations){const duration=Math.max(...clip.samplers.map(s=>model.accessors[s.input].max[0]));assert(Math.abs(duration-animation.ALIEN_CLIP_SECONDS[clip.name])<.002,clip.name+' duration matches gameplay')}
}
const bossModel=c.components.find(x=>x.name==='core::GltfContainer').data['641'].json.src
assert.equal(bossModel,'models/Invader_violet.glb','Boss uses the supplied wearable alien')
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
console.log(`PASS: body damage, headshots, hand counters, slam impact timing, magazine/reload, all phases, debris, loss, final attack, victory, reset, ray hits and composite. Ideal fight: ${idealSeconds.toFixed(1)}s (reset verified).`)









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
