import ReactEcs, { ReactEcsRenderer, UiEntity, Label } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import {
  game, view, coop, enter, leave, skipIntro, choosePlayers, uiClick,
  toggleMute, toggleMusic, toggleReduced, toggleCinematic, POP_SECONDS
} from './bellkeeper'
import { intro, introCaptions } from './intro'
import { MAGAZINE, COMBO_WINDOW, COMBO_STEP, PERFECT_START, PERFECT_END } from './boss-game'
import { pop, saturate } from './presentation'

/**
 * Layout notes. Sizes are virtual pixels on a 1920x1080 canvas (1600x720 on phones), so every
 * panel is sized to fit the smaller one. The left edge and the top-right corner belong to the
 * Explorer's own interface, so the HUD lives top-centre, bottom-centre and mid-right.
 */
const rgba = (r: number, g: number, b: number, a = 1) => Color4.create(r, g, b, a)
const fade = (c: Color4, a: number) => rgba(c.r, c.g, c.b, c.a * a)
const ACID = rgba(.62, 1, .25), CYAN = rgba(.3, .85, .95), VIOLET = rgba(.76, .4, 1), RED = rgba(1, .22, .3)
const GOLD = rgba(1, .82, .25), PAPER = rgba(.92, .95, .96), DIM = rgba(.56, .64, .7), WHITE = rgba(1, 1, 1)
const INK = rgba(.02, .035, .055, .9), TRACK = rgba(.09, .13, .17, .95), BLACK = rgba(0, 0, 0)

// A custom face only shows once the client has converted it; `font` is what renders until then.
const TITLE = { font: 'sans-serif' as const, fontSrc: 'fonts/Orbitron-Bold.ttf', textWrap: 'nowrap' as const }
const BODY = { font: 'sans-serif' as const, fontSrc: 'fonts/Rajdhani-SemiBold.ttf', textWrap: 'nowrap' as const }
const PANEL = { textureMode: 'nine-slices' as const, texture: { src: 'images/ui-panel.png' }, textureSlices: { top: .25, bottom: .25, left: .25, right: .25 } }
const FULL = { positionType: 'absolute' as const, position: { top: 0, left: 0 }, width: '100%' as const, height: '100%' as const }
const GHOST = 'none' as const

// The built-in fallback face has no glyphs for these, and each would hitch the first time it is drawn.
const plain = (text: string) => text.replace(/\s*\u2014\s*/g, ' - ').replace(/\s*\u2022\s*/g, ' / ').replace(/\u2026/g, '...')

let hot = ''
const hoverOn = (id: string) => () => { hot = id; view.hoverUi = true }
const hoverOff = (id: string) => () => { if (hot === id) hot = ''; view.hoverUi = false }

function Bar({ value, color, width, height, back = TRACK }: { value: number; color: Color4; width: number; height: number; back?: Color4 }) {
  return <UiEntity uiTransform={{ width, height, pointerFilter: GHOST }} uiBackground={{ color: back }}>
    <UiEntity uiTransform={{ width: Math.round(saturate(value) * width), height, pointerFilter: GHOST }} uiBackground={{ color }} />
  </UiEntity>
}

function Btn({ id, label, action, width = 300, height = 52, primary = false, size = 20 }: { id: string; label: string; action: () => void; width?: number; height?: number; primary?: boolean; size?: number }) {
  const over = hot === id, accent = primary ? ACID : CYAN
  return <UiEntity
    onMouseDown={() => { uiClick(); action() }} onMouseEnter={hoverOn(id)} onMouseLeave={hoverOff(id)}
    uiTransform={{ width, height, margin: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: over ? WHITE : accent, borderRadius: 4, pointerFilter: 'block' }}
    uiBackground={{ color: over ? fade(accent, .34) : primary ? fade(accent, .16) : rgba(.03, .07, .1, .92) }}>
    <Label value={label} fontSize={size} color={over ? WHITE : primary ? ACID : PAPER} {...TITLE} uiTransform={{ width: '100%', height: '100%', pointerFilter: GHOST }} />
  </UiEntity>
}

