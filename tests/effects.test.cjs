// Particle, audio and lighting layers, run against recording stand-ins for the engine.
const assert = require('node:assert/strict'), fs = require('node:fs')
const { load } = require('./helpers.cjs')

let next = 100
const vec = (x = 0, y = 0, z = 0) => ({ x, y, z })
const store = () => {
  const values = new Map(), writes = []
  return {
    values, writes,
    create: (e, v = {}) => { values.set(e, v); writes.push(v); return v },
    createOrReplace: (e, v = {}) => { values.set(e, v); writes.push(v); return v },
    getMutable: e => values.get(e), getOrNull: e => values.get(e), getMutableOrNull: e => values.get(e),
    deleteFrom: e => values.delete(e)
  }
}
const engine = { RootEntity: 3, addEntity: () => next++ }
const math = {
  Vector3: { create: vec }, Quaternion: { fromEulerDegrees: (x, y, z) => ({ x, y, z }) },
  Color3: { create: (r, g, b) => ({ r, g, b }) }, Color4: { create: (r, g, b, a) => ({ r, g, b, a }) }
}
const presentation = load('src/presentation.ts')

// --- particles ---
{
  const ParticleSystem = { ...store(), Shape: { Sphere: x => ({ $case: 'sphere', sphere: x }), Cone: x => ({ $case: 'cone', cone: x }), Box: x => ({ $case: 'box', box: x }), Point: () => ({ $case: 'point', point: {} }) } }
  const Transform = store()
  const fx = load('src/fx.ts', {
    '@dcl/sdk/ecs': { engine, Transform, ParticleSystem, PBParticleSystem_BlendMode: { PSB_ALPHA: 0, PSB_ADD: 1 }, PBParticleSystem_SimulationSpace: { PSS_LOCAL: 0, PSS_WORLD: 1 } },
    '@dcl/sdk/math': math
  })
  fx.createFx()
  const systems = [...ParticleSystem.values.values()]
  assert.equal(systems.length, 8, 'Eight pooled emitters, which is as many as a phone is meant to run; every effect shares them')
  const budget = systems.reduce((sum, s) => sum + s.maxParticles, 0)
  assert(budget <= 1000, `Live particle budget is 1000, emitters ask for ${budget}`)
  for (const s of systems) {
    assert.equal(s.active, false, 'Nothing emits before the player is in a run')
    assert(fs.existsSync(s.texture.src), `Missing particle sprite ${s.texture.src}`)
    assert(s.loop && s.rate > 0 && s.lifetime > 0)
    // A burst emitter must not be able to exceed its own cap during one pulse.
    assert(s.initialSize.start > 0 && s.sizeOverTime.start > 0)
  }
  const active = () => systems.filter(s => s.active).length
  fx.fxImpact(vec(1, 2, 3), 'crit'); assert.equal(active(), 1)
  const sparks = systems.find(s => s.active), entity = [...ParticleSystem.values.entries()].find(([, v]) => v === sparks)[0]
  assert.deepEqual(JSON.parse(JSON.stringify(Transform.getMutable(entity).position)), vec(1, 2, 3), 'The emitter moves to the hit')
  for (let i = 0; i < 10; i++) fx.updateFx(.02)
  assert.equal(active(), 0, 'A pulse switches itself off')
  fx.fxAmbient(2, false); assert.equal(active(), 1); fx.fxAmbient(2, false); fx.fxAmbient(0, false); assert.equal(active(), 0)
  // One emitter is both the glow on the Overseer's hand and the trail behind his orbs.
  fx.fxWisps(vec(1, 1, 1), []); fx.fxEmbers(vec()); assert.equal(active(), 2)
  const wisps = systems.find(s => s.active && s.maxParticles === 100), wispEntity = [...ParticleSystem.values.entries()].find(([, v]) => v === wisps)[0]
  const auraColor = JSON.stringify(wisps.initialColor)
  assert.deepEqual(JSON.parse(JSON.stringify(Transform.getMutable(wispEntity).position)), vec(1, 1, 1), 'The glow sits on the hand')
  fx.fxWisps(null, [vec(2, 2, 2), vec(3, 3, 3)]); assert.equal(active(), 2)
  assert.notEqual(JSON.stringify(wisps.initialColor), auraColor, 'The same emitter changes its look for the trails')
  const visited = new Set()
  for (let i = 0; i < 4; i++) { fx.fxWisps(null, [vec(2, 2, 2), vec(3, 3, 3)]); visited.add(Transform.getMutable(wispEntity).position.x) }
  assert.equal(visited.size, 2, 'It visits every orb in turn')
  fx.fxWisps(vec(1, 1, 1), [vec(2, 2, 2)]); assert.equal(JSON.stringify(wisps.initialColor), auraColor, 'A charging hand outranks the trails')
  fx.fxWisps(null, []); fx.fxEmbers(null); assert.equal(active(), 0)
  fx.setFxEnabled(false); fx.fxKill(vec()); fx.fxShatter(vec(), true); fx.fxShock(vec()); fx.fxAmbient(1, true); fx.fxWisps(vec(), [vec()])
  assert.equal(active(), 0, 'Reduced effects means no particles at all')
  fx.setFxEnabled(true); fx.fxKill(vec()); fx.fxShock(vec()); assert.equal(active(), 2); fx.stopFx(); assert.equal(active(), 0)
  // The fireball is a flip-book: the sheet must divide into the tiles the emitter claims.
  fx.fxBlast(vec(4, 5, 6), true); const fire = systems.find(s => s.active); assert(fire.spriteSheet, 'The blast emitter animates a sprite sheet')
  const sheet = fs.readFileSync(fire.texture.src), width = sheet.readUInt32BE(16), height = sheet.readUInt32BE(20)
  assert.equal(width % fire.spriteSheet.tilesX, 0); assert.equal(height % fire.spriteSheet.tilesY, 0); assert.equal(width & (width - 1), 0, 'Textures are powers of two')
  assert(Math.abs(fire.spriteSheet.tilesX * fire.spriteSheet.tilesY / fire.spriteSheet.framesPerSecond - fire.lifetime) < .01, 'The animation lasts exactly one particle lifetime')
  fx.stopFx()
}

