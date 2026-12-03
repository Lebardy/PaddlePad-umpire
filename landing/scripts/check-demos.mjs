#!/usr/bin/env node
// ============================================================
// The demos the page offers, and how big each is drawn.
//
//   node landing/scripts/check-demos.mjs
// ============================================================

import { readFileSync } from 'node:fs'
import { DEMOS, canTry, demoTabs, frameScale, tooSmall } from '../src/lib/demos.js'
import { TABS } from '../src/lib/tabs.js'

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
check('only the Courts demo needs 1024 px, and 1023 is too small for it', [Object.entries(DEMOS).filter(([, d]) => d.minScreen).map(([tab, d]) => [tab, d.minScreen]), tooSmall(DEMOS.courts, 1023), tooSmall(DEMOS.courts, 1024), tooSmall(DEMOS.players, 320), tooSmall(DEMOS.umpires, 390)], [[['courts', 1024]], true, false, false, false])
check('never says club', /club/i.test(JSON.stringify(DEMOS)), false)

const AGENTS = {
  iPhone: ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', false],
  iPod: ['Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 Version/15.0 Mobile/15E148 Safari/604.1', false],
  iPad: ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', true],
  'iPad that says Mac': ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', true],
  Android: ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36', true],
  Windows: ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', true],
  Linux: ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', true],
}
for (const [name, [agent, can]] of Object.entries(AGENTS)) check(`${name} ${can ? 'can' : 'cannot'} try the apps`, canTry(agent), can)

const evening = JSON.parse(readFileSync(new URL('../demo/evening/evening.json', import.meta.url), 'utf8'))
check('the umpire demo’s people are the evening’s umpires, first names, in order', DEMOS.umpires.people, evening.umpire.people.map((p) => p.name.split(' ')[0]))
check('the player demo’s people are the evening’s two players, first names, in order', DEMOS.players.people, evening.player.people.map((p) => p.name.split(' ')[0]))
check('the admin demo’s people are the evening’s owner and manager, first names, in order', DEMOS.courts.people, evening.admin.people.map((p) => p.name.split(' ')[0]))
check('each demo names its role and has its icon', Object.values(DEMOS).map((d) => [d.role, d.icon]), [['Player', 'player'], ['Umpire', 'whistle'], ['Courts', 'court']])
check('the admin demo’s two have roles and icons of their own', DEMOS.courts.people.map((_, i) => [DEMOS.courts.roles[i], DEMOS.courts.icons[i]]), [['Owner', 'star'], ['Manager', 'court']])
check('the admin demo opens as the owner, the manager second', DEMOS.courts.people, ['Estela', 'Rosario'])
check('the app switch follows the tabs’ order', demoTabs(TABS), ['players', 'umpires', 'courts'])

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