function Settings() {
  return <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', height: 48, margin: { top: 6 } }}>
    <Btn id="set-sound" label={view.muted ? 'SOUND OFF' : 'SOUND ON'} action={toggleMute} width={178} height={36} size={13} />
    <Btn id="set-music" label={view.music ? 'MUSIC ON' : 'MUSIC OFF'} action={toggleMusic} width={178} height={36} size={13} />
    <Btn id="set-fx" label={view.reduced ? 'EFFECTS REDUCED' : 'EFFECTS FULL'} action={toggleReduced} width={210} height={36} size={13} />
    <Btn id="set-light" label={view.cinematic ? 'LIGHTING CINEMATIC' : 'LIGHTING STANDARD'} action={toggleCinematic} width={240} height={36} size={13} />
  </UiEntity>
}

/** Full-screen art that covers the canvas at any aspect ratio. */
function Cover({ src, tint = WHITE }: { src: string; tint?: Color4 }) {
  const W = view.uiWidth, H = view.uiHeight, w = Math.max(W, H * 16 / 9), h = Math.max(H, W * 9 / 16)
  return <UiEntity uiTransform={{ ...FULL, overflow: 'hidden', pointerFilter: GHOST }} uiBackground={{ color: BLACK }}>
    <UiEntity uiTransform={{ positionType: 'absolute', position: { left: (W - w) / 2, top: (H - h) / 2 }, width: w, height: h, pointerFilter: GHOST }}
      uiBackground={{ textureMode: 'stretch', texture: { src }, color: tint }} />
  </UiEntity>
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

function Objective() {
  const W = view.uiWidth, width = 760, boss = game.room === 3
  const danger = ['windup', 'slam', 'barrage', 'final', 'transition'].includes(game.state)
  const color = !boss ? ACID : game.state === 'exposed' ? GOLD : danger ? RED : VIOLET
  const name = boss ? 'THE OVERSEER' : game.room === 1 ? 'CAPTURE BAY' : 'CONTROL ROOM'
  const count = boss ? `ACT ${game.phase} / 3`
    : game.room === 2 && (game.state === 'shield' || game.state === 'travel') ? `CORES ${game.generators.filter(h => h === 0).length} / 2`
    : `${game.defeated} / ${game.waveTotal}`
  const timed = game.state === 'windup' || game.state === 'exposed' || game.state === 'final'
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 24, left: (W - width) / 2 }, width, flexDirection: 'column', alignItems: 'center', opacity: 1 - view.cine, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ width, height: 34, flexDirection: 'row', justifyContent: 'space-between', pointerFilter: GHOST }}>
      <Label value={name} fontSize={22} color={color} textAlign="middle-left" {...TITLE} uiTransform={{ width: 480, height: 34, pointerFilter: GHOST }} />
      <Label value={count} fontSize={18} color={PAPER} textAlign="middle-right" {...TITLE} uiTransform={{ width: 260, height: 34, pointerFilter: GHOST }} />
    </UiEntity>
    <UiEntity uiTransform={{ width, height: 18, pointerFilter: GHOST }} uiBackground={{ color: TRACK }}>
      <UiEntity uiTransform={{ width: Math.round(saturate(game.objectiveProgress) * width), height: 18, pointerFilter: GHOST }} uiBackground={{ color }} />
      {boss && [1, 2].map(i => <UiEntity key={i} uiTransform={{ positionType: 'absolute', position: { left: Math.round(width * i / 3) - 2, top: 0 }, width: 4, height: 18, pointerFilter: GHOST }} uiBackground={{ color: INK }} />)}
    </UiEntity>
    {game.active && <Label value={plain(game.prompt)} fontSize={24} color={game.state === 'exposed' ? GOLD : danger ? RED : PAPER} {...BODY} uiTransform={{ width: 1100, height: 40, margin: { top: 8 }, pointerFilter: GHOST }} />}
    {timed && <Bar value={game.timer / game.stateDuration} color={game.state === 'exposed' ? GOLD : RED} width={420} height={game.state === 'exposed' ? 10 : 6} />}
  </UiEntity>
}

