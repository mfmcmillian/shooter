import ReactEcs, { ReactEcsRenderer, UiEntity, Label, UiTransformProps } from '@dcl/sdk/react-ecs'
import { InputAction } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import {
  game, view, coop, enter, toMenu, choosePlayers, uiClick, uiHover,
  toggleMute, toggleMusic, toggleReduced, toggleCinematic, POP_SECONDS,
  pause, back, confirm, openHelp, openBoard, toggleSettings, reloadWeapon, touchAim, touchEnd
} from './bellkeeper'
import { escapes } from './leaderboard'
import { BOARD_SIZE, escapeTime } from './escape-board'
import { intro, introCaptions } from './intro'
import { voice } from './audio'
import { MAGAZINE, COMBO_WINDOW, COMBO_STEP, PERFECT_START, PERFECT_END } from './boss-game'
import { pop, saturate, TOUCH_COLS, TOUCH_ROWS, touchCell } from './presentation'
import { UI_KIT } from './ui-kit'

/**
 * Layout notes. The HUD has to work on a phone as well as a desktop.
 *
 * Sizes are virtual pixels on a 1600x720 canvas on phones and 1920x1080 on a desktop, so every
 * screen is sized to fit the smaller one, and everything a player presses is at least 68 high.
 * A phone keeps its own column of controls down the left edge and has a notch somewhere, so nothing
 * here is placed from the raw screen edge: `bounds()` gives the margins the client asks for, and
 * menus sit on the right, where a thumb already is. Art and the aim pad still fill the whole screen.
 *
 * Every keyboard action has a button, because a phone has no keyboard, and nothing depends on
 * hovering, because a finger cannot.
 *
 * The look is the ship's own hardware: bolted gunmetal housings with violet running lights, and
 * acid-green plasma behind glass for whatever the player should press next. The art is painted, then
 * cut into pieces by tools/make_ui_kit.py: a button is two caps and a stretched middle (`Plate`), a
 * bar is the same with its channel cut open over a fill (`Tube`), and a panel is four corners, four
 * stretched edges and a middle (`Panel`). Nothing uses the client's nine-slice mode: the mobile
 * client tiles nine-slices instead of stretching them.
 */
const rgba = (r: number, g: number, b: number, a = 1) => Color4.create(r, g, b, a)
const fade = (c: Color4, a: number) => rgba(c.r, c.g, c.b, c.a * a)
const ACID = rgba(.62, 1, .25), CYAN = rgba(.3, .85, .95), VIOLET = rgba(.78, .45, 1), RED = rgba(1, .22, .3)
const GOLD = rgba(1, .82, .25), PAPER = rgba(.93, .96, .97), DIM = rgba(.58, .64, .72), WHITE = rgba(1, 1, 1)
const INK = rgba(.02, .03, .05, .92), TRACK = rgba(.03, .04, .065), BLACK = rgba(0, 0, 0)
// Text on a green plate, the tint a coloured plate rests at so it can brighten when pressed, and a panel's glass.
const LEAF = rgba(.03, .1, .02), SETTLED = rgba(.84, .84, .84), PANE = rgba(UI_KIT.glass.r, UI_KIT.glass.g, UI_KIT.glass.b, .93)

type Skin = 'green' | 'red' | 'frame'
const PLATES: Record<Skin, string[]> = {
  green: ['images/ui-plate-green-l.png', 'images/ui-plate-green-m.png', 'images/ui-plate-green-r.png'],
  red: ['images/ui-plate-red-l.png', 'images/ui-plate-red-m.png', 'images/ui-plate-red-r.png'],
  frame: ['images/ui-frame-l.png', 'images/ui-frame-m.png', 'images/ui-frame-r.png']
}
const TUBE = ['images/ui-tube-l.png', 'images/ui-tube-m.png', 'images/ui-tube-r.png']
const PANEL = {
  tl: 'images/ui-panel-tl.png', t: 'images/ui-panel-t.png', tr: 'images/ui-panel-tr.png',
  l: 'images/ui-panel-l.png', c: 'images/ui-panel-c.png', r: 'images/ui-panel-r.png',
  bl: 'images/ui-panel-bl.png', b: 'images/ui-panel-b.png', br: 'images/ui-panel-br.png'
}
/**
 * Every image the screens draw. The client shows a white box in place of an image it has not loaded
 * yet, so the scene fetches these as it starts and `Warm` keeps each one in use from then on.
 */
export const UI_IMAGES = [
  ...PLATES.green, ...PLATES.red, ...PLATES.frame, ...TUBE,
  PANEL.tl, PANEL.t, PANEL.tr, PANEL.l, PANEL.c, PANEL.r, PANEL.bl, PANEL.b, PANEL.br,
  'images/ui-logo.png', 'images/ui-vignette.png', 'images/ui-cell.png', 'images/ui-fill.png', 'images/ui-reticle.png', 'images/ui-hitmarker.png',
  'images/ui-icon-pause.png', 'images/ui-icon-reload.png', 'images/ui-emblem-solo.png', 'images/ui-emblem-coop.png', 'images/ui-scrim.png',
  'images/portrait-overseer.jpg', 'images/key-menu.jpg', 'images/key-victory.jpg', 'images/key-defeat.jpg'
]

// A custom face only shows once the client has converted it; `font` is what renders until then.
const TITLE = { font: 'sans-serif' as const, fontSrc: 'fonts/RussoOne-Regular.ttf', textWrap: 'nowrap' as const }
const BODY = { font: 'sans-serif' as const, fontSrc: 'fonts/Rajdhani-SemiBold.ttf', textWrap: 'nowrap' as const }
const FULL = { positionType: 'absolute' as const, position: { top: 0, left: 0 }, width: '100%' as const, height: '100%' as const }
const GHOST = 'none' as const
type Align = 'top-left' | 'top-center' | 'top-right' | 'middle-left' | 'middle-center' | 'middle-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
const at = (left: number, top: number) => ({ positionType: 'absolute' as const, position: { left, top } })
/** The largest size up to `size` at which a title fits in `room`: Russo One's capitals average .64 of their size across. */
const fit = (text: string, size: number, room: number) => Math.max(10, Math.min(size, Math.floor(room / (text.length * .64))))

// The built-in fallback face has no glyphs for these, and each would hitch the first time it is drawn.
const plain = (text: string) => text.replace(/\s*\u2014\s*/g, ' - ').replace(/\s*\u2022\s*/g, ' / ').replace(/\u2026/g, '...')

/** Where the HUD may put things: the margin in from each edge, and the centre and size of what is left. */
function bounds() {
  const s = view.safe, W = view.uiWidth, H = view.uiHeight
  const left = s.left + 28, right = s.right + 28, top = s.top + 22, bottom = s.bottom + 22
  return { W, H, left, right, top, bottom, width: W - left - right, height: H - top - bottom, cx: left + (W - left - right) / 2 }
}

