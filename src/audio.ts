import { engine, Entity, Transform, AudioSource, AudioAnalysis } from '@dcl/sdk/ecs'
import { approach } from './presentation'
import { VOICE_LINES, VoiceLine, Speaker } from './voice-lines'

/**
 * Five layers share the mix:
 *  - cues: one-shots from a round-robin pool, because an AudioSource holds one clip and a new cue
 *    on the same entity would cut the last one off. A cue with several takes picks one at random.
 *  - voice: one line at a time, queued, with the text exposed for subtitles. Music ducks under it.
 *  - music: three looping beds that crossfade.
 *  - ambience: one room-tone loop per deck.
 *  - alarms: the last-stand siren and the low-vitals heartbeat.
 */
export type Cue =
  | 'shot' | 'hit' | 'armor' | 'reload' | 'loaded' | 'hurt' | 'interrupt' | 'bell' | 'phase' | 'win'
  | 'charge' | 'impact' | 'crit' | 'kill' | 'combo' | 'perfect' | 'jam' | 'lose'
  | 'explosion' | 'door' | 'whoosh' | 'click' | 'hover' | 'intro-alarm-tail'
  | 'roar' | 'boss-death' | 'generator-down' | 'barrage' | 'orb-pop' | 'snarl' | 'combo-max'
  | 'plate' | 'pylon' | 'shield' | 'breach' | 'saucer' | 'drop' | 'downed' | 'beam'
export type Track = 'none' | 'menu' | 'ship' | 'boss'

/** [takes, volume, pitch spread]. Repeated cues get a few percent of random pitch so they do not sound stamped. */
const CUES: Record<Cue, [string[], number, number]> = {
  shot: [['shot-1.ogg', 'shot-2.ogg', 'shot-3.ogg'], .38, .05], hit: [['hit-1.ogg', 'hit-2.ogg'], .5, .08],
  armor: [['armor-1.ogg', 'armor-2.ogg'], .45, .06], reload: [['reload.ogg'], .6, .03], loaded: [['loaded.ogg'], .55, .03],
  hurt: [['hurt-1.ogg', 'hurt-2.ogg'], .7, .04], interrupt: [['interrupt.ogg'], .65, 0], bell: [['alert.ogg'], .5, 0],
  phase: [['phase.ogg'], .75, 0], win: [['win.ogg'], .5, 0], charge: [['charge.ogg'], .5, 0], impact: [['impact.ogg'], .8, .04],
  crit: [['crit-1.ogg'], .55, .06], kill: [['kill-1.ogg', 'kill-2.ogg', 'kill-3.ogg'], .55, .08], combo: [['combo.ogg'], .45, 0],
  perfect: [['perfect.ogg'], .6, 0], jam: [['jam.ogg'], .5, .04], lose: [['lose.ogg'], .55, 0],
  explosion: [['explosion-1.ogg', 'explosion-2.ogg'], .75, .06], door: [['door.ogg'], .7, 0], whoosh: [['whoosh.ogg'], .5, 0],
  click: [['click.ogg'], .4, .04], hover: [['ui-hover.ogg'], .22, .05], 'intro-alarm-tail': [['intro-alarm-tail.wav'], .5, 0],
  roar: [['boss-roar.ogg'], .85, 0], 'boss-death': [['boss-death.ogg'], .85, 0], 'generator-down': [['generator-down.ogg'], .7, 0],
  barrage: [['barrage.ogg'], .6, .03], 'orb-pop': [['orb-pop.ogg'], .55, .08], snarl: [['snarl-1.ogg', 'snarl-2.ogg'], .5, .08],
  'combo-max': [['combo-max.ogg'], .5, 0],
  // The Overseer fight's own events. These borrow existing recordings until the fight gets its own.
  plate: [['explosion-2.ogg'], .7, .05], pylon: [['generator-down.ogg'], .7, .04], shield: [['phase.ogg'], .6, 0],
  breach: [['explosion-1.ogg'], .8, 0], saucer: [['whoosh.ogg'], .6, 0], drop: [['alert.ogg'], .5, .04],
  downed: [['explosion-1.ogg'], .8, .06], beam: [['barrage.ogg'], .75, 0]
}
export const CUE_NAMES = Object.keys(CUES) as Cue[]
/** Every file a cue can play, for the preloader. */
export const CUE_FILES = CUE_NAMES.flatMap(cue => CUES[cue][0].map(file => `sounds/${file}`))
const TRACKS = ['menu', 'ship', 'boss'] as const
const MUSIC: Record<Exclude<Track, 'none'>, string> = { menu: 'sounds/music-menu.ogg', ship: 'sounds/music-ship.ogg', boss: 'sounds/music-boss.ogg' }
const AMBIENCE = ['', 'sounds/amb-bay.ogg', 'sounds/amb-control.ogg', 'sounds/amb-arena.ogg']
const MUSIC_VOLUME = .22, VOICE_VOLUME = 1, AMBIENCE_VOLUME = .42, DUCK = .45
const POOL = 8, QUEUE = 3

