/** The scene's server: it keeps the fastest escapes in the world's storage and tells every player about them. */
import { Storage } from '@dcl/sdk/server'
import { net } from './leaderboard'
import { Escape, BOARD_SIZE, HEAD_START_MS, believable, cleanName, validBoard, withEscape } from './escape-board'

const KEY = 'escapes-v1'
let board: Escape[] = [], loaded = false
/** When each player's current run began, by this server's clock. */
const started = new Map<string, number>()

/**
 * Read the stored board once. Until that has worked nothing is written, so a failed read can never
 * replace the stored board with an empty one; times accepted in the meantime are merged in.
 */
async function load() {
  if (loaded) return true
  try {
    const waiting = board
    board = validBoard(await Storage.get<Escape[]>(KEY))
    for (const entry of waiting) board = withEscape(board, entry)
    loaded = true
  } catch (error) {
    console.error('[Server] leaderboard: could not read the stored times', error)
  }
  return loaded
}

const top = () => JSON.stringify(board.slice(0, BOARD_SIZE))

/** Send one player the board and their own best. `ms` is the time just accepted from them, or 0. */
function tell(address: string, ms = 0) {
  const place = board.findIndex(e => e.address === address)
  void net.send('board', { json: top() }, { to: [address] })
  void net.send('verdict', { ms, best: place < 0 ? 0 : board[place].ms, rank: place + 1 }, { to: [address] })
}

export function startLeaderboardServer() {
  void load().then(() => console.log(`[Server] leaderboard: ${board.length} escapes on record`))

  net.onMessage('hello', (_, context) => {
    if (context) void load().then(() => tell(context.from.toLowerCase()))
  })

  net.onMessage('runStart', (data, context) => {
    if (!context) return
    const head = Math.max(0, Math.min(HEAD_START_MS, Number.isInteger(data.ms) ? data.ms : 0))
    started.set(context.from.toLowerCase(), Date.now() - head)
  })

  net.onMessage('escaped', (data, context) => {
    if (!context) return
    const address = context.from.toLowerCase(), began = started.get(address)
    started.delete(address)
    if (!believable(data.ms, began, Date.now())) {
      console.log(`[Server] leaderboard: refused ${data.ms} ms from ${address}`)
      return
    }
    const next = withEscape(board, { address, name: cleanName(data.name), ms: data.ms, players: data.players === 2 ? 2 : 1 })
    const changed = next !== board
    board = next
    tell(address, data.ms)
    if (!changed) return
    console.log(`[Server] leaderboard: ${cleanName(data.name)} escaped in ${data.ms} ms`)
    void net.send('board', { json: top() })
    void load().then(ready => ready ? Storage.set(KEY, board) : false).then(saved => {
      if (!saved) console.error('[Server] leaderboard: the new time was not saved')
    }).catch(error => console.error('[Server] leaderboard: the new time was not saved', error))
  })
}