// A mouse can hover and a finger cannot, so the highlight has two sources: the pointer resting on
// a button, and a short flash after any press.
let hot = '', flashId = '', flashAt = 0
const hoverOn = (id: string) => () => { if (view.mobile) return; if (hot !== id) uiHover(); hot = id; view.hoverUi = true }
const hoverOff = (id: string) => () => { if (hot === id) hot = ''; view.hoverUi = false }
const press = (id: string, action: () => void) => () => { uiClick(); flashId = id; flashAt = view.clock; action() }
const isLit = (id: string) => hot === id || (flashId === id && view.clock - flashAt < .14)
/** A button's label, with its key after it on a desktop. Phones have no keys, so they never see one. */
const keyed = (label: string, chip: string) => chip !== '' && !view.mobile ? `${label}  [${chip}]` : label

/** Text. `shadow` puts a dark copy just behind it, for text that sits straight on the scene with no panel under it. */
function Txt({ value, size, color = PAPER, face = TITLE, align = 'middle-center', width, height, shadow = false, wrap = false, box = {} }:
  { value: string; size: number; color?: Color4; face?: typeof TITLE; align?: Align; width: number; height: number; shadow?: boolean; wrap?: boolean; box?: UiTransformProps }) {
  const text = { value, fontSize: size, textAlign: align, ...face, ...(wrap ? { textWrap: 'wrap' as const } : {}) }
  if (!shadow) return <Label {...text} color={color} uiTransform={{ width, height, pointerFilter: GHOST, ...box }} />
  return <UiEntity uiTransform={{ width, height, pointerFilter: GHOST, ...box }}>
    <Label {...text} color={fade(BLACK, color.a * .7)} uiTransform={{ ...at(2, 2), width, height, pointerFilter: GHOST }} />
    <Label {...text} color={color} uiTransform={{ ...at(0, 0), width, height, pointerFilter: GHOST }} />
  </UiEntity>
}

/** Draws every image on its own pixel just off the left edge, so none is ever seen loading. */
function Warm() {
  return <UiEntity uiTransform={{ ...at(-4, 0), width: 2, height: 2 * UI_IMAGES.length, pointerFilter: GHOST }}>
    {UI_IMAGES.map((src, i) => <UiEntity key={src} uiTransform={{ ...at(0, i * 2), width: 2, height: 2, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src } }} />)}
  </UiEntity>
}

/** One piece of painted art, stretched over a box. */
function Art({ src, left, top, width, height, tint = WHITE }: { src: string; left: number; top: number; width: number; height: number; tint?: Color4 }) {
  return <UiEntity uiTransform={{ ...at(left, top), width, height, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src }, color: tint }} />
}

/** Three pieces side by side: a cap at each end at its own shape, and a middle stretched between them. */
function Slices({ art, cap, width, height, tint = WHITE }: { art: string[]; cap: number; width: number; height: number; tint?: Color4 }) {
  const end = Math.min(Math.round(height * cap), Math.floor(width / 2)), mid = width - end * 2
  return <UiEntity uiTransform={{ ...at(0, 0), width, height, pointerFilter: GHOST }}>
    <Art src={art[0]} left={0} top={0} width={end} height={height} tint={tint} />
    {mid > 0 && <Art src={art[1]} left={end} top={0} width={mid} height={height} tint={tint} />}
    <Art src={art[2]} left={width - end} top={0} width={end} height={height} tint={tint} />
  </UiEntity>
}

type BtnProps = { id: string; label: string; action: () => void; width: number; height?: number; primary?: boolean; skin?: Skin; color?: Color4; chip?: string; size?: number; margin?: UiTransformProps['margin']; icon?: string; emblem?: string }
/**
 * A button: a plasma plate for the thing to do next, a dark glass one for everything else. A dark one
 * lights up green while it is pressed or pointed at. `chip` is its key on a desktop, `emblem` a badge
 * that hangs off its left end.
 */
function Btn({ id, label, action, width, height = 72, primary = false, skin = primary ? 'green' : 'frame', color = PAPER, chip = '', size = 18, margin = 5, icon = '', emblem = '' }: BtnProps) {
  const lit = isLit(id), shown: Skin = lit && skin === 'frame' ? 'green' : skin
  const ink = shown === 'green' ? LEAF : shown === 'red' ? WHITE : color
  // The glass starts a little over a third of the way into a cap.
  const edge = Math.round(Math.min(height * UI_KIT.plateCap, width / 2) * .37)
  const art = icon === '' ? 0 : Math.round(height * (label === '' ? .44 : .36)), badge = emblem === '' ? 0 : Math.round(height * 1.16)
  const left = edge + (art > 0 ? art + 10 : 0) + Math.round(badge * .34), room = width - left - edge, text = keyed(label, chip)
  return <UiEntity onMouseDown={press(id, action)} onMouseEnter={hoverOn(id)} onMouseLeave={hoverOff(id)}
    uiTransform={{ width, height, margin, pointerFilter: 'block' }}>
    <Slices art={PLATES[shown]} cap={UI_KIT.plateCap} width={width} height={height} tint={lit || shown === 'frame' ? WHITE : SETTLED} />
    {badge > 0 && <Art src={emblem} left={-Math.round(badge * .42)} top={Math.round((height - badge) / 2)} width={badge} height={badge} />}
    {art > 0 && <Art src={`images/ui-icon-${icon}.png`} left={label === '' ? Math.round((width - art) / 2) : edge + 4} top={Math.round((height - art) / 2)} width={art} height={art} tint={ink} />}
    {label !== '' && <Label value={text} fontSize={fit(text, size, room)} color={ink} {...TITLE}
      uiTransform={{ ...at(left, 0), width: room, height, pointerFilter: GHOST }} />}
  </UiEntity>
}

/** The open channel of a bar housing of this size: where it starts, and how big it is. */
function channel(width: number, height: number) {
  const k = UI_KIT.tube, x = Math.round(height * k.left), y = Math.round(height * k.top)
  return { x, y, w: width - x - Math.round(height * k.right), h: height - y - Math.round(height * k.bottom) }
}

/**
 * A bar in its housing. The fill is drawn first and the housing over it, so the fill shows through
 * the housing's open channel and takes its cut corners. `marks` divides it into equal parts, and
 * anything put inside is drawn in the channel, over the fill.
 */
function Tube({ value, width, height, color, marks = 0, box = {}, children }: { value: number; width: number; height: number; color: Color4; marks?: number; box?: UiTransformProps; children?: ReactEcs.JSX.ReactNode }) {
  const { x, y, w, h } = channel(width, height), fill = Math.round(saturate(value) * w)
  return <UiEntity uiTransform={{ width, height, pointerFilter: GHOST, ...box }}>
    <UiEntity uiTransform={{ ...at(x - 2, y - 2), width: w + 4, height: h + 4, pointerFilter: GHOST }} uiBackground={{ color: TRACK }} />
    {fill > 0 && <Art src="images/ui-fill.png" left={x - 2} top={y - 2} width={fill + 2} height={h + 4} tint={color} />}
    {Array.from({ length: marks }, (_, i) => <UiEntity key={i} uiTransform={{ ...at(x + Math.round(w * (i + 1) / (marks + 1)) - 2, y - 2), width: 4, height: h + 4, pointerFilter: GHOST }} uiBackground={{ color: INK }} />)}
    <UiEntity uiTransform={{ ...at(x, y), width: w, height: h, pointerFilter: GHOST }}>{children}</UiEntity>
    <UiEntity uiTransform={{ ...at(x, y), width: w, height: Math.round(h * .36), pointerFilter: GHOST }} uiBackground={{ color: rgba(1, 1, 1, .13) }} />
    <Slices art={TUBE} cap={UI_KIT.tube.cap} width={width} height={height} />
  </UiEntity>
}

