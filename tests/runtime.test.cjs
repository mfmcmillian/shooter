// Runs the compiled scene (bin/index.js) with the real SDK engine that is bundled inside it, against
// stand-in ~system modules, and plays the whole route. The other tests replace the engine with stubs,
// so they cannot see what the real one rejects: one Transform without a rotation made every frame
// throw while serializing, and the Explorer then showed an empty parcel.
//
// It also works out where the Explorer will draw every model. The Explorer mirrors a model's X axis,
// so a model built in room coordinates and placed at the origin lands outside the parcel and is not
// drawn: that left the command deck an empty box, and the capture bay without its wall dressing.
//
// It tests whatever is in bin/index.js, so `npm test` builds first.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm')

const bundle = 'bin/index.js'
const { SAUCER_HOVER } = require('./helpers.cjs').load('src/boss-game.ts', { './alien-animation': require('./helpers.cjs').load('src/alien-animation.ts') })
assert(fs.existsSync(bundle), 'bin/index.js is missing: run `npm run build` first')

function scene(drive, platform = 'desktop') {
  let code = fs.readFileSync(bundle, 'utf8')
  const swap = (from, to) => { assert(code.includes(from), 'The bundle no longer contains: ' + from); code = code.split(from).join(to) }
  // One probe per frame reports the game state and hands over the engine.
  if (!drive) swap('inputSystem.isPressed(InputAction.IA_POINTER)', '(__probe(game, view, engine, Transform2, GltfContainer2), inputSystem.isPressed(InputAction.IA_POINTER))')
  if (drive) {
    // The scene's own input reads go to a table the test fills in, and the player and camera get the
    // components the Explorer would have given them.
    for (const k of ['IA_SECONDARY', 'IA_PRIMARY', 'IA_ACTION_3', 'IA_ACTION_4', 'IA_ACTION_5']) swap(`inputSystem.isTriggered(InputAction.${k}, PointerEventType.PET_DOWN)`, `__input.triggered.has("${k}")`)
    swap('inputSystem.isPressed(InputAction.IA_POINTER)', '(__probe(game, view, engine, Transform2, GltfContainer2), __input.pressed.has("IA_POINTER"))')
    swap('const player = Transform2.getOrNull(engine.PlayerEntity)?.position;', 'if (!Transform2.has(engine.PlayerEntity)) Transform2.create(engine.PlayerEntity, { position: { x: 8, y: .25, z: 1 } }); const player = Transform2.getOrNull(engine.PlayerEntity)?.position;')
    swap('PointerLock2.getMutable(engine.CameraEntity)', 'PointerLock2.getOrCreateMutable(engine.CameraEntity)')
  }
  const run = { input: { triggered: new Set(), pressed: new Set() }, frame: 0, seen: new Set(), errors: [], sent: 0, game: null }
  const other = () => new Proxy({}, { get: () => async () => ({}) })
  const systems = {
    '~system/EngineApi': {
      crdtSendToRenderer: async ({ data }) => { run.sent += data.length; return { data: [] } },
      crdtGetState: async () => ({ hasEntities: true, data: [new Uint8Array(fs.readFileSync('main.crdt'))] }),
      subscribe: async () => ({}), unsubscribe: async () => ({}), sendBatch: async () => ({ events: [] }),
      isServer: async () => ({ isServer: false })
    },
    '~system/Runtime': {
      getRealm: async () => ({ realmInfo: { baseUrl: 'http://localhost:8000', realmName: 'LocalPreview', networkId: 0, commsAdapter: '', isPreview: true } }),
      getWorldTime: async () => ({ seconds: 0 }),
      readFile: async ({ fileName }) => ({ content: new Uint8Array(fs.readFileSync(fileName)), hash: 'x' }),
      getSceneInformation: async () => ({ urn: 'x', content: [], metadataJson: fs.readFileSync('scene.json', 'utf8'), baseUrl: 'http://localhost:8000/content/contents/' }),
      getExplorerInformation: async () => ({ agent: 'stand-in', platform, configurations: {} })
    },
    '~system/CommunicationsController': { sendBinary: async () => ({ data: [] }), send: async () => ({}) },
    '~system/UserIdentity': { getUserData: async () => ({ data: { userId: '0xstandin', displayName: 'Stand-in', hasConnectedWeb3: false, version: 1 } }) }
  }
  const module_ = { exports: {} }
  const sandbox = {
    module: module_, exports: module_.exports, require: name => systems[name] ?? other(),
    console: { log() {}, info() {}, debug() {}, warn() {}, error: (...a) => run.errors.push(a.map(String).join(' ')) },
    fetch: async () => { throw new Error('no network') }, WebSocket: function () {}, setImmediate, queueMicrotask,
    Uint8Array, TextEncoder, TextDecoder, Date, Math, JSON, Promise,
    __input: run.input,
    __probe: (game, view, engine, Transform, Gltf) => {
      run.game = game; run.view = view; run.ecs = { engine, Transform, Gltf }; run.seen.add(`${game.room}:${game.state}`)
      if (!drive) return
      // The stand-in player holds the trigger at the middle of the screen. That clears the guards; the
      // generators and the Overseer's fight are then worked through the game's own rules.
      view.aimX = .5; view.aimY = .5
      const fire = target => { game.cooldown = 0; game.reloadLeft = 0; game.ammo = Math.max(game.ammo, 1); game.shoot(target) }
      if (game.state === 'shield' && run.frame % 12 === 0) fire(`generator:${(run.frame / 12) % 2}`)
      if (game.room === 3 && !run.lose) {
        game.health = Math.max(game.health, 60)
        // Ten shots a second at whatever the fight asks for. Every other strike is left to land, every
        // beam is left to fire, the second saucer is left to deliver its guard and the first shield
        // stands until he has thrown plasma from behind it, and in act 2 he is not punished until his
        // beam has fired, so all of it is drawn.
        const orb = game.debris.findIndex(d => d.active), guard = game.enemies.findIndex(e => e.active)
        const target = orb >= 0 ? orb : guard >= 0 ? `skull:${guard}` : game.saucers[0].active ? 'saucer:0'
          : game.shielded ? (run.seen.has('3:barrage') ? `pylon:${game.pylons.findIndex(h => h > 0)}` : 'body')
          : game.state === 'windup' ? (game.attack % 2 === 0 ? game.weak : 'body') : game.state === 'beam' ? 'body'
          : game.phase === 1 && game.vulnerable && game.plates.some(h => h > 0) ? `plate:${game.plates.findIndex(h => h > 0)}`
          : game.phase === 3 ? 'core' : game.phase === 2 && !run.seen.has('3:sweep') ? null : 'head'
        if (run.frame % 3 === 0) fire(target)
        if (game.saucers[1].active && game.saucers[1].age > 2.5 && !run.hover) run.hover = drawn(run.ecs).filter(m => m.src === 'models/observation/ufo.glb').sort((a, b) => a.lo[2] - b.lo[2])[1]
        if (game.enemies.some(e => e.active)) run.deckGuards = true
      }
    }
  }
  sandbox.globalThis = sandbox; sandbox.self = sandbox
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox, { filename: bundle })
  run.exports = module_.exports
  return run
}

