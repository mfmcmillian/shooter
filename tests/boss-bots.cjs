// Stand-in players for the Overseer fight, shared by the rule tests. Each plays through the game's own
// rules: it names what it is shooting at, the way the aiming code does, and the rules decide the rest.
//
//   node tests/boss-bots.cjs     prints how the fight goes for each kind of player
const { load } = require('./helpers.cjs')
const animation = load('src/alien-animation.ts')
const rules = load('src/boss-game.ts', { './alien-animation': animation })

/** What a player who sees everything would shoot right now: threats first, then whatever opens him up, then him. */
function best(g) {
  const orb = g.debris.findIndex(d => d.active)
  if (orb >= 0) return orb
  const guard = g.enemies.findIndex(e => e.active)
  if (guard >= 0) return `skull:${guard}`
  if (g.room < 3) return g.state === 'shield' ? `generator:${g.generators.findIndex(h => h > 0)}` : null
  const saucer = g.saucers.findIndex(s => s.active && s.age >= rules.SAUCER_OPEN)
  if (saucer >= 0) return `saucer:${saucer}`
  if (g.shielded) return `pylon:${g.pylons.findIndex(h => h > 0)}`
  if (g.state === 'windup') return g.weak
  if (g.state === 'beam') return 'head'
  if (g.vulnerable && g.phase === 1 && g.plates.some(h => h > 0)) return `plate:${g.plates.findIndex(h => h > 0)}`
  return g.phase === 3 ? 'core' : 'head'
}

/**
 * Play the boss fight to its end.
 *   accuracy  share of shots that land where they were aimed; the rest hit nothing
 *   reaction  seconds before the player notices that what they should shoot has changed
 *   health    vitals on arrival (a full campaign rarely arrives with all of them)
 * Returns the game, with `seen` (every state it passed through) and `acts` (seconds spent in each act).
 */
function fight({ accuracy = 1, reaction = 0, health = 100, seed = 7, limit = 600 } = {}) {
  const g = new rules.BossGame()
  g.start(true); g.health = health
  let random = seed, aim = null, wanted = null, since = 0
  const roll = () => (random = (random * 16807) % 2147483647) / 2147483647
  const seen = new Set(), acts = [0, 0, 0, 0], dt = .02
  for (let t = 0; t < limit && g.state !== 'won' && g.state !== 'lost'; t += dt) {
    g.tick(dt); seen.add(g.state); if (g.active) acts[g.phase] += dt
    const now = best(g)
    // The player's aim follows what they should be shooting, a moment late. A target that has gone
    // (a guard that fell, an orb that burst) is dropped at once: nobody keeps shooting at nothing.
    const kind = typeof now === 'number' ? 'orb' : String(now).split(':')[0]
    if (kind !== wanted) { wanted = kind; since = 0 } else since += dt
    if (since >= reaction || aim === null) aim = now
    if (g.cooldown > 0 || g.reloadLeft > 0 || !g.combat) continue
    g.shoot(roll() < accuracy ? aim : null)
  }
  return Object.assign(g, { seen, acts })
}

module.exports = { rules, animation, best, fight }

if (require.main === module) {
  const show = (name, options) => {
    const g = fight(options)
    console.log(`${name.padEnd(34)} ${g.state.padEnd(5)} ${g.elapsed.toFixed(0).padStart(4)} s  acts ${g.acts.slice(1).map(s => s.toFixed(0)).join(' / ').padEnd(14)} vitals ${String(g.health).padStart(3)}  boss ${String(g.hp).padStart(4)}  counters ${g.interrupts}  accuracy ${g.accuracy}%`)
  }
  show('perfect', {})
  for (const seed of [7, 11, 23]) show(`good (85%, 0.25 s) seed ${seed}`, { accuracy: .85, reaction: .25, seed })
  for (const seed of [7, 11, 23]) show(`average (65%, 0.45 s) seed ${seed}`, { accuracy: .65, reaction: .45, seed })
  for (const seed of [7, 11, 23]) show(`average, arrives on 70, seed ${seed}`, { accuracy: .65, reaction: .45, health: 70, seed })
  for (const seed of [7, 11, 23]) show(`poor (45%, 0.8 s) seed ${seed}`, { accuracy: .45, reaction: .8, seed })
  show('does nothing', { accuracy: 0 })
}
