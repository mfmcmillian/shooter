import { isServer } from '@dcl/sdk/network'
import { main as play } from './bellkeeper'
import { startLeaderboard } from './leaderboard'

/**
 * The scene runs in two places: in each player's client, where it is the game, and on the scene's
 * own server, where it only keeps the leaderboard.
 */
export function main() {
  if (isServer()) {
    void import('./leaderboard-server').then(server => server.startLeaderboardServer())
    return
  }
  play()
  startLeaderboard()
}