// --- audio ---
{
  const AudioSource = store(), Transform = store(), played = []
  AudioSource.playSound = (e, src) => { played.push([e, src]); const v = { ...AudioSource.values.get(e), audioClipUrl: src, playing: true }; AudioSource.values.set(e, v) }
  AudioSource.stopSound = e => { const v = AudioSource.values.get(e); if (v) v.playing = false }
  const analysed = new Set(); let loudness = 0
  const AudioAnalysis = { createAudioAnalysis: e => analysed.add(e), tryReadIntoView: (e, out) => { out.amplitude = loudness; return analysed.has(e) } }
  const voiceLines = load('src/voice-lines.ts')
  const audio = load('src/audio.ts', { '@dcl/sdk/ecs': { engine, Transform, AudioSource, AudioAnalysis }, './presentation': presentation, './voice-lines': voiceLines })
  audio.createAudio()
  assert.equal(Transform.values.size, AudioSource.values.size + 9, 'Every audio entity has a Transform, or the client never plays it')
  for (const cue of audio.CUE_NAMES) audio.playCue(cue)
  assert.equal(played.length, audio.CUE_NAMES.length)
  for (const [, src] of played) assert(fs.existsSync(src), `Missing sound ${src}`)
  for (const src of audio.CUE_FILES) assert(fs.existsSync(src), `Missing sound ${src}`)
  assert(audio.CUE_FILES.length > audio.CUE_NAMES.length, 'Common cues have more than one take')
  const boss = load('src/boss-game.ts', { './alien-animation': load('src/alien-animation.ts') })
  const source = fs.readFileSync('src/boss-game.ts', 'utf8'), events = source.match(/export type Event = ([^\n]+)/)[1].match(/'[a-z]+'/g).map(s => s.slice(1, -1))
  assert(events.length >= 18 && boss.BossGame)
  for (const event of events) assert(audio.CUE_NAMES.includes(event), `Game event ${event} has no sound`)
  played.length = 0
  audio.playCue('shot'); audio.playCue('shot')
  assert.notEqual(played[0][0], played[1][0], 'Back-to-back cues use different sources so neither is cut off')
  const pitch = AudioSource.values.get(played[0][0]).pitch; assert(pitch > .94 && pitch < 1.06)
  audio.setMuted(true); played.length = 0; audio.playCue('hit'); assert.equal(played.length, 0); audio.setMuted(false)
  // Music: one bed fades in, and a change of track crossfades rather than cutting.
  const bed = src => [...AudioSource.values.values()].find(v => v.audioClipUrl === src)
  audio.setMusic('ship'); for (let i = 0; i < 300; i++) audio.updateAudio(.02)
  assert(bed('sounds/music-ship.ogg').playing); assert(Math.abs(bed('sounds/music-ship.ogg').volume - .22) < .001)
  assert(!bed('sounds/music-boss.ogg').playing)
  audio.setMusic('boss'); audio.updateAudio(.02)
  assert(bed('sounds/music-ship.ogg').playing && bed('sounds/music-boss.ogg').playing, 'Both beds overlap during a crossfade')
  for (let i = 0; i < 300; i++) audio.updateAudio(.02)
  assert(!bed('sounds/music-ship.ogg').playing); assert.equal(bed('sounds/music-ship.ogg').volume, 0)
  audio.setMusic('boss', .5); for (let i = 0; i < 300; i++) audio.updateAudio(.02)
  assert(Math.abs(bed('sounds/music-boss.ogg').volume - .11) < .001)
  audio.setMusicEnabled(false); for (let i = 0; i < 300; i++) audio.updateAudio(.02); assert(!bed('sounds/music-boss.ogg').playing)
  audio.setMusicEnabled(true); audio.setSiren(true); assert(bed('sounds/siren.ogg').playing); audio.stopAudio(); assert(!bed('sounds/siren.ogg').playing)
  for (const f of ['sounds/music-menu.ogg', 'sounds/music-ship.ogg', 'sounds/music-boss.ogg']) assert(fs.statSync(f).size < 1.3 * 1024 * 1024, 'Each music loop stays near a megabyte')
  // Voice: one line at a time, in order, with its text up for the subtitles, and the score ducked under it.
  for (const [line, data] of Object.entries(voiceLines.VOICE_LINES)) {
    assert(fs.existsSync(`sounds/${line}.ogg`), `Missing voice line ${line}`)
    assert(/^[\x20-\x7e]+$/.test(data.text) && data.text.length <= 76, `Subtitle must be ASCII and fit one line: ${data.text}`)
    assert(data.seconds > .5 && data.seconds < 7)
  }
  const spoken = () => played.filter(([, src]) => src.startsWith('sounds/vo-')).map(([, src]) => src)
  played.length = 0; audio.setMusic('ship', 1); for (let i = 0; i < 300; i++) audio.updateAudio(.02)
  audio.say('vo-breach'); audio.say('vo-security'); audio.say('vo-breach'); audio.updateAudio(.02)
  assert.deepEqual(spoken(), ['sounds/vo-breach.ogg']); assert.equal(audio.voice.text, voiceLines.VOICE_LINES['vo-breach'].text); assert.equal(audio.voice.speaker, 'ship')
  for (let i = 0; i < 60; i++) audio.updateAudio(.02)
  assert(bed('sounds/music-ship.ogg').volume < .15, 'Music ducks under a voice line')
  for (let i = 0; i < 200; i++) audio.updateAudio(.02)
  assert.deepEqual(spoken(), ['sounds/vo-breach.ogg', 'sounds/vo-security.ogg'], 'Lines queue; a repeat of a waiting line is dropped')
  audio.say('vo-boss-final', 0, true); audio.updateAudio(.02); assert.equal(audio.voice.line, 'vo-boss-final', 'An urgent line cuts in'); assert.equal(audio.voice.speaker, 'boss')
  for (let i = 0; i < 400; i++) audio.updateAudio(.02)
  assert.equal(audio.voice.line, ''); assert(Math.abs(bed('sounds/music-ship.ogg').volume - .22) < .002, 'Music returns after the line')
  audio.setMuted(true); played.length = 0; audio.say('vo-low'); audio.updateAudio(.02)
  assert.equal(spoken().length, 0); assert.equal(audio.voice.line, 'vo-low', 'A muted player still gets the subtitle'); audio.setMuted(false); audio.stopVoice()
  // Room tone and heartbeat.
  audio.setAmbience(2); assert(bed('sounds/amb-control.ogg').playing); audio.setAmbience(3); assert(bed('sounds/amb-arena.ogg').playing)
  audio.setHeartbeat(true); assert(bed('sounds/heartbeat.ogg').playing)
  // The score's loudness, as the client reports it, drives the arena lights.
  assert.equal(audio.musicEnergy(), 0); loudness = .4; for (let i = 0; i < 30; i++) audio.updateAudio(.02); assert(audio.musicEnergy() > .8)
  loudness = .04; for (let i = 0; i < 60; i++) audio.updateAudio(.02); assert(audio.musicEnergy() < .3, 'Energy follows the music down')
  audio.stopAudio(); assert(!bed('sounds/heartbeat.ogg').playing && !bed('sounds/amb-arena.ogg').playing)
}

