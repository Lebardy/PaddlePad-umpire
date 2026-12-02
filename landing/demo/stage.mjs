#!/usr/bin/env node
// ============================================================
// Makes the folder the landing is deployed from: landing/ with the demos
// built into it. The built demos are git-ignored, and `railway up` leaves
// ignored files behind, so the deploy goes from a copy outside the repo.
//
//   node landing/demo/stage.mjs <folder outside the repo>
// ============================================================

import { basename, dirname, join, relative, resolve } from 'node:path'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { APPS, OUT, buildDemos } from './build.mjs'

const landing = join(dirname(fileURLToPath(import.meta.url)), '..')
const stop = (why) => { console.error(why); process.exit(1) }
if (!process.argv[2]) stop('usage: stage.mjs <folder outside the repo>')
const out = resolve(process.argv[2])
if (!relative(join(landing, '..'), out).startsWith('..')) stop('Give a folder outside the repo: inside it, railway would upload the wrong files.')
// Nor one under any git checkout (.git is a folder, or a file in a worktree): railway up would walk up to it.
for (let up = out; ; up = dirname(up)) {
  if (existsSync(join(up, '.git'))) stop(`${out} is under a git checkout (${up}); give a folder outside any.`)
  if (dirname(up) === up) break
}
// Only a folder this script made may be replaced.
if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, '.staged-landing'))) stop(`${out} holds something else; give an empty or new folder.`)

const listed = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))

await buildDemos()
for (const app of Object.keys(APPS)) {
  if (!readFileSync(join(OUT, app, 'index.html'), 'utf8').includes("connect-src 'none'")) stop(`${app} has no content security policy`)
  const files = listed(join(OUT, app))
  // The demo is put in front of the app's first module; without this line it is not running.
  if (!files.some((f) => f.endsWith('.js') && readFileSync(f, 'utf8').includes('A demo only runs inside the landing page'))) stop(`${app} has no demo in front of its app: the demo file is not in its build`)
  if (files.some((f) => /^(sw\.js|registerSW\.js|workbox-.*|.*\.webmanifest|manifest\.json)$/.test(basename(f)))) stop(`${app} has a service worker or web manifest; a demo must have neither`)
}
const named = JSON.parse(readFileSync(join(OUT, 'evening.json'), 'utf8'))
for (const f of [`evening-${named.version}.bin`, join('server', named.worker), join('server', 'pglite-LICENSE'), 'film.mp4']) {
  if (!existsSync(join(OUT, f)) || statSync(join(OUT, f)).size === 0) stop(`${f} is missing or empty in the demos`)
}
const big = listed(OUT)
const total = big.reduce((n, f) => n + statSync(f).size, 0)
// Free hosts stop at 25 MB a file.
for (const f of big) if (statSync(f).size > 24_000_000) stop(`${f} is ${statSync(f).size} bytes; 24 MB at most`)
rmSync(out, { recursive: true, force: true })
cpSync(landing, out, { recursive: true, filter: (from) => !/[\\/](node_modules|dist)$/.test(from) && !/[\\/]\.env(?!\.example)[^\\/]*$/.test(from) })
writeFileSync(join(out, '.staged-landing'), '')
console.log(`ready: ${out} (demos ${(total / 1e6).toFixed(1)} MB)`)
process.exit(0)
