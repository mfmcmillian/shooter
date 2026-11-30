import {engine,Entity,Transform,GltfContainer,MeshRenderer,Material,VisibilityComponent,LightSource,Animator,GltfNodeModifiers} from '@dcl/sdk/ecs'
import {Vector3,Quaternion,Color3,Color4} from '@dcl/sdk/math'
import {State,SAUCER_HOVER} from './boss-game'
import {observationLegacyNames} from './observation-legacy'
import {alarmLamp} from './control-room'

// Shallow, layered scenery: all geometry stays inside the 16 m parcel.
// The Explorer mirrors a model's X (scene x = entity x - model x; z is unchanged). A model built in
// room coordinates, like the arena, therefore goes at x = 16, not 0: at 0 the whole room lands west of
// the parcel, where the Explorer does not draw it.
let arena:Entity,root:Entity,earth:Entity,lamp:Entity,clock=0,lastVisible=false,lastRoom=-1
let fill:Entity|null=null
const ships:Entity[]=[],rocks:Entity[]=[],legacy:Entity[]=[]
/**
 * The two saucers that patrol the rear window (models/observation/ufo.glb: 2.2 m across, 1.23 m tall, origin at
 * the bottom). `size` scales the model, `y` is the height of its middle, `sway` how far it flies either side of
 * the room's centre line. Each keeps to its own slice of depth, between the reactor ring (which ends at z 13.85)
 * and the Earth (14.9), and inside the window opening (x 1.95-14.05, y 2.3-7.58), so neither cuts through the
 * frame, the ring or the other.
 */