function Magazine() {
  const reloading = game.reloadLeft > 0, width = 234, low = game.ammo <= 3
  return <UiEntity uiTransform={{ width: 300, height: 84, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ width, height: 30, flexDirection: 'row', justifyContent: 'space-between', pointerFilter: GHOST }}>
      {Array.from({ length: MAGAZINE }, (_, i) => <UiEntity key={i} uiTransform={{ width: 14, height: 30, pointerFilter: GHOST }}
        uiBackground={{ color: reloading ? fade(DIM, .3) : i < game.ammo ? (low ? RED : ACID) : fade(DIM, .22) }} />)}
    </UiEntity>
    {reloading
      ? <UiEntity uiTransform={{ width, height: 12, margin: { top: 8 }, pointerFilter: GHOST }} uiBackground={{ color: TRACK }}>
        <UiEntity uiTransform={{ positionType: 'absolute', position: { left: Math.round(PERFECT_START * width), top: 0 }, width: Math.round((PERFECT_END - PERFECT_START) * width), height: 12, pointerFilter: GHOST }}
          uiBackground={{ color: game.reloadTried ? fade(RED, .45) : ACID }} />
        <UiEntity uiTransform={{ positionType: 'absolute', position: { left: Math.round(game.reloadProgress * width) - 2, top: -4 }, width: 4, height: 20, pointerFilter: GHOST }} uiBackground={{ color: WHITE }} />
      </UiEntity>
      : <UiEntity uiTransform={{ width, height: 12, margin: { top: 8 }, pointerFilter: GHOST }} />}
    <Label value={reloading ? (game.reloadTried ? 'RELOADING' : 'PRESS [E] IN THE GREEN') : low ? 'LOW AMMO - RELOAD [E]' : `${game.ammo} / ${MAGAZINE}`}
      fontSize={16} color={view.perfect > 0 ? ACID : reloading && !game.reloadTried ? ACID : low ? RED : DIM} {...BODY} uiTransform={{ width: 300, height: 24, margin: { top: 2 }, pointerFilter: GHOST }} />
  </UiEntity>
}