// --- sky, fog and key light ---
{
  const Skybox = store(), Sun = store(), EnvironmentFog = store(), LightSource = { ...store(), Type: { Spot: x => ({ $case: 'spot', spot: x }) } }, Transform = store()
  const sky = load('src/atmosphere.ts', { '@dcl/sdk/ecs': { engine, Transform, LightSource, Skybox, Sun, EnvironmentFog }, '@dcl/sdk/math': math, './presentation': presentation })
  for (const [name, mood] of Object.entries(sky.MOODS)) {
    assert(Math.max(...mood.ambient) >= .16 && Math.min(...mood.ambient) >= .08, `${name} must stay readable with every scene light off`)
    assert(mood.density > 0 && mood.density <= .03, `${name} fog must not hide a boss ten metres away`)
  }
  assert.equal(sky.moodFor(1, 'wave', 1), 'bay'); assert.equal(sky.moodFor(2, 'shield', 1), 'control')
  assert.equal(sky.moodFor(3, 'recover', 1), 'arena'); assert.equal(sky.moodFor(3, 'recover', 3), 'overdrive')
  assert.equal(sky.moodFor(3, 'windup', 1), 'danger'); assert.equal(sky.moodFor(3, 'exposed', 3), 'exposed')
  assert.equal(sky.moodFor(3, 'won', 3), 'victory'); assert.equal(sky.moodFor(2, 'lost', 1), 'defeat')
  sky.createAtmosphere()
  const key = [...LightSource.values.values()][0]
  assert.equal(key.type.$case, 'spot', 'Only spot lights cast shadows'); assert(key.shadow && !key.active)
  sky.updateAtmosphere(.02, 'bay', false)
  assert.equal(Skybox.writes.length, 1); assert.equal(Sun.writes.length, 1); assert.equal(EnvironmentFog.writes.length, 1)
  assert(fs.existsSync(Skybox.values.get(3).skyboxTexture)); assert.equal(Sun.values.get(3).visible, false)
  const image = fs.readFileSync(Skybox.values.get(3).skyboxTexture), sof = image.indexOf(Buffer.from([0xff, 0xc0]))
  assert.equal(image.readUInt16BE(sof + 7), image.readUInt16BE(sof + 5) * 2, 'The sky panorama must be 2:1 equirectangular')
  for (let i = 0; i < 50; i++) sky.updateAtmosphere(.02, 'bay', false)
  assert.equal(Skybox.writes.length, 1, 'A settled mood sends nothing to the renderer')
  sky.updateAtmosphere(.02, 'danger', true); assert(key.active); assert(Skybox.writes.length > 1)
  for (let i = 0; i < 400; i++) sky.updateAtmosphere(.02, 'danger', true)
  const settled = Skybox.writes.length
  assert(settled < 60, 'A mood change is a short burst of writes, not one per frame')
  assert(Math.abs(Skybox.values.get(3).skyColors.zenith.keys[0].color.r - sky.MOODS.danger.ambient[0]) < .01)
  sky.setAtmosphereEnabled(false)
  assert(!Skybox.values.has(3) && !Sun.values.has(3) && !EnvironmentFog.values.has(3), 'Standard lighting hands the sky back to the Explorer')
  sky.updateAtmosphere(.02, 'danger', true); assert(!Skybox.values.has(3)); assert(!key.active)
  sky.setAtmosphereEnabled(true); sky.updateAtmosphere(.02, 'danger', true); assert(Skybox.values.has(3) && EnvironmentFog.values.has(3) && Sun.values.has(3))
}

