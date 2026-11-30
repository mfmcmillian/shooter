/** The player's side of the leaderboard: it tells the scene's server about runs and holds what the server sends back. */
import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/src/players'
import { Escape, cleanName } from './escape-board'

/** Times are whole milliseconds. `board` carries the top lines as JSON; `verdict` answers one player. */
export const net = registerMessages({
  // Player to server
  hello: Schemas.Map({ version: Schemas.Int }),
  runStart: Schemas.Map({ ms: Schemas.Int }),
  escaped: Schemas.Map({ ms: Schemas.Int, name: Schemas.String, players: Schemas.Int }),
  // Server to players
  board: Schemas.Map({ json: Schemas.String }),
  verdict: Schemas.Map({ ms: Schemas.Int, best: Schemas.Int, rank: Schemas.Int })
})

/**
 * What the screens draw. `loaded` is false until the server has answered. `best` and `rank` are
 * this player's fastest escape and its place, 0 if they have none. `last` is the time of the run
 * just won once the server has accepted it, and `record` whether it is their new best.
 */
export const escapes = { board: [] as Escape[], loaded: false, me: '', best: 0, rank: 0, last: 0, record: false }

export function startLeaderboard() {
  net.onMessage('board', data => {
    try { const rows = JSON.parse(data.json); if (Array.isArray(rows)) { escapes.board = rows; escapes.loaded = true } } catch { }
  })
  net.onMessage('verdict', data => {
    escapes.best = data.best; escapes.rank = data.rank
    if (data.ms > 0) { escapes.last = data.ms; escapes.record = data.ms === data.best }
  })
  // The room holds this until it is connected.
  void net.send('hello', { version: 1 })
}

let timed = false, before = 0, was = ''
/**
 * Called every frame with the game's room, clock and state. A full run starts in room 1, and its
 * clock only ever counts up, so a clock that has gone back means a new run. Boss practice starts in
 * room 3 and is never timed.
 */
export function trackRun(room: number, elapsed: number, state: string, players: number) {
  if (elapsed < before) timed = false
  before = elapsed
  if (!timed && room === 1 && elapsed > 0 && state !== 'won' && state !== 'lost') {
    timed = true; escapes.last = 0; escapes.record = false
    void net.send('runStart', { ms: Math.round(elapsed * 1000) })
  }
  if (state === was) return
  was = state
  if (state !== 'won' || !timed) return
  timed = false
  const player = getPlayer()
  if (player?.userId) escapes.me = player.userId.toLowerCase()
  void net.send('escaped', { ms: Math.round(elapsed * 1000), name: cleanName(player?.name), players: players === 2 ? 2 : 1 })
}
