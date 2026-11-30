/** The leaderboard's rules, shared by the game and the scene's server. Nothing from the SDK, so the tests can run it. */

/** One player's fastest escape: who, how long the run took in milliseconds, and whether it was solo (1) or co-op (2). */
export type Escape = { address: string; name: string; ms: number; players: number }

/** How many lines players are shown, and how many the server keeps. */
export const BOARD_SIZE = 10, KEPT = 50
/**
 * What the server will believe. No run is faster than `FASTEST_MS`: simulated perfect play takes
 * about two minutes. A run may be `HEAD_START_MS` old when the server first hears of it, and a
 * time may beat the server's own clock by `SLACK_MS`, which covers the messages' travel.
 */
export const FASTEST_MS = 90000, HEAD_START_MS = 15000, SLACK_MS = 3000

/** A run's length as minutes, seconds and tenths: 3:07.4 */
export function escapeTime(ms: number) {
  const tenths = Math.floor(Math.max(0, ms) / 100)
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`
}

/** A name the HUD's font can draw and a row has room for. */
export function cleanName(name: unknown) {
  return (typeof name === 'string' ? name : '').replace(/[^\x20-\x7E]/g, '').replace(/[<>]/g, '').trim().slice(0, 20) || 'Player'
}

/**
 * Whether to believe a time. The game runs on the player's machine, so the server cannot watch it;
 * what it can do is refuse any time shorter than the real time since that player's run began.
 */
export function believable(ms: number, startedAt: number | undefined, now: number) {
  return startedAt !== undefined && Number.isInteger(ms) && ms >= FASTEST_MS && ms <= now - startedAt + SLACK_MS
}

/** The board with a time added: one line per player, their fastest, fastest first. The same array comes back if nothing changed. */
export function withEscape(board: Escape[], entry: Escape): Escape[] {
  const old = board.find(e => e.address === entry.address)
  if (old && old.ms <= entry.ms) return board
  return [...board.filter(e => e.address !== entry.address), entry].sort((a, b) => a.ms - b.ms).slice(0, KEPT)
}

/** What was read from storage, with anything that is not a line of the board dropped. */
export function validBoard(stored: unknown): Escape[] {
  if (!Array.isArray(stored)) return []
  return stored
    .filter(e => e && typeof e.address === 'string' && Number.isInteger(e.ms) && e.ms >= FASTEST_MS)
    .map(e => ({ address: e.address, name: cleanName(e.name), ms: e.ms, players: e.players === 2 ? 2 : 1 }))
    .sort((a, b) => a.ms - b.ms).slice(0, KEPT)
}
