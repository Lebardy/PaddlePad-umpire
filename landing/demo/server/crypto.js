// ============================================================
// Stand-in for node:crypto: real SHA-256 and HMAC (codes and tokens are
// looked up and checked by them). Passwords are not part of the demos, so
// scrypt refuses.
// ============================================================

const K = new Uint32Array(64)
const H = new Uint32Array(8)
{
  const part = (x) => ((x - Math.floor(x)) * 2 ** 32) | 0
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true
    for (let f = 2; f * f <= n; f++) if (n % f === 0) { prime = false; break }
    if (!prime) continue
    if (i < 8) H[i] = part(Math.sqrt(n))
    K[i++] = part(Math.cbrt(n))
  }
}
const turn = (x, n) => (x >>> n) | (x << (32 - n))

function sha256(bytes) {
  const size = Math.ceil((bytes.length + 9) / 64) * 64
  const all = new Uint8Array(size)
  all.set(bytes)
  all[bytes.length] = 0x80
  const view = new DataView(all.buffer)
  view.setUint32(size - 8, Math.floor(bytes.length / 2 ** 29))
  view.setUint32(size - 4, (bytes.length << 3) >>> 0)
  const h = Uint32Array.from(H)
  const w = new Uint32Array(64)
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4)
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2]
      w[i] = w[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + w[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10))
    }
    let [a, b, c, d, e, f, g, x] = h
    for (let i = 0; i < 64; i++) {
      const one = (x + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      x = g; g = f; f = e; e = (d + one) | 0; d = c; c = b; b = a; a = (one + two) | 0
    }
    ;[a, b, c, d, e, f, g, x].forEach((value, i) => { h[i] += value })
  }
  const out = new Bytes(32)
  const result = new DataView(out.buffer)
  h.forEach((value, i) => result.setUint32(i * 4, value))
  return out
}

// What of Buffer the server uses.
export class Bytes extends Uint8Array {
  static from(value, encoding) {
    if (typeof value !== 'string') return Object.setPrototypeOf(Uint8Array.from(value), Bytes.prototype)
    if (encoding === 'hex') return Bytes.from((value.match(/[0-9a-f]{2}/gi) ?? []).map((pair) => parseInt(pair, 16)))
    if (encoding === 'base64' || encoding === 'base64url') return Bytes.from([...atob(value.replace(/-/g, '+').replace(/_/g, '/'))].map((c) => c.charCodeAt(0)))
    return Bytes.from(new TextEncoder().encode(value))
  }
  static concat(list) { return Bytes.from(list.flatMap((part) => [...part])) }
  static isBuffer(value) { return value instanceof Uint8Array }
  equals(other) { return this.length === other.length && this.every((byte, i) => byte === other[i]) }
  toString(encoding, start = 0, end = this.length) {
    const part = this.subarray(start, end)
    if (encoding === 'hex') return [...part].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    if (encoding === 'latin1' || encoding === 'binary') return [...part].map((byte) => String.fromCharCode(byte)).join('')
    if (encoding === 'base64' || encoding === 'base64url') {
      const plain = btoa([...part].map((byte) => String.fromCharCode(byte)).join(''))
      return encoding === 'base64' ? plain : plain.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }
    return new TextDecoder().decode(part)
  }
}

const bytesOf = (value) => (typeof value === 'string' ? Bytes.from(value) : value)
function hash(finish) {
  const parts = []
  return {
    update(part) { parts.push(bytesOf(part)); return this },
    digest(encoding) { const out = finish(Bytes.concat(parts)); return encoding ? out.toString(encoding) : out },
  }
}
const only256 = (name) => { if (name !== 'sha256') throw new Error(`no ${name} in the demo`) }
export function createHash(name) { only256(name); return hash(sha256) }
export function createHmac(name, secret) {
  only256(name)
  let key = bytesOf(secret)
  if (key.length > 64) key = sha256(key)
  const pad = (fill) => Uint8Array.from({ length: 64 }, (_, i) => (key[i] ?? 0) ^ fill)
  return hash((message) => sha256(Bytes.concat([pad(0x5c), sha256(Bytes.concat([pad(0x36), message]))])))
}
export const randomBytes = (size) => crypto.getRandomValues(new Bytes(size))
export const randomUUID = () => crypto.randomUUID()
export function randomInt(from, to) {
  if (to === undefined) { to = from; from = 0 }
  return from + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (to - from))
}
export function scrypt(_password, _salt, _size, done) { done(new Error('Not in this demo.')) }
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length')
  return a.every((byte, i) => byte === b[i])
}
export default { createHash, createHmac, randomBytes, randomUUID, randomInt, scrypt, timingSafeEqual }
