#!/usr/bin/env node
// ============================================================
// The demo server's routing against the real Express (from server/): the
// same small app on both, asked the same things.
//
//   node landing/scripts/check-demo-express.mjs
// ============================================================

import { createRequire } from 'node:module'
import fakeExpress, { Router as fakeRouter, serve } from '../demo/server/express.js'

const realExpress = createRequire(new URL('../../server/package.json', import.meta.url))('express')
let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}
function app(express, Router) {
  const a = express()
  a.use(express.json())
  a.use((req, res, next) => { req.seen = ['first']; next() })
  a.use('/limited', (req, res, next) => (req.query.stop ? res.status(429).json({ error: 'slow down' }) : next()))
  a.get('/health', async (_req, res) => { await null; res.json({ ok: true }) })
  const r = Router()
  r.use((req, res, next) => { req.seen.push('router'); if (req.get('authorization') === 'Bearer no') return res.status(401).json({ error: 'no' }); next() })
  r.use(['/video', '/matches/:id/video'], (req, res, next) => { req.seen.push('video ' + req.baseUrl + ' ' + req.path); next() })
  r.get('/', (req, res) => res.json({ list: req.query, seen: req.seen }))
  r.get('/fixed', (req, res) => res.json({ fixed: true }))
  r.get('/:id', (req, res) => res.json({ id: req.params.id, base: req.baseUrl, path: req.path, seen: req.seen }))
  r.get('/:id/a/:other', (req, res) => res.json(req.params))
  r.get('/matches/:id/video', (req, res) => res.json({ seen: req.seen }))
  r.post('/', (req, res) => res.status(201).json({ got: req.body ?? null }))
  r.put('/:id', async (req) => { await null; throw Object.assign(new Error('broken'), { kind: req.params.id }) })
  r.delete('/:id', (req, res) => res.status(204).end())
  r.patch('/:id', (req, res, next) => next(new Error('passed on')))
  r.post('/late', async (req, res) => { setTimeout(() => res.json({ late: true }), 20) })
  r.get('/one/two', (req, res, next) => { req.seen.push('one'); next() }, (req, res) => res.json(req.seen))
  const nested = Router()
  nested.use((req, res, next) => { req.seen.push('nested ' + req.baseUrl); next() })
  nested.get('/x', (req, res) => res.json(req.seen))
  r.use('/in', nested)
  a.use('/things', r)
  a.use('/limited', r)
  a.use((error, _req, res, _next) => res.status(error.kind ? 418 : 500).json({ error: error.message }))
  return a
}
const real = app(realExpress, realExpress.Router)
const listening = await new Promise((done) => { const s = real.listen(0, () => done(s)) })
app(fakeExpress, fakeRouter).listen(0, () => {})

const asks = [
  ['GET', '/health'], ['GET', '/things'], ['GET', '/things/'], ['GET', '/things?a=1&b=two%20words'], ['GET', '/things/fixed'], ['GET', '/things/42'], ['GET', '/things/42/'],
  ['GET', '/things/a%2Fb'], ['GET', '/things/1/a/2'], ['GET', '/things/matches/9/video'], ['GET', '/things/video'], ['POST', '/things', { n: 1 }], ['PUT', '/things/7', {}], ['PATCH', '/things/7', {}],
  ['DELETE', '/things/7'], ['POST', '/things/late', {}], ['GET', '/things/one/two'], ['GET', '/things/in/x'], ['GET', '/limited/fixed'], ['GET', '/limited/fixed?stop=1'],
  ['GET', '/thingsish'], ['GET', '/nothing'], ['POST', '/things/1/2/3', {}], ['GET', '/things/fixed', undefined, 'no'],
]
for (const [method, url, body, token] of asks) {
  const r = await fetch(`http://127.0.0.1:${listening.address().port}${url}`, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) })
  const text = await r.text()
  // Express's own 404 is a page; ours says it in words. Both are 404.
  const want = [r.status, r.status === 404 ? null : text ? JSON.parse(text) : null]
  const got = await serve({ method, url, body, token })
  check(`${method} ${url}`, [got.status, got.status === 404 ? null : got.body], want)
}
check('a path that cannot be read is refused', (await serve({ method: 'GET', url: '/things/%E0%A4%A' })).status >= 400)
listening.close()

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
