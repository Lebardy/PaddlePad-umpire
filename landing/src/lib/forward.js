// ============================================================
// Where this visit belongs.
//
// paddlepad.app used to be the player app, so printed QR codes
// (/claim/CODE), shared match links and home-screen icons all point
// here. Every path but / is the player app's, and goes there with its
// query and hash. / is this page -- unless it is running as an
// installed app with no hash, which can only be an old player-app icon
// (a link to a tab, like the maintenance page's Try the demo, has one).
//
// Inlined into index.html at build time (see vite.config.js) so it runs
// before anything loads. Keep it one function with no imports.
// ============================================================

export function forwardTarget(place, playerUrl) {
  // An app being tried, reloaded on one of its inner pages: back to its start.
  // Its start itself is a real folder; reaching this rule there means it is missing.
  const demo = place.pathname.match(/^\/demo(?:\/(player|umpire|admin))?(?:\/(.*))?$/)
  if (demo) return demo[1] && demo[2] ? `/demo/${demo[1]}/` : '/'
  if (!playerUrl) return null
  const home = place.pathname === '/' || place.pathname === '/index.html'
  if (home && (!place.standalone || place.hash)) return null
  return playerUrl.replace(/\/$/, '') + (home ? '/' : place.pathname + place.search + place.hash)
}
