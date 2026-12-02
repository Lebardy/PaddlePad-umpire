// ============================================================
// The demos' server: the real api (server/src, unchanged) on one database
// in memory. Runs in worker.js, and in Node for the checks.
// ============================================================

import { freeConnection, openDatabase } from './pg.js'
import { listening, serve } from './express.js'
import { leftOut, NOT_IN_DEMO } from './gate.js'

// One request at a time: the database is one connection (see pg.js).
let turn = Promise.resolve()
let database
// A request that never answers gives up after `limit` ms, so the next one starts.
export const inTurn = (work, limit = 15_000) => {
  const run = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      // It may have left a transaction open on the one connection; PGlite runs this before the next request's statements.
      try { database?.query('ROLLBACK').catch(() => {}) } catch {}
      freeConnection()
      resolve({ status: 504, body: { error: 'The demo server took too long.' } })
    }, limit)
    new Promise((go) => go(work())).then(resolve, reject).finally(() => clearTimeout(timer))
  })
  const mine = turn.then(run, run)
  turn = mine.catch(() => {})
  return mine
}

/** Opens the saved evening and starts the api. Resolves to the database. */
export async function start(image) {
  database = await openDatabase(image)
  await import('../../../server/src/index.js')
  for (let i = 0; !listening(); i++) {
    if (i > 600) throw new Error('the server did not start')
    await new Promise((r) => setTimeout(r, 20))
  }
  return database
}

/** { method, url, token, body } in, { status, body } out; notInDemo: true where the demos leave it out. */
export async function answer({ method, url, token, body }) {
  if (leftOut(method, new URL(url, 'http://demo').pathname)) return { status: 400, body: { error: NOT_IN_DEMO }, notInDemo: true }
  return inTurn(() => serve({ method, url, token, body }))
}

/** A ready sign-in for one of the evening's people: { token, me }. */
export async function signIn(app, person) {
  const auth = await import('../../../server/src/auth.js')
  const { sign, me: url } = { umpire: { sign: auth.signToken, me: '/auth/me' }, player: { sign: auth.signPlayerToken, me: '/auth/player/me' }, admin: { sign: (admin) => auth.signAdminToken(admin), me: '/admin/auth/me' } }[app]
  const token = sign(person)
  const { status, body: me } = await answer({ method: 'GET', url, token })
  if (status !== 200) throw new Error(me?.error ?? 'No such person in the evening')
  return { token, me }
}

/** Tonight's job: the prepared result of the ML run, published through the real route as the job would. */
export function tonightsJob(result) {
  return inTurn(() => serve({ method: 'POST', url: '/internal/ratings', headers: { 'x-internal-key': process.env.INTERNAL_API_KEY }, body: result }))
}
