#!/usr/bin/env node
// ============================================================
// The sample film's maker (demo/evening/film.mjs), on a short made-up
// match. Needs ffmpeg, as making the evening does.
//
//   node landing/scripts/check-demo-film.mjs
// ============================================================

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FPS, H, W, makeFilm } from '../demo/evening/film.mjs'
let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}

const dir = mkdtempSync(join(tmpdir(), 'demo-film-'))
const out = join(dir, 'film.mp4')
const made = await makeFilm({
  rallies: [{ end: 4, length: 3, by: 'A', miss: null }, { end: 8, length: 3, by: 'B', miss: 'out' }, { end: 11, length: 2, by: 'A', miss: 'net' }],
  score: [{ from: 0, text: '0 – 0' }, { from: 5, text: '1 – 0' }, { from: 9, text: '1 – 0' }],
  names: { A: 'Vergara · Viray', B: 'Sumulong · Macapinlac' },
  seconds: 12,
  out,
})
const file = readFileSync(out)
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,r_frame_rate:format=duration', '-of', 'json', out], { encoding: 'utf8' }))
check('it says what it made', made, { bytes: file.length, width: W, height: H, durationMs: 12_000 })
check('one H.264 picture track, the size it says, no sound', [probe.streams.length, probe.streams[0].codec_name, probe.streams[0].width, probe.streams[0].height, probe.streams[0].r_frame_rate], [1, 'h264', W, H, `${FPS}/1`])
const frames = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=has_b_frames', '-of', 'csv=p=0', out], { encoding: 'utf8' }).trim()
check('no B-pictures, so a cut clip keeps its times in order', frames, '0')
check('as long as asked', Math.abs(Number(probe.format.duration) - 12) < 0.1)
check('header first, so it can be jumped in and cut', [file.toString('latin1', 4, 8), file.toString('latin1', file.readUInt32BE(0) + 4, file.readUInt32BE(0) + 8)], ['ftyp', 'moov'])
// A picture every 2 s, so a clip cut from it starts close to where it is asked to.
const keys = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', out], { encoding: 'utf8' }).trim().split('\n').map(Number)
check('a key picture every 2 s', keys.map((t) => Math.round(t)), [0, 2, 4, 6, 8, 10])
rmSync(dir, { recursive: true, force: true })

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
