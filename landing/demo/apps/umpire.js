// The umpire demo. The first umpire is on the scoring screen of a match at
// 7-5; the second on Home, for the scorekeeper split.
import evening from 'demo-evening'
import { startDemo } from '../boot.js'

const first = !new URLSearchParams(location.search).get('who') || new URLSearchParams(location.search).get('who') === '0'
window.demoView = first ? evening.umpireView : { name: 'home' }

startDemo({
  app: 'umpire',
  tab: 'umpires',
  tokenKey: 'paddlepad.token',
  storage: ({ token, me }) => ({
    'paddlepad.token': token,
    // The same device after signing out, or its own match would look taken by another.
    'paddlepad.deviceId': JSON.stringify(`demo-${first ? 0 : 1}`),
    'paddlepad.umpire': me.umpire,
    'paddlepad.umpire.guideDismissed': '1',
    // As the page's own See it pictures show it, whatever the visitor's system prefers.
    'paddlepad.umpire.theme': 'light',
    // Ends were already changed at 6, before the visitor arrives.
    'paddlepad.endChangeDone': { [evening.umpireView.matchId]: true },
  }),
})