const pool: Entity[] = []
const beds: { track: Exclude<Track, 'none'>; entity: Entity; volume: number; playing: boolean }[] = []
let siren: Entity, heart: Entity, room: Entity, speaker: Entity
let next = 0, muted = false, musicOn = true, wanted: Track = 'none', level = 1, duck = 1
let sirenOn = false, heartOn = false, roomTone = 0
let peak = 0, energy = 0
const analysis = { amplitude: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0] }

/** The line being spoken, for the subtitle strip. `left` runs a little past the audio so the text can be read. */
export const voice = { line: '' as VoiceLine | '', text: '', speaker: 'ship' as Speaker, age: 0, left: 0 }
const queue: { line: VoiceLine; delay: number }[] = []

function source() {
  const entity = engine.addEntity()
  // The Explorer only creates an audio source for entities that have a Transform.
  Transform.create(entity)
  return entity
}
function loop(src: string, volume: number) {
  const entity = source()
  AudioSource.create(entity, { audioClipUrl: src, playing: false, loop: true, volume, global: true })
  return entity
}

export function createAudio() {
  for (let i = 0; i < POOL; i++) pool.push(source())
  speaker = source()
  for (const track of TRACKS) {
    const entity = loop(MUSIC[track], 0)
    // The Explorer reports each bed's loudness back to the scene, which lets the lights follow the score.
    AudioAnalysis?.createAudioAnalysis?.(entity)
    beds.push({ track, entity, volume: 0, playing: false })
  }
  siren = loop('sounds/siren.ogg', .4)
  heart = loop('sounds/heartbeat.ogg', .75)
  room = loop(AMBIENCE[1], AMBIENCE_VOLUME)
}

export function playCue(cue: Cue) {
  if (muted) return
  const [files, volume, spread] = CUES[cue]
  const entity = pool[next++ % pool.length], src = `sounds/${files[Math.floor(Math.random() * files.length)]}`
  AudioSource.createOrReplace(entity, {
    audioClipUrl: src, playing: false, loop: false, global: true, volume,
    pitch: 1 + (Math.random() * 2 - 1) * spread
  })
  // playSound always re-sends the component, so an identical cue on the same entity still retriggers.
  AudioSource.playSound(entity, src)
}

/**
 * Speak a recorded line. Lines wait their turn; `delay` holds one back, and `urgent` drops whatever
 * is waiting and cuts in. A muted player still gets the subtitle.
 */
