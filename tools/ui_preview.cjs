// Draws the HUD's screens to PNG files without the Explorer, so layout can be checked on a phone-sized
// and a desktop-sized canvas from the command line.
//
//   node tools/ui_preview.cjs            every screen, both sizes, into tools/.work/preview/
//   node tools/ui_preview.cjs menu hud   only the screens whose name contains one of these words
//
// It runs the real src/boss-ui.tsx against a stand-in for the UI library that records the tree of
// elements, turns that tree into HTML (flexbox is flexbox), and photographs it with headless Chrome.
// Text metrics and filtering are the browser's, not the Explorer's, so this shows where things sit
// and whether they fit. It does not show exactly how they will be drawn.
const fs = require('fs'), path = require('path'), vm = require('vm'), ts = require('typescript')
const { execFileSync } = require('child_process')
const root = path.resolve(__dirname, '..'), out = path.join(root, 'tools/.work/preview')
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p))

function load(file, stubs) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, jsxFactory: 'ReactEcs.createElement' } }).outputText
  const module = { exports: {} }
  const need = name => { if (!(name in stubs)) throw new Error(`${file} imports ${name}, which the preview does not provide`); return stubs[name] }
  vm.runInNewContext(js, { module, exports: module.exports, require: need, console, Math, Number, String, Array, Object, JSON })
  return module.exports
}

// ---- the stand-in UI library: components run, elements are recorded -------------------------------
const flat = list => list.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false && c !== true)
function createElement(type, props, ...children) {
  const kids = flat(children)
  if (typeof type === 'function') return type({ ...(props || {}), children: kids.length === 1 ? kids[0] : kids })
  return { tag: type, props: props || {}, children: kids }
}
let renderer = null, rendererOptions = null
const reactEcs = { __esModule: true, default: { createElement }, ReactEcsRenderer: { setUiRenderer(fn, options) { renderer = fn; rendererOptions = options } }, UiEntity: 'UiEntity', Label: 'Label' }
const math = { Color4: { create: (r, g, b, a = 1) => ({ r, g, b, a }) } }
const presentation = load('src/presentation.ts', {})
const bossGame = load('src/boss-game.ts', { './alien-animation': load('src/alien-animation.ts', {}) })

