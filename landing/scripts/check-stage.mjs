#!/usr/bin/env node
// ============================================================
// stage.mjs refuses a folder that is, or is under, a git checkout, before
// it builds anything.
//
//   node landing/scripts/check-stage.mjs
// ============================================================

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}
const stage = fileURLToPath(new URL('../demo/stage.mjs', import.meta.url))
const refuses = (folder) => { const r = spawnSync(process.execPath, [stage, folder], { encoding: 'utf8', timeout: 20_000 }); return [r.status, r.stderr.includes('git')] }

const base = mkdtempSync(join(tmpdir(), 'check-stage-'))
try {
  mkdirSync(join(base, 'checkout', '.git'), { recursive: true })
  check('a folder under a git checkout is refused', refuses(join(base, 'checkout', 'deploy')), [1, true])
  mkdirSync(join(base, 'worktree', 'deeper'), { recursive: true })
  writeFileSync(join(base, 'worktree', '.git'), 'gitdir: elsewhere\n')
  check('so is one under a linked worktree, where .git is a file', refuses(join(base, 'worktree', 'deeper', 'deploy')), [1, true])
} finally {
  rmSync(base, { recursive: true, force: true })
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