// --- where the Explorer draws each model ---
// 4x4 matrices, column-major.
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o }
const trs = (t = [0, 0, 0], [x, y, z, w] = [0, 0, 0, 1], [sx, sy, sz] = [1, 1, 1]) => [
  (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
  2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
  2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1]
const MIRROR_X = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const models = {}
/** The eight corners of every mesh's bounding box, in the model's own glTF coordinates. */
function corners(src) {
  if (models[src]) return models[src]
  const b = fs.readFileSync(src), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))), out = []
  const walk = (i, parent) => {
    const n = j.nodes[i], m = mul(parent, n.matrix ?? trs(n.translation, n.rotation, n.scale))
    if (n.mesh !== undefined) for (const p of j.meshes[n.mesh].primitives) {
      const a = j.accessors[p.attributes.POSITION]
      for (const x of [a.min[0], a.max[0]]) for (const y of [a.min[1], a.max[1]]) for (const z of [a.min[2], a.max[2]])
        out.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]])
    }
    for (const c of n.children ?? []) walk(c, m)
  }
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, trs())
  return models[src] = out
}
/** Every model in the scene with the box the Explorer draws it in: scene coordinates, [min, max]. */
function drawn({ engine, Transform, Gltf }) {
  const out = []
  for (const [entity, gltf] of engine.getEntitiesWith(Gltf)) {
    const chain = []
    for (let e = entity; e; ) { const t = Transform.getOrNull(e); if (!t) break; chain.unshift(t); e = t.parent }
    let m = trs()
    for (const t of chain) m = mul(m, trs([t.position.x, t.position.y, t.position.z], [t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w], [t.scale.x, t.scale.y, t.scale.z]))
    m = mul(m, MIRROR_X)
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (const [x, y, z] of corners(gltf.src)) {
      const v = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]) }
    }
    out.push({ src: gltf.src, lo, hi })
  }
  return out
}

