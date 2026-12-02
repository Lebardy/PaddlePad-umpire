#!/usr/bin/env node
// ============================================================
// Builds the demos into landing/public/demo/: each real app, the server
// they share, and the sample evening as a database to open.
//
//   node landing/demo/build.mjs
//
// The apps use their own Vite configs, without their service workers, with
// demo/apps/<app>.js in front of the first module. The apps know nothing
// about this; a normal build of them holds no demo code.
// ============================================================

import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile } from 'vite'
import { openDatabase } from './server/pg.js'
import { writeTables } from './evening/tables.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
export const OUT = join(here, '..', 'public', 'demo')
export const APPS = { umpire: { dir: root }, player: { dir: join(root, 'player') }, admin: { dir: join(root, 'admin') } }
const evening = JSON.parse(readFileSync(join(here, 'evening', 'evening.json'), 'utf8'))

// Even a mistake in a demo cannot reach an API: the browser refuses to connect anywhere.
const POLICY = "connect-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'"

const virtual = {
  name: 'demo-virtual',
  resolveId: (id) => (['virtual:pwa-register', 'demo-evening'].includes(id) ? `\0${id}` : null),
  load: (id) => {
    if (id === '\0virtual:pwa-register') return 'export const registerSW = () => () => {}'
    if (id === '\0demo-evening') return `export default ${JSON.stringify({ umpireView: evening.umpire.view })}`
    return null
  },
}
const demoFirst = (name, dir) => ({
  name: 'demo-first',
  enforce: 'pre',
  transform(code, id) {
    if (id !== join(dir, 'src', 'main.jsx')) return null
    return { code: `import ${JSON.stringify(join(here, 'apps', `${name}.js`))}\n${code}`, map: null }
  },
  transformIndexHtml: (html) => html
    .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
    .replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${POLICY}" />\n    <meta name="robots" content="noindex" />`),
})

async function buildApp(name) {
  const { dir } = APPS[name]
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'demo' }, join(dir, 'vite.config.js'))
  const plugins = config.plugins.flat(Infinity).filter((p) => p && !p.name?.startsWith('vite-plugin-pwa'))
  const outDir = join(OUT, name)
  await build({
    ...config, root: dir, configFile: false, envDir: false, publicDir: false, mode: 'demo', base: `/demo/${name}/`, logLevel: 'error',
    plugins: [virtual, demoFirst(name, dir), ...plugins],
    define: {
      ...config.define,
      'import.meta.env.VITE_API_URL': JSON.stringify('https://api.demo.invalid'),
      'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(''),
      'import.meta.env.VITE_PLAYER_APP_URL': JSON.stringify('https://paddlepad.app/demo'),
    },
    build: { ...config.build, outDir, emptyOutDir: true, modulePreload: { polyfill: false } },
  })
  copyFileSync(join(dir, 'public', 'favicon.svg'), join(outDir, 'favicon.svg'))
}

async function buildServer() {
  const part = (file) => join(here, 'server', file)
  await build({
    root: here, configFile: false, envDir: false, publicDir: false, base: '/demo/server/', logLevel: 'error',
    define: { 'process.env': 'globalThis.process.env' },
    resolve: { alias: [
      { find: /^express$/, replacement: part('express.js') }, { find: /^pg$/, replacement: part('pg.js') }, { find: /^jsonwebtoken$/, replacement: part('jwt.js') },
      { find: /^cors$/, replacement: part('node.js') }, { find: /^web-push$/, replacement: part('push.js') }, { find: /^node:crypto$/, replacement: part('crypto.js') }, { find: /^\.\.?\/bucket\.js$/, replacement: part('bucket.js') }, { find: /^node:(fs\/promises|path|url|util)$/, replacement: part('node.js') },
    ] },
    build: { target: 'esnext', outDir: join(OUT, 'server'), emptyOutDir: true, modulePreload: false, rollupOptions: { input: part('worker.js'), output: { entryFileNames: 'worker-[hash].js' }, preserveEntrySignatures: false } },
  })
}

// PGlite's own licence and notices go out with the server files that hold it.
function copyNotices() {
  const from = join(here, '..', 'node_modules', '@electric-sql', 'pglite')
  for (const name of readdirSync(from).filter((f) => /^(licen[cs]e|notice)/i.test(f))) copyFileSync(join(from, name), join(OUT, 'server', `pglite-${name}`))
}

async function buildEvening() {
  const database = await openDatabase()
  await database.exec(readFileSync(join(root, 'server', 'schema.sql'), 'utf8'))
  await writeTables(database, evening.tables)
  const image = await database.dumpDataDir('gzip')
  await database.close()
  // What the page needs before the server is up, and the names of this build's files, so a browser never mixes two builds.
  // The version is made from what is in them: the same demos, the same version.
  const bytes = Buffer.from(await image.arrayBuffer())
  const hash = createHash('sha256').update(bytes)
  for (const file of readdirSync(OUT, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort()) hash.update(file).update(readFileSync(file))
  const version = hash.digest('hex').slice(0, 10)
  const worker = readdirSync(join(OUT, 'server')).find((f) => f.startsWith('worker-'))
  writeFileSync(join(OUT, `evening-${version}.bin`), bytes)
  writeFileSync(join(OUT, 'evening.json'), JSON.stringify({ version, worker, at: evening.at, people: { umpire: evening.umpire.people, player: evening.player.people, admin: evening.admin.people }, tonightJob: evening.tonightJob }))
}

export async function buildDemos() {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  await buildServer()
  copyNotices()
  for (const name of Object.keys(APPS)) await buildApp(name)
  copyFileSync(join(here, 'evening', 'film.mp4'), join(OUT, 'film.mp4'))
  await buildEvening()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = performance.now()
  await buildDemos()
  console.log(`built the demos in ${Math.round(performance.now() - from)} ms`)
  process.exit(0)
}
