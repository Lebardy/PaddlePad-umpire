#!/usr/bin/env node
// ============================================================
// Makes the folder the landing is deployed from: landing/ with the demos
// built into it. The built demos are git-ignored, and `railway up` leaves
// ignored files behind, so the deploy goes from a copy outside the repo.
//
//   node landing/demo/stage.mjs <folder outside the repo>
// ============================================================

import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APPS, OUT, buildDemos } from './build.mjs'

const landing = join(dirname(fileURLToPath(import.meta.url)), '..')
const stop = (why) => { console.error(why); process.exit(1) }
if (!process.argv[2]) stop('usage: stage.mjs <folder outside the repo>')
const out = resolve(process.argv[2])
if (!relative(join(landing, '..'), out).startsWith('..')) stop('Give a folder outside the repo: inside it, railway would upload the wrong files.')
if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, 'demo', 'stage.mjs'))) stop(`${out} holds something else; give an empty or new folder.`)

await buildDemos()
for (const app of Object.keys(APPS)) {
  if (!readFileSync(join(OUT, app, 'index.html'), 'utf8').includes("connect-src 'none'")) stop(`${app} has no content security policy`)
}
const big = readdirSync(OUT, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
const total = big.reduce((n, f) => n + statSync(f).size, 0)
// Free hosts stop at 25 MB a file.
for (const f of big) if (statSync(f).size > 24_000_000) stop(`${f} is ${statSync(f).size} bytes; 24 MB at most`)
rmSync(out, { recursive: true, force: true })
cpSync(landing, out, { recursive: true, filter: (from) => !/[\\/](node_modules|dist)$/.test(from) && !/[\\/]\.env(?!\.example)[^\\/]*$/.test(from) })
console.log(`ready: ${out} (demos ${(total / 1e6).toFixed(1)} MB)`)
process.exit(0)