function Status() {
  const W = view.uiWidth, width = 860, health = game.health
  const vital = health > 50 ? ACID : health > 25 ? GOLD : RED
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 26, left: (W - width) / 2 }, width, height: 136, flexDirection: 'column', alignItems: 'center', opacity: 1 - view.cine * .85, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ width, height: 104, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: { left: 30, right: 30 }, pointerFilter: GHOST }} uiBackground={PANEL}>
      <UiEntity uiTransform={{ width: 230, height: 84, flexDirection: 'column', justifyContent: 'center', pointerFilter: GHOST }}>
        <UiEntity uiTransform={{ width: 230, height: 34, flexDirection: 'row', justifyContent: 'space-between', pointerFilter: GHOST }}>
          <Label value={coop.role === 'off' ? 'VITALS' : 'TEAM VITALS'} fontSize={16} color={DIM} textAlign="middle-left" {...BODY} uiTransform={{ width: 130, height: 34, pointerFilter: GHOST }} />
          <Label value={String(health)} fontSize={26} color={vital} textAlign="middle-right" {...TITLE} uiTransform={{ width: 96, height: 34, pointerFilter: GHOST }} />
        </UiEntity>
        <Bar value={health / 100} color={vital} width={230} height={14} />
      </UiEntity>
      <Magazine />
      <UiEntity uiTransform={{ width: 230, height: 84, flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-end', pointerFilter: GHOST }}>
        <Label value="SCORE" fontSize={16} color={DIM} textAlign="middle-right" {...BODY} uiTransform={{ width: 230, height: 24, pointerFilter: GHOST }} />
        <Label value={String(game.score)} fontSize={30} color={PAPER} textAlign="middle-right" {...TITLE} uiTransform={{ width: 230, height: 40, pointerFilter: GHOST }} />
      </UiEntity>
    </UiEntity>
    <Label value={view.mobile ? 'HOLD TO FIRE' : 'HOLD CLICK  FIRE     [E]  RELOAD     [F]  LEAVE     [3]  SOUND'} fontSize={15} color={DIM} {...BODY} uiTransform={{ width, height: 26, margin: { top: 4 }, pointerFilter: GHOST }} />
  </UiEntity>
}

function Combo() {
  const tier = game.multiplier, color = tier >= 3 ? RED : tier >= 2 ? GOLD : ACID, kick = 1 + .3 * saturate(view.comboPulse / .6)
  const toNext = COMBO_STEP - game.combo % COMBO_STEP
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { right: 70, top: view.uiHeight * .34 }, width: 240, height: 170, flexDirection: 'column', alignItems: 'flex-end', pointerFilter: GHOST }}>
    <Label value={`x${tier}`} fontSize={Math.round(58 * kick)} color={color} textAlign="middle-right" {...TITLE} uiTransform={{ width: 240, height: 86, pointerFilter: GHOST }} />
    <Label value={`${game.combo} HIT STREAK`} fontSize={20} color={PAPER} textAlign="middle-right" {...BODY} uiTransform={{ width: 240, height: 28, pointerFilter: GHOST }} />
    <UiEntity uiTransform={{ width: 180, height: 6, margin: { top: 6 }, justifyContent: 'flex-end', pointerFilter: GHOST }} uiBackground={{ color: TRACK }}>
      <UiEntity uiTransform={{ width: Math.round(saturate(game.comboTimer / COMBO_WINDOW) * 180), height: 6, pointerFilter: GHOST }} uiBackground={{ color }} />
    </UiEntity>
    {tier < 4 && <Label value={`${toNext} TO NEXT TIER`} fontSize={15} color={DIM} textAlign="middle-right" {...BODY} uiTransform={{ width: 240, height: 24, margin: { top: 4 }, pointerFilter: GHOST }} />}
  </UiEntity>
}

function Reticle() {
  const x = view.aimX * view.uiWidth, y = view.aimY * view.uiHeight
  const size = 64 + 30 * view.spread + (view.critical ? 8 : 0)
  const color = view.critical ? RED : view.target ? GOLD : WHITE
  const mark = view.hitKind === 'kill' ? 96 : view.hitKind === 'crit' || view.hitKind === 'weak' ? 80 : 60
  const markColor = view.hitKind === 'kill' ? RED : view.hitKind === 'crit' || view.hitKind === 'weak' ? GOLD : WHITE
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ positionType: 'absolute', position: { left: x - size / 2, top: y - size / 2 }, width: size, height: size, pointerFilter: GHOST }}
      uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-reticle.png' }, color }} />
    {view.hit > 0 && <UiEntity uiTransform={{ positionType: 'absolute', position: { left: x - mark / 2, top: y - mark / 2 }, width: mark, height: mark, pointerFilter: GHOST }}
      uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-hitmarker.png' }, color: fade(markColor, saturate(view.hit / .12)) }} />}
    {view.pops.map((p, i) => {
      const big = p.kind === 'kill' || p.kind === 'crit', t = p.age / POP_SECONDS
      return <Label key={i} value={p.text} fontSize={Math.round((big ? 30 : 22) * pop(saturate(p.age / .16)))}
        color={fade(p.kind === 'kill' ? RED : big || p.kind === 'weak' ? GOLD : PAPER, 1 - t * t)} {...TITLE}
        uiTransform={{ positionType: 'absolute', position: { left: p.x - 90, top: p.y - 70 * t }, width: 180, height: 44, pointerFilter: GHOST }} />
    })}
  </UiEntity>
}

