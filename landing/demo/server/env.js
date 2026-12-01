// First in the worker: what the server expects to find, apart from its modules.
import { Bytes } from './crypto.js'

globalThis.Buffer = Bytes
globalThis.process = {
  env: {
    DATABASE_URL: 'postgres://localhost/demo', DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'https://paddlepad.app',
    JWT_SECRET: [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join(''),
  },
  hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
  exit(code) { throw new Error(`the server stopped (${code})`) },
}
// The server logs every request; a visitor's console is not the place.
console.log = console.warn = () => {}