export function say(line: VoiceLine, delay = 0, urgent = false) {
  if (urgent) { queue.length = 0; voice.left = 0 }
  if (voice.line === line || queue.some(q => q.line === line)) return
  if (queue.length >= QUEUE) queue.shift()
  queue.push({ line, delay })
}
function speak(line: VoiceLine) {
  const data = VOICE_LINES[line], src = `sounds/${line}.ogg`
  voice.line = line; voice.text = data.text; voice.speaker = data.speaker; voice.age = 0; voice.left = data.seconds + .6
  if (muted) return
  AudioSource.createOrReplace(speaker, { audioClipUrl: src, playing: false, loop: false, global: true, volume: VOICE_VOLUME })
  AudioSource.playSound(speaker, src)
}
export function stopVoice() {
  queue.length = 0
  if (voice.line !== '' && AudioSource.getOrNull(speaker)) AudioSource.stopSound(speaker)
  voice.line = ''; voice.left = 0
}

export function setMuted(value: boolean) {
  muted = value
  if (!value) return
  for (const entity of pool) AudioSource.stopSound(entity)
  if (AudioSource.getOrNull(speaker)) AudioSource.stopSound(speaker)
}
export function setMusicEnabled(value: boolean) { musicOn = value }
/** `intensity` scales the bed: quieter under menus and results, full in combat. */
export function setMusic(track: Track, intensity = 1) { wanted = track; level = intensity }
function setLoop(entity: Entity, src: string, was: boolean, on: boolean) {
  const play = on && !muted
  if (play !== was) { if (play) AudioSource.playSound(entity, src); else AudioSource.stopSound(entity) }
  return play
}
/** Alarm bed for the Overseer's last-stand attack. */
export function setSiren(on: boolean) { sirenOn = setLoop(siren, 'sounds/siren.ogg', sirenOn, on) }
/** A slow heartbeat while the player is close to death. */
export function setHeartbeat(on: boolean) { heartOn = setLoop(heart, 'sounds/heartbeat.ogg', heartOn, on) }
/** Room tone for deck 1-3; 0 is silence. */
export function setAmbience(deck: number) {
  const want = muted ? 0 : deck
  if (want === roomTone) return
  roomTone = want
  if (want === 0) { AudioSource.stopSound(room); return }
  AudioSource.createOrReplace(room, { audioClipUrl: AMBIENCE[want], playing: false, loop: true, volume: AMBIENCE_VOLUME, global: true })
  AudioSource.playSound(room, AMBIENCE[want])
}
/** How loud the score is right now, 0-1, measured by the Explorer. Stays 0 where analysis is unavailable. */
export function musicEnergy() { return energy }

export function updateAudio(dt: number) {
  // Voice: count down the current line, then start the next one that is due.
  if (voice.line !== '') {
    voice.age += dt; voice.left -= dt
    if (voice.left <= 0) voice.line = ''
  }
  for (const q of queue) q.delay -= dt
  if (voice.line === '' && queue.length > 0 && queue[0].delay <= 0) speak(queue.shift()!.line)
  duck = approach(duck, voice.line !== '' && voice.left > .6 ? DUCK : 1, 6, dt)

  let live: Entity | undefined
  for (const bed of beds) {
    const target = !muted && musicOn && wanted === bed.track ? MUSIC_VOLUME * level * duck : 0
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
    if (target > 0) live = bed.entity
  }
  // Loudness is reported on whatever scale the client uses, so follow its own recent peak.
  let amplitude = 0
  if (live !== undefined && AudioAnalysis?.tryReadIntoView?.(live, analysis)) amplitude = analysis.amplitude
  peak = Math.max(amplitude, peak - peak * .25 * dt)
  energy = approach(energy, peak > 1e-5 ? amplitude / peak : 0, amplitude / (peak + 1e-5) > energy ? 30 : 5, dt)
}

export function stopAudio() {
  wanted = 'none'
  setSiren(false); setHeartbeat(false); setAmbience(0); stopVoice()
  for (const entity of pool) AudioSource.stopSound(entity)
  for (const bed of beds) {
    if (!bed.playing) continue
    bed.playing = false
    bed.volume = 0
    AudioSource.getMutable(bed.entity).volume = 0
    AudioSource.stopSound(bed.entity)
  }
}
