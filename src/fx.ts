import {
  engine, Entity, Transform, ParticleSystem,
  PBParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion, Color4 } from '@dcl/sdk/math'

/**
 * Eight pooled emitters cover every effect in the game, which is as many as a phone is meant to
 * run at once. The desktop client shares 1,000 live particles across a scene, so each emitter caps
 * its own share (they sum to 884).
 *
 * One-shot effects do not use burst lists: an emitter is moved to the event, switched on at a
 * high rate for a few frames and switched off again. World-space simulation leaves the particles
 * where they were born, so the same emitter can serve the next event immediately.
 */
type Vec = { x: number; y: number; z: number }
type Emitter = { entity: Entity; left: number; rate: number; on: boolean }
export type ImpactKind = 'flesh' | 'armor' | 'crit' | 'boss' | 'weak'

const GLOW = { src: 'images/fx-glow.png' }
const STAR = { src: 'images/fx-star.png' }
const SMOKE = { src: 'images/fx-smoke.png' }
/** A 4x4 fireball flip-book; the particle system plays it once over each particle's life. */
const FIRE = { src: 'images/fx-explosion.png' }
const BLAST_SECONDS = .6
const ADD = PBParticleSystem_BlendMode.PSB_ADD
const ALPHA = PBParticleSystem_BlendMode.PSB_ALPHA
const WORLD = PBParticleSystem_SimulationSpace.PSS_WORLD
const LOCAL = PBParticleSystem_SimulationSpace.PSS_LOCAL
const rgba = (r: number, g: number, b: number, a = 1) => Color4.create(r, g, b, a)
const fade = (c: Color4, alpha = 1) => ({ start: rgba(c.r, c.g, c.b, alpha), end: rgba(c.r, c.g, c.b, 0) })

const IMPACT: Record<ImpactKind, [Color4, Color4]> = {
  flesh: [rgba(.45, 1, .2), rgba(.1, .9, .5)],
  armor: [rgba(.5, .85, 1), rgba(.9, .95, 1)],
  crit: [rgba(1, .85, .25), rgba(1, 1, .8)],
  boss: [rgba(.75, .35, 1), rgba(1, .7, 1)],
  weak: [rgba(1, .8, .15), rgba(1, .45, .1)]
}
/** Floating motes per room: capture bay spores, control room embers, arena static. */
const AMBIENT: { centre: Vec; size: Vec; calm: Color4; danger: Color4 }[] = [
  { centre: { x: 8, y: 3, z: 8 }, size: { x: 13, y: 4.5, z: 11 }, calm: rgba(.3, 1, .35), danger: rgba(.3, 1, .35) },
  { centre: { x: 8, y: 3, z: 7 }, size: { x: 12, y: 4.5, z: 9 }, calm: rgba(1, .6, .2), danger: rgba(1, .22, .1) },
  { centre: { x: 8, y: 3.4, z: 8.5 }, size: { x: 13, y: 5.5, z: 10 }, calm: rgba(.55, .4, 1), danger: rgba(1, .2, .3) }
]

let sparks: Emitter, burst: Emitter, ambient: Emitter, wisps: Emitter
let shock: Emitter, shatter: Emitter, embers: Emitter, blast: Emitter
const all: Emitter[] = []
let enabled = true, ambientKey = '', trailIndex = 0, wispLook = ''
/** The two jobs the wisp emitter does. The boss never charges a hand while its orbs are in the air. */
const WISP = {
  aura: { size: { start: .1, end: .3 }, speed: { start: .3, end: 1.2 }, color: { start: rgba(1, .85, .2), end: rgba(.6, 1, .1) }, radius: .5, rate: 70, lifetime: .55 },
  trail: { size: { start: .2, end: .42 }, speed: { start: .1, end: .5 }, color: { start: rgba(1, .45, .12), end: rgba(1, .2, .7) }, radius: .12, rate: 110, lifetime: .45 }
}

