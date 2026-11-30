// The leaderboard's rules: what the server believes, how the board is ordered, and how a run is reported.
const assert = require('node:assert/strict')
// The modules run in their own context, so their arrays and objects are compared as JSON.
const same = (a, b, why) => assert.equal(JSON.stringify(a), JSON.stringify(b), why)
const { load } = require('./helpers.cjs')
const rules = load('src/escape-board.ts', {})
const { escapeTime, cleanName, believable, withEscape, validBoard, FASTEST_MS, HEAD_START_MS, SLACK_MS, KEPT } = rules

assert.equal(escapeTime(187449), '3:07.4'); assert.equal(escapeTime(59999), '0:59.9'); assert.equal(escapeTime(600000), '10:00.0'); assert.equal(escapeTime(-5), '0:00.0')
assert.equal(cleanName('  Nova<b>\u{1F47D}  '), 'Novab'); assert.equal(cleanName(''), 'Player'); assert.equal(cleanName(undefined), 'Player'); assert.equal(cleanName('x'.repeat(40)).length, 20)

// A time is believed only for a run the server was told about, long enough to be real, and no shorter than the wait.
const began = 1_000_000
assert(believable(180000, began, began + 180000), 'An honest run')
assert(believable(180000, began, began + 180000 - SLACK_MS), 'The messages take a moment to arrive')
assert(believable(150000, began, began + 400000), 'Pauses and the intro make the wait longer than the run')
assert(!believable(180000, undefined, began + 180000), 'No run was started')
assert(!believable(180000, began, began + 100000), 'A time shorter than the wait since the run began')
assert(!believable(FASTEST_MS - 1, began, began + 600000), 'Faster than the game can be finished')
assert(!believable(180000.5, began, began + 600000)); assert(!believable(NaN, began, began + 600000))

// One line per player, their fastest, fastest first.
const row = (address, ms, players = 1) => ({ address, name: address, ms, players })
let board = []
board = withEscape(board, row('a', 200000)); board = withEscape(board, row('b', 150000)); board = withEscape(board, row('c', 175000, 2))
same(board.map(e => e.address), ['b', 'c', 'a'])
const kept = withEscape(board, row('a', 210000)); assert.equal(kept, board, 'A slower run changes nothing')
board = withEscape(board, row('a', 140000)); same(board.map(e => e.address), ['a', 'b', 'c']); assert.equal(board.length, 3)
for (let i = 0; i < 80; i++) board = withEscape(board, row('p' + i, 300000 + i)); assert.equal(board.length, KEPT); assert.equal(board[0].address, 'a')

// Whatever storage holds, only real lines come back, in order.
same(validBoard(null), []); same(validBoard('x'), [])
same(validBoard([row('z', 200000), null, { address: 5, ms: 1 }, row('y', 100000), row('fast', 10), { address: 'w', name: 7, ms: 120000, players: 9 }]),
  [{ address: 'y', name: 'y', ms: 100000, players: 1 }, { address: 'w', name: 'Player', ms: 120000, players: 1 }, { address: 'z', name: 'z', ms: 200000, players: 1 }])

// The game's side: a full run is announced once, practice never is, and a win reports the clock.
const sent = []
const client = load('src/leaderboard.ts', {
  '@dcl/sdk/ecs': { Schemas: { Map: x => x, Int: 0, String: '' } },
  '@dcl/sdk/network': { registerMessages: () => ({ send: async (type, data) => { sent.push([type, data]) }, onMessage() {} }) },
  '@dcl/sdk/src/players': { getPlayer: () => ({ userId: '0xABC', name: 'Nova' }) }, './escape-board': rules
})
client.trackRun(1, 0, 'idle', 1); assert.equal(sent.length, 0, 'Nothing before the clock runs')
client.trackRun(1, .02, 'fight', 1); client.trackRun(1, .04, 'fight', 1); same(sent, [['runStart', { ms: 20 }]])
client.trackRun(3, 150, 'fight', 1); client.trackRun(3, 181.2, 'won', 1); client.trackRun(3, 181.2, 'won', 1)
same(sent[1], ['escaped', { ms: 181200, name: 'Nova', players: 1 }]); assert.equal(sent.length, 2, 'A win is reported once'); assert.equal(client.escapes.me, '0xabc')
client.trackRun(3, 0, 'idle', 1); client.trackRun(3, .02, 'fight', 1); client.trackRun(3, 95, 'won', 1); assert.equal(sent.length, 2, 'Boss practice is never timed')
client.trackRun(1, .02, 'fight', 2); client.trackRun(2, 40, 'lost', 2); assert.equal(sent.length, 3, 'A lost run reports nothing')
client.trackRun(1, .02, 'fight', 2); client.trackRun(3, 200, 'won', 2); same(sent[4], ['escaped', { ms: 200000, name: 'Nova', players: 2 }])
assert(HEAD_START_MS < FASTEST_MS)
console.log('PASS: escape times, believable runs, board order and size, stored data, run tracking for full, practice, lost and co-op runs.')
