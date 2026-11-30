import {
  engine, Entity, Transform, GltfContainer, Animator, VisibilityComponent
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'
import { weaponPose } from './presentation'
import { RELOAD_TIME } from './boss-game'

const RELOAD_CLIP = 'Animation'
const RELOAD_CLIP_SECONDS = 35 / 30
let weapon: Entity
let reloading = false

// Matches the exported Muzzle emitter node after the camera-relative rest pose.
export const muzzleOffset = Vector3.create(.34, -.268, 1.009)

export function createWeapon() {
  weapon = engine.addEntity()
  Transform.create(weapon)
  GltfContainer.create(weapon, {
    src: 'models/weapon-pistol.glb',
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: 0
  })
  Animator.create(weapon, {
    states: [{
      clip: RELOAD_CLIP,
      playing: false,
      loop: false,
      speed: RELOAD_CLIP_SECONDS / RELOAD_TIME
    }]
  })
  VisibilityComponent.create(weapon, { visible: false })
  return weapon
}

export function updateWeapon(
  origin: Vector3,
  rotation: Quaternion,
  shown: boolean,
  shot: number,
  reload: number
) {
  VisibilityComponent.getMutable(weapon).visible = shown
  const nextReloading = shown && reload > 0
  if (nextReloading && !reloading) Animator.playSingleAnimation(weapon, RELOAD_CLIP, true)
  if (!shown) Animator.stopAllAnimations(weapon, true)
  reloading = nextReloading

  const pose = weaponPose(shot, reload, RELOAD_TIME)
  const transform = Transform.getMutable(weapon)
  transform.position = Vector3.add(
    origin,
    Vector3.rotate(Vector3.create(pose.x, pose.y, pose.z), rotation)
  )
  transform.rotation = Quaternion.multiply(
    rotation,
    Quaternion.fromEulerDegrees(pose.pitch, pose.yaw, pose.roll)
  )
}
