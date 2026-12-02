// ============================================================
// The demos' sample film: a drawn court, seen from above, where each of
// one match's rallies is played out by a ball and ends at the second the
// umpire tapped it. Clearly not a real match. Made on the laptop by
// make.mjs with ffmpeg; committed like evening.json.
// ============================================================

import { execFileSync, spawn } from 'node:child_process'
import { statSync } from 'node:fs'

export const W = 960
export const H = 540
export const FPS = 12
const FONT = execFileSync('fc-match', ['-f', '%{file}', 'sans:bold'], { encoding: 'utf8' })

// The court: 44 by 20 feet, the net across the middle, the kitchen 7 feet each side.
const COURT = { x: 100, y: 108, w: 760, h: 345 }
const FT = COURT.w / 44
const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
const AROUND = rgb('#1f4f45')
const FLOOR = rgb('#2f6fa0')
const KITCHEN = rgb('#3b7fb3')
const LINE = rgb('#f2f2ee')
const NET = rgb('#d8d8d0')
const TEAM = { A: rgb('#f08a3c'), B: rgb('#f4e04d') }
const BALL = rgb('#d7f55a')

function box(frame, x, y, w, h, [r, g, b]) {
  for (let j = Math.max(0, Math.round(y)); j < Math.min(H, Math.round(y + h)); j++) {
    for (let i = Math.max(0, Math.round(x)); i < Math.min(W, Math.round(x + w)); i++) {
      const at = (j * W + i) * 3
      frame[at] = r; frame[at + 1] = g; frame[at + 2] = b
    }
  }
}
function dot(frame, cx, cy, radius, [r, g, b]) {
  for (let j = Math.floor(cy - radius); j <= Math.ceil(cy + radius); j++) {
    for (let i = Math.floor(cx - radius); i <= Math.ceil(cx + radius); i++) {
      if (i < 0 || j < 0 || i >= W || j >= H || (i - cx) ** 2 + (j - cy) ** 2 > radius ** 2) continue
      const at = (j * W + i) * 3
      frame[at] = r; frame[at + 1] = g; frame[at + 2] = b
    }
  }
}

function court() {
  const frame = Buffer.alloc(W * H * 3)
  box(frame, 0, 0, W, H, AROUND)
  const { x, y, w, h } = COURT
  box(frame, x, y, w, h, FLOOR)
  box(frame, x + 15 * FT, y, 14 * FT, h, KITCHEN)
  const line = 3
  box(frame, x, y, w, line, LINE); box(frame, x, y + h - line, w, line, LINE)
  box(frame, x, y, line, h, LINE); box(frame, x + w - line, y, line, h, LINE)
  box(frame, x + 15 * FT, y, line, h, LINE); box(frame, x + 29 * FT - line, y, line, h, LINE)
  box(frame, x, y + h / 2 - 1, 15 * FT, line, LINE); box(frame, x + 29 * FT, y + h / 2 - 1, 15 * FT, line, LINE)
  box(frame, x + w / 2 - 3, y - 14, 6, h + 28, NET)
  return frame
}

// Where each player stands: A on the left, B on the right, one up and one back.
const HOME = {
  A: [[COURT.x + 13 * FT, COURT.y + COURT.h * 0.28], [COURT.x + 4 * FT, COURT.y + COURT.h * 0.72]],
  B: [[COURT.x + 31 * FT, COURT.y + COURT.h * 0.28], [COURT.x + 40 * FT, COURT.y + COURT.h * 0.72]],
}
const ease = (t) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2

/**
 * `rallies`: [{ end (s), length (s), by: 'A' | 'B' (whose shot ended it), miss: null | 'out' | 'net' }], `score`:
 * [{ from (s), text }], `names`: { A, B } (text), `seconds`: the film's length.
 * Resolves to { bytes, width, height, durationMs } once `out` is written.
 */
export async function makeFilm({ rallies, score, names, seconds, out }) {
  const frames = Math.round(seconds * FPS)
  const text = (t, x, y, size, extra = '') => `drawtext=fontfile=${FONT}:text='${t.replace(/[\\':]/g, (c) => `\\${c}`)}':x=${x}:y=${y}:fontsize=${size}:fontcolor=white${extra}`
  const filters = [
    text('SAMPLE FILM · drawn, not a real match', 24, 22, 22, ':fontcolor=white@0.85'),
    text(names.A, `${COURT.x}`, `${COURT.y + COURT.h + 22}`, 22),
    text(names.B, `${COURT.x + COURT.w}-tw`, `${COURT.y + COURT.h + 22}`, 22),
    ...score.map((s, i) => text(s.text, 'w-tw-24', 18, 34, `:enable='between(t,${s.from},${score[i + 1]?.from ?? seconds + 1})'`)),
  ]
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-tune', 'animation', '-bf', '0', '-g', String(FPS * 2), '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-an', out], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((resolve, reject) => ffmpeg.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg stopped with ${code}`)))))
  const blank = court()
  let r = 0
  for (let f = 0; f < frames; f++) {
    const t = f / FPS
    while (r < rallies.length - 1 && t > rallies[r].end + 2) r++
    const rally = rallies[r]
    const start = rally.end - rally.length
    const frame = Buffer.from(blank)
    // The ball crosses about every 1.3 s while the rally is on, starting from A's back player.
    const playing = t >= start && t <= rally.end
    // The last shot is from the side whose shot ended the rally.
    const even = Math.max(1, Math.round(rally.length / 1.3))
    const crossings = (even % 2 === 1) === (rally.by === 'A') ? even : even + 1
    const leg = rally.length / crossings
    const k = Math.min(crossings - 1, Math.floor((t - start) / leg))
    const from = k % 2 === 0 ? 'A' : 'B'
    const to = from === 'A' ? 'B' : 'A'
    const hitter = HOME[from][k % 4 < 2 ? 1 : 0]
    const target = HOME[to][(k + r) % 2]
    for (const side of ['A', 'B']) {
      for (const [n, [hx, hy]] of HOME[side].entries()) {
        const sway = playing ? Math.sin(t * 2.1 + n * 1.7 + (side === 'B' ? 1 : 0)) * 14 : 0
        dot(frame, hx + sway * 0.4, hy + sway, 15, TEAM[side])
      }
    }
    if (playing) {
      const p = ease((t - start - k * leg) / leg)
      const last = k === crossings - 1
      // The last shot lands in for a winner, goes past the line when out, and stops at the net.
      const [tx, ty] = !last || !rally.miss ? target
        : rally.miss === 'out' ? [to === 'B' ? COURT.x + COURT.w + 50 : COURT.x - 50, target[1]]
          : [COURT.x + COURT.w / 2 + (from === 'A' ? -10 : 10), target[1]]
      dot(frame, hitter[0] + (tx - hitter[0]) * p, hitter[1] + (ty - hitter[1]) * p - Math.sin(Math.PI * p) * 30, 7, BALL)
    }
    if (!ffmpeg.stdin.write(frame)) await new Promise((go) => ffmpeg.stdin.once('drain', go))
  }
  ffmpeg.stdin.end()
  await done
  return { bytes: statSync(out).size, width: W, height: H, durationMs: Math.round(frames / FPS * 1000) }
}