function ThreatMarker() {
  const guard = game.room < 3, urgent = guard || game.state === 'windup', color = urgent ? RED : GOLD, s = view.markSize
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { left: view.markX - s / 2, top: view.markY - s / 2 }, width: s, height: s, borderWidth: 3, borderColor: color, borderRadius: 6, pointerFilter: GHOST }}>
    <Label value={guard ? 'ATTACKING' : game.state === 'windup' ? `BREAK  ${game.required - game.stagger}` : 'SHOOT'} fontSize={20} color={color} {...TITLE}
      uiTransform={{ positionType: 'absolute', position: { top: -40, left: s / 2 - 140 }, width: 280, height: 34, pointerFilter: GHOST }} />
    <Label value={guard ? 'SHOOT TO STOP' : `${Math.max(0, game.timer).toFixed(1)} s`} fontSize={18} color={PAPER} {...BODY}
      uiTransform={{ positionType: 'absolute', position: { bottom: -36, left: s / 2 - 120 }, width: 240, height: 30, pointerFilter: GHOST }} />
  </UiEntity>
}

function Callouts() {
  const W = view.uiWidth, H = view.uiHeight
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {view.calloutTime > 0 && <Label value={view.callout} fontSize={Math.round(46 * pop(saturate(view.calloutAge / .22)))}
      color={fade(view.callout === 'ARMORED' ? CYAN : GOLD, saturate(view.calloutTime / .18))} {...TITLE}
      uiTransform={{ positionType: 'absolute', position: { top: H * .66, left: (W - 1300) / 2 }, width: 1300, height: 76, pointerFilter: GHOST }} />}
    {game.feedbackTime > 0 && <Label value={plain(game.feedback)} fontSize={24} color={ACID} {...BODY}
      uiTransform={{ positionType: 'absolute', position: { bottom: 176, left: (W - 900) / 2 }, width: 900, height: 36, pointerFilter: GHOST }} />}
  </UiEntity>
}

/** Black bars and a name card for the moments the game takes the controls away. */
function Cinematic() {
  const W = view.uiWidth, H = view.uiHeight, bar = Math.round(view.cine * H * .1)
  const card = game.room === 3 && game.state === 'intro'
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: bar, pointerFilter: GHOST }} uiBackground={{ color: BLACK }} />
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 0, left: 0 }, width: '100%', height: bar, pointerFilter: GHOST }} uiBackground={{ color: BLACK }} />
    {card && <UiEntity uiTransform={{ positionType: 'absolute', position: { top: H * .62, left: (W - 1200) / 2 }, width: 1200, height: 150, flexDirection: 'column', alignItems: 'center', opacity: saturate(view.cine * 1.4), pointerFilter: GHOST }}>
      <Label value="COMMAND DECK" fontSize={22} color={CYAN} {...BODY} uiTransform={{ width: 1200, height: 34, pointerFilter: GHOST }} />
      <Label value="THE OVERSEER" fontSize={72} color={VIOLET} {...TITLE} uiTransform={{ width: 1200, height: 100, pointerFilter: GHOST }} />
    </UiEntity>}
  </UiEntity>
}

function Stat({ label, value }: { label: string; value: string }) {
  return <UiEntity uiTransform={{ width: 360, height: 38, flexDirection: 'row', justifyContent: 'space-between', margin: { left: 14, right: 14 }, pointerFilter: GHOST }}>
    <Label value={label} fontSize={19} color={DIM} textAlign="middle-left" {...BODY} uiTransform={{ width: 220, height: 38, pointerFilter: GHOST }} />
    <Label value={value} fontSize={21} color={PAPER} textAlign="middle-right" {...TITLE} uiTransform={{ width: 140, height: 38, pointerFilter: GHOST }} />
  </UiEntity>
}

