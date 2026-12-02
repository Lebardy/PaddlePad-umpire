// Stand-in for jsonwebtoken: HS256 only, with the expiry rules the api relies on.
import { Bytes, createHmac } from './crypto.js'

const pack = (value) => Bytes.from(JSON.stringify(value)).toString('base64url')
const seal = (head, secret) => createHmac('sha256', secret).update(head).digest('base64url')
const SECONDS = { s: 1, m: 60, h: 3600, d: 86400 }

function sign(payload, secret, { expiresIn } = {}) {
  const iat = payload.iat ?? Math.floor(Date.now() / 1000)
  const life = typeof expiresIn === 'string' ? Number(expiresIn.slice(0, -1)) * SECONDS[expiresIn.at(-1)] : expiresIn
  const head = `${pack({ alg: 'HS256', typ: 'JWT' })}.${pack({ ...payload, iat, ...(life !== undefined && { exp: iat + life }) })}`
  return `${head}.${seal(head, secret)}`
}
function verify(token, secret) {
  const [head, body, mark, ...more] = String(token).split('.')
  if (!mark || more.length || seal(`${head}.${body}`, secret) !== mark) throw new Error('invalid signature')
  const payload = JSON.parse(Bytes.from(body, 'base64url').toString())
  if (payload.exp !== undefined && Date.now() / 1000 >= payload.exp) throw new Error('jwt expired')
  return payload
}
export default { sign, verify }