function emitter(config: PBParticleSystem, rotation?: Quaternion): Emitter {
  const entity = engine.addEntity()
  // An explicit `rotation: undefined` would replace the default and make the Transform unserializable,
  // which stops the whole scene from reaching the renderer.
  Transform.create(entity, { position: Vector3.create(8, 2, 8), ...(rotation ? { rotation } : {}) })
  ParticleSystem.create(entity, { loop: true, prewarm: false, billboard: true, ...config, active: false })
  const e = { entity, left: 0, rate: config.rate ?? 0, on: false }
  all.push(e)
  return e
}
function place(e: Emitter, p: Vec) {
  const t = Transform.getMutable(e.entity)
  t.position = Vector3.create(p.x, p.y, p.z)
}
function setOn(e: Emitter, on: boolean) {
  if (e.on === on) return
  e.on = on
  ParticleSystem.getMutable(e.entity).active = on
}
/** Emit for `seconds`, then trail off. */
function pulse(e: Emitter, p: Vec, seconds: number) {
  if (!enabled) return
  place(e, p)
  e.left = seconds
  setOn(e, true)
}

export function createFx() {
  sparks = emitter({
    rate: 420, maxParticles: 100, lifetime: .3, gravity: 1.1, texture: STAR, blendMode: ADD, simulationSpace: WORLD,
    initialSize: { start: .06, end: .16 }, sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 2.5, end: 7.5 }, limitVelocity: { speed: 2.2, dampen: .12 },
    initialColor: { start: IMPACT.flesh[0], end: IMPACT.flesh[1] }, colorOverTime: fade(rgba(1, 1, 1)),
    shape: ParticleSystem.Shape.Sphere({ radius: .05 })
  })
  burst = emitter({
    rate: 480, maxParticles: 120, lifetime: .75, gravity: .55, texture: GLOW, blendMode: ADD, simulationSpace: WORLD,
    initialSize: { start: .14, end: .42 }, sizeOverTime: { start: 1, end: .1 },
    initialVelocitySpeed: { start: 1.5, end: 5.5 }, limitVelocity: { speed: 1.4, dampen: .1 },
    initialColor: { start: rgba(.35, 1, .25), end: rgba(.7, 1, .4) }, colorOverTime: fade(rgba(1, 1, 1), .9),
    shape: ParticleSystem.Shape.Sphere({ radius: .35 })
  })
  ambient = emitter({
    rate: 14, maxParticles: 140, lifetime: 9, gravity: -.012, prewarm: true, texture: GLOW, blendMode: ADD, simulationSpace: LOCAL,
    initialSize: { start: .03, end: .09 }, sizeOverTime: { start: 1, end: .6 },
    initialVelocitySpeed: { start: .04, end: .22 },
    initialColor: { start: AMBIENT[0].calm, end: AMBIENT[0].calm }, colorOverTime: fade(rgba(1, 1, 1), .5),
    shape: ParticleSystem.Shape.Box({ size: Vector3.create(13, 4.5, 11) })
  })
  wisps = emitter({
    rate: WISP.aura.rate, maxParticles: 100, lifetime: WISP.aura.lifetime, texture: GLOW, blendMode: ADD, simulationSpace: WORLD,
    initialSize: WISP.aura.size, sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: WISP.aura.speed,
    initialColor: WISP.aura.color, colorOverTime: fade(rgba(1, 1, 1), .85),
    shape: ParticleSystem.Shape.Sphere({ radius: WISP.aura.radius })
  })
  shock = emitter({
    rate: 300, maxParticles: 140, lifetime: .95, gravity: .35, texture: SMOKE, blendMode: ALPHA, simulationSpace: WORLD,
    initialSize: { start: .5, end: 1.2 }, sizeOverTime: { start: 1, end: 1.9 },
    initialVelocitySpeed: { start: 3, end: 7 }, limitVelocity: { speed: 1, dampen: .08 },
    initialColor: { start: rgba(.5, .42, .7), end: rgba(.75, .7, .85) }, colorOverTime: fade(rgba(1, 1, 1), .55),
    shape: ParticleSystem.Shape.Sphere({ radius: .8 })
  })
  shatter = emitter({
    rate: 600, maxParticles: 200, lifetime: 1.1, gravity: 1.3, texture: STAR, blendMode: ADD, simulationSpace: WORLD,
    initialSize: { start: .12, end: .36 }, sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 4, end: 10 }, limitVelocity: { speed: 2.5, dampen: .06 },
    initialColor: { start: rgba(.7, .3, 1), end: rgba(.3, .9, 1) }, colorOverTime: fade(rgba(1, 1, 1)),
    shape: ParticleSystem.Shape.Sphere({ radius: .6 })
  })
  // The cone fires along local +Z; pitch -90 turns that straight up.
  embers = emitter({
    rate: 30, maxParticles: 60, lifetime: .85, gravity: .9, texture: STAR, blendMode: ADD, simulationSpace: WORLD,
    initialSize: { start: .05, end: .12 }, sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 1.8, end: 4 },
    initialColor: { start: rgba(1, .55, .1), end: rgba(1, .9, .4) }, colorOverTime: fade(rgba(1, 1, 1)),
    shape: ParticleSystem.Shape.Cone({ angle: 28, radius: .12 })
  }, Quaternion.fromEulerDegrees(-90, 0, 0))
  // A few large sprites, each running the whole fireball animation as it ages.
  blast = emitter({
    rate: 90, maxParticles: 24, lifetime: BLAST_SECONDS, texture: FIRE, blendMode: ADD, simulationSpace: WORLD,
    spriteSheet: { tilesX: 4, tilesY: 4, framesPerSecond: 16 / BLAST_SECONDS },
    initialSize: { start: 1.1, end: 2.3 }, sizeOverTime: { start: 1, end: 1.5 },
    initialVelocitySpeed: { start: .2, end: 1.3 },
    initialColor: { start: rgba(1, 1, 1), end: rgba(1, .85, .7) }, colorOverTime: { start: rgba(1, 1, 1), end: rgba(1, 1, 1, .6) },
    shape: ParticleSystem.Shape.Sphere({ radius: .3 })
  })
}

