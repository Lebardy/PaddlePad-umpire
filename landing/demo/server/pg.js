// ============================================================
// Stand-in for `pg`: one Pool over one PGlite, with pg's own types.
// PGlite is a single connection, so a transaction and a plain query share
// it. The worker answers one request at a time; a transaction also holds
// the connection from connect() to release(), so a plain query from work
// the api does outside a request (its alert timer, or what it starts after
// answering) waits for it and never lands inside it.
// ============================================================

import { PGlite, types } from '@electric-sql/pglite'

const text = (value) => value
// pg gives bigint and numeric as text, and a date as local midnight.
export const parsers = {
  [types.INT8]: text,
  [types.NUMERIC]: text,
  [types.DATE]: (value) => { const [y, m, d] = value.split('-').map(Number); return new Date(y, m - 1, d) },
}

let database
/** Opens the database; `image` is a saved one (a Blob), or nothing for an empty one. */
export async function openDatabase(image) {
  // shortcut: PGlite sorts text by byte (C collation), so accented and lower-case names come last; upgrade when sample names need it.
  database = new PGlite({ parsers, ...(image && { loadDataDir: image }) })
  await database.waitReady
  return database
}

async function query(sql, params) {
  if (!params?.length && /;\s*\S/.test(sql.replace(/--[^\n]*/g, ''))) {
    await database.exec(sql)
    return { rows: [], rowCount: 0 }
  }
  const { rows, affectedRows } = await database.query(sql, params?.map((p) => (p === undefined ? null : p)))
  return { rows, rowCount: rows.length || affectedRows || 0 }
}

let held = null // the open transaction's release, as a promise others wait on
let free = () => {}
/** Ends a transaction's hold on the connection; api.js calls it when a request is given up. */
export function freeConnection() {
  held = null
  free()
}
export class Pool {
  async query(sql, params) {
    while (held) await held
    return query(sql, params)
  }
  async connect() {
    while (held) await held
    held = new Promise((resolve) => { free = resolve })
    const mine = held
    return { query, release() { if (held === mine) freeConnection() } }
  }
  on() { return this }
  async end() {}
}
export default { Pool, types: { setTypeParser() {} } }
