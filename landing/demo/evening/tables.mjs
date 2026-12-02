// The whole database as plain rows, and back: what is committed for the demos.

const ORDER = `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`

export async function readTables(database) {
  const out = {}
  for (const { name } of (await database.query(ORDER)).rows) {
    const { rows } = await database.query(`SELECT row_to_json(t)::text AS row FROM ${name} t ORDER BY 1`)
    if (rows.length) out[name] = rows.map((r) => JSON.parse(r.row))
  }
  return out
}

export async function writeTables(database, tables) {
  // Parents and children in any order; the rows were consistent when they were read.
  await database.exec("SET session_replication_role = 'replica'")
  for (const name of Object.keys(tables)) {
    await database.exec(`DELETE FROM ${name}`)
    if (!tables[name].length) continue
    // The columns any row has; one that no row has takes its default.
    const columns = [...new Set(tables[name].flatMap((row) => Object.keys(row)))].join(', ')
    await database.query(`INSERT INTO ${name} (${columns}) OVERRIDING SYSTEM VALUE SELECT ${columns} FROM json_populate_recordset(null::${name}, $1::json)`, [JSON.stringify(tables[name])])
  }
  const { rows } = await database.query(`SELECT s.relname AS sequence, t.relname AS owner, a.attname AS field FROM pg_class s
    JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a', 'i') JOIN pg_class t ON t.oid = d.refobjid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid WHERE s.relkind = 'S'`)
  for (const { sequence, owner, field } of rows) await database.exec(`SELECT setval('${sequence}', GREATEST((SELECT max(${field}) FROM ${owner}), 1), (SELECT max(${field}) FROM ${owner}) IS NOT NULL)`)
  await database.exec("SET session_replication_role = 'origin'")
}