// ---- the tree as HTML ----------------------------------------------------------------------------
const mime = file => file.endsWith('.png') ? 'image/png' : file.endsWith('.jpg') ? 'image/jpeg' : 'font/ttf'
const cache = {}
const data = file => cache[file] ??= `data:${mime(file)};base64,${fs.readFileSync(path.join(root, file)).toString('base64')}`
const css = c => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${+c.a.toFixed(3)})`
const px = v => typeof v === 'number' ? `${+v.toFixed(2)}px` : v
const box = (name, v) => v === undefined ? '' : typeof v === 'number' ? `${name}:${px(v)};`
  : ['top', 'right', 'bottom', 'left'].filter(k => v[k] !== undefined).map(k => `${name}-${k}:${px(v[k])};`).join('')
const ALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end', left: 'flex-start', center: 'center', right: 'flex-end' }
const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

function html(node) {
  const t = node.props.uiTransform || {}, bg = node.props.uiBackground
  let style = 'box-sizing:border-box;display:flex;flex-shrink:0;'
  style += t.positionType === 'absolute' ? 'position:absolute;' : 'position:relative;'
  for (const side of ['top', 'left', 'right', 'bottom']) if (t.position && t.position[side] !== undefined) style += `${side}:${px(t.position[side])};`
  if (t.width !== undefined) style += `width:${px(t.width)};`
  if (t.height !== undefined) style += `height:${px(t.height)};`
  style += `flex-direction:${t.flexDirection || 'row'};`
  if (t.alignItems) style += `align-items:${t.alignItems};`
  if (t.justifyContent) style += `justify-content:${t.justifyContent};`
  if (t.flexWrap) style += `flex-wrap:${t.flexWrap};`
  if (t.overflow === 'hidden') style += 'overflow:hidden;'
  if (t.opacity !== undefined) style += `opacity:${t.opacity};`
  style += box('margin', t.margin) + box('padding', t.padding)
  if (bg) {
    const color = bg.color || { r: 1, g: 1, b: 1, a: 1 }
    if (bg.texture) {
      const url = data(bg.texture.src), solid = css({ ...color, a: 1 })
      style += `background:${solid} url(${url}) 0 0/100% 100% no-repeat;background-blend-mode:multiply;opacity:${(t.opacity ?? 1) * color.a};`
      if (bg.texture.src.endsWith('.png')) style += `-webkit-mask:url(${url}) 0 0/100% 100% no-repeat;mask:url(${url}) 0 0/100% 100% no-repeat;`
    } else style += `background:${css(color)};`
  }
  if (node.props.uiInputBinding) style += 'outline:1px solid rgba(255,255,255,.07);outline-offset:-1px;'
  if (node.tag === 'Label') {
    const p = node.props, [v, h] = (p.textAlign || 'middle-center').split('-')
    style += `font:${px(p.fontSize || 10)}/1.12 ${p.fontSrc && p.fontSrc.includes('Russo') ? 'Display' : 'Body'},sans-serif;color:${css(p.color || { r: 1, g: 1, b: 1, a: 1 })};`
    style += `align-items:${ALIGN[v]};justify-content:${ALIGN[h]};text-align:${h};white-space:${p.textWrap === 'wrap' ? 'normal' : 'pre'};`
    return `<div style="${style}"><span>${escape(p.value)}</span></div>`
  }
  return `<div style="${style}">${node.children.map(html).join('')}</div>`
}

// ---- screens -------------------------------------------------------------------------------------
const baseView = () => ({
  awaitingIntro: false, seated: true, intro: false, selectPlayers: false, coopLobby: false,
  paused: false, help: false, board: false, settings: false, safe: { top: 0, left: 0, right: 0, bottom: 0 },
  muted: false, music: true, reduced: false, cinematic: true,
  aimX: .56, aimY: .44, width: 1920, height: 1080, uiWidth: 1920, uiHeight: 1080, locked: true, mobile: false,
  hit: 0, hitKind: 'hit', hurt: 0, shot: 0, spread: 0, hoverUi: false, target: true, critical: false,
  fade: 0, cine: 0, flash: 0, perfect: 0, comboPulse: 0, clock: 12,
  callout: '', calloutTime: 0, calloutAge: 1, impact: 0, markX: 0, markY: 0, markSize: 80, markVisible: false, markText: 'SHOOT', markNote: '2.1 s', markUrgent: false, pops: []
})
const until = (game, want, limit = 4000) => { for (let i = 0; i < limit && !want(game); i++) game.tick(1 / 30) }
const SCREENS = {
  menu: s => { s.view.selectPlayers = true },
  coop: s => { s.view.coopLobby = true; s.coop.lobbies = [{ id: 'a', name: 'Matt' }, { id: 'b', name: 'SpaceCadet99' }]; s.coop.notice = 'Pick a host, or host a game yourself.' },
  countdown: s => { s.view.coopLobby = true; s.coop.role = 'host'; s.coop.stage = 'countdown'; s.coop.countdown = 2.4 },
  settings: s => { s.view.selectPlayers = true; s.view.settings = true },
  help: s => { s.game.start(); s.view.help = true; s.view.paused = true },
  board: s => { s.view.selectPlayers = true; s.view.help = true; s.view.board = true },
  'hud-bay': s => {
    s.game.start(); until(s.game, g => g.state === 'wave'); s.game.tick(2)
    Object.assign(s.game, { score: 4350, combo: 7, comboTimer: 2.1, ammo: 9, defeated: 3 })
    Object.assign(s.view, { markVisible: true, markX: s.view.uiWidth * .62, markY: s.view.uiHeight * .5, markSize: 150, pops: [{ x: s.view.uiWidth * .56 + 46, y: s.view.uiHeight * .44 - 54, text: '+150', kind: 'crit', age: .2 }] })
    Object.assign(s.voice, { line: 'vo-security', text: 'Security teams to the capture bay. The specimen is armed.', speaker: 'ship', age: 1, left: 2 })
  },
  'hud-boss': s => {
    s.game.start(true); until(s.game, g => g.state === 'windup'); s.game.tick(.4)
    Object.assign(s.game, { score: 18250, combo: 14, comboTimer: 1.2, ammo: 2, health: 42 })
    Object.assign(s.view, { markVisible: true, markX: s.view.uiWidth * .42, markY: s.view.uiHeight * .4, markSize: 120, markText: 'BREAK  3', markNote: '1.8 s', markUrgent: true, critical: true, callout: 'BREAK THE ATTACK', calloutTime: .5 })
    Object.assign(s.voice, { line: 'vo-boss-taunt', text: 'You were the most promising specimen we ever took. Do not make me break you.', speaker: 'boss', age: 1, left: 2 })
  },
  'hud-shield': s => {
    s.game.start(true); until(s.game, g => g.state === 'windup'); s.game.phase = 2; s.game.plates = [0, 0, 0]; s.game.hp = 2650; s.game.raiseShield(); s.game.pylons = [3, 5]; s.game.change('barrage', 6.2); s.game.tick(.4)
    Object.assign(s.game, { score: 9650, combo: 4, comboTimer: 2.2, ammo: 7, health: 71 })
    Object.assign(s.view, { markVisible: true, markX: s.view.uiWidth * .31, markY: s.view.uiHeight * .45, markSize: 110, markText: 'PYLON', markNote: '3 / 5', markUrgent: false, critical: true, callout: 'SHIELD UP', calloutTime: 1 })
  },
  'hud-reload': s => {
    s.game.start(); until(s.game, g => g.state === 'wave'); s.game.tick(1)
    s.game.ammo = 0; s.game.reload(); s.game.tick(.45)
    Object.assign(s.game, { score: 900, health: 18 })
  },
  pause: s => { s.game.start(); until(s.game, g => g.state === 'wave'); s.game.tick(1); s.view.paused = true },
  won: s => {
    s.game.start(true); Object.assign(s.game, { state: 'won', score: 48210, shots: 240, hits: 201, health: 81, maxCombo: 34, headshots: 22, perfects: 9, interrupts: 6, kills: 14, best: 48210, elapsed: 372 })
    Object.assign(s.voice, { line: 'vo-win', text: 'Containment is broken. Take the saucer and go home.', speaker: 'ship', age: 1, left: 2 })
  },
  lost: s => { s.game.start(); Object.assign(s.game, { state: 'lost', score: 6120, shots: 90, hits: 41, health: 0, maxCombo: 9, best: 48210, elapsed: 141 }) },
  lobby: s => { s.view.seated = false },
  intro: s => { s.view.intro = true; s.intro.mode = 'fallback'; s.intro.fallbackShot = 1 }
}
const SIZES = {
  // A 20:9 phone, with the margins a phone reports: its column of controls on the left, a notch on the right.
  phone: { mobile: true, uiWidth: 1600, uiHeight: 720, safe: { top: 0, left: 290, right: 62, bottom: 20 } },
  // A 16:9 phone: the canvas is as narrow as a phone gets.
  'phone-16x9': { mobile: true, uiWidth: 1280, uiHeight: 720, safe: { top: 0, left: 250, right: 0, bottom: 0 } },
  desktop: { mobile: false, uiWidth: 1920, uiHeight: 1080, safe: { top: 0, left: 0, right: 0, bottom: 0 } }
}

function draw(screen, size) {
  const game = new bossGame.BossGame(), view = { ...baseView(), ...SIZES[size] }
  view.width = view.uiWidth; view.height = view.uiHeight
  const coop = { role: 'off', stage: 'browsing', lobbies: [], notice: '', countdown: 0, host() {}, join() {} }
  const voice = { line: '', text: '', speaker: 'ship', age: 0, left: 0 }
  const intro = { mode: 'idle', active: false, fallbackShot: 0 }
  const no = () => {}
  // Sample times, so the leaderboard can be laid out without a server.
  const escapes = { loaded: true, me: '0xme', best: 187400, rank: 3, last: 0, record: false, board: ['Nova', 'dcl_matt', 'You', 'Specimen Eight', 'LongNameForAPlayer#1a2b', 'Rook', 'Vex', 'Ada', 'Bo', 'Zed'].map((name, i) => ({ address: i === 2 ? '0xme' : '0x' + i, name, ms: 152300 + i * 17550, players: i % 4 === 1 ? 2 : 1 })) }
  const s = { game, view, coop, voice, intro, escapes }
  SCREENS[screen](s)
  const ui = load('src/boss-ui.tsx', {
    '@dcl/sdk/react-ecs': reactEcs, '@dcl/sdk/math': math, '@dcl/sdk/ecs': { InputAction: { IA_POINTER: 0 } },
    './bellkeeper': { game, view, coop, POP_SECONDS: .85, enter: no, toMenu: no, choosePlayers: no, uiClick: no, uiHover: no, toggleMute: no, toggleMusic: no, toggleReduced: no, toggleCinematic: no, pause: no, back: no, confirm: no, openHelp: no, openBoard: no, toggleSettings: no, reloadWeapon: no, touchAim: no, touchEnd: no },
    './intro': { intro, introCaptions: ['SUBJECT 07 - CONSCIOUS.', 'THEY ARE STUDYING YOU.', 'CONTAINMENT FAILURE.', 'THEY PICKED THE WRONG HUMAN.'] },
    './leaderboard': { escapes: s.escapes }, './escape-board': load('src/escape-board.ts', {}),
    './audio': { voice }, './boss-game': bossGame, './presentation': presentation, './ui-kit': load('src/ui-kit.ts', {})
  })
  ui.setupBossUi()
  const tree = renderer(), W = view.uiWidth, H = view.uiHeight
  // Something to stand behind the HUD where the game would be, and what a phone draws over the scene's UI.
  const backdrop = fs.existsSync(path.join(root, 'tools/.work/room3-restored.png')) ? 'tools/.work/room3-restored.png' : 'images/key-defeat.jpg'
  const phone = view.mobile ? `<div style="position:absolute;left:0;top:0;width:${view.safe.left}px;height:${H}px;background:repeating-linear-gradient(45deg,rgba(255,60,200,.16) 0 14px,rgba(255,60,200,.05) 14px 28px);color:#f6c;font:20px sans-serif;display:flex;align-items:flex-end;justify-content:center;padding-bottom:8px;box-sizing:border-box">the phone's own controls</div>` : ''
  const page = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Display;src:url(${data('fonts/RussoOne-Regular.ttf')})}
@font-face{font-family:Body;src:url(${data('fonts/Rajdhani-SemiBold.ttf')})}
html,body{margin:0;background:#000;overflow:hidden}
#stage{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#10141c url(${data(backdrop)}) center/cover}
</style><div id="stage">${html(tree)}${phone}</div>`
  const name = `${screen}-${size}`, file = path.join(out, `${name}.html`), shot = path.join(out, `${name}.png`)
  fs.writeFileSync(file, page)
  if (CHROME) execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${W},${H}`, `--screenshot=${shot}`, 'file:///' + file.replace(/\\/g, '/')], { stdio: 'ignore' })
  return CHROME ? shot : file
}

fs.mkdirSync(out, { recursive: true })
const words = process.argv.slice(2)
for (const screen of Object.keys(SCREENS)) for (const size of Object.keys(SIZES)) {
  const name = `${screen}-${size}`
  if (words.length && !words.some(w => name.includes(w))) continue
  console.log(path.relative(root, draw(screen, size)))
}
if (!CHROME) console.log('No Chrome or Edge found: wrote the HTML only.')
