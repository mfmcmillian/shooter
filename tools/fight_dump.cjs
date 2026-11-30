// Stage a moment of the Overseer fight in the compiled scene (bin/index.js, on the real SDK engine)
// and write down everything the Explorer would be asked to draw: each visible model and primitive
// with its world matrix and material, the boss's clip and time, and the game camera.
// tools/fight_view.py turns that file into a picture. Not part of the scene build.
//
//   node tools/fight_dump.cjs <moment> <out.json>
//   node tools/fight_dump.cjs --list
const fs = require('fs'), vm = require('vm')

/** Each moment sets the rules up (`stage`), lets the scene run for `frames` at 30 a second, and may adjust once more half way (`then`). */
const MOMENTS = {
  plates: { about: 'Act 1: staggered, armour plates lit', stage: g => { g.change('exposed', 3.4) }, frames: 40 },
  armour: { about: 'Act 1: on his feet, armour dull, winding up a strike', stage: g => { g.attack = 0; g.nextAttack() }, frames: 60 },
  shield: { about: 'Act 2: shield up, pylons, plasma in the air, saucer charging', stage: g => { act(g, 2); g.raiseShield(); g.barrageReleased = false; g.change('barrage', 6.2); g.saucerTimer = 0 }, frames: 112 },
  charge: { about: 'Act 2: eye beam charging, from his left-hand spot', stage: g => { act(g, 2); g.lane = -1 }, frames: 40, then: g => { g.attack = 2; g.nextAttack() }, more: 75 },
  beam: { about: 'Act 2: eye beam sweeping, from his right-hand spot, a guard landing', stage: g => { act(g, 2); g.lane = 1; Object.assign(g.saucers[0], { active: true, hp: 5, age: 2.4, acted: false }) }, frames: 58, then: g => { g.impactDone = false; g.change('sweep', 1.3) }, more: 12 },
  core: { about: 'Act 3: open core, winding up, saucer in the window', stage: g => { act(g, 3); g.lane = 1 }, frames: 40, then: g => { g.attack = 0; g.nextAttack(); Object.assign(g.saucers[0], { active: true, hp: 5, age: 2, acted: false }) }, more: 45 },
  open: { about: 'Act 3: staggered, core open', stage: g => { act(g, 3); g.change('exposed', 2.8) }, frames: 30 }
}
function act(g, phase) { g.phase = phase; g.plates = [0, 0, 0]; g.hp = Math.round(4200 * (4 - phase) / 3) - 150; g.saucerTimer = 1e6 }

if (process.argv[2] === '--list' || !MOMENTS[process.argv[2]]) { for (const [k, m] of Object.entries(MOMENTS)) console.log(k.padEnd(8), m.about); process.exit(0) }
const moment = MOMENTS[process.argv[2]], out = process.argv[3]

let code = fs.readFileSync('bin/index.js', 'utf8')
const swap = (from, to) => { if (!code.includes(from)) throw new Error('The bundle no longer contains: ' + from); code = code.split(from).join(to) }
for (const k of ['IA_SECONDARY', 'IA_PRIMARY', 'IA_ACTION_3', 'IA_ACTION_4', 'IA_ACTION_5']) swap(`inputSystem.isTriggered(InputAction.${k}, PointerEventType.PET_DOWN)`, 'false')
swap('inputSystem.isPressed(InputAction.IA_POINTER)', '(__probe(game, view, engine, enter, () => ({ clip, time: clipTime })), false)')
swap('const player = Transform2.getOrNull(engine.PlayerEntity)?.position;', 'if (!Transform2.has(engine.PlayerEntity)) Transform2.create(engine.PlayerEntity, { position: { x: 8, y: .25, z: 1 } }); const player = Transform2.getOrNull(engine.PlayerEntity)?.position;')
swap('PointerLock2.getMutable(engine.CameraEntity)', 'PointerLock2.getOrCreateMutable(engine.CameraEntity)')

const run = { frame: 0, errors: [] }
const other = () => new Proxy({}, { get: () => async () => ({}) })
const systems = {
  '~system/EngineApi': {
    crdtSendToRenderer: async () => ({ data: [] }),
    crdtGetState: async () => ({ hasEntities: true, data: [new Uint8Array(fs.readFileSync('main.crdt'))] }),
    subscribe: async () => ({}), unsubscribe: async () => ({}), sendBatch: async () => ({ events: [] })
  },
  '~system/Runtime': {
    getRealm: async () => ({ realmInfo: { baseUrl: 'http://localhost:8000', realmName: 'LocalPreview', networkId: 0, commsAdapter: '', isPreview: true } }),
    getWorldTime: async () => ({ seconds: 0 }),
    readFile: async ({ fileName }) => ({ content: new Uint8Array(fs.readFileSync(fileName)), hash: 'x' }),
    getSceneInformation: async () => ({ urn: 'x', content: [], metadataJson: fs.readFileSync('scene.json', 'utf8'), baseUrl: 'http://localhost:8000/content/contents/' }),
    getExplorerInformation: async () => ({ agent: 'stand-in', platform: 'desktop', configurations: {} })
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
  __probe: (game, view, engine, enter, pose) => { Object.assign(run, { game, view, engine, enter, pose }) }
}
sandbox.globalThis = sandbox; sandbox.self = sandbox
vm.createContext(sandbox)
vm.runInContext(code, sandbox, { filename: 'bin/index.js' })

// 4x4 matrices, column-major.
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o }
const trs = (t, { x, y, z, w }, s) => [
  (1 - 2 * (y * y + z * z)) * s.x, 2 * (x * y + z * w) * s.x, 2 * (x * z - y * w) * s.x, 0,
  2 * (x * y - z * w) * s.y, (1 - 2 * (x * x + z * z)) * s.y, 2 * (y * z + x * w) * s.y, 0,
  2 * (x * z + y * w) * s.z, 2 * (y * z - x * w) * s.z, (1 - 2 * (x * x + y * y)) * s.z, 0, t.x, t.y, t.z, 1]

