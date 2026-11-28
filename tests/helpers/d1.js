// Imitazione minima dell'API di Cloudflare D1 sopra node:sqlite, per testare il Worker senza
// Wrangler. Supporta: prepare().bind().first()/run()/all() e batch().
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const toParam = v => (v instanceof ArrayBuffer ? new Uint8Array(v) : v);

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params.map(toParam));
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.params) ?? null;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.params), success: true, meta: {} };
  }
  async run() {
    const stmt = this.db.prepare(this.sql);
    if (/\bRETURNING\b/i.test(this.sql)) {
      const results = stmt.all(...this.params);
      return { results, success: true, meta: { changes: results.length } };
    }
    const r = stmt.run(...this.params);
    return { success: true, meta: { changes: Number(r.changes) } };
  }
}

export function createD1(migrationsDir) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  }
  return {
    raw: db,
    prepare: sql => new Statement(db, sql),
    batch: async stmts => Promise.all(stmts.map(s => s.run()))
  };
}

// Limitatore di richieste finto: consente `limit` chiamate per chiave.
export function fakeLimiter(limit) {
  const counts = new Map();
  return {
    async limit({ key }) {
      const n = (counts.get(key) || 0) + 1;
      counts.set(key, n);
      return { success: n <= limit };
    }
  };
}