function Results() {
  const W = view.uiWidth, H = view.uiHeight, won = game.state === 'won', width = 860, height = 590
  const rank = game.rank, rankColor = rank === 'S' ? GOLD : rank === 'A' ? ACID : rank === 'B' ? CYAN : DIM
  return <UiEntity uiTransform={{ ...FULL }}>
    <Cover src={won ? 'images/key-victory.jpg' : 'images/key-defeat.jpg'} tint={rgba(.62, .62, .62)} />
    <UiEntity uiTransform={{ positionType: 'absolute', position: { left: (W - width) / 2, top: Math.max(20, (H - height) / 2) }, width, height, flexDirection: 'column', alignItems: 'center', padding: { top: 26, bottom: 18 }, pointerFilter: 'block' }} uiBackground={PANEL}>
      <Label value={won ? 'CONTAINMENT BROKEN' : 'SPECIMEN RECAPTURED'} fontSize={40} color={won ? ACID : RED} {...TITLE} uiTransform={{ width: 800, height: 58, pointerFilter: GHOST }} />
      <Label value={won ? 'You are going home.' : 'They will be more careful with you this time.'} fontSize={21} color={DIM} {...BODY} uiTransform={{ width: 800, height: 32, pointerFilter: GHOST }} />
      <UiEntity uiTransform={{ width: 800, height: 118, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', pointerFilter: GHOST }}>
        {won && <Label value={rank} fontSize={92} color={rankColor} {...TITLE} uiTransform={{ width: 150, height: 118, pointerFilter: GHOST }} />}
        <UiEntity uiTransform={{ width: 360, height: 90, flexDirection: 'column', justifyContent: 'center', pointerFilter: GHOST }}>
          <Label value={won ? 'RANK' : 'FINAL SCORE'} fontSize={17} color={DIM} textAlign="middle-left" {...BODY} uiTransform={{ width: 360, height: 26, pointerFilter: GHOST }} />
          <Label value={String(game.score)} fontSize={46} color={PAPER} textAlign="middle-left" {...TITLE} uiTransform={{ width: 360, height: 60, pointerFilter: GHOST }} />
        </UiEntity>
      </UiEntity>
      <UiEntity uiTransform={{ width: 800, height: 164, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', pointerFilter: GHOST }}>
        <Stat label="ACCURACY" value={`${game.accuracy}%`} />
        <Stat label="TIME" value={game.runTime} />
        <Stat label="BEST STREAK" value={String(game.maxCombo)} />
        <Stat label="HEADSHOTS" value={String(game.headshots)} />
        <Stat label="PERFECT RELOADS" value={String(game.perfects)} />
        <Stat label="COUNTERS" value={String(game.interrupts)} />
        <Stat label="GUARDS DOWN" value={String(game.kills)} />
        <Stat label="BEST SCORE" value={String(game.best)} />
      </UiEntity>
      <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', height: 68, margin: { top: 8 } }}>
        <Btn id="again" label="TRY AGAIN  [E]" action={() => enter()} primary width={300} />
        <Btn id="practice" label="BOSS PRACTICE" action={() => enter(true)} width={250} />
        <Btn id="exit" label="LEAVE  [F]" action={leave} width={190} />
      </UiEntity>
      <Settings />
    </UiEntity>
  </UiEntity>
}

/** Shown when the player has stepped out of the game but is still standing in the scene. */
function Lobby() {
  const W = view.uiWidth, width = 820
  return <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 40, left: (W - width) / 2 }, width, height: 300, flexDirection: 'column', alignItems: 'center', padding: { top: 20 }, pointerFilter: 'block' }} uiBackground={PANEL}>
    <Label value="ABDUCTED" fontSize={44} color={ACID} {...TITLE} uiTransform={{ width: 760, height: 60, pointerFilter: GHOST }} />
    <Label value="They picked the wrong human. Shoot your way off the ship." fontSize={21} color={PAPER} {...BODY} uiTransform={{ width: 760, height: 32, pointerFilter: GHOST }} />
    <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'center', height: 68, margin: { top: 10 } }}>
      <Btn id="start" label="BREAK OUT  [E]" action={() => enter()} primary width={320} />
      <Btn id="practice" label="BOSS PRACTICE" action={() => enter(true)} width={260} />
    </UiEntity>
    <Settings />
    <Label value="Headshots hit twice as hard. Streaks multiply your score. Tap [E] in the green for an instant reload." fontSize={16} color={DIM} {...BODY} uiTransform={{ width: 800, height: 28, pointerFilter: GHOST }} />
  </UiEntity>
}

