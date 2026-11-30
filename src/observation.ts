import {engine,Entity,Transform,GltfContainer,MeshRenderer,Material,VisibilityComponent,LightSource,Animator,GltfNodeModifiers} from '@dcl/sdk/ecs'
import {Vector3,Quaternion,Color3,Color4} from '@dcl/sdk/math'
import {State} from './boss-game'
import {observationLegacyNames} from './observation-legacy'

// Shallow, layered scenery: all geometry stays inside the 16 m parcel.
// The Dome's Earth and saucer assets are reduced for a distant window view.
let arena:Entity,root:Entity,earth:Entity,clock=0,lastVisible=false,lastRoom=-1
let fill:Entity|null=null
const ships:Entity[]=[],rocks:Entity[]=[],lamps:Entity[]=[],legacy:Entity[]=[]
function model(src:string,p:Vector3,s:Vector3){
  const e=engine.addEntity();Transform.create(e,{parent:root,position:p,scale:s})
  GltfContainer.create(e,{src:`models/observation/${src}.glb`,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0});return e
}
export function createObservation(){
  fill=engine.getEntityOrNullByName('Cathedral interior fill light')
  root=engine.addEntity();Transform.create(root)
  arena=model('boss-arena',Vector3.Zero(),Vector3.One())
  Animator.create(arena,{states:[{clip:'Animation',playing:false,loop:true,speed:1}]})
  earth=model('earth',Vector3.create(4.4,5.6,14.9),Vector3.create(4.8,4.8,.85))
  for(let i=0;i<2;i++)ships.push(model('escort',Vector3.create(11,6+i,14.1-i*.4),Vector3.create(1.8-i*.5,.8-i*.2,.6)))
  const sky=engine.addEntity();Transform.create(sky,{parent:root,position:Vector3.create(8,4.65,15.65),scale:Vector3.create(15.4,8.8,.04)})
  MeshRenderer.setBox(sky);Material.setBasicMaterial(sky,{texture:Material.Texture.Common({src:'images/observation-stars.jpg'}),diffuseColor:Color4.create(.55,.65,.9,1),castShadows:false})
  for(let i=0;i<3;i++){
    const e=engine.addEntity();Transform.create(e,{parent:root,position:Vector3.create(3+i*4,3+i,13.8),scale:Vector3.create(.2,.16,.24)});MeshRenderer.setBox(e)
    Material.setPbrMaterial(e,{albedoColor:Color4.create(.18,.24,.35,1),roughness:1,emissiveColor:Color3.create(.06,.09,.16),emissiveIntensity:.6});rocks.push(e)
  }
  for(const x of [2,14]){
    const e=engine.addEntity();Transform.create(e,{position:Vector3.create(x,5,10)})
    LightSource.create(e,{type:LightSource.Type.Point({}),color:Color3.create(.12,.65,1),intensity:130,range:12,shadow:false,active:false});lamps.push(e)
  }
  // Keep the earlier room dressing during the approach; replace it for the boss.
  for(const name of observationLegacyNames){const e=engine.getEntityOrNullByName(name);if(e!==null){
    // Retire unused gothic dressing to make room for explicit containment-tank geometry.
    engine.removeEntity(e)
  }}
  VisibilityComponent.create(root,{visible:false,propagateToChildren:true})
}
export function updateObservation(dt:number,room:number,state:State,phase=1){
  clock+=dt;const shown=room===3
  if(shown!==lastVisible){
    VisibilityComponent.createOrReplace(root,{visible:shown,propagateToChildren:true})
    lastVisible=shown
  }
  if(room!==lastRoom){for(const e of legacy)VisibilityComponent.createOrReplace(e,{visible:room===2,propagateToChildren:true});lastRoom=room}
  const danger=['windup','slam','barrage','final','transition'].includes(state)
  if(fill!==null)LightSource.getMutable(fill).intensity=shown?1800:room===1?3200:16000
  for(const e of lamps){const l=LightSource.getMutable(e);l.active=shown;l.color=danger?Color3.create(1,.025,.04):Color3.create(.12,.65,1);l.intensity=danger?1600+600*Math.sin(clock*7):900}
  Animator.getClip(arena,'Animation').playing=shown&&state!=='won'
  Animator.getClip(arena,'Animation').speed=phase===3?2:1
  if(!shown)return
  const color=state==='won'?Color3.create(.05,.8,.4):state==='exposed'?Color3.create(1,.55,.05):danger?Color3.create(1,.03,.02):phase===3?Color3.create(.8,.08,.15):Color3.create(.02,.5,.8)
  GltfNodeModifiers.createOrReplace(arena,{modifiers:[{path:'ArenaEnergy',material:{material:{$case:'pbr',pbr:{albedoColor:{...color,a:1},emissiveColor:color,emissiveIntensity:danger?2:1,roughness:.3,metallic:.5}}}}]})
  // Rotate before compressing depth by yawing the textured planet only slightly.
  Transform.getMutable(earth).rotation=Quaternion.fromEulerDegrees(0,0,Math.sin(clock*.035)*3)
  ships.forEach((e,i)=>{const t=Transform.getMutable(e);t.position.x=8+Math.sin(clock*(.055+i*.025)+i*2.4)*5.8;t.position.y=6.5+i*.7+Math.sin(clock*.2+i)*.18;t.rotation=Quaternion.fromEulerDegrees(0,0,Math.cos(clock*.1+i)*8)})
  rocks.forEach((e,i)=>{const t=Transform.getMutable(e);t.position.x=8+Math.sin(clock*(.13+i*.025)+i*2)*6.3;t.position.y=2.3+i*1.3+Math.sin(clock*.3+i)*.25;t.rotation=Quaternion.fromEulerDegrees(clock*7,clock*11,i*30)})
}