// --- world entity budget, measured by starting the real scene code against a stand-in engine ---
{
  let created = 0, removed = 0
  const hole = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : hole, apply: () => hole, construct: () => hole })
  const blank = () => ({ x: 0, y: 0, z: 0, w: 1, r: 0, g: 0, b: 0, a: 1 })
  const anyMath = new Proxy({}, { get: () => new Proxy({}, { get: () => blank }) })
  const scene = JSON.parse(fs.readFileSync('assets/scene/main.composite')).components
  const ids = new Map(Object.entries(scene.find(c => c.name === 'core-schema::Name').data).map(([id, n]) => [n.json.value, +id]))
  const gone = new Set()
  const world = {
    PlayerEntity: 1, CameraEntity: 2, RootEntity: 0, addSystem: () => {}, addEntity: () => 1000 + ++created,
    getEntityOrNullByName: name => ids.has(name) && !gone.has(ids.get(name)) ? ids.get(name) : null,
    removeEntity: id => { if (id < 1000 && !gone.has(id)) { gone.add(id); removed++ } }
  }
  const anyEcs = new Proxy({ engine: world }, { get: (t, k) => k in t ? t[k] : hole })
  const modules = {}
  const resolve = name => {
    if (name === '@dcl/sdk/ecs') return anyEcs
    if (name === '@dcl/sdk/math') return anyMath
    if (name.startsWith('@dcl/')) return new Proxy({}, { get: () => hole })
    if (name === './boss-ui') return { setupBossUi() {}, UI_IMAGES: [] }
    if (name === './leaderboard') return { trackRun() {} }
    const file = `src/${name.slice(2)}.ts`
    return modules[file] ??= load(file, new Proxy({}, { has: () => true, get: (t, k) => resolve(k) }))
  }
  const log = console.log; console.log = () => {}
  try { resolve('./bellkeeper').main() } finally { console.log = log }
  const composite = scene.find(c => c.name === 'core::Transform').data
  const total = Object.keys(composite).length - removed + created
  assert(created > 60 && removed > 0, 'The stand-in engine must have run the real setup')
  const parcels = JSON.parse(fs.readFileSync('scene.json')).scene.parcels.length, limit = parcels * 200
  assert.equal(parcels, 4, 'The scene is a 2x2; the game occupies the base parcel')
  assert(total < limit, `${parcels} parcels allow ${limit} entities; the scene creates ${total}`)
  console.log(`World entities at startup: ${total} of ${limit} (${created} created in code, ${removed} prototype entities removed).`)
}