function PlayerChoice({ id, label, icon, action, selected }: { id: string; label: string; icon: string; action: () => void; selected: boolean }) {
  const over = hot === id, accent = selected ? ACID : CYAN
  return <UiEntity onMouseDown={() => { uiClick(); action() }} onMouseEnter={hoverOn(id)} onMouseLeave={hoverOff(id)}
    uiTransform={{ width: 330, height: 150, margin: 8, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: over ? WHITE : accent, borderRadius: 4, pointerFilter: 'block' }}
    uiBackground={{ color: over ? fade(accent, .3) : rgba(.03, .07, .1, .92) }}>
    <UiEntity uiTransform={{ width: 150, height: 75, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src: icon } }} />
    <Label value={label} fontSize={19} color={over ? WHITE : selected ? ACID : PAPER} {...TITLE} uiTransform={{ width: 320, height: 36, pointerFilter: GHOST }} />
  </UiEntity>
}

function PlayerSelect() {
  const lobbies = coop.lobbies.slice(0, 3)
  return <UiEntity uiTransform={{ ...FULL }}>
    <Cover src="images/key-menu.jpg" />
    <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ textureMode: 'stretch', texture: { src: 'images/ui-vignette.png' }, color: rgba(0, 0, 0, .7) }} />
    <UiEntity uiTransform={{ ...FULL, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', padding: { bottom: 34 }, pointerFilter: GHOST }}>
      <UiEntity uiTransform={{ width: 880, padding: { top: 18, bottom: 16, left: 20, right: 20 }, flexDirection: 'column', alignItems: 'center', pointerFilter: 'block' }} uiBackground={PANEL}>
        <Label value="ABDUCTED" fontSize={56} color={ACID} {...TITLE} uiTransform={{ width: 820, height: 72, pointerFilter: GHOST }} />
        <Label value="CONTAINMENT BREACH" fontSize={20} color={CYAN} {...TITLE} uiTransform={{ width: 820, height: 30, margin: { bottom: 8 }, pointerFilter: GHOST }} />
        {coop.stage === 'countdown'
          ? <Label value={String(Math.max(1, Math.ceil(coop.countdown)))} fontSize={96} color={GOLD} {...TITLE} uiTransform={{ width: 820, height: 150, pointerFilter: GHOST }} />
          : <UiEntity uiTransform={{ width: 820, flexDirection: 'row', justifyContent: 'center' }}>
            <PlayerChoice id="solo" label="SOLO  [1]" icon="images/player-1.png" action={() => choosePlayers(1)} selected={view.selectPlayers} />
            <PlayerChoice id="coop" label="ONLINE CO-OP  [2]" icon="images/player-2.png" action={() => choosePlayers(2)} selected={view.coopLobby} />
          </UiEntity>}
        {view.coopLobby && coop.role === 'off' && <UiEntity uiTransform={{ width: 820, flexDirection: 'column', alignItems: 'center' }}>
          <Btn id="host" label="HOST GAME" action={() => coop.host()} width={420} height={44} size={17} />
          {lobbies.map((lobby, i) => <Btn id={`join${i}`} label={`JOIN ${lobby.name}`} action={() => coop.join(lobby)} width={420} height={44} size={17} />)}
          {lobbies.length === 0 && <Label value="Your partner needs to be in this scene and realm." fontSize={17} color={DIM} {...BODY} uiTransform={{ width: 820, height: 30, pointerFilter: GHOST }} />}
        </UiEntity>}
        {coop.notice !== '' && coop.stage !== 'countdown' && <Label value={plain(coop.notice)} fontSize={19} color={GOLD} {...BODY} uiTransform={{ width: 820, height: 32, pointerFilter: GHOST }} />}
        <Settings />
      </UiEntity>
    </UiEntity>
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 34, right: 40 } }}>
      <Btn id="exit" label="LEAVE  [F]" action={leave} width={170} height={42} size={15} />
    </UiEntity>
  </UiEntity>
}

