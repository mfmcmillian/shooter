// Scoring depth and aiming math added in the game-feel pass.
const assert = require('node:assert/strict')
const { load } = require('./helpers.cjs')

const animation = load('src/alien-animation.ts')
const boss = load('src/boss-game.ts', { './alien-animation': animation })
const presentation = load('src/presentation.ts')
const { BossGame, MAGAZINE, RELOAD_TIME, COMBO_STEP, COMBO_WINDOW, PERFECT_START, PERFECT_END } = boss
const step = (g, seconds) => { for (let i = 0; i < Math.ceil(seconds / .02); i++) g.tick(.02) }
const fight = () => { const g = new BossGame(); g.start(true); g.change('recover', 60); return g }

// Streaks raise the multiplier in half steps and pay out on the multiplier held before the shot.
{
  const g = fight(), events = []
  g.onEvent = e => events.push(e)
  for (let i = 0; i < COMBO_STEP; i++) { g.shoot('body'); step(g, .2) }
  assert.equal(g.combo, COMBO_STEP)
  assert.equal(g.multiplier, 1.5)
  assert.equal(g.score, COMBO_STEP * 10, 'The first tier is paid at x1')
  assert.equal(events.filter(e => e === 'combo').length, 1, 'One cue per tier')
  g.shoot('body'); assert.equal(g.score, COMBO_STEP * 10 + 15); assert.equal(g.hitPoints, 15)
  assert.equal(g.hitKind, 'hit')
}

// A whiff, taking damage or waiting too long ends the streak; an armored target does not.
{
  const g = fight()
  for (let i = 0; i < 3; i++) { g.shoot('body'); step(g, .2) }
  g.shoot(null); assert.equal(g.combo, 0, 'Missing breaks the streak')
  step(g, .2); g.shoot('body'); assert.equal(g.combo, 1)
  g.hurt(5); assert.equal(g.combo, 0, 'Being hit breaks the streak')
  step(g, .2); g.shoot('body'); step(g, COMBO_WINDOW - .1); assert.equal(g.combo, 1)
  step(g, .2); assert.equal(g.combo, 0, 'The streak expires')
  assert.equal(g.maxCombo, 3)
  const room = new BossGame(); room.start(); room.room = 2; room.change('wave', 0)
  room.shoot('body'); step(room, .2); room.combo = 4; room.comboTimer = 2
  room.shoot('generator:0'); assert.equal(room.combo, 4, 'Armor keeps the streak')
}

// Guards take double damage to the head, and a head kill is worth more.
{
  const g = new BossGame(), events = []
  g.onEvent = e => events.push(e)
  g.start(); step(g, 3.5)
  const i = g.enemies.findIndex(e => e.active); assert(i >= 0)
  assert.equal(g.enemies[i].hp, 2)
  g.shoot('skull:' + i)
  assert.equal(g.enemies[i].active, false, 'One shot to the head drops a standard guard')
  assert.equal(g.kills, 1); assert.equal(g.headshots, 1); assert.equal(g.score, 150)
  assert.equal(g.hitKind, 'kill'); assert(events.includes('kill'))
  const tough = new BossGame(); tough.start(); tough.change('wave', 0); tough.spawned = tough.waveTotal
  Object.assign(tough.enemies[0], { active: true, hp: 3, age: 2, hitPause: 0, attackDone: false, mode: 'rush', fast: true })
  tough.shoot('skull:0'); assert.equal(tough.enemies[0].hp, 1); assert.equal(tough.hitKind, 'crit')
  step(tough, .2); tough.shoot('enemy:0'); assert.equal(tough.enemies[0].active, false); assert.equal(tough.headshots, 0)
}

// Active reload: one attempt, instant inside the window, a normal reload outside it.
{
  const g = fight(), events = []
  g.onEvent = e => events.push(e)
  g.shoot('body'); step(g, .2); g.reload()
  step(g, RELOAD_TIME * (PERFECT_START + PERFECT_END) / 2)
  assert(g.reloadLeft > 0); g.reload()
  assert.equal(g.reloadLeft, 0); assert.equal(g.ammo, MAGAZINE); assert.equal(g.perfects, 1)
  assert(events.includes('perfect'))

  const early = fight(), heard = []
  early.onEvent = e => heard.push(e)
  early.shoot('body'); step(early, .2); early.reload(); step(early, .1); early.reload()
  assert(heard.includes('jam')); assert(early.reloadLeft > 0)
  step(early, RELOAD_TIME * PERFECT_START); early.reload()
  assert(early.reloadLeft > 0, 'A missed attempt cannot be retried during the same reload')
  assert.equal(early.perfects, 0)
  step(early, RELOAD_TIME); assert.equal(early.ammo, MAGAZINE)
  early.shoot('body'); step(early, .2); early.reload(); assert.equal(early.reloadTried, false, 'Each reload gets a fresh attempt')
}

