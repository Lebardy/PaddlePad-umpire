// Preloaded by the checks: server/src runs in Node on the demos' stand-ins,
// as build.mjs wires them for the worker.
import { registerHooks } from 'node:module'
const STAND_INS = { express: 'express.js', pg: 'pg.js', jsonwebtoken: 'jwt.js', 'node:crypto': 'crypto.js', 'web-push': 'push.js', './bucket.js': 'bucket.js', '../bucket.js': 'bucket.js' }
registerHooks({
  resolve(name, context, next) {
    const file = context.parentURL?.includes('/server/src/') && STAND_INS[name]
    return file ? { url: new URL(file, import.meta.url).href, shortCircuit: true } : next(name, context)
  },
})