function dump() {
  const { engine, game, view } = run, get = name => engine.getComponent(name)
  const Transform = get('core::Transform'), Mesh = get('core::MeshRenderer'), Material = get('core::Material'), Visibility = get('core::VisibilityComponent')
  const Gltf = get('core::GltfContainer'), Billboard = get('core::Billboard'), Camera = get('core::VirtualCamera'), Text = get('core::TextShape')
  const chain = e => { const out = []; for (let at = e; at; ) { const t = Transform.getOrNull(at); if (!t) break; out.unshift([at, t]); at = t.parent } return out }
  // An entity's own visibility wins; failing that, the nearest ancestor that passes its own down.
  const visible = links => {
    const own = Visibility.getOrNull(links[links.length - 1][0]); if (own) return own.visible
    for (let i = links.length - 2; i >= 0; i--) { const v = Visibility.getOrNull(links[i][0]); if (v?.propagateToChildren) return v.visible }
    return true
  }
  const items = []
  for (const [entity] of engine.getEntitiesWith(Transform)) {
    const mesh = Mesh.getOrNull(entity), gltf = Gltf.getOrNull(entity), text = Text.getOrNull(entity)
    if (!mesh && !gltf && !text) continue
    const links = chain(entity); if (!visible(links)) continue
    let m = trs({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, { x: 1, y: 1, z: 1 })
    for (const [, t] of links) m = mul(m, trs(t.position, t.rotation, t.scale))
    const item = { entity, matrix: m, name: engine.getEntityOrNullByName ? undefined : undefined }
    if (gltf) { item.kind = 'model'; item.src = gltf.src }
    else if (text) { item.kind = 'text'; item.text = text.text }
    else {
      item.kind = mesh.mesh?.$case
      const material = Material.getOrNull(entity)?.material
      if (material?.$case === 'pbr') { const p = material.pbr; Object.assign(item, { color: p.albedoColor ?? { r: 1, g: 1, b: 1, a: 1 }, glow: p.emissiveColor ?? { r: 0, g: 0, b: 0 }, strength: p.emissiveIntensity ?? 0, blend: p.transparencyMode === 2, texture: p.texture?.tex?.texture?.src }) }
      else if (material?.$case === 'unlit') { const u = material.unlit; Object.assign(item, { color: u.diffuseColor ?? { r: 1, g: 1, b: 1, a: 1 }, unlit: true, cutout: u.alphaTest !== undefined, texture: u.texture?.tex?.texture?.src }) }
      item.billboard = Billboard.getOrNull(entity) !== null
    }
    items.push(item)
  }
  const [[cameraEntity]] = [...engine.getEntitiesWith(Camera)].filter(([e]) => Transform.getOrNull(e))
  const cam = Transform.get(cameraEntity)
  return {
    moment: process.argv[2], about: moment.about, state: game.state, phase: game.phase, lane: game.lane, timer: game.timer, prompt: game.prompt,
    mark: view.markVisible ? { x: view.markX / view.uiWidth, y: view.markY / view.uiHeight, size: view.markSize / view.uiHeight, text: view.markText, note: view.markNote, urgent: view.markUrgent } : null,
    callout: view.calloutTime > 0 ? view.callout : '',
    camera: { position: cam.position, rotation: cam.rotation, fov: 60 }, pose: run.pose(), items, errors: run.errors
  }
}

;(async () => {
  const frame = async () => { run.frame++; await module_.exports.onUpdate(1 / 30) }
  await module_.exports.onStart?.()
  for (let i = 0; i < 30; i++) await frame()
  run.enter(true)
  // Through his arrival, then hold him in a long pause so the moment can be set up from rest.
  for (let i = 0; i < 400 && run.game.state !== 'recover'; i++) await frame()
  run.game.saucerTimer = 1e6; run.game.change('recover', 60)
  for (let i = 0; i < 20; i++) await frame()
  moment.stage(run.game)
  for (let i = 0; i < moment.frames; i++) await frame()
  if (moment.then) { moment.then(run.game); for (let i = 0; i < moment.more; i++) await frame() }
  const data = dump()
  fs.writeFileSync(out, JSON.stringify(data))
  console.log(`${process.argv[2]}: ${data.state}, act ${data.phase}, ${data.items.length} things drawn, boss ${data.pose.clip} @ ${data.pose.time.toFixed(2)} s${data.errors.length ? ', ERRORS: ' + data.errors.join(' | ') : ''}`)
})().catch(e => { console.error(e); process.exit(1) })
