#!/usr/bin/env node
// ============================================================
// A normal build of the three apps holds nothing of the demos.
//
//   node landing/scripts/check-normal-builds.mjs
//
// Builds each app the way its own service does, into a temporary folder.
// ============================================================

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEMO = /startDemo|api\.demo\.invalid|Marisol Vergara|demoView|paddlepadDemos|Not in this demo|history\.path|demo-player-/
let fail = 0
for (const app of ['.', 'player', 'admin']) {
  const dir = join(root, app)
  const out = mkdtempSync(join(tmpdir(), 'normal-build-'))
  try {
    execFileSync(process.execPath, [join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', out, '--emptyOutDir'], {
      cwd: dir, stdio: 'pipe', env: { ...process.env, VITE_API_URL: 'https://api.example', VITE_PLAYER_APP_URL: 'https://play.example' },
    })
    const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(js|html|css)$/.test(f.name)).map((f) => join(f.parentPath, f.name))
    const found = files.filter((f) => DEMO.test(readFileSync(f, 'utf8')))
    const ok = files.length > 1 && found.length === 0
    if (!ok) fail += 1
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${app === '.' ? 'umpire' : app}: ${files.length} files, ${found.length} with demo code`)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}
if (fail) process.exit(1)