function Intro() {
  const W = view.uiWidth
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {intro.mode === 'fallback' && <Label value={plain(introCaptions[intro.fallbackShot])} fontSize={36} color={ACID} {...TITLE}
      uiTransform={{ positionType: 'absolute', position: { bottom: 130, left: (W - 1400) / 2 }, width: 1400, height: 60, pointerFilter: GHOST }} />}
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 34, right: 40 } }}>
      <Btn id="skip" label="SKIP INTRO  [E]" action={skipIntro} width={250} height={46} size={16} />
    </UiEntity>
  </UiEntity>
}

function Hud() {
  const W = view.uiWidth, over = game.state === 'won' || game.state === 'lost'
  const flash = view.reduced ? 0 : saturate(view.flash / .35) * .55
  // A free cursor during a fight means the player pressed Esc or right-clicked: offer the settings.
  const paused = view.seated && game.active && !view.mobile && !view.locked
  return <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }}>
    {view.seated && !over && <Vignette />}
    {view.seated && !over && view.markVisible && <ThreatMarker />}
    {view.seated && !over && <Cinematic />}
    {view.seated && !over && <Objective />}
    {view.seated && game.combat && game.combo >= 3 && <Combo />}
    {view.seated && game.active && <Status />}
    {view.seated && !over && <Callouts />}
    {view.seated && game.combat && <Reticle />}
    {paused && <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 200, left: (W - 900) / 2 }, width: 900, height: 96, flexDirection: 'column', alignItems: 'center', pointerFilter: 'block' }} uiBackground={{ color: INK }}
      onMouseEnter={hoverOn('pause')} onMouseLeave={hoverOff('pause')}>
      <Label value="CURSOR RELEASED - CLICK THE SCENE TO AIM AGAIN" fontSize={17} color={GOLD} {...BODY} uiTransform={{ width: 900, height: 30, pointerFilter: GHOST }} />
      <Settings />
    </UiEntity>}
    {flash > 0 && <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ color: rgba(1, 1, 1, flash) }} />}
    {view.seated && over && <Results />}
    {!view.seated && <Lobby />}
    {view.fade > 0 && <UiEntity uiTransform={{ ...FULL, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerFilter: GHOST }} uiBackground={{ color: rgba(.012, .01, .02, view.fade) }}>
      {view.fade > .75 && <Label value={game.room === 1 ? 'DECK II' : 'DECK III'} fontSize={24} color={CYAN} {...TITLE} uiTransform={{ width: 1200, height: 40, pointerFilter: GHOST }} />}
      {view.fade > .75 && <Label value={game.room === 1 ? 'CONTROL ROOM' : 'THE OVERSEER'} fontSize={60} color={ACID} {...TITLE} uiTransform={{ width: 1200, height: 84, pointerFilter: GHOST }} />}
    </UiEntity>}
  </UiEntity>
}

export function setupBossUi() {
  ReactEcsRenderer.setUiRenderer(() => {
    if (!view.hoverUi) hot = ''
    const menu = view.selectPlayers || view.coopLobby
    return <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', pointerFilter: GHOST }}>
      {!view.awaitingIntro && !view.intro && !menu && <Hud />}
      {menu && <PlayerSelect />}
      {(view.awaitingIntro || (view.intro && intro.mode === 'loading')) && <UiEntity uiTransform={{ ...FULL, pointerFilter: GHOST }} uiBackground={{ color: BLACK }} />}
      {view.intro && <Intro />}
    </UiEntity>
  }, { virtualWidth: 1920, virtualHeight: 1080, screenInset: 'none' })
}