export const SAUCERS=[
  {size:1.09,y:6.2,z:14.12,sway:4.7},
  {size:.7,y:6.85,z:14.6,sway:5.1}
]
/** How deep a saucer is drawn, nose to tail, whatever its size. */
const SAUCER_DEPTH=.44
/** Seconds a saucer stays away after it has been shot down. */
const SAUCER_AWAY=7
/** Per saucer: how far it has left its patrol for the fight (0-1), how long it is still away, how much of it is drawn (0-1). */
const visit=[0,0],away=[0,0],drawn=[1,1],visiting=[false,false]
/** Where the deck's two lamps hang. The west one is the deck's own; the east one is borrowed from the control room. */
const LAMPS=[Vector3.create(2,5,10),Vector3.create(14,5,10)]
/** Everything drawn under `root`. Each is hidden and shown itself: the phone client was seen drawing the children of a hidden parent. */
const parts:Entity[]=[]
function model(src:string,p:Vector3,s:Vector3){
  const e=engine.addEntity();Transform.create(e,{parent:root,position:p,scale:s});parts.push(e)
  GltfContainer.create(e,{src:`models/observation/${src}.glb`,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0});return e
}
export function createObservation(){
  fill=engine.getEntityOrNullByName('Cathedral interior fill light')
  root=engine.addEntity();Transform.create(root)
  arena=model('boss-arena',Vector3.create(16,0,0),Vector3.One())
  Animator.create(arena,{states:[{clip:'Animation',playing:false,loop:true,speed:1}]})
  // A flat card drawn the same way as the star field behind it. Its model version did not show up in the Explorer.
  earth=engine.addEntity();Transform.create(earth,{parent:root,position:Vector3.create(4.4,5.6,14.9),scale:Vector3.create(4.8,4.8,.01)})
  MeshRenderer.setBox(earth);Material.setBasicMaterial(earth,{texture:Material.Texture.Common({src:'images/observation-earth.png'}),alphaTest:.5,castShadows:false})
  for(const s of SAUCERS)ships.push(model('ufo',Vector3.create(8,s.y-s.size*.615,s.z),Vector3.create(s.size,s.size,SAUCER_DEPTH/2.2)))
  const sky=engine.addEntity();Transform.create(sky,{parent:root,position:Vector3.create(8,4.65,15.65),scale:Vector3.create(15.4,8.8,.04)})
  MeshRenderer.setBox(sky);Material.setBasicMaterial(sky,{texture:Material.Texture.Common({src:'images/observation-stars.jpg'}),diffuseColor:Color4.create(.55,.65,.9,1),castShadows:false})
  for(let i=0;i<3;i++){
    const e=engine.addEntity();Transform.create(e,{parent:root,position:Vector3.create(3+i*4,3+i,13.8),scale:Vector3.create(.2,.16,.24)});MeshRenderer.setBox(e)
    Material.setPbrMaterial(e,{albedoColor:Color4.create(.18,.24,.35,1),roughness:1,emissiveColor:Color3.create(.06,.09,.16),emissiveIntensity:.6});rocks.push(e)
  }
  // The deck is lit by a lamp on each side wall. Only the west one is made here. The east one is the control
  // room's alarm lamp, moved across while the deck is shown: the two rooms are never on screen together, and
  // that keeps the scene at the eight lights a phone is meant to run.
  lamp=engine.addEntity();Transform.create(lamp,{position:LAMPS[0]})
  LightSource.create(lamp,{type:LightSource.Type.Point({}),color:Color3.create(.12,.65,1),intensity:130,range:12,shadow:false,active:false})
  // Keep the earlier room dressing during the approach; replace it for the boss.
  for(const name of observationLegacyNames){const e=engine.getEntityOrNullByName(name);if(e!==null){
    // Retire unused gothic dressing to make room for explicit containment-tank geometry.
    engine.removeEntity(e)
  }}
  parts.push(earth,sky,...rocks)
  VisibilityComponent.create(root,{visible:false,propagateToChildren:true})
  for(const e of parts)VisibilityComponent.create(e,{visible:false})
}
/** `beat` is the loudness of the score, 0-1: the arena's energy lines and lamps swell with the music. */
export function updateObservation(dt:number,room:number,state:State,phase=1,beat=0,saucers:{active:boolean;hp:number}[]=[]){
  clock+=dt;const shown=room===3
  if(shown!==lastVisible){
    VisibilityComponent.createOrReplace(root,{visible:shown,propagateToChildren:true})
    for(const e of parts)VisibilityComponent.createOrReplace(e,{visible:shown})
    if(shown)Transform.getMutable(alarmLamp).position={...LAMPS[1]}
    lastVisible=shown
  }
  if(room!==lastRoom){for(const e of legacy)VisibilityComponent.createOrReplace(e,{visible:room===2,propagateToChildren:true});lastRoom=room}
  const danger=['windup','slam','barrage','beam','sweep','final','transition'].includes(state)
  if(fill!==null)LightSource.getMutable(fill).intensity=shown?1800:room===1?3200:16000
  // The borrowed lamp is only touched while the deck is shown; in every other room it is the control room's.
  for(const e of shown?[lamp,alarmLamp]:[lamp]){const l=LightSource.getMutable(e);l.active=shown;l.range=12;l.color=danger?Color3.create(1,.025,.04):Color3.create(.12,.65,1);l.intensity=(danger?1600+600*Math.sin(clock*7):900)*(1+.5*beat)}
  Animator.getClip(arena,'Animation').playing=shown&&state!=='won'
  Animator.getClip(arena,'Animation').speed=phase===3?2:1
  if(!shown)return
  const color=state==='won'?Color3.create(.05,.8,.4):state==='exposed'?Color3.create(1,.55,.05):danger?Color3.create(1,.03,.02):phase===3?Color3.create(.8,.08,.15):Color3.create(.02,.5,.8)
  GltfNodeModifiers.createOrReplace(arena,{modifiers:[{path:'ArenaEnergy',material:{material:{$case:'pbr',pbr:{albedoColor:{...color,a:1},emissiveColor:color,emissiveIntensity:(danger?2:1)*(1+.9*beat),roughness:.3,metallic:.5}}}}]})
  // Rotate before compressing depth by yawing the textured planet only slightly.
  Transform.getMutable(earth).rotation=Quaternion.fromEulerDegrees(0,0,Math.sin(clock*.035)*3)
  // The patrol: slow passes across the window, a little bob, a little bank. When the fight calls a saucer
  // in, it leaves that for its place in the window, holds there level, and goes back after. One that is
  // shot down is gone for a while before another takes up the patrol.
  ships.forEach((e,i)=>{
    const s=SAUCERS[i],t=Transform.getMutable(e),called=saucers[i]?.active===true,hover=SAUCER_HOVER[i]
    if(visiting[i]&&!called&&saucers[i].hp<=0){away[i]=SAUCER_AWAY;drawn[i]=0}
    if(called)away[i]=0
    visiting[i]=called;away[i]=Math.max(0,away[i]-dt)
    visit[i]+=((called?1:0)-visit[i])*Math.min(1,dt*(called?4.5:1.2))
    drawn[i]=away[i]>0?0:Math.min(1,drawn[i]+dt*1.2)
    const k=visit[i]*visit[i]*(3-2*visit[i]),f=Math.max(.001,drawn[i])
    const x=8+Math.sin(clock*(.055+i*.025)+i*2.4)*s.sway,y=s.y-s.size*.615+Math.sin(clock*.2+i)*.18
    t.position.x=x+(hover.x-x)*k;t.position.y=y+(hover.y-s.size*.615+Math.sin(clock*3+i)*.05-y)*k
    t.rotation=Quaternion.fromEulerDegrees(0,0,Math.cos(clock*.1+i)*8*(1-k))
    t.scale=Vector3.create(s.size*f,s.size*f,SAUCER_DEPTH/2.2*f)
  })
  rocks.forEach((e,i)=>{const t=Transform.getMutable(e);t.position.x=8+Math.sin(clock*(.13+i*.025)+i*2)*6.3;t.position.y=2.3+i*1.3+Math.sin(clock*.3+i)*.25;t.rotation=Quaternion.fromEulerDegrees(clock*7,clock*11,i*30)})
}
