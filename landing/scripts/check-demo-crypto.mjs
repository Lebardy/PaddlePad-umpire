#!/usr/bin/env node
// ============================================================
// The demo server's hashing and tokens against Node's own and the real
// jsonwebtoken (from server/).
//
//   node landing/scripts/check-demo-crypto.mjs
// ============================================================

import * as real from 'node:crypto'
import { createRequire } from 'node:module'
import { Bytes, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from '../demo/server/crypto.js'
import jwt from '../demo/server/jwt.js'
import { readLogoUpload } from '../../server/src/facility-rules.js'

const realJwt = createRequire(new URL('../../server/package.json', import.meta.url))('jsonwebtoken')
let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}
const texts = ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(63), 'x'.repeat(64), 'x'.repeat(65), 'Nuñez ’ \u{1F3D3}', 'y'.repeat(1000)]
check('SHA-256 is right for every length around a block', texts.filter((t) => createHash('sha256').update(t).digest('hex') !== real.createHash('sha256').update(t).digest('hex')), [])
check('so is HMAC, with short and long secrets', ['k', 'k'.repeat(64), 'k'.repeat(65), 'k'.repeat(200)].flatMap((k) => texts.filter((t) => createHmac('sha256', k).update(t).digest('base64url') !== real.createHmac('sha256', k).update(t).digest('base64url'))), [])
check('parts add up to the whole', createHash('sha256').update('ab').update('c').digest('hex'), real.createHash('sha256').update('abc').digest('hex'))
check('another hash is refused, not faked', (() => { try { createHash('md5'); return false } catch { return true } })())
check('bytes to text and back', ['hex', 'base64', 'base64url'].map((e) => Bytes.from(Bytes.from('Nuñez?>').toString(e), e).toString()), ['Nuñez?>', 'Nuñez?>', 'Nuñez?>'])
check('and the same text as Buffer gives', ['hex', 'base64', 'base64url', 'utf8'].map((e) => Bytes.from('Nuñez?>').toString(e)), ['hex', 'base64', 'base64url', 'utf8'].map((e) => Buffer.from('Nuñez?>').toString(e)))
check('a part of bytes can still be compared', Bytes.from([1, 2, 3, 4]).subarray(1, 3).equals(Bytes.from([2, 3])))
check('equal and unequal', [timingSafeEqual(Bytes.from('ab'), Bytes.from('ab')), timingSafeEqual(Bytes.from('ab'), Bytes.from('ac'))], [true, false])
check('random bytes have their length', randomBytes(16).toString('hex').length, 32)
check('random numbers stay in range', Array.from({ length: 500 }, () => randomInt(3, 7)).every((n) => n >= 3 && n < 7) && Array.from({ length: 500 }, () => randomInt(5)).every((n) => n >= 0 && n < 5))

const secret = 's'.repeat(40)
const now = Math.floor(Date.now() / 1000)
const refused = (fn) => { try { fn(); return false } catch { return true } }
check('the real library reads our token', realJwt.verify(jwt.sign({ sub: 'a', name: 'Nuñez' }, secret, { expiresIn: '30d' }), secret).name, 'Nuñez')
check('we read the real one', jwt.verify(realJwt.sign({ sub: 'b', role: 'umpire' }, secret, { expiresIn: '30d' }), secret).role, 'umpire')
check('it lasts as long', jwt.verify(jwt.sign({}, secret, { expiresIn: '30d' }), secret).exp - now >= 30 * 86400 - 2)
check('seconds as a number too', jwt.verify(jwt.sign({}, secret, { expiresIn: 90 }), secret).exp - now >= 88)
check('an iat that is given is kept', jwt.verify(jwt.sign({ iat: 5 }, secret), secret).iat, 5)
check('an expired one is refused', refused(() => jwt.verify(jwt.sign({ iat: now - 100 }, secret, { expiresIn: 50 }), secret)))
check('another secret is refused', refused(() => jwt.verify(jwt.sign({}, secret), 't'.repeat(40))))
check('a changed token is refused', refused(() => { const [h, , m] = jwt.sign({ sub: 'a' }, secret).split('.'); jwt.verify([h, Buffer.from('{"sub":"b"}').toString('base64url'), m].join('.'), secret) }))
check('nonsense is refused', [undefined, '', 'a', 'a.b', 'a.b.c', 'a.b.c.d'].every((t) => refused(() => jwt.verify(t, secret))))

const everyByte = Uint8Array.from({ length: 256 }, (_, i) => i)
check('latin1 over every byte is the same text as Buffer gives', Bytes.from(everyByte).toString('latin1'), Buffer.from(everyByte).toString('latin1'))
check('a start and an end are read, for latin1, hex and utf8', ['latin1', 'hex', 'utf8'].map((e) => Bytes.from(everyByte).toString(e, 60, 70)), ['latin1', 'hex', 'utf8'].map((e) => Buffer.from(everyByte).toString(e, 60, 70)))
check('a start alone runs to the end', Bytes.from('Nuñez?>').toString('latin1', 3), Buffer.from('Nuñez?>').toString('latin1', 3))

// The logo check in server/src, run with Buffer swapped for Bytes as the worker has it.
const upload = (mime, bytes) => { const url = `data:${mime};base64,${bytes.toString('base64')}`; return { full: url, small: url } }
const logos = {
  webp: upload('image/webp', Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1')),
  png: upload('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])),
  jpeg: upload('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])),
  text: upload('image/webp', Buffer.from('hello, not a picture')),
}
const realBuffer = globalThis.Buffer
globalThis.Buffer = Bytes
try {
  check('the logo check takes a small WebP', readLogoUpload(logos.webp).values !== undefined)
  check('and a PNG', readLogoUpload(logos.png).values !== undefined)
  check('and a JPEG', readLogoUpload(logos.jpeg).values !== undefined)
  check('and refuses plain text labelled as a WebP', readLogoUpload(logos.text), { error: "That file isn't a picture" })
} finally {
  globalThis.Buffer = realBuffer
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
