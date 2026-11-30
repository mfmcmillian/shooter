import {engine,Entity,Transform,GltfContainer,Animator,LightSource,VisibilityComponent,AvatarShape,MeshRenderer,Material,MaterialTransparencyMode,AudioSource,TextureWrapMode} from '@dcl/sdk/ecs'
import {Vector3,Quaternion,Color4,Color3} from '@dcl/sdk/math'

const BASE='urn:decentraland:off-chain:base-avatars:'
export const CAPTIVE_SLOTS=[{x:1.2,z:9.8,yaw:90},{x:4.7,z:14.1,yaw:180},{x:11.3,z:14.1,yaw:180},{x:14.8,z:9.8,yaw:270}]
let root:Entity,clock=0,wasShown=false
const captives:Entity[]=[]
const floatRigs:Entity[]=[]
const researchers:{entity:Entity;yaw:number;phase:number}[]=[]
const tubes:Entity[]=[],glass:Entity[]=[]
const dressing:Entity[]=[]
const labSounds:Entity[]=[]
let shell:Entity
function panelUvs(p:Vector3,scale:Vector3,lab=false){
  // Anchor the visible wall faces to the room, rather than restarting each
  // strip's texture at zero. Floors and ceilings share the same X/Z grid.
  const horizontal=scale.y<.2,side=scale.x<scale.z&&!horizontal
  const width=horizontal?scale.x:side?scale.z:scale.x
  const height=horizontal?scale.z:scale.y
  const originU=(side?p.z:p.x)-width/2
  const originV=(horizontal?p.z:p.y)-height/2
  const pitchU=lab?8.25:3,pitchV=lab?3.575:3
  const u=(originU-(lab?.5:0))/pitchU,v=(originV-(lab?.4:0))/pitchV
  const right=u+width/pitchU,top=v+height/pitchV
  // Native box V runs downward on these wall faces. Invert only the lab
  // artwork so cabinets stay below monitors, retaining the shared world scale.
  const bottomV=lab?1-v:v,topV=lab?1-top:top
  return Array.from({length:6},()=>[u,bottomV,right,bottomV,right,topV,u,topV]).flat()
}
function roomBox(p:Vector3,scale:Vector3,stars=false,lab=false,trim=false){
  const e=engine.addEntity();Transform.create(e,{position:p,scale});MeshRenderer.setBox(e,stars?undefined:panelUvs(p,scale,lab&&scale.y>1))
  const surfaceColor=stars?Color4.create(.65,.7,.9,1)
    :trim?Color4.create(.24,.27,.3,1)
    :scale.y<.2?Color4.create(.36,.46,.59,1)
    :lab?Color4.create(1,.98,.94,1)
    :Color4.create(1,.98,.94,1)
  Material.setBasicMaterial(e,{texture:Material.Texture.Common({src:stars?'images/observation-stars.jpg':trim?'images/abducted-metal.png':lab?(scale.y>1?'images/lab-equipment-ivory.jpg':'images/abducted-metal.png'):'images/ship-panels-neutral.jpg',wrapMode:stars?TextureWrapMode.TWM_CLAMP:TextureWrapMode.TWM_REPEAT}),diffuseColor:surfaceColor,castShadows:false})
  dressing.push(e)
}
function labWall(p:Vector3,scale:Vector3){
  // Quiet metal backing only: all equipment is now dimensional Meshy props.
  const bottom=.4,equipmentHeight=3.575,top=p.y+scale.y/2
  const e=engine.addEntity()
  Transform.create(e,{position:Vector3.create(p.x,bottom+equipmentHeight/2,p.z),scale:Vector3.create(scale.x,equipmentHeight,scale.z)})
  MeshRenderer.setBox(e,panelUvs(p,scale))
  Material.setBasicMaterial(e,{texture:Material.Texture.Common({src:'images/abducted-metal.png',wrapMode:TextureWrapMode.TWM_REPEAT}),diffuseColor:Color4.create(.48,.59,.67,1),castShadows:false})
  dressing.push(e)
  const upperHeight=top-bottom-equipmentHeight
  roomBox(Vector3.create(p.x,top-upperHeight/2,p.z),Vector3.create(scale.x,upperHeight,scale.z))
}
function tankPart(x:number,y:number,z:number,scale:Vector3,cylinder:boolean,transparent=false){
  const e=engine.addEntity();Transform.create(e,{position:Vector3.create(x,y,z),scale})
  if(cylinder)MeshRenderer.setCylinder(e);else MeshRenderer.setBox(e)
  Material.setPbrMaterial(e,{albedoColor:transparent?Color4.create(.18,.9,.025,.22):Color4.create(.07,.08,.09,1),emissiveColor:transparent?Color3.create(.2,1,.025):Color3.create(0,0,0),emissiveIntensity:transparent?.65:0,roughness:.65,transparencyMode:transparent?MaterialTransparencyMode.MTM_ALPHA_BLEND:MaterialTransparencyMode.MTM_OPAQUE,castShadows:false})
  VisibilityComponent.create(e,{visible:false});tubes.push(e);if(transparent)glass.push(e)
}
export function createCaptureBay(){
  root=engine.addEntity();Transform.create(root)
  AudioSource.create(root,{audioClipUrl:'sounds/abducted-beam-hum.mp3',playing:false,loop:true,volume:.08,global:true})
  shell=engine.addEntity();Transform.create(shell,{position:Vector3.Zero(),scale:Vector3.One()})
  AudioSource.create(shell,{audioClipUrl:'sounds/lab-vent.wav',playing:false,loop:true,volume:.045,global:true});labSounds.push(shell)
  for(const [x,z,yaw,color] of [[3.25,14.1,90,'cyan'],[12.75,14.1,270,'green']] as const){
    const e=engine.addEntity();Transform.create(e,{position:Vector3.create(x,.65,z),rotation:Quaternion.fromEulerDegrees(-7,yaw,0),scale:Vector3.create(.8,.8,.8)})
    GltfContainer.create(e,{src:`models/guard-${color}.glb`,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
    Animator.create(e,{states:[{clip:'Stand',playing:true,loop:true,speed:1}]})
    dressing.push(e);researchers.push({entity:e,yaw,phase:x})
  }
  const cable=engine.addEntity();Transform.create(cable,{position:Vector3.create(10.6,4.7,15.05)})
  GltfContainer.create(cable,{src:'models/observation/sparking-cable.glb',visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
  Animator.create(cable,{states:[{clip:'Animation',playing:true,loop:true,speed:1}]});dressing.push(cable)
  AudioSource.create(cable,{audioClipUrl:'sounds/lab-electrical.wav',playing:false,loop:true,volume:.06,global:true});labSounds.push(cable)
  // Built in room coordinates with z negated; the Explorer mirrors X instead, so half a turn puts it in the bay.
  const labDepth=engine.addEntity();Transform.create(labDepth,{rotation:Quaternion.fromEulerDegrees(0,180,0)})
  GltfContainer.create(labDepth,{src:'models/observation/lab-depth.glb',visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
  dressing.push(labDepth)
  const scanner=engine.addEntity()
  Transform.create(scanner,{position:Vector3.create(10,1.05,14.4),rotation:Quaternion.fromEulerDegrees(0,180,0)})
  GltfContainer.create(scanner,{src:'models/observation/meshy-scanner.glb',visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
  Animator.create(scanner,{states:[{clip:'Animation',playing:true,loop:true,speed:1}]})
  dressing.push(scanner)
  const props:[string,number,number,number,number][]=[
    ['console',3.05,1.1,14.65,180],['console',12.9,1.1,14.65,180],
    ['console',1.05,1.1,7.15,90],['cabinet',6.15,1.05,14.7,180],
    ['cabinet',1.05,1.05,5,90],['cabinet',14.95,1.05,5.3,270],
    ['analyzer',14.95,1.1,11.8,270],['analyzer',1.05,1.1,11.9,90]
  ]
  for(const [kind,x,y,z,yaw] of props){
    const e=engine.addEntity()
    Transform.create(e,{position:Vector3.create(x,y,z),rotation:Quaternion.fromEulerDegrees(0,yaw,0)})
    GltfContainer.create(e,{src:`models/observation/lab-${kind}.glb`,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
    Animator.create(e,{states:[{clip:'Animation',playing:true,loop:true,speed:1}]})
    dressing.push(e)
  }
  // Build the window band with the same native renderer as the working tanks.
  // No room-wide GLTF load or inherited visibility can conceal these openings.
  for(const [y,h] of [[.8,1.2],[6.4,1]]){
    roomBox(Vector3.create(8,y,12.8),Vector3.create(15,h,.3))
    for(const x of [2.3,13.7])roomBox(Vector3.create(x,y,7.6),Vector3.create(.3,h,10.4))
  }
  for(const x of [2.3,6.8,9.2,13.7])roomBox(Vector3.create(x,3.65,12.65),Vector3.create(.16,4.4,.4),false,false,true)
  for(const y of [1.44,5.86])roomBox(Vector3.create(8,y,12.6),Vector3.create(15,.12,.5),false,false,true)
  roomBox(Vector3.create(8,3.65,12.8),Vector3.create(2.2,4.4,.3))
  for(const x of [2.3,13.7])for(const z of [4,8])roomBox(Vector3.create(x,3.65,z),Vector3.create(.4,4.4,.16),false,false,true)
  // Every capture-bay window looks into the surrounding laboratory.
  labWall(Vector3.create(8,3.65,15.5),Vector3.create(15,6.5,.1))
  roomBox(Vector3.create(8,.3,14.15),Vector3.create(15,.1,2.6),false,true)
  roomBox(Vector3.create(8,6,14.15),Vector3.create(15,.1,2.6),false,true)
  for(const x of [3.75,12.25]){
    const pane=engine.addEntity();Transform.create(pane,{position:Vector3.create(x,3.65,12.85),scale:Vector3.create(5.7,4.2,.025)});MeshRenderer.setBox(pane)
    Material.setPbrMaterial(pane,{albedoColor:Color4.create(.3,.75,.9,.055),roughness:.2,transparencyMode:MaterialTransparencyMode.MTM_ALPHA_BLEND,castShadows:false});dressing.push(pane)
    const strip=engine.addEntity();Transform.create(strip,{position:Vector3.create(x,5.4,15.35),scale:Vector3.create(5,.07,.05)});MeshRenderer.setBox(strip)
    Material.setBasicMaterial(strip,{diffuseColor:Color4.create(1,.73,.32,1),castShadows:false});dressing.push(strip)
  }
  for(const x of [.28,15.72])labWall(Vector3.create(x,4.6,8),Vector3.create(.04,8.8,15.2))
  roomBox(Vector3.create(8,6.95,7.6),Vector3.create(15,.15,10.4))
  const floor=engine.addEntity();Transform.create(floor,{position:Vector3.create(8,.215,7.5),scale:Vector3.create(15,.015,12.5)});MeshRenderer.setBox(floor,panelUvs(Vector3.create(8,.215,7.5),Vector3.create(15,.015,12.5)))
  Material.setBasicMaterial(floor,{texture:Material.Texture.Common({src:'images/ship-panels-neutral.jpg',wrapMode:TextureWrapMode.TWM_REPEAT}),diffuseColor:Color4.create(.3,.39,.51,1),castShadows:false});dressing.push(floor)
  for(const {x,z,yaw} of CAPTIVE_SLOTS){
    const rig=engine.addEntity();Transform.create(rig,{position:Vector3.create(x,1.85,z)});floatRigs.push(rig)
    LightSource.create(rig,{type:LightSource.Type.Point({}),color:Color3.create(.2,1,.04),intensity:110,range:2.6,shadow:false,active:false})
    const e=engine.addEntity();Transform.create(e,{parent:rig,position:Vector3.Zero(),rotation:Quaternion.fromEulerDegrees(12,yaw,8),scale:Vector3.create(.9,.9,.9)});captives.push(e)
    const life=engine.addEntity();Transform.create(life,{position:Vector3.create(x,0,z),rotation:Quaternion.fromEulerDegrees(0,yaw,0)})
    GltfContainer.create(life,{src:'models/observation/tank-life.glb',visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
    Animator.create(life,{states:[{clip:'Animation',playing:true,loop:true,speed:.8+x*.015}]});dressing.push(life)
    AudioSource.create(life,{audioClipUrl:'sounds/lab-bubbling.wav',playing:false,loop:true,volume:.025,pitch:.9+x*.01,global:true});labSounds.push(life)
    tankPart(x,2.6,z,Vector3.create(1.55,3.3,1.55),true,true)

  }
  VisibilityComponent.create(root,{visible:false,propagateToChildren:true})
  for(const e of tubes){if(glass.includes(e))continue;const m=Material.getMutable(e);if(m.material?.$case==='pbr')m.material.pbr.texture=Material.Texture.Common({src:'images/abducted-metal.png'})}
}
export function updateCaptureBay(dt:number,room:number,audioEnabled=false){
  clock+=dt;const shown=room===1
  AudioSource.getMutable(root).playing=shown&&audioEnabled
  for(const e of labSounds)AudioSource.getMutable(e).playing=shown&&audioEnabled
  for(const e of floatRigs)LightSource.getMutable(e).active=shown
  VisibilityComponent.createOrReplace(shell,{visible:shown,propagateToChildren:true})
  for(const e of dressing)VisibilityComponent.createOrReplace(e,{visible:shown,propagateToChildren:true})
  for(const e of tubes)VisibilityComponent.createOrReplace(e,{visible:shown})
  if(shown!==wasShown){
    VisibilityComponent.createOrReplace(root,{visible:shown,propagateToChildren:true})
    captives.forEach((e,i)=>{
      // Remove NPC rendering outside this set; avoid floating captives in other rooms.
      if(!shown){AvatarShape.deleteFrom(e);return}
      AvatarShape.createOrReplace(e,{
        id:`capture-bay-specimen-${i}`,name:'',bodyShape:BASE+'BaseMale',
        wearables:['eyes_00','eyebrows_00','mouth_00','blue_tshirt','brown_pants','classic_shoes','short_hair'].map(w=>BASE+w),
        skinColor:[{r:.7,g:.46,b:.3},{r:.35,g:.22,b:.15},{r:.9,g:.72,b:.55},{r:.55,g:.35,b:.23}][i],
        hairColor:{r:.06+i*.05,g:.04+i*.03,b:.03},eyeColor:{r:.1,g:.18,b:.2},emotes:[]
      })
    });wasShown=shown
  }
  if(!shown)return
  // Keep the avatar's own transform still; a slow parent motion suspends it in fluid.
  floatRigs.forEach((e,i)=>{const t=Transform.getMutable(e);t.position.y=1.85+Math.sin(clock*.5+i*1.6)*.12;t.rotation=Quaternion.fromEulerDegrees(Math.sin(clock*.35+i)*2,0,Math.sin(clock*.4+i)*2)})
  researchers.forEach(r=>{Transform.getMutable(r.entity).rotation=Quaternion.fromEulerDegrees(-7+Math.sin(clock*.65+r.phase)*3,r.yaw+Math.sin(clock*.3+r.phase)*6,0)})
  glass.forEach((e,i)=>{const m=Material.getMutable(e);if(m.material?.$case==='pbr')m.material.pbr.emissiveIntensity=.65+Math.sin(clock*.8+i)*.15})
}


