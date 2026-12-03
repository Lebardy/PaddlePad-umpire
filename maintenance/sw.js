// ============================================================
// Retires the player and umpire apps' service workers.
//
// Phones that installed play.paddlepad.app or umpire.paddlepad.app still
// run the app's worker from this same /sw.js. The browser checks this file
// for updates, finds this one and installs it. It deletes every cache the
// app saved, removes itself and reloads each open window, which then shows
// the maintenance page.
// ============================================================

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) await caches.delete(name)
      await self.registration.unregister()
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
    })(),
  )
})
