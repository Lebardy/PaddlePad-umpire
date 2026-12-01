#!/usr/bin/env node
// ============================================================
// The demos the page offers, and how big each is drawn.
//
//   node landing/scripts/check-demos.mjs
// ============================================================

import { DEMOS, frameScale } from '../src/lib/demos.js'

let pass = 0
let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}

check('a wide screen shows the tablet at full size', frameScale({ width: 1024, room: 1152, screen: 1440 }), 1)
check('it never grows past full size', frameScale({ width: 390, room: 1152, screen: 1440 }), 1)
check('a tablet held sideways shows it smaller', frameScale({ width: 1024, room: 961, screen: 1024 })?.toFixed(3), '0.915')
check('under 70% it opens full screen', frameScale({ width: 1024, room: 720, screen: 768 }), null)
check('exactly 70% stays on the page', frameScale({ width: 1000, room: 724, screen: 800 }), 0.7)
check('a phone always opens full screen', frameScale({ width: 390, room: 690, screen: 699 }), null)
check('three hints each, every one with an icon', Object.values(DEMOS).map((d) => d.hints.filter((h) => h.icon && h.text).length), Object.values(DEMOS).map(() => 3))
check('never says club', /club/i.test(JSON.stringify(DEMOS)), false)

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
