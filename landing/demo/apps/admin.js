// The admin demo: the facility's manager, or the system owner, signed in, on their first page.
import { startDemo } from '../boot.js'

startDemo({
  app: 'admin',
  tab: 'courts',
  tokenKey: 'paddlepad.admin.token',
  storage: ({ token, me }) => ({
    'paddlepad.admin.token': token,
    'paddlepad.admin': me.admin,
    'paddlepad.admin.theme': 'light',
  }),
})
// Light, as the other demos are, whatever the visitor's computer prefers: index.html chose before the
// storage above was in place.
document.documentElement.dataset.theme = 'light'
document.documentElement.style.colorScheme = 'light'
