import { engine, Entity, Transform, AudioSource } from '@dcl/sdk/ecs'
import { approach } from './presentation'

/**
 * One-shot cues play from a small round-robin pool, because an AudioSource holds one clip and a
 * new cue on the same entity would cut the last one off. Music is two looping beds that crossfade.
 */
export type Cue =
  | 'shot' | 'hit' | 'armor' | 'reload' | 'loaded' | 'hurt' | 'interrupt' | 'bell' | 'phase' | 'win'
  | 'charge' | 'impact' | 'crit' | 'kill' | 'combo' | 'perfect' | 'jam' | 'lose'
  | 'explosion' | 'door' | 'whoosh' | 'click' | 'intro-alarm-tail'
export type Track = 'none' | 'ship' | 'boss'

/** [file, volume, pitch spread]. Repeated cues get a few percent of random pitch so they do not sound stamped. */
const CUES: Record<Cue, [string, number, number]> = {
  shot: ['shot.wav', .3, .05], hit: ['hit.wav', .5, .08], armor: ['armor.wav', .5, .06],
  reload: ['reload.wav', .55, .03], loaded: ['loaded.wav', .55, .03], hurt: ['hurt.wav', .6, .04],
  interrupt: ['interrupt.wav', .55, 0], bell: ['bell.wav', .5, 0], phase: ['phase.wav', .6, 0],
  win: ['win.wav', .6, 0], charge: ['charge.wav', .5, 0], impact: ['impact.wav', .65, .04],
  crit: ['crit.ogg', .55, .06], kill: ['kill.ogg', .6, .08], combo: ['combo.ogg', .5, 0],
  perfect: ['perfect.ogg', .6, 0], jam: ['jam.ogg', .5, .04], lose: ['lose.ogg', .6, 0],
  explosion: ['explosion.ogg', .7, .06], door: ['door.ogg', .7, 0], whoosh: ['whoosh.ogg', .5, 0],
  click: ['click.ogg', .4, .04], 'intro-alarm-tail': ['intro-alarm-tail.wav', .55, 0]
}
export const CUE_NAMES = Object.keys(CUES) as Cue[]
const MUSIC: Record<Exclude<Track, 'none'>, string> = { ship: 'sounds/music-ship.ogg', boss: 'sounds/music-boss.ogg' }
const MUSIC_VOLUME = .22
const POOL = 8

const pool: Entity[] = []
const beds: { track: Exclude<Track, 'none'>; entity: Entity; volume: number; playing: boolean }[] = []
let siren: Entity
let next = 0, muted = false, musicOn = true, wanted: Track = 'none', level = 1, sirenOn = false

function source() {
  const entity = engine.addEntity()
  // The Explorer only creates an audio source for entities that have a Transform.
  Transform.create(entity)
  return entity
}

export function createAudio() {
  for (let i = 0; i < POOL; i++) pool.push(source())
  for (const track of ['ship', 'boss'] as const) {
    const entity = source()
    AudioSource.create(entity, { audioClipUrl: MUSIC[track], playing: false, loop: true, volume: 0, global: true })
    beds.push({ track, entity, volume: 0, playing: false })
  }
  siren = source()
  AudioSource.create(siren, { audioClipUrl: 'sounds/siren.ogg', playing: false, loop: true, volume: .16, global: true })
}

export function playCue(cue: Cue) {
  if (muted) return
  const [file, volume, spread] = CUES[cue]
  const entity = pool[next++ % pool.length], src = `sounds/${file}`
  AudioSource.createOrReplace(entity, {
    audioClipUrl: src, playing: false, loop: false, global: true, volume,
    pitch: 1 + (Math.random() * 2 - 1) * spread
  })
  // playSound always re-sends the component, so an identical cue on the same entity still retriggers.
  AudioSource.playSound(entity, src)
}

export function setMuted(value: boolean) {
  muted = value
  if (!value) return
  for (const entity of pool) AudioSource.stopSound(entity)
}
export function setMusicEnabled(value: boolean) { musicOn = value }
/** `intensity` scales the bed: quieter under menus and results, full in combat. */
export function setMusic(track: Track, intensity = 1) { wanted = track; level = intensity }
/** Alarm bed for the Overseer's last-stand attack. */
export function setSiren(on: boolean) {
  const play = on && !muted
  if (play === sirenOn) return
  sirenOn = play
  if (play) AudioSource.playSound(siren, 'sounds/siren.ogg')
  else AudioSource.stopSound(siren)
}

export function updateAudio(dt: number) {
  for (const bed of beds) {
    const target = !muted && musicOn && wanted === bed.track ? MUSIC_VOLUME * level : 0
    if (target > 0 && !bed.playing) {
      bed.playing = true
      AudioSource.playSound(bed.entity, MUSIC[bed.track])
    }
    if (!bed.playing) continue
    const volume = Math.abs(target - bed.volume) < .004 ? target : approach(bed.volume, target, 1.6, dt)
    if (volume !== bed.volume) {
      bed.volume = volume
      AudioSource.getMutable(bed.entity).volume = volume
    }
    if (target === 0 && volume === 0) {
      bed.playing = false
      AudioSource.stopSound(bed.entity)
    }
  }
}

export function stopAudio() {
  wanted = 'none'
  setSiren(false)
  for (const entity of pool) AudioSource.stopSound(entity)
  for (const bed of beds) {
    if (!bed.playing) continue
    bed.playing = false
    bed.volume = 0
    AudioSource.getMutable(bed.entity).volume = 0
    AudioSource.stopSound(bed.entity)
  }
}