/** A thin flat bar that fills from the left, for timers that sit on the scene with no housing. */
function Bar({ value, width, height, color, box = {} }: { value: number; width: number; height: number; color: Color4; box?: UiTransformProps }) {
  return <UiEntity uiTransform={{ width, height, pointerFilter: GHOST, ...box }} uiBackground={{ color: fade(TRACK, .85) }}>
    <UiEntity uiTransform={{ ...at(0, 0), width: Math.round(saturate(value) * width), height, pointerFilter: GHOST }} uiBackground={{ color }} />
  </UiEntity>
}

/**
 * Menus and cards are drawn to fit a phone. A desktop canvas is half as tall again, where the same
 * sizes would look lost, so there they are drawn larger: `z` scales a size for the screen in use.
 * The HUD is not scaled; it wants to stay out of the way.
 */
let zoom = 1
const z = (n: number) => Math.round(n * zoom)

/**
 * A bolted panel of a given size, with its contents stacked in the middle. Every piece is placed by
 * its own numbers, so the panel is the same on every client: corners at their own shape, the edges
 * stretched along, and plain glass between.
 */
function Panel({ width, height, corner = z(96), box = {}, children }: { width: number; height: number; corner?: number; box?: UiTransformProps; children?: ReactEcs.JSX.ReactNode }) {
  const ch = Math.min(corner, Math.floor(height / 2)), cw = Math.min(Math.round(ch * UI_KIT.panelCorner), Math.floor(width / 2))
  const mw = width - cw * 2, mh = height - ch * 2, right = width - cw, bottom = height - ch
  return <UiEntity uiTransform={{ width, height, pointerFilter: 'block', ...box }}>
    <Art src={PANEL.tl} left={0} top={0} width={cw} height={ch} />
    {mw > 0 && <Art src={PANEL.t} left={cw} top={0} width={mw} height={ch} />}
    <Art src={PANEL.tr} left={right} top={0} width={cw} height={ch} />
    {mh > 0 && <Art src={PANEL.l} left={0} top={ch} width={cw} height={mh} />}
    {mh > 0 && mw > 0 && <Art src={PANEL.c} left={cw} top={ch} width={mw} height={mh} />}
    {mh > 0 && <Art src={PANEL.r} left={right} top={ch} width={cw} height={mh} />}
    <Art src={PANEL.bl} left={0} top={bottom} width={cw} height={ch} />
    {mw > 0 && <Art src={PANEL.b} left={cw} top={bottom} width={mw} height={ch} />}
    <Art src={PANEL.br} left={right} top={bottom} width={cw} height={ch} />
    <UiEntity uiTransform={{ ...at(0, 0), width, height, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>{children}</UiEntity>
  </UiEntity>
}
/** How far a panel's contents stay in from its top and bottom, to clear the frame. */
const rim = () => z(40)

/** The wordmark. */
function Logo({ width, box = {} }: { width: number; box?: UiTransformProps }) {
  return <UiEntity uiTransform={{ width, height: Math.round(width / UI_KIT.logo), pointerFilter: GHOST, ...box }}
    uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-logo.png' }, color: WHITE }} />
}

/** Sound, music, effects and lighting, as a two-by-two block of switches. A switch that is off is drawn dim. */
const optionsHeight = () => 2 * (z(72) + 10)
function Options({ width }: { width: number }) {
  const w = Math.floor(width / 2) - 10, size = z(17), height = z(72)
  const row = { flexDirection: 'row' as const, justifyContent: 'center' as const, width, height: height + 10 }
  return <UiEntity uiTransform={{ width, height: optionsHeight(), flexDirection: 'column', alignItems: 'center' }}>
    <UiEntity uiTransform={row}>
      <Btn id="set-sound" label={view.muted ? 'SOUND OFF' : 'SOUND ON'} action={toggleMute} width={w} height={height} color={view.muted ? DIM : ACID} size={size} />
      <Btn id="set-music" label={view.music ? 'MUSIC ON' : 'MUSIC OFF'} action={toggleMusic} width={w} height={height} color={view.music ? ACID : DIM} size={size} />
    </UiEntity>
    <UiEntity uiTransform={row}>
      <Btn id="set-fx" label={view.reduced ? 'EFFECTS LOW' : 'EFFECTS FULL'} action={toggleReduced} width={w} height={height} color={view.reduced ? DIM : ACID} size={size} />
      <Btn id="set-light" label={view.cinematic ? 'CINEMATIC ON' : 'CINEMATIC OFF'} action={toggleCinematic} width={w} height={height} color={view.cinematic ? ACID : DIM} size={size} />
    </UiEntity>
  </UiEntity>
}

/** Full-screen art that covers the canvas at any aspect ratio. */
function Cover({ src, tint = WHITE }: { src: string; tint?: Color4 }) {
  const W = view.uiWidth, H = view.uiHeight, w = Math.max(W, H * 16 / 9), h = Math.max(H, W * 9 / 16)
  return <UiEntity uiTransform={{ ...FULL, overflow: 'hidden', pointerFilter: GHOST }} uiBackground={{ color: BLACK }}>
    <UiEntity uiTransform={{ ...at((W - w) / 2, (H - h) / 2), width: w, height: h, pointerFilter: GHOST }}
      uiBackground={{ textureMode: 'stretch', texture: { src }, color: tint }} />
  </UiEntity>
}

/** A dark sheet over the whole screen that also swallows presses meant for whatever is under it. */
function Dim({ alpha }: { alpha: number }) {
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: 'block' }} uiBackground={{ color: rgba(.01, .012, .03, alpha) }} />
}

