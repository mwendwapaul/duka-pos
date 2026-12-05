// One database interface. With DATABASE_URL it uses PostgreSQL (Neon, Supabase, local).
// Without it, it uses PGlite: real PostgreSQL running inside Node, saved in backend/data. No install needed.
const fs = require("fs"), path = require("path");
const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
let impl;
if (process.env.DATABASE_URL) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  pool.on("error", e => console.error("Database connection problem:", e.message));
  impl = {
    label: "PostgreSQL", query: (s, p) => pool.query(s, p), init: () => pool.query(schema),
    tx: async fn => { const c = await pool.connect(); try { await c.query("BEGIN"); const r = await fn(c); await c.query("COMMIT"); return r; } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); } } };
} else {
  const { PGlite } = require("@electric-sql/pglite");
  const pg = new PGlite(process.env.DATA_DIR || path.join(__dirname, "data"));
  impl = { label: "built-in PostgreSQL (PGlite)", query: (s, p) => pg.query(s, p), init: () => pg.exec(schema), tx: fn => pg.transaction(fn) };
}
module.exports = { query: impl.query, tx: impl.tx, label: impl.label, ready: impl.init() };