// Results survive the run and reset with it.
{
  const g = fight(); g.shoot('head'); step(g, .2)
  assert.equal(g.headshots, 1)
  g.start(true); assert.equal(g.combo, 0); assert.equal(g.maxCombo, 0); assert.equal(g.headshots, 0); assert.equal(g.kills, 0)
}

// The HUD lives on a virtual canvas; reticle and markers must be placed in its units.
{
  const { uiMetrics, aimStep, AIM_MARGIN, pop, dollyFor, approach } = presentation
  const full = uiMetrics(1920, 1080); assert.equal(full.scale, 1); assert.equal(full.width, 1920)
  const small = uiMetrics(1280, 720); assert(Math.abs(small.scale - 2 / 3) < 1e-9); assert(Math.abs(small.width - 1920) < 1e-6)
  const wide = uiMetrics(2560, 1080); assert.equal(wide.scale, 1); assert.equal(wide.width, 2560); assert.equal(wide.height, 1080)
  const tall = uiMetrics(1920, 1200); assert.equal(tall.height, 1200)
  const phone = uiMetrics(1600, 720, true); assert.equal(phone.scale, 1)
  assert.equal(aimStep(.5, 192, 1920), .6)
  assert.equal(aimStep(.5, -5000, 1920), AIM_MARGIN); assert.equal(aimStep(.5, 5000, 1920), 1 - AIM_MARGIN)
  assert.equal(aimStep(.5, NaN, 1920), .5); assert.equal(aimStep(.5, 10, 0), .5)
  assert(Math.abs(pop(1) - 1) < 1e-9); assert(pop(.6) > 1, 'Callouts overshoot before settling'); assert(Math.abs(pop(0)) < 1e-9)
  assert(dollyFor('exposed') > 0 && dollyFor('slam') < 0); assert.equal(dollyFor('recover'), 0)
  assert(approach(0, 1, 8, .016) > 0 && approach(0, 1, 8, .016) < 1); assert.equal(approach(1, 1, 8, .5), 1)
  // A phone's margins arrive in canvas pixels and are used in HUD units; the widest claim on each side wins.
  const { safeInsets, touchCell, TOUCH_COLS, TOUCH_ROWS } = presentation
  assert.deepEqual({ ...safeInsets([{ top: 0, left: 600, right: 0, bottom: 0 }, { top: 0, left: 120, right: 120, bottom: 42 }], 2, 3200, 1440) }, { top: 0, left: 300, right: 60, bottom: 21 })
  assert.deepEqual({ ...safeInsets([], 1, 1920, 1080) }, { top: 0, left: 0, right: 0, bottom: 0 }, 'No report means no margins')
  assert.deepEqual({ ...safeInsets([undefined, { left: NaN, top: -5 }], 1, 1920, 1080) }, { top: 0, left: 0, right: 0, bottom: 0 }, 'Nonsense is ignored')
  assert.equal(safeInsets([{ left: 5000 }], 1, 1500, 720).left, 500, 'No side may claim more than a third of the screen')
  // The aim pad's cells tile the screen exactly, and each knows its own centre.
  const first = touchCell(0, 0), last = touchCell(TOUCH_COLS - 1, TOUCH_ROWS - 1)
  assert.equal(first.x - first.hx, 0); assert.equal(first.y - first.hy, 0); assert.equal(last.x + last.hx, 1); assert.equal(last.y + last.hy, 1)
  assert(TOUCH_COLS * TOUCH_ROWS <= 160, 'The aim pad is drawn every frame of a fight; keep it small')
}

console.log('PASS: combo multiplier and breaks, guard headshots, active reload, result counters, virtual-canvas and aim math, phone margins and aim-pad cells.')