function Vignette() {
  const low = game.active && game.health <= 30, hurt = saturate(view.hurt / .65) * (view.reduced ? .5 : 1)
  // The low-vitals pulse is about 0.6 Hz, well under the three-per-second flash limit.
  const pulse = low ? .22 + .16 * Math.sin(view.clock * 4) : 0, red = Math.max(hurt * .85, pulse)
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-vignette.png' }, color: rgba(0, 0, 0, .55) }} />
    {red > 0 && <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-vignette.png' }, color: rgba(1, .05, .16, red) }} />}
  </UiEntity>
}

/**
 * The aim pad: a grid of cells over the whole screen, under every button. A finger on a cell aims at
 * it and holds the fire action down. The runtime refines the aim from there.
 */
const FIRE = { actions: [InputAction.IA_POINTER] }
const CELLS = Array.from({ length: TOUCH_COLS * TOUCH_ROWS }, (_, i) => {
  const col = i % TOUCH_COLS, row = Math.floor(i / TOUCH_COLS), c = touchCell(col, row)
  return { col, row, down: () => touchAim(c.x, c.y, c.hx, c.hy) }
})
function TouchPad() {
  const w = view.uiWidth / TOUCH_COLS, h = view.uiHeight / TOUCH_ROWS
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {CELLS.map((c, i) => <UiEntity key={i} onMouseDown={c.down} onMouseUp={touchEnd} uiInputBinding={FIRE}
      uiTransform={{ ...at(c.col * w, c.row * h), width: w + 1, height: h + 1, pointerFilter: 'block' }} uiBackground={{ color: rgba(0, 0, 0, .01) }} />)}
  </UiEntity>
}

/** Top centre: where the player is, how far through it, and what to do right now. */
function Objective() {
  const b = bounds(), width = Math.min(680, b.width - 560), boss = game.room === 3
  const danger = ['windup', 'slam', 'barrage', 'beam', 'sweep', 'final', 'transition'].includes(game.state)
  const shielded = boss && game.shielded
  const color = !boss ? ACID : game.vulnerable ? GOLD : shielded ? CYAN : danger ? RED : VIOLET
  const name = shielded ? 'THE OVERSEER  •  SHIELDED' : boss ? 'THE OVERSEER' : game.room === 1 ? 'CAPTURE BAY' : 'CONTROL ROOM'
  const count = boss ? `ACT ${game.phase} / 3`
    : game.room === 2 && (game.state === 'shield' || game.state === 'travel') ? `CORES ${game.generators.filter(h => h === 0).length} / 2`
    : `${game.defeated} / ${game.waveTotal}`
  const timed = game.state === 'windup' || game.state === 'beam' || game.state === 'exposed' || game.state === 'final'
  return <UiEntity uiTransform={{ ...at(b.cx - width / 2, b.top - 6), width, flexDirection: 'column', alignItems: 'center', opacity: 1 - view.cine, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ width: width - 40, height: 32, flexDirection: 'row', justifyContent: 'space-between', pointerFilter: GHOST }}>
      <Txt value={name} size={22} color={color} align="middle-left" width={width - 240} height={32} shadow />
      <Txt value={count} size={19} align="middle-right" width={190} height={32} shadow />
    </UiEntity>
    <Tube value={game.objectiveProgress} width={width} height={44} color={color} marks={boss ? 2 : 0} />
    {game.active && <UiEntity uiTransform={{ width, height: 40, margin: { top: 2 }, justifyContent: 'center', pointerFilter: GHOST }}>
      <Txt value={plain(game.prompt)} size={24} face={BODY} color={game.state === 'exposed' ? GOLD : danger ? RED : PAPER} width={900} height={40} shadow box={at((width - 900) / 2, 0)} />
    </UiEntity>}
    {timed && <Bar value={game.timer / game.stateDuration} color={game.state === 'exposed' ? GOLD : RED} width={420} height={game.state === 'exposed' ? 10 : 6} />}
  </UiEntity>
}

/** Bottom centre: how much the player has left. */
function Vitals() {
  const b = bounds(), width = 420, health = game.health
  const vital = health > 50 ? ACID : health > 25 ? GOLD : RED
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { left: b.cx - width / 2, bottom: b.bottom - 6 }, width, height: 86, flexDirection: 'column', alignItems: 'center', opacity: 1 - view.cine * .85, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ width: width - 44, height: 36, flexDirection: 'row', justifyContent: 'space-between', pointerFilter: GHOST }}>
      <Txt value={coop.role === 'off' ? 'VITALS' : 'TEAM VITALS'} size={19} face={BODY} color={PAPER} align="bottom-left" width={180} height={34} shadow />
      <Txt value={String(health)} size={30} color={vital} align="bottom-right" width={120} height={36} shadow />
    </UiEntity>
    <Tube value={health / 100} width={width} height={50} color={vital} />
  </UiEntity>
}

/** Top right: the run's time and the score, and on a phone the pause button, which a desktop has a key for. */
function Score() {
  const b = bounds()
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { right: b.right, top: b.top }, height: 96, flexDirection: 'row', alignItems: 'flex-start', opacity: 1 - view.cine, pointerFilter: GHOST }}>
    {!view.mobile && <UiEntity uiTransform={{ width: 130, height: 80, flexDirection: 'column', alignItems: 'flex-end', pointerFilter: GHOST }}>
      <Txt value="TIME" size={18} face={BODY} color={VIOLET} align="middle-right" width={130} height={24} shadow />
      <Txt value={game.runTime} size={40} align="middle-right" width={130} height={50} shadow />
    </UiEntity>}
    <UiEntity uiTransform={{ width: 240, height: 80, flexDirection: 'column', alignItems: 'flex-end', pointerFilter: GHOST }}>
      {/* A phone has no room beside the objective for a second column, so there the time takes the label's place. */}
      <Txt value={view.mobile ? game.runTime : 'SCORE'} size={view.mobile ? 22 : 18} face={BODY} color={view.mobile ? PAPER : VIOLET} align="middle-right" width={240} height={24} shadow />
      <Txt value={String(game.score)} size={40} align="middle-right" width={240} height={50} shadow />
    </UiEntity>
    {view.mobile && <Btn id="pause" label="" icon="pause" action={pause} width={112} height={84} margin={{ left: 12 }} />}
  </UiEntity>
}

