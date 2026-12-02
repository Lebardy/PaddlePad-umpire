// First in the worker: what the server expects to find, apart from its modules.
import { Bytes } from './crypto.js'

globalThis.Buffer = Bytes
globalThis.process = {
  env: {
    DATABASE_URL: 'postgres://localhost/demo', DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'https://paddlepad.app',
    JWT_SECRET: [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join(''),
    // The server opens the leaderboard at 40 players; the made-up evening has 24.
    LEADERBOARD_MIN_PLAYERS: '10',
    // Alerts on, with keys that sign nothing (web-push is a stand-in, node.js); Tonight's job comes in through /internal.
    VAPID_PUBLIC_KEY: `B${'A'.repeat(86)}`, VAPID_PRIVATE_KEY: 'demo', VAPID_SUBJECT: 'mailto:demo@paddlepad.invalid',
    INTERNAL_API_KEY: [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join(''),
  },
  hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
  exit(code) { throw new Error(`the server stopped (${code})`) },
}
// The server logs every request; a visitor's console is not the place.
console.log = console.warn = () => {}

// The server's timers ask Node not to keep the process up (unref); in a worker a timer is a number.
Number.prototype.unref = Number.prototype.ref = function keep() { return this }
// Alerts that are due go every 5 s instead of every minute: a visitor will not wait a minute.
const every = globalThis.setInterval
globalThis.setInterval = (fn, ms, ...rest) => every(fn, ms === 60_000 ? 5_000 : ms, ...rest)