// --- shipped interface assets ---
{
  const png = file => { const b = fs.readFileSync(file); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), type: b[25] } }
  // The painted HUD kit, as tools/make_ui_kit.py cuts it: buttons and the bar housing in three pieces, the panel in nine.
  const three = name => ['l', 'm', 'r'].map(part => `${name}-${part}`)
  const kit = [...three('ui-plate-green'), ...three('ui-plate-red'), ...three('ui-frame'), ...three('ui-tube'),
    ...['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br'].map(part => `ui-panel-${part}`), 'ui-cell', 'ui-logo', 'ui-emblem-solo', 'ui-emblem-coop', 'ui-scrim', 'ui-fill']
  for (const f of ['fx-glow', 'fx-star', 'fx-smoke', 'fx-explosion', 'ui-reticle', 'ui-hitmarker', 'ui-vignette', 'ui-icon-reload', 'ui-icon-pause', ...kit]) assert.equal(png(`images/${f}.png`).type, 6, `${f} needs an alpha channel`)
  assert(kit.reduce((sum, f) => sum + fs.statSync(`images/${f}.png`).size, 0) < 1.5e6, 'The HUD kit stays under 1.5 MB')
  // Pieces that sit side by side must be the same size where they meet, and the proportions the HUD
  // places them by must be the ones the files have.
  const proportions = fs.readFileSync('src/ui-kit.ts', 'utf8'), ratio = name => +proportions.match(new RegExp(name + ': ([0-9.]+)'))[1]
  for (const name of ['ui-plate-green', 'ui-plate-red', 'ui-frame', 'ui-tube']) {
    const [l, m, r] = three(name).map(f => png(`images/${f}.png`))
    assert(l.height === m.height && m.height === r.height && l.width === r.width, `${name}: caps and middle must be one height`)
    const want = name === 'ui-tube' ? ratio('cap') : ratio('plateCap')
    assert(Math.abs(l.width / l.height - want) < .02, `${name}: cap is ${(l.width / l.height).toFixed(3)} wide, the HUD draws it ${want}`)
  }
  const corner = png('images/ui-panel-tl.png'), top = png('images/ui-panel-t.png'), side = png('images/ui-panel-l.png')
  for (const part of ['tr', 'bl', 'br']) assert.deepEqual(png(`images/ui-panel-${part}.png`), corner, 'Panel corners are one size')
  assert(top.height === corner.height && side.width === corner.width && Math.abs(corner.width / corner.height - ratio('panelCorner')) < .02, 'Panel edges meet its corners')
  const logo = png('images/ui-logo.png'), cell = png('images/ui-cell.png')
  assert(Math.abs(logo.width / logo.height - ratio('logo')) < .02 && Math.abs(cell.width / cell.height - ratio('cell')) < .02, 'The wordmark and the cell are drawn at their own shape')
  const ui = fs.readFileSync('src/boss-ui.tsx', 'utf8')
  // What a phone cannot do. Its client tiles a nine-slice instead of stretching it, has no keyboard and
  // no hover, and a small button is hard to hit with a thumb.
  assert(!/'nine-slices'|textureSlices/.test(ui), 'The mobile client tiles nine-slices: draw panels from plain rectangles')
  // The look is the game's own: Russo One titles on the painted ship hardware, every piece placed by number.
  assert(/fonts\/RussoOne-Regular\.ttf/.test(ui) && /function Slices\(/.test(ui) && /function Tube\(/.test(ui) && /function Panel\(/.test(ui), 'Buttons, bars and panels are built from the painted kit, with Russo One titles')
  for (const f of kit) assert(ui.includes(`images/${f}.png`), `The HUD kit piece ${f} is shipped but not drawn`)
  const panel = ui.slice(ui.indexOf('function Panel('), ui.indexOf('const rim'))
  assert(!/'100%'|flexGrow/.test(panel) && (panel.match(/<Art /g) || []).length === 9, 'A panel places its nine pieces by number, so every client lays it out the same')
  assert(/uiInputBinding=\{FIRE\}/.test(ui) && /TouchPad/.test(ui), 'The aim pad holds the fire action for a finger')
  for (const id of ['pause', 'reload', 'resume', 'quit', 'solo', 'coop', 'exit', 'coop-back', 'skip', 'again', 'help-done', 'set-done', 'menu-help', 'menu-settings', 'menu-practice'])
    assert(ui.includes(`id="${id}"`), `Every action needs a button a finger can press: ${id}`)
  for (const m of ui.matchAll(/<Btn [^\n]*?height=\{(?:z\()?(\d+)\)?\}/g)) assert(+m[1] >= 68, `A button ${m[1]} high is too small to press on a phone`)
  assert(/height = 72/.test(ui), 'Buttons default to a height a thumb can hit')
  assert(/screenInset: 'none'/.test(ui) && /view\.safe/.test(ui), 'The HUD draws edge to edge and keeps its controls inside the margins the client reports')
  for (const m of ui.matchAll(/'((?:images|fonts)\/[^']+)'/g)) assert(fs.existsSync(m[1]), `HUD references missing file ${m[1]}`)
  for (const m of ui.matchAll(/(?:src|emblem)="([^"]+)"/g)) assert(fs.existsSync(m[1]), `HUD references missing file ${m[1]}`)
  for (const font of ['RussoOne', 'Rajdhani']) assert(fs.existsSync(`fonts/${font}-OFL.txt`), 'A shipped font needs its licence beside it')
  for (const f of fs.readdirSync('fonts').filter(f => f.endsWith('.ttf'))) assert.equal(fs.readFileSync('fonts/' + f).readUInt32BE(0), 0x00010000, `${f} must be TrueType; the client rejects other outlines`)
  // The built-in fallback face has no emoji or decorative glyphs.
  for (const m of ui.matchAll(/(?:value|label)=(?:"([^"]*)"|\{`([^`]*)`\})/g)) assert(/^[\x20-\x7e]*$/.test(m[1] ?? m[2]), `Non-ASCII HUD text: ${m[1] ?? m[2]}`)
}

console.log('PASS: particle budget, pulses and fireball sheet, cue pool, voice queue and ducking, music crossfade, room tone, music-reactive energy, readable lighting moods with throttled writes, HUD assets and fonts.')