/** Bottom right: the magazine, as a number and a row of cells. On a phone the reload button sits under it; on a desktop the keys are named there. */
function Weapon() {
  const b = bounds(), width = 252, reloading = game.reloadLeft > 0, low = game.ammo <= 3
  const window = reloading && !game.reloadTried && game.reloadProgress >= PERFECT_START && game.reloadProgress <= PERFECT_END
  const state = view.perfect > 0 || window ? ACID : low && !reloading ? RED : PAPER
  const note = view.perfect > 0 ? 'PERFECT RELOAD' : reloading ? (game.reloadTried ? 'RELOADING' : view.mobile ? 'TAP AGAIN IN THE GREEN' : 'PRESS [E] IN THE GREEN') : low ? 'LOW AMMO' : ''
  const cell = 34, cellWidth = Math.round(cell * UI_KIT.cell), gap = Math.floor((width - 8 - cellWidth * MAGAZINE) / (MAGAZINE - 1))
  const slot = channel(width, 34)
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { right: b.right, bottom: b.bottom - 4 }, width, flexDirection: 'column', alignItems: 'flex-end', opacity: 1 - view.cine * .85, pointerFilter: GHOST }}>
    <Txt value={note} size={18} face={BODY} color={state} align="bottom-right" width={width} height={24} shadow />
    <UiEntity uiTransform={{ width, height: 70, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'flex-end', pointerFilter: GHOST }}>
      <Txt value={String(game.ammo).padStart(2, '0')} size={64} color={reloading ? DIM : low ? RED : PAPER} align="bottom-right" width={150} height={70} shadow />
      <Txt value={`/ ${MAGAZINE}`} size={24} color={DIM} align="bottom-right" width={64} height={58} shadow />
    </UiEntity>
    <UiEntity uiTransform={{ width, height: cell, margin: { top: 2 }, flexDirection: 'row', justifyContent: 'flex-end', pointerFilter: GHOST }}>
      {Array.from({ length: MAGAZINE }, (_, i) => <UiEntity key={i} uiTransform={{ width: cellWidth, height: cell, margin: { left: i === 0 ? 0 : gap }, pointerFilter: GHOST }}
        uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-cell.png' }, color: reloading ? rgba(.3, .33, .4, .8) : i < game.ammo ? (low ? RED : ACID) : rgba(.24, .26, .32, .75) }} />)}
    </UiEntity>
    <UiEntity uiTransform={{ width, height: 34, margin: { top: 4 }, pointerFilter: GHOST }}>
      {reloading && <Tube value={0} width={width} height={34} color={ACID}>
        <UiEntity uiTransform={{ ...at(Math.round(PERFECT_START * slot.w), 0), width: Math.round((PERFECT_END - PERFECT_START) * slot.w), height: slot.h, pointerFilter: GHOST }}
          uiBackground={{ color: game.reloadTried ? fade(RED, .5) : ACID }} />
        <UiEntity uiTransform={{ ...at(Math.round(game.reloadProgress * slot.w) - 2, 0), width: 5, height: slot.h, pointerFilter: GHOST }} uiBackground={{ color: WHITE }} />
      </Tube>}
    </UiEntity>
    {view.mobile
      ? <Btn id="reload" label={reloading ? (game.reloadTried ? 'WAIT' : window ? 'NOW' : 'LOADING') : 'RELOAD'} icon="reload" action={reloadWeapon} width={width} height={108} size={window ? 30 : 24}
        skin={window ? 'green' : low && !reloading ? 'red' : 'frame'} color={reloading ? DIM : ACID} margin={{ top: 4 }} />
      : <Txt value="[E]  RELOAD     [F]  PAUSE" size={17} face={BODY} color={DIM} align="middle-right" width={width} height={28} shadow box={{ margin: { top: 2 } }} />}
  </UiEntity>
}

function Combo() {
  const b = bounds(), tier = game.multiplier, color = tier >= 3 ? RED : tier >= 2 ? GOLD : ACID, kick = 1 + .3 * saturate(view.comboPulse / .6)
  const toNext = COMBO_STEP - game.combo % COMBO_STEP
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { right: b.right, top: b.top + 112 }, width: 240, height: 170, flexDirection: 'column', alignItems: 'flex-end', pointerFilter: GHOST }}>
    <Txt value={`x${tier}`} size={Math.round(58 * kick)} color={color} align="middle-right" width={240} height={86} shadow />
    <Txt value={`${game.combo} HIT STREAK`} size={20} face={BODY} align="middle-right" width={240} height={28} shadow />
    <Bar value={game.comboTimer / COMBO_WINDOW} width={180} height={6} color={color} box={{ margin: { top: 6 } }} />
    {tier < 4 && <Txt value={`${toNext} TO NEXT TIER`} size={15} face={BODY} color={DIM} align="middle-right" width={240} height={24} shadow box={{ margin: { top: 4 } }} />}
  </UiEntity>
}

function Reticle() {
  const x = view.aimX * view.uiWidth, y = view.aimY * view.uiHeight
  const size = 64 + 30 * view.spread + (view.critical ? 8 : 0)
  const color = view.critical ? RED : view.target ? GOLD : WHITE
  const mark = view.hitKind === 'kill' ? 96 : view.hitKind === 'crit' || view.hitKind === 'weak' ? 80 : 60
  const markColor = view.hitKind === 'kill' ? RED : view.hitKind === 'crit' || view.hitKind === 'weak' ? GOLD : WHITE
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ ...at(x - size / 2, y - size / 2), width: size, height: size, pointerFilter: GHOST }}
      uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-reticle.png' }, color }} />
    {view.hit > 0 && <UiEntity uiTransform={{ ...at(x - mark / 2, y - mark / 2), width: mark, height: mark, pointerFilter: GHOST }}
      uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-hitmarker.png' }, color: fade(markColor, saturate(view.hit / .12)) }} />}
    {view.pops.map((p, i) => {
      const big = p.kind === 'kill' || p.kind === 'crit', t = p.age / POP_SECONDS
      return <Label key={i} value={p.text} fontSize={Math.round((big ? 30 : 22) * pop(saturate(p.age / .16)))}
        color={fade(p.kind === 'kill' ? RED : big || p.kind === 'weak' ? GOLD : PAPER, 1 - t * t)} {...TITLE}
        uiTransform={{ ...at(p.x - 90, p.y - 70 * t), width: 180, height: 44, pointerFilter: GHOST }} />
    })}
  </UiEntity>
}

/** A box around the thing that is about to hurt the player, drawn as four bars so its middle stays clear. */
function ThreatMarker() {
  const color = view.markUrgent ? RED : GOLD, s = view.markSize, t = 3
  const bar = (left: number, top: number, width: number, height: number) => <UiEntity uiTransform={{ ...at(left, top), width, height, pointerFilter: GHOST }} uiBackground={{ color }} />
  return <UiEntity uiTransform={{ ...at(view.markX - s / 2, view.markY - s / 2), width: s, height: s, pointerFilter: GHOST }}>
    {bar(0, 0, s, t)}{bar(0, s - t, s, t)}{bar(0, 0, t, s)}{bar(s - t, 0, t, s)}
    <Txt value={view.markText} size={20} color={color} width={280} height={34} shadow box={at(s / 2 - 140, -40)} />
    <Txt value={view.markNote} size={18} face={BODY} width={240} height={30} shadow box={at(s / 2 - 120, s + 6)} />
  </UiEntity>
}

function Callouts() {
  const b = bounds(), wide = Math.min(1300, b.width)
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {view.calloutTime > 0 && <Txt value={view.callout} size={Math.round(46 * pop(saturate(view.calloutAge / .22)))}
      color={fade(view.callout === 'ARMORED' ? CYAN : GOLD, saturate(view.calloutTime / .18))} width={wide} height={76} shadow box={at(b.cx - wide / 2, b.H * .6 - 36)} />}
    {game.feedbackTime > 0 && <Txt value={plain(game.feedback)} size={24} face={BODY} color={ACID} width={Math.min(900, b.width)} height={36} shadow
      box={{ positionType: 'absolute', position: { left: b.cx - Math.min(900, b.width) / 2, bottom: b.bottom + 190 } }} />}
  </UiEntity>
}

/**
 * Who is speaking and what they are saying, for every recorded line. During a fight it sits between
 * the vitals and the magazine, above the vitals, and wraps when that gap is narrow; over the results it moves to the top.
 */
function Subtitles({ over }: { over: boolean }) {
  const b = bounds(), boss = voice.speaker === 'boss', color = boss ? VIOLET : CYAN
  const width = Math.max(520, Math.min(1040, over ? b.width : b.width - 2 * 300)), narrow = width < 900, height = narrow ? 92 : 68
  const alpha = saturate(voice.age / .15) * saturate(voice.left / .3), text = width - 6 - (boss ? height : 0) - 36
  return <UiEntity uiTransform={{ positionType: 'absolute', position: over ? { top: b.top - 6, left: b.cx - width / 2 } : { bottom: b.bottom + 92, left: b.cx - width / 2 }, width, height, flexDirection: 'row', alignItems: 'center', opacity: alpha, pointerFilter: GHOST }}
    uiBackground={{ color: PANE }}>
    <UiEntity uiTransform={{ width: 6, height, pointerFilter: GHOST }} uiBackground={{ color }} />
    {boss && <UiEntity uiTransform={{ width: height, height, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src: 'images/portrait-overseer.jpg' } }} />}
    <UiEntity uiTransform={{ width: text + 36, height, flexDirection: 'column', justifyContent: 'center', padding: { left: 18, right: 18 }, pointerFilter: GHOST }}>
      <Txt value={boss ? 'THE OVERSEER' : 'SHIP COMPUTER'} size={13} color={color} align="middle-left" width={text} height={22} />
      <Txt value={voice.text} size={narrow ? 22 : 25} face={BODY} align={narrow ? 'top-left' : 'middle-left'} width={text} height={narrow ? 56 : 34} wrap={narrow} />
    </UiEntity>
  </UiEntity>
}

