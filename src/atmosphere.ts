import { engine, Entity, Transform, LightSource, Skybox, Sun, EnvironmentFog, ColorGradient } from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color3, Color4 } from '@dcl/sdk/math'
import { approach } from './presentation'

/**
 * Scene-wide mood: sky, ambient light, sun and fog on the root entity, plus one shadow-casting key
 * light on the Overseer. The sky colors double as the ambient light, so each mood is mostly an
 * ambient color; they stay above ~0.08 so the rooms remain readable with every scene light off
 * (the Low quality preset renders no scene lights, and mobile ignores these components entirely).
 *
 * Tuning lives in MOODS. Nothing here is required to play: `setAtmosphereEnabled(false)` hands the
 * sky, sun and fog back to the Explorer.
 */
type Rgb = [number, number, number]
type Mood = { ambient: Rgb; fog: Rgb; density: number; sun: number; key: Rgb }
export type MoodName = 'bay' | 'control' | 'arena' | 'danger' | 'exposed' | 'overdrive' | 'victory' | 'defeat'

export const MOODS: Record<MoodName, Mood> = {
  bay: { ambient: [.13, .24, .19], fog: [.03, .1, .07], density: .016, sun: .25, key: [.5, 1, .7] },
  control: { ambient: [.26, .16, .1], fog: [.11, .05, .02], density: .016, sun: .25, key: [1, .7, .4] },
  arena: { ambient: [.12, .15, .29], fog: [.03, .04, .11], density: .012, sun: .2, key: [.6, .75, 1] },
  danger: { ambient: [.3, .09, .11], fog: [.13, .02, .03], density: .018, sun: .15, key: [1, .25, .2] },
  exposed: { ambient: [.3, .25, .1], fog: [.11, .08, .02], density: .012, sun: .25, key: [1, .85, .4] },
  overdrive: { ambient: [.24, .1, .26], fog: [.09, .02, .1], density: .018, sun: .15, key: [.9, .3, 1] },
  victory: { ambient: [.2, .34, .3], fog: [.05, .12, .1], density: .008, sun: .5, key: [.6, 1, .8] },
  defeat: { ambient: [.16, .08, .09], fog: [.06, .01, .02], density: .024, sun: .1, key: [.8, .2, .2] }
}

const constant = (r: number, g: number, b: number): ColorGradient => ({ keys: [{ time: 0, color: Color4.create(r, g, b, 1) }] })
const current: Mood = { ...MOODS.bay, ambient: [...MOODS.bay.ambient], fog: [...MOODS.bay.fog], key: [...MOODS.bay.key] }
const written: Mood = { ambient: [-1, -1, -1], fog: [-1, -1, -1], density: -1, sun: -1, key: [-1, -1, -1] }
let key: Entity, enabled = true, applied = false, keyOn = false

export function createAtmosphere() {
  key = engine.addEntity()
  // A spot shines along its local +Z; a positive pitch tips it down onto the boss platform.
  Transform.create(key, { position: Vector3.create(8, 7.4, 6.8), rotation: Quaternion.fromEulerDegrees(44, 0, 0) })
  LightSource.create(key, {
    type: LightSource.Type.Spot({ innerAngle: 24, outerAngle: 46 }),
    color: Color3.create(...MOODS.arena.key), intensity: 60000, range: 16, shadow: true, active: false
  })
}

export function setAtmosphereEnabled(value: boolean) {
  enabled = value
  if (value || !applied) return
  Skybox.deleteFrom(engine.RootEntity)
  Sun.deleteFrom(engine.RootEntity)
  EnvironmentFog.deleteFrom(engine.RootEntity)
  applied = false
  written.density = -1
  written.sun = -1
  written.ambient = [-1, -1, -1]
  written.fog = [-1, -1, -1]
}

export function moodFor(room: number, state: string, phase: number): MoodName {
  if (state === 'lost') return 'defeat'
  if (room < 3) return room === 1 ? 'bay' : 'control'
  if (state === 'won' || state === 'dying') return 'victory'
  if (state === 'exposed') return 'exposed'
  if (state === 'windup' || state === 'slam' || state === 'barrage' || state === 'final' || state === 'transition') return 'danger'
  return phase === 3 ? 'overdrive' : 'arena'
}

const far = (a: Rgb, b: Rgb, by: number) => Math.abs(a[0] - b[0]) > by || Math.abs(a[1] - b[1]) > by || Math.abs(a[2] - b[2]) > by
function ease(value: Rgb, target: Rgb, rate: number, dt: number) {
  for (let i = 0; i < 3; i++) value[i] = approach(value[i], target[i], rate, dt)
}

export function updateAtmosphere(dt: number, name: MoodName, bossVisible: boolean) {
  const target = MOODS[name], rate = name === 'danger' || name === 'exposed' ? 5 : 2.2
  ease(current.ambient, target.ambient, rate, dt)
  ease(current.fog, target.fog, rate, dt)
  ease(current.key, target.key, rate, dt)
  current.density = approach(current.density, target.density, rate, dt)
  current.sun = approach(current.sun, target.sun, rate, dt)

  const showKey = enabled && bossVisible
  if (showKey !== keyOn) { keyOn = showKey; LightSource.getMutable(key).active = showKey }
  if (showKey && far(current.key, written.key, .02)) {
    written.key = [...current.key]
    LightSource.getMutable(key).color = Color3.create(...current.key)
  }
  if (!enabled) return

  // Only write when the eased values have moved visibly; each write is a message to the renderer.
  if (far(current.ambient, written.ambient, .006)) {
    written.ambient = [...current.ambient]
    const [r, g, b] = current.ambient
    Skybox.createOrReplace(engine.RootEntity, {
      skyboxTexture: 'images/sky-deep-space.jpg',
      // With a sky texture set, these colors no longer tint the sky: they are the ambient light.
      skyColors: { zenith: constant(r, g, b), horizon: constant(r * 1.15, g * 1.15, b * 1.15), nadir: constant(r * .5, g * .5, b * .5) }
    })
    applied = true
  }
  if (far(current.fog, written.fog, .006) || Math.abs(current.density - written.density) > .0008) {
    written.fog = [...current.fog]
    written.density = current.density
    EnvironmentFog.createOrReplace(engine.RootEntity, { color: constant(...current.fog), density: current.density })
    applied = true
  }
  if (Math.abs(current.sun - written.sun) > .01) {
    written.sun = current.sun
    const [r, g, b] = current.key
    // The disc and its lens flare would show through the windows; only the light is wanted.
    Sun.createOrReplace(engine.RootEntity, { visible: false, intensity: current.sun, direction: Vector3.create(.2, -1, .35), color: constant(r, g, b) })
    applied = true
  }
}