async function frames(run, count, until) {
  for (let i = 0; i < count; i++) {
    run.frame++
    run.input.triggered.clear()
    // E every two seconds (start, skip the intro, back to the main screen), 1 every two seconds (solo), trigger held.
    if (run.frame % 60 === 10) run.input.triggered.add('IA_PRIMARY')
    if (run.frame % 60 === 40) run.input.triggered.add('IA_ACTION_3')
    run.input.pressed.add('IA_POINTER')
    await run.exports.onUpdate(1 / 30)
    if (until?.()) return true
  }
  return !until
}

/** One frame with a single key going down and nothing else; with no key, one frame of nothing at all. */
async function press(run, action) {
  run.frame++; run.input.triggered.clear(); run.input.pressed.clear(); if (action) run.input.triggered.add(action)
  await run.exports.onUpdate(1 / 30)
}
/** How many entities carry a component, by its name on the real engine. */
const count = (run, name) => [...run.ecs.engine.getEntitiesWith(run.ecs.engine.getComponent(name))].length

;(async () => {
  // A visitor who has not sat down: what the Explorer runs on arrival.
  const arrival = scene(false)
  await arrival.exports.onStart?.()
  await frames(arrival, 90)
  assert(arrival.sent > 20000, 'The scene reaches the renderer on arrival')
  assert.deepEqual(arrival.errors, [])

  // Every model is drawn inside the game's parcel. The gun is left out: it rides on the camera.
  const placed = drawn(arrival.ecs).filter(m => m.src !== 'models/weapon-pistol.glb')
  assert(placed.length > 25, 'The scene places its models at startup')
  const box = m => `x ${m.lo[0].toFixed(1)}..${m.hi[0].toFixed(1)}, y ${m.lo[1].toFixed(1)}..${m.hi[1].toFixed(1)}, z ${m.lo[2].toFixed(1)}..${m.hi[2].toFixed(1)}`
  for (const m of placed) assert(m.lo[0] >= -.1 && m.hi[0] <= 16.1 && m.lo[2] >= -.1 && m.hi[2] <= 16.1 && m.lo[1] >= -.6 && m.hi[1] < 20, `${m.src} would be drawn outside the parcel: ${box(m)}`)
  // The pieces that must line up with things placed in code.
  const one = src => placed.find(m => m.src === src)
  const arena = one('models/observation/boss-arena.glb'), harness = one('models/observation/control-power-harness-v2.glb')
  assert(arena.lo[2] < 1 && arena.hi[2] > 15, 'The arena fills the command deck: ' + box(arena))
  assert(harness.lo[0] > 11 && harness.hi[0] < 15.5, 'The power cables hang over the generators at the east end: ' + box(harness))

  // Two saucers patrol the rear window: inside its opening, behind the reactor ring (which ends at z 13.85)
  // and in front of the Earth (14.9), each in its own slice of depth.
  const saucers = placed.filter(m => m.src === 'models/observation/ufo.glb').sort((a, b) => a.lo[2] - b.lo[2])
  assert.equal(saucers.length, 2, 'Two saucers patrol the command deck window')
  for (const m of saucers) assert(m.lo[2] > 13.86 && m.hi[2] < 14.88 && m.lo[1] > 2.3 && m.hi[1] < 7.58 && m.lo[0] > 1.95 && m.hi[0] < 14.05, 'A saucer is outside the window opening: ' + box(m))
  assert(saucers[0].hi[2] < saucers[1].lo[2], 'The saucers cannot fly through each other')

  // Every avatar in the scene is hidden: one area over all four parcels, nobody left out.
  const curtain = arrival.ecs.engine.getComponent('core::AvatarModifierArea')
  const areas = [...arrival.ecs.engine.getEntitiesWith(curtain)]
  assert.equal(areas.length, 1, 'One avatar area')
  const [areaEntity, area] = areas[0], centre = arrival.ecs.Transform.get(areaEntity).position
  assert(area.modifiers.includes(0) && area.excludeIds.length === 0, 'It hides avatars, with no exceptions')
  for (const k of ['x', 'z']) assert(centre[k] - area.area[k] / 2 <= 0 && centre[k] + area.area[k] / 2 >= 32, 'It covers the 2x2 scene along ' + k)
  // An avatar area has to fit inside the scene: 32 m square, and log2(parcels + 1) x 20 = 46 m high.
  assert(centre.y - area.area.y / 2 === 0 && centre.y + area.area.y / 2 >= 30 && centre.y + area.area.y / 2 <= 46, 'It runs from the floor to well above head height, inside the scene limit')
  for (const k of ['x', 'z']) assert(centre[k] - area.area[k] / 2 >= 0 && centre[k] + area.area[k] / 2 <= 32, 'It stays inside the scene along ' + k)

  // What a phone is meant to run at once: eight lights, eight particle emitters, two of the lights with shadows.
  const lights = [...arrival.ecs.engine.getEntitiesWith(arrival.ecs.engine.getComponent('core::LightSource'))]
  assert(lights.length <= 8, `A phone is meant to light a scene with 8 lights; this one has ${lights.length}`)
  assert(lights.filter(([, l]) => l.shadow).length <= 2, 'A phone is meant to cast shadows from 2 lights')
  assert(count(arrival, 'core::ParticleSystem') <= 8, `A phone is meant to run 8 particle emitters; this scene has ${count(arrival, 'core::ParticleSystem')}`)

  // The whole route to victory, then a second run that is lost to the Overseer.
  const run = scene(true)
  // Which lamps are lit, and where: the command deck borrows the control room's alarm lamp for its east wall.
  const lit = r => [...r.ecs.engine.getEntitiesWith(r.ecs.engine.getComponent('core::LightSource'), r.ecs.Transform)]
    .filter(([, l, t]) => l.active && l.type?.$case === 'point' && l.range === 12 && !t.parent).map(([, , t]) => `${t.position.x},${t.position.y},${t.position.z}`).sort()
  await run.exports.onStart?.()
  assert(await frames(run, 6000, () => run.game?.room === 2 && run.game.state === 'wave'), 'The route reaches the control room')
  assert.deepEqual(lit(run), ['8,0,7'], 'The control room is lit by its alarm lamp, at the middle of the floor')
  assert(await frames(run, 6000, () => run.game.room === 3 && run.game.state === 'windup'), 'The route reaches the Overseer')
  assert.deepEqual(lit(run), ['14,5,10', '2,5,10'], 'The command deck is lit from both side walls')
  assert(await frames(run, 6000, () => run.game?.state === 'won'), 'The route reaches victory. States seen: ' + [...run.seen].join(' '))
  for (const state of ['1:intro', '1:wave', '1:travel', '2:intro', '2:wave', '2:shield', '2:travel', '3:intro', '3:windup', '3:slam', '3:exposed', '3:barrage', '3:beam', '3:sweep', '3:transition', '3:final', '3:dying'])
    assert(run.seen.has(state), 'The route passes through ' + state)
  // A saucer called in by the fight leaves its patrol and holds where the rules say it can be shot,
  // still inside the window opening; and the guard it delivers arrives on the deck.
  const hover = SAUCER_HOVER[1]
  assert(run.hover, 'A saucer came to the window during the fight')
  assert(Math.abs((run.hover.lo[0] + run.hover.hi[0]) / 2 - hover.x) < .2 && Math.abs((run.hover.lo[1] + run.hover.hi[1]) / 2 - hover.y) < .25 && run.hover.lo[2] < hover.z && run.hover.hi[2] > hover.z, 'The saucer holds where it can be shot: ' + box(run.hover))
  assert(run.hover.lo[2] > 13.86 && run.hover.hi[2] < 14.88 && run.hover.lo[1] > 2.3 && run.hover.hi[1] < 7.58 && run.hover.lo[0] > 1.95 && run.hover.hi[0] < 14.05, 'A visiting saucer is outside the window opening: ' + box(run.hover))
  assert(run.deckGuards, 'A saucer delivered a guard to the command deck')
  // The results lead back to the main screen: still in the game's camera, never the walk-about overlay.
  assert(await frames(run, 70, () => run.view.selectPlayers), '[E] on the results opens the main screen')
  assert(run.view.seated && !run.view.intro && run.game.state === 'idle', 'The main screen follows the results without replaying the intro')
  assert.deepEqual(lit(run), [], 'On the main screen neither room is lit')
  run.seen.clear(); run.lose = true
  assert(await frames(run, 9000, () => run.game.room === 2 && run.game.state === 'wave'), 'The replay reaches the control room')
  assert.deepEqual(lit(run), ['8,0,7'], 'The alarm lamp is back in the control room on a replay')
  assert(await frames(run, 9000, () => run.game.room === 3 && run.game.state === 'lost'), 'The replay reaches the Overseer and is lost. States seen: ' + [...run.seen].join(' '))
  // [F] steps back one screen at a time: results to the main screen, the main screen to walking free.
  await press(run, 'IA_SECONDARY')
  assert(run.view.seated && run.view.selectPlayers && run.game.state === 'idle', '[F] on the results opens the main screen')
  await press(run, 'IA_SECONDARY')
  assert(!run.view.seated && !run.view.selectPlayers, '[F] on the main screen lets go of the player')
  await press(run, 'IA_PRIMARY')
  assert(run.view.seated, '[E] sits the player back down')
  await frames(run, 300)
  assert.deepEqual(run.errors, [])

  // In a fight [F] is a pause: the run stops where it is, [E] carries on, and [F] again is the main screen.
  assert(await frames(run, 600, () => run.game.state === 'wave'), 'A third run reaches a fight')
  await press(run, 'IA_SECONDARY')
  assert(run.view.paused && run.game.state === 'wave', '[F] in a fight pauses it')
  const heldAt = run.game.elapsed, heldShots = run.game.shots
  for (let i = 0; i < 45; i++) await press(run)
  assert(run.game.elapsed === heldAt && run.game.shots === heldShots && run.game.state === 'wave', 'A paused fight does not move')
  await press(run, 'IA_PRIMARY')
  assert(!run.view.paused, '[E] resumes')
  for (let i = 0; i < 10; i++) await press(run)
  assert(run.game.elapsed > heldAt, 'The fight carries on from where it stopped')
  await press(run, 'IA_SECONDARY'); await press(run, 'IA_SECONDARY')
  assert(run.view.seated && run.view.selectPlayers && run.game.state === 'idle', '[F] on the pause menu is the main screen')
  assert.deepEqual(run.errors, [])

  // The same scene as a phone runs it: the client says it is mobile and reports its margins.
  const phone = scene(true, 'mobile')
  await phone.exports.onStart?.()
  await frames(phone, 5)
  const canvas = phone.ecs.engine.getComponent('core::UiCanvasInformation')
  canvas.createOrReplace(phone.ecs.engine.RootEntity, { devicePixelRatio: 3, width: 2400, height: 1080, interactableArea: { top: 0, left: 420, right: 0, bottom: 0 }, screenInsetArea: { top: 0, left: 90, right: 90, bottom: 30 } })
  assert(await frames(phone, 900, () => phone.game.state === 'wave'), 'A phone reaches a fight. States seen: ' + [...phone.seen].join(' '))
  assert(phone.view.mobile && !phone.view.locked, 'The scene knows it is on a phone')
  assert(phone.view.uiWidth === 1600 && phone.view.uiHeight === 720, 'A phone lays the HUD out on its 1600x720 canvas')
  assert.deepEqual({ ...phone.view.safe }, { top: 0, left: 280, right: 60, bottom: 20 }, 'The margins the phone reports reach the HUD in its own units')
  // The phone's own controls are put away, and the aim pad stands in for them.
  const controls = phone.ecs.engine.getComponent('core::TouchScreenControls').get(phone.ecs.engine.RootEntity)
  assert(controls.hideJoystick && controls.hideCrosshair && controls.touchInputs.filter(b => b.hide).length >= 8, 'The joystick, the crosshair and the action buttons are hidden while the game has the screen')
  for (let i = 0; i < 3; i++) await press(phone)
  assert.equal(count(phone, 'core::UiInputBinding'), 128, 'The aim pad covers the screen in a fight')
  await press(phone, 'IA_SECONDARY'); await press(phone)
  assert(phone.view.paused, 'A phone can pause')
  assert.equal(count(phone, 'core::UiInputBinding'), 0, 'A paused fight takes the aim pad away, so the menu is all there is to press')
  await press(phone, 'IA_SECONDARY'); await press(phone, 'IA_SECONDARY'); await press(phone)
  assert(!phone.view.seated, 'Back, back and back again leaves the game')
  assert(!phone.ecs.engine.getComponent('core::TouchScreenControls').get(phone.ecs.engine.RootEntity).hideJoystick, 'Leaving gives the phone its joystick back')
  assert.deepEqual(phone.errors, [])
  console.log(`PASS: compiled scene on the real engine: arrival, ${placed.length} models inside the parcel, full route to victory with the Overseer's three acts, main screen, replay, defeat, pause and resume (${run.frame} frames); as a phone: margins, touch controls, aim pad (${phone.frame} frames).`)
})().catch(e => { console.error(e); process.exit(1) })