export function setFxEnabled(value: boolean) {
  enabled = value
  if (!value) stopFx()
}

export function fxImpact(p: Vec, kind: ImpactKind) {
  if (!enabled) return
  const [a, b] = IMPACT[kind]
  ParticleSystem.getMutable(sparks.entity).initialColor = { start: a, end: b }
  pulse(sparks, p, kind === 'crit' || kind === 'weak' ? .075 : .05)
}
export function fxKill(p: Vec) { pulse(burst, p, .12) }
export function fxShock(p: Vec) { pulse(shock, p, .16) }
export function fxShatter(p: Vec, big = false) { pulse(shatter, p, big ? .32 : .16) }
/** A fireball: one or two sprites for a popped orb, a cluster for a machine or the Overseer's armour. */
export function fxBlast(p: Vec, big = false) { pulse(blast, p, big ? .13 : .035) }

/**
 * One emitter does both glowing jobs: energy gathering on the hand the boss is about to swing
 * (`aura`), and a trail behind every live projectile, which it leaves by visiting them in turn.
 * With neither to draw it switches off.
 */
export function fxWisps(aura: Vec | null, trails: Vec[]) {
  const look = !enabled ? '' : aura ? 'aura' : trails.length > 0 ? 'trail' : ''
  if (look === '') { setOn(wisps, false); return }
  if (look !== wispLook) {
    wispLook = look
    const w = WISP[look], system = ParticleSystem.getMutable(wisps.entity)
    system.rate = w.rate; system.lifetime = w.lifetime
    system.initialSize = w.size; system.initialVelocitySpeed = w.speed; system.initialColor = w.color
    system.shape = ParticleSystem.Shape.Sphere({ radius: w.radius })
  }
  place(wisps, aura ?? trails[trailIndex++ % trails.length])
  setOn(wisps, true)
}
/** Sparks from a damaged machine or a failing boss suit; `null` switches it off. */
export function fxEmbers(p: Vec | null) {
  if (!p || !enabled) { setOn(embers, false); return }
  place(embers, p)
  setOn(embers, true)
}
/** Room dust. `room` is 1-3, or 0 when the player is not in a run. */
export function fxAmbient(room: number, danger: boolean) {
  const key = enabled && room >= 1 && room <= 3 ? `${room}${danger ? 'd' : 'c'}` : ''
  if (key === ambientKey) return
  const roomChanged = key.charAt(0) !== ambientKey.charAt(0)
  ambientKey = key
  if (key === '') { setOn(ambient, false); return }
  const mood = AMBIENT[room - 1], color = danger ? mood.danger : mood.calm
  const system = ParticleSystem.getMutable(ambient.entity)
  system.initialColor = { start: color, end: color }
  if (roomChanged) {
    system.shape = ParticleSystem.Shape.Box({ size: Vector3.create(mood.size.x, mood.size.y, mood.size.z) })
    place(ambient, mood.centre)
  }
  setOn(ambient, true)
}

export function updateFx(dt: number) {
  for (const e of all) {
    if (e.left <= 0) continue
    e.left -= dt
    if (e.left <= 0) setOn(e, false)
  }
}

export function stopFx() {
  for (const e of all) { e.left = 0; setOn(e, false) }
  ambientKey = ''
}