/** Black bars and a name card for the moments the game takes the controls away. */
function Cinematic() {
  const b = bounds(), bar = Math.round(view.cine * b.H * .1), wide = Math.min(1200, b.width)
  const card = game.room === 3 && game.state === 'intro'
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ ...at(0, 0), width: '100%', height: bar, pointerFilter: GHOST }} uiBackground={{ color: BLACK }} />
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 0, left: 0 }, width: '100%', height: bar, pointerFilter: GHOST }} uiBackground={{ color: BLACK }} />
    {card && <UiEntity uiTransform={{ ...at(b.cx - wide / 2, b.H * .6), width: wide, height: 150, flexDirection: 'column', alignItems: 'center', opacity: saturate(view.cine * 1.4), pointerFilter: GHOST }}>
      <Txt value="COMMAND DECK" size={24} face={BODY} color={PAPER} width={wide} height={34} shadow />
      <Txt value="THE OVERSEER" size={72} color={VIOLET} width={wide} height={100} shadow />
    </UiEntity>}
  </UiEntity>
}

/** A panel in the middle of what the phone leaves free, over a darkened screen. */
function Sheet({ alpha, width, height, children }: { alpha: number; width: number; height: number; children?: ReactEcs.JSX.ReactNode }) {
  const b = bounds()
  return <UiEntity uiTransform={{ ...FULL }}>
    <Dim alpha={alpha} />
    <UiEntity uiTransform={{ ...at(b.cx - width / 2, b.top), width, height: b.height, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Panel width={width} height={height}>{children}</Panel>
    </UiEntity>
  </UiEntity>
}

/** A fight on hold. Over a co-op run it is only a menu: the other player is still fighting. */
function Paused() {
  const width = z(620), inner = width - z(96), solo = coop.role === 'off', half = Math.floor(inner / 2) - 10
  const height = z(72) + z(104) + 10 + optionsHeight() + z(72) + 10 + z(30) + 2 * rim()
  return <Sheet alpha={.72} width={width} height={height}>
    <Txt value={solo ? 'PAUSED' : 'MENU'} size={z(54)} color={ACID} width={inner} height={z(72)} />
    <Btn id="resume" label="RESUME" action={confirm} width={inner - 10} height={z(104)} primary chip="E" size={z(38)} />
    <Options width={inner} />
    <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', width: inner, height: z(72) + 10 }}>
      <Btn id="pause-help" label="HOW TO PLAY" action={openHelp} width={half} height={z(72)} size={z(17)} />
      <Btn id="quit" label="QUIT TO MENU" action={toMenu} width={half} height={z(72)} chip="F" size={z(17)} />
    </UiEntity>
    <Txt value={solo ? (view.mobile ? 'The fight is held until you resume.' : 'Tip: press U to hide the Decentraland UI.') : 'Co-op does not pause: your partner is still fighting.'} size={z(19)} face={BODY} color={DIM} width={inner} height={z(30)} />
  </Sheet>
}

function SettingsSheet() {
  const width = z(620), inner = width - z(96)
  return <Sheet alpha={.78} width={width} height={z(70) + optionsHeight() + z(88) + 20 + 2 * rim()}>
    <Txt value="SETTINGS" size={z(46)} color={ACID} width={inner} height={z(70)} />
    <Options width={inner} />
    <Btn id="set-done" label="DONE" action={toggleSettings} width={z(340)} height={z(88)} primary chip="E" size={z(30)} margin={10} />
  </Sheet>
}

function HelpCard({ n, title, body, color, width }: { n: string; title: string; body: string; color: Color4; width: number }) {
  const height = z(236), pad = z(34), text = width - pad * 2
  return <UiEntity uiTransform={{ width, height, margin: { left: 6, right: 6 }, pointerFilter: GHOST }}>
    <Panel width={width} height={height} corner={z(70)} />
    <Txt value={n} size={z(44)} color={color} align="middle-left" width={z(46)} height={z(56)} box={at(pad, z(24))} />
    <Txt value={title} size={fit(title, z(20), text - z(48))} align="middle-left" width={text - z(48)} height={z(56)} box={at(pad + z(48), z(24))} />
    <Txt value={body} size={z(21)} face={BODY} color={PAPER} align="top-left" width={text} height={z(132)} wrap box={at(pad, z(84))} />
  </UiEntity>
}

/** The briefing. It opens before a player's first run, and from the menus after that. */
function Help() {
  const b = bounds(), touch = view.mobile, card = Math.min(z(360), Math.floor((b.width - 40) / 3)), width = card * 3 + 36
  return <UiEntity uiTransform={{ ...FULL }}>
    <Dim alpha={.84} />
    <UiEntity uiTransform={{ ...at(b.cx - width / 2, b.top), width, height: b.height, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Txt value="HOW TO PLAY" size={z(48)} color={ACID} width={width} height={z(72)} shadow />
      <UiEntity uiTransform={{ width, height: z(236) + 12, flexDirection: 'row', justifyContent: 'center', margin: { top: 6 }, pointerFilter: GHOST }}>
        <HelpCard n="1" title="AIM AND FIRE" color={ACID} width={card}
          body={touch ? 'Touch a target to aim at it. Keep your finger down to keep firing.' : 'Move the mouse to aim. Hold the left button to fire.'} />
        <HelpCard n="2" title="RELOAD FAST" color={GOLD} width={card}
          body={touch ? 'Tap RELOAD when you run dry. Tap it again while the marker is in the green and the reload is instant.' : 'Press E to reload. Press E again while the marker is in the green and the reload is instant.'} />
        <HelpCard n="3" title="HIT WHAT HURTS" color={VIOLET} width={card}
          body="Headshots hit twice as hard. Shoot the glowing hand to break the attack. Streaks multiply your score." />
      </UiEntity>
      <Btn id="help-done" label="GOT IT" action={confirm} width={z(400)} height={z(100)} primary chip="E" size={z(36)} margin={12} />
      {!touch && <Txt value="Tip: press U to hide the Decentraland UI." size={z(18)} face={BODY} color={DIM} width={width} height={z(28)} shadow />}
    </UiEntity>
  </UiEntity>
}

/** The fastest escapes, kept by the scene's server. It shows as many of the ten as the screen has room for. */
function Board() {
  const b = bounds(), width = Math.min(z(720), b.width), inner = width - z(110), line = z(38)
  const room = Math.floor((b.height - z(72) - z(40) - z(112) - 2 * rim() - 24) / line)
  const rows = escapes.board.slice(0, Math.max(3, Math.min(BOARD_SIZE, room))), height = line * Math.max(rows.length, 3) + z(40) + 2 * rim()
  const note = !escapes.loaded ? "Reading the ship's records..." : rows.length === 0 ? 'Nobody has escaped yet. Be the first.' : ''
  const mine = escapes.best > 0 ? `YOUR BEST  ${escapeTime(escapes.best)}   PLACE ${escapes.rank}` : 'Finish a full run to get on the board.'
  return <UiEntity uiTransform={{ ...FULL }}>
    <Dim alpha={.84} />
    <UiEntity uiTransform={{ ...at(b.cx - width / 2, b.top), width, height: b.height, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Txt value="FASTEST ESCAPES" size={fit('FASTEST ESCAPES', z(48), width)} color={ACID} width={width} height={z(72)} shadow />
      <Panel width={width} height={height}>
        {note !== '' && <Txt value={note} size={z(21)} face={BODY} color={DIM} width={inner} height={line * 3} />}
        {rows.map((row, i) => {
          const color = row.address === escapes.me ? ACID : i === 0 ? GOLD : PAPER
          return <UiEntity key={row.address} uiTransform={{ width: inner, height: line, flexDirection: 'row', pointerFilter: GHOST }}>
            <Txt value={String(i + 1)} size={z(22)} color={color} align="middle-left" width={z(50)} height={line} />
            <Txt value={row.name} size={z(22)} face={BODY} color={color} align="middle-left" width={inner - z(50) - z(90) - z(130)} height={line} />
            <Txt value={row.players === 2 ? 'CO-OP' : ''} size={z(16)} face={BODY} color={VIOLET} align="middle-right" width={z(90)} height={line} />
            <Txt value={escapeTime(row.ms)} size={z(22)} color={color} align="middle-right" width={z(130)} height={line} />
          </UiEntity>
        })}
        <Txt value={mine} size={z(18)} face={BODY} color={escapes.best > 0 ? ACID : DIM} width={inner} height={z(40)} />
      </Panel>
      <Btn id="board-done" label="CLOSE" action={confirm} width={z(360)} height={z(92)} primary chip="E" size={z(30)} margin={10} />
    </UiEntity>
  </UiEntity>
}

function Stat({ label, value }: { label: string; value: string }) {
  return <UiEntity uiTransform={{ width: z(320), height: z(34), flexDirection: 'row', justifyContent: 'space-between', margin: { left: z(16), right: z(16) }, pointerFilter: GHOST }}>
    <Txt value={label} size={z(20)} face={BODY} color={DIM} align="middle-left" width={z(210)} height={z(34)} />
    <Txt value={value} size={z(20)} align="middle-right" width={z(110)} height={z(34)} />
  </UiEntity>
}

function Results() {
  const b = bounds(), won = game.state === 'won', width = Math.min(z(860), b.width), inner = width - z(110)
  const rank = game.rank, rankColor = rank === 'S' ? GOLD : rank === 'A' ? ACID : rank === 'B' ? CYAN : DIM
  const height = z(56) + z(30) + z(104) + z(140) + z(100) + 6 + 2 * rim()
  return <UiEntity uiTransform={{ ...FULL }}>
    <Cover src={won ? 'images/key-victory.jpg' : 'images/key-defeat.jpg'} tint={rgba(.62, .62, .62)} />
    <UiEntity uiTransform={{ ...at(b.cx - width / 2, b.top + 52), width, height: b.height - 52, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Panel width={width} height={height}>
        <Txt value={won ? 'CONTAINMENT BROKEN' : 'SPECIMEN RECAPTURED'} size={fit('SPECIMEN RECAPTURED', z(40), inner)} color={won ? ACID : RED} width={inner} height={z(56)} />
        <Txt value={!won ? 'They will be more careful with you this time.' : escapes.last === 0 ? 'You are going home.'
          : escapes.record ? `New best escape: ${escapeTime(escapes.last)}. Place ${escapes.rank} on the board.` : `Escaped in ${escapeTime(escapes.last)}. Your best is ${escapeTime(escapes.best)}.`}
          size={z(21)} face={BODY} color={won && escapes.record ? GOLD : DIM} width={inner} height={z(30)} />
        <UiEntity uiTransform={{ width: inner, height: z(104), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', pointerFilter: GHOST }}>
          {won && <Txt value={rank} size={z(92)} color={rankColor} width={z(150)} height={z(104)} />}
          <UiEntity uiTransform={{ width: z(340), height: z(86), flexDirection: 'column', justifyContent: 'center', pointerFilter: GHOST }}>
            <Txt value={won ? 'RANK' : 'FINAL SCORE'} size={z(18)} face={BODY} color={VIOLET} align="middle-left" width={z(340)} height={z(26)} />
            <Txt value={String(game.score)} size={z(46)} align="middle-left" width={z(340)} height={z(56)} />
          </UiEntity>
        </UiEntity>
        <UiEntity uiTransform={{ width: inner, height: z(140), flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', pointerFilter: GHOST }}>
          <Stat label="ACCURACY" value={`${game.accuracy}%`} />
          <Stat label="TIME" value={won ? escapeTime(Math.round(game.elapsed * 1000)) : game.runTime} />
          <Stat label="BEST STREAK" value={String(game.maxCombo)} />
          <Stat label="HEADSHOTS" value={String(game.headshots)} />
          <Stat label="PERFECT RELOADS" value={String(game.perfects)} />
          <Stat label="COUNTERS" value={String(game.interrupts)} />
          <Stat label="GUARDS DOWN" value={String(game.kills)} />
          <Stat label="BEST SCORE" value={String(game.best)} />
        </UiEntity>
        <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', height: z(100), margin: { top: 6 } }}>
          <Btn id="again" label="MAIN MENU" action={toMenu} primary chip="E" width={z(380)} height={z(92)} size={z(28)} />
          <Btn id="practice" label="BOSS PRACTICE" action={() => enter(true)} width={z(300)} height={z(72)} size={z(17)} />
        </UiEntity>
      </Panel>
    </UiEntity>
  </UiEntity>
}

/** Shown when the player has stepped out of the game but is still standing in the scene. */
function Lobby() {
  const b = bounds(), width = Math.min(z(800), b.width), inner = width - z(110), logo = z(330)
  const height = Math.round(logo / UI_KIT.logo) + z(32) + z(100) + 8 + 2 * rim() - z(20)
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { left: b.cx - width / 2, bottom: b.bottom + 10 }, width, height, flexDirection: 'column' }}>
    <Panel width={width} height={height}>
      <Logo width={logo} />
      <Txt value="They picked the wrong human. Shoot your way off the ship." size={z(21)} face={BODY} width={inner} height={z(32)} />
      <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', height: z(100), margin: { top: 8 } }}>
        <Btn id="start" label="BREAK OUT" action={() => enter()} primary chip="E" width={z(380)} height={z(92)} size={z(30)} />
        <Btn id="practice" label="BOSS PRACTICE" action={() => enter(true)} width={z(300)} height={z(72)} size={z(17)} />
      </UiEntity>
    </Panel>
  </UiEntity>
}

/** The choices on the main screen, or the co-op lobby once that is picked. */
function MenuChoices({ width }: { width: number }) {
  const half = Math.floor(width / 2) - 5, third = Math.floor((width - 12) / 3), small = z(72), size = z(18)
  const row = { width, height: small, margin: { top: 10 }, flexDirection: 'row' as const, justifyContent: 'space-between' as const }
  if (!view.coopLobby) return <UiEntity uiTransform={{ width, flexDirection: 'column', alignItems: 'center' }}>
    <Btn id="solo" label="PLAY SOLO" action={() => choosePlayers(1)} width={width} height={z(112)} primary chip="E" size={z(42)} emblem="images/ui-emblem-solo.png" margin={0} />
    <Btn id="coop" label="ONLINE CO-OP" action={() => choosePlayers(2)} width={width} height={z(90)} chip="2" size={z(28)} emblem="images/ui-emblem-coop.png" margin={{ top: 12 }} />
    <UiEntity uiTransform={row}>
      <Btn id="menu-practice" label="PRACTICE" action={() => enter(true)} width={third} height={small} size={z(16)} margin={0} />
      <Btn id="menu-board" label="BEST TIMES" action={openBoard} width={third} height={small} size={z(16)} margin={0} />
      <Btn id="menu-help" label="HOW TO PLAY" action={openHelp} width={third} height={small} size={z(16)} margin={0} />
    </UiEntity>
    <UiEntity uiTransform={row}>
      <Btn id="menu-settings" label="SETTINGS" action={toggleSettings} width={half} height={small} size={size} margin={0} />
      <Btn id="exit" label="LEAVE" action={back} width={half} height={small} chip="F" size={size} margin={0} />
    </UiEntity>
  </UiEntity>
  const lobbies = coop.lobbies.slice(0, 3), counting = coop.stage === 'countdown'
  return <UiEntity uiTransform={{ width, flexDirection: 'column', alignItems: 'center' }}>
    <Txt value={counting ? 'GET READY' : 'ONLINE CO-OP'} size={z(32)} color={GOLD} width={width} height={z(48)} shadow />
    {counting && <Txt value={String(Math.max(1, Math.ceil(coop.countdown)))} size={z(150)} color={GOLD} width={width} height={z(180)} shadow />}
    {!counting && coop.role === 'off' && <Btn id="host" label="HOST A GAME" action={() => coop.host()} width={width} height={z(100)} primary chip="E" size={z(34)} margin={{ top: 6, bottom: 8 }} />}
    {!counting && coop.role === 'off' && lobbies.map((lobby, i) => <Btn id={`join${i}`} label={`JOIN ${lobby.name}`.slice(0, 26)} action={() => coop.join(lobby)} width={width} height={small} size={z(20)} margin={{ bottom: 8 }} />)}
    {!counting && coop.role === 'off' && lobbies.length === 0 && <Txt value="Your partner needs to be in this scene and realm." size={z(20)} face={BODY} color={PAPER} width={width} height={z(32)} shadow />}
    {coop.notice !== '' && !counting && <Txt value={plain(coop.notice)} size={z(21)} face={BODY} color={GOLD} width={width} height={z(34)} shadow />}
    {!counting && <Btn id="coop-back" label="BACK" action={back} width={half} height={small} chip="F" size={size} margin={{ top: 10 }} />}
  </UiEntity>
}

/** The main screen. Its column is on the right, clear of a phone's own controls on the left, over a dark wash so it reads against the art. */
function Menu() {
  const b = bounds(), width = Math.min(z(520), b.width - 20), wash = Math.min(b.W, width + b.right + z(420))
  const logo = view.coopLobby ? Math.round(width * .62) : width
  return <UiEntity uiTransform={{ ...FULL }}>
    <Cover src="images/key-menu.jpg" />
    <Art src="images/ui-scrim.png" left={b.W - wash} top={0} width={wash} height={b.H} tint={rgba(.01, .012, .03, .92)} />
    <UiEntity uiTransform={{ positionType: 'absolute', position: { right: b.right + z(16), top: b.top }, width, height: b.height, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Logo width={logo} />
      <Txt value="CONTAINMENT BREACH" size={z(view.coopLobby ? 16 : 21)} color={PAPER} width={width} height={z(30)} shadow box={{ margin: { bottom: z(12) } }} />
      <MenuChoices width={width} />
    </UiEntity>
  </UiEntity>
}

function Intro() {
  const b = bounds(), wide = Math.min(1400, b.width)
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {intro.mode === 'fallback' && <Txt value={plain(introCaptions[intro.fallbackShot])} size={z(34)} color={ACID} width={wide} height={z(60)} shadow
      box={{ positionType: 'absolute', position: { bottom: b.bottom + z(110), left: b.cx - wide / 2 } }} />}
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: b.bottom, right: b.right } }}>
      <Btn id="skip" label="SKIP INTRO" action={confirm} width={z(300)} height={z(72)} chip="E" size={z(18)} margin={0} />
    </UiEntity>
  </UiEntity>
}

function Hud() {
  const over = game.state === 'won' || game.state === 'lost', playing = view.seated && !over
  const flash = view.reduced ? 0 : saturate(view.flash / .35) * .55
  const held = view.paused || view.help
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {playing && view.mobile && game.active && !held && <TouchPad />}
    {playing && <Vignette />}
    {playing && view.markVisible && <ThreatMarker />}
    {playing && <Cinematic />}
    {playing && <Objective />}
    {view.seated && game.combat && game.combo >= 3 && <Combo />}
    {view.seated && game.active && <Score />}
    {view.seated && game.active && <Vitals />}
    {view.seated && game.active && <Weapon />}
    {playing && <Callouts />}
    {view.seated && game.combat && !held && <Reticle />}
    {flash > 0 && <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ color: rgba(1, 1, 1, flash) }} />}
    {view.seated && over && <Results />}
    {view.seated && voice.line !== '' && !held && <Subtitles over={over} />}
    {!view.seated && <Lobby />}
    {view.fade > 0 && <UiEntity uiTransform={{ ...FULL, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerFilter: GHOST }} uiBackground={{ color: rgba(.012, .01, .02, view.fade) }}>
      {view.fade > .75 && <Txt value={game.room === 1 ? 'DECK II' : 'DECK III'} size={24} color={VIOLET} width={1200} height={40} />}
      {view.fade > .75 && <Txt value={game.room === 1 ? 'CONTROL ROOM' : 'THE OVERSEER'} size={60} color={ACID} width={1200} height={84} />}
    </UiEntity>}
    {view.seated && view.paused && !view.help && <Paused />}
  </UiEntity>
}

export function setupBossUi() {
  ReactEcsRenderer.setUiRenderer(() => {
    if (!view.hoverUi) hot = ''
    zoom = view.mobile ? 1 : Math.max(1, Math.min(1.35, view.uiHeight / 830))
    const menu = view.selectPlayers || view.coopLobby
    return <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', pointerFilter: GHOST }}>
      <Warm />
      {!view.awaitingIntro && !view.intro && !menu && <Hud />}
      {menu && <Menu />}
      {view.seated && view.settings && !view.help && <SettingsSheet />}
      {view.seated && view.help && (view.board ? <Board /> : <Help />)}
      {(view.awaitingIntro || (view.intro && intro.mode === 'loading')) && <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ color: BLACK }} />}
      {view.intro && <Intro />}
    </UiEntity>
  }, { virtualWidth: 1920, virtualHeight: 1080, screenInset: 'none' })
}
