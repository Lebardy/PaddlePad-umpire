// ============================================================
// The apps a visitor can try on this page, by the tab each sits in, and
// how big each is drawn. The apps themselves are built by demo/build.mjs
// into /demo/<app>/ and run inside frames, on one server (demoServer.js).
// ============================================================

export const DEMOS = {
  players: {
    app: 'player', name: 'Player app', role: 'Player', icon: 'player', device: 'phone', width: 390, height: 844, job: true, people: ['Marisol', 'Teodoro'],
    hints: [
      { icon: 'trophy', text: 'See your rating' },
      { icon: 'people', text: 'Find your rivals' },
      { icon: 'court', text: 'Join open play' },
    ],
  },
  umpires: {
    app: 'umpire', name: 'Umpire app', role: 'Umpire', icon: 'whistle', device: 'tablet', width: 1024, height: 768, signal: true, people: ['Benigno', 'Cecilia'],
    hints: [
      { icon: 'tap', text: 'Score a point' },
      { icon: 'undo', text: 'Undo it' },
      { icon: 'offline', text: 'Signal off, keep scoring' },
    ],
  },
  // The system owner and a facility's manager, each with a role of their own. `role` and `icon` are what the app switch shows (Courts); `roles` and `icons` override them per person (owner, 2026-12-02).
  courts: {
    app: 'admin', name: 'Admin site', role: 'Courts', roles: ['Owner', 'Manager'], icon: 'court', icons: ['star', 'court'], device: 'laptop', width: 1280, height: 800, minScreen: 1024, people: ['Estela', 'Rosario'],
    hints: [
      { icon: 'target', text: 'Check a flagged match' },
      { icon: 'court', text: 'Post an open play' },
      { icon: 'people', text: 'Merge a duplicate' },
    ],
  },
}

/** The tabs that hold a demo, in the page's own order (the bar's app switch). */
export const demoTabs = (tabs) => tabs.map((t) => t.id).filter((id) => DEMOS[id])

// The device's edge, on both sides of the screen together.
export const EDGE = 24
export const SMALLEST = 0.7
const NARROW = 700

/** An iPhone gives a page too little memory for the server; it gets a line instead. */
export const canTry = (ua = navigator.userAgent) => !/iPhone|iPod/.test(ua)

/** The admin site hides itself under 1024 px wide, so under that its demo is not offered (only a picture and a line). */
export const tooSmall = (demo, screen) => screen < (demo.minScreen ?? 0)

/** Full size or smaller, never larger; null where it would be under 70%, or on a phone, and opens full screen instead. */
export function frameScale({ width, room, screen }) {
  if (screen < NARROW) return null
  const scale = Math.min(1, (room - EDGE) / width)
  return scale >= SMALLEST ? scale : null
}
