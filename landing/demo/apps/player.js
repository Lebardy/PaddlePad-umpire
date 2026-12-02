// The player demo: one of two players who have met, signed in, on Home.
import { startDemo } from '../boot.js'

startDemo({
  app: 'player',
  tab: 'players',
  tokenKey: 'paddlepad.player.token',
  storage: ({ token, me }) => ({
    'paddlepad.player.token': token,
    'paddlepad.player': me.player,
    'paddlepad.player.setupDismissed': '1',
    'paddlepad.player.theme': 'light',
  }),
})
