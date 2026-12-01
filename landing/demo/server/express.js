// ============================================================
// Stand-in for Express inside the demo's worker: as much of routing as
// server/src uses. index.js's listen() hands its app to serve().
// ============================================================

function pattern(path, whole) {
  const keys = []
  const source = path.replace(/\/$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, key) => { keys.push(key); return '([^/]+)' })
  return { keys, at: new RegExp(`^${source}${whole ? '/?$' : '(?=/|$)'}`, 'i') }
}

function decode(text) {
  try { return decodeURIComponent(text) } catch { throw Object.assign(new Error('Bad path'), { status: 400 }) }
}

export function Router() {
  const layers = []
  const router = { layers }
  const add = (method, paths, handlers) => {
    for (const path of paths) for (const handler of handlers.flat(Infinity)) layers.push({ method, handler, ...pattern(path, Boolean(method)) })
    return router
  }
  router.use = (...args) => {
    const first = args[0]
    const paths = typeof first === 'string' ? [args.shift()] : Array.isArray(first) && typeof first[0] === 'string' ? args.shift() : ['']
    return add(null, paths, args)
  }
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (path, ...handlers) => (handlers.length ? add(method.toUpperCase(), [path].flat(), handlers) : undefined)
  }

  // Runs the layers that match, in order. Resolves to an error nobody here handled, or null.
  router.run = async (req, res, path, base, error = null) => {
    const outer = { path: req.path, baseUrl: req.baseUrl, params: req.params }
    for (const { method, handler, keys, at } of layers) {
      if (res.ended) return null
      if (method && method !== req.method && !(method === 'GET' && req.method === 'HEAD')) continue
      const hit = path.match(at)
      if (!hit) continue
      const forErrors = typeof handler === 'function' && handler.length === 4
      if (Boolean(error) !== forErrors && !(handler.run && !error)) continue
      try {
        req.params = { ...outer.params, ...Object.fromEntries(keys.map((key, i) => [key, decode(hit[i + 1])])) }
        const rest = path.slice(hit[0].length) || '/'
        req.path = method ? path : rest
        req.baseUrl = method ? base : base + hit[0]
        if (handler.run) {
          error = await handler.run(req, res, rest, base + hit[0])
          continue
        }
        let moved = false
        let failed = null
        const next = (problem) => { moved = true; failed = problem ?? null }
        await (forErrors ? handler(error, req, res, next) : handler(req, res, next))
        if (forErrors) error = null
        if (failed) error = failed
        else if (!moved) { await res.finished; return null }
      } catch (problem) {
        error = problem
      } finally {
        Object.assign(req, outer)
      }
    }
    return error
  }
  return router
}

let app = null
export default function express() {
  const made = Router()
  made.set = () => made
  made.listen = (_port, ready) => { app = made; ready?.() }
  return made
}
express.json = () => (_req, _res, next) => next()
express.Router = Router

export const listening = () => Boolean(app)

/** One request to the api: { method, url, token, body } in, { status, body } out. */
export async function serve({ method, url, token, body, headers: extra = {} }) {
  const at = new URL(url, 'http://demo')
  const headers = { ...extra, ...(token && { authorization: `Bearer ${token}` }) }
  const answer = { status: 200, body: null, type: null }
  let finish
  const req = {
    method, url, originalUrl: url, path: at.pathname, baseUrl: '', params: {}, query: Object.fromEntries(at.searchParams), body, headers, ip: '127.0.0.1',
    get: (name) => headers[name.toLowerCase()], on() { return req },
  }
  const heard = {}
  const res = {
    ended: false, statusCode: 200, headersSent: false, locals: {}, finished: new Promise((r) => { finish = r }),
    status(code) { res.statusCode = code; return res },
    set(name, value) { if (typeof name === 'object') { for (const key of Object.keys(name)) res.set(key, name[key]); return res } if (typeof name === 'string' && name.toLowerCase() === 'content-type') answer.type = value; return res },
    type(value) { answer.type = value; return res },
    json(value) { answer.body = value === undefined ? null : JSON.parse(JSON.stringify(value)); return res.end() },
    send(value) { answer.body = value ?? null; return res.end() },
    end() {
      if (res.ended) return res
      res.ended = res.headersSent = true
      answer.status = res.statusCode
      finish()
      for (const fn of heard.finish ?? []) fn()
      return res
    },
    on(event, fn) { (heard[event] ??= []).push(fn); return res },
    getHeader() {}, setHeader(name, value) { return res.set(name, value) }, removeHeader() { return res },
  }
  const error = await app.run(req, res, at.pathname, '')
  if (!res.ended) {
    if (error) res.status(error.status ?? 500).json({ error: 'Server error' })
    else res.status(404).json({ error: 'Not found' })
  }
  return answer
}
