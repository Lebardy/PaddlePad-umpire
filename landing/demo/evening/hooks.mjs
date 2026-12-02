// Preloaded: the api runs in Node with everything real except its database,
// which is PGlite (the same one the demo's worker uses).
import { registerHooks } from 'node:module'
const pg = new URL('../server/pg.js', import.meta.url).href
registerHooks({ resolve: (name, context, next) => (name === 'pg' ? { url: pg, shortCircuit: true } : next(name, context)) })
