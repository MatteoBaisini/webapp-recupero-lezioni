// Primo deploy su Cloudflare, in un colpo solo (serve aver fatto `npx wrangler login`):
//   1. crea il database D1 "rl-sync" (se non esiste) e scrive il suo id in wrangler.toml
//   2. applica le migrazioni
//   3. pubblica il Worker e stampa l'indirizzo da mettere in js/config.js
// Si può rilanciare senza problemi.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOML = fileURLToPath(new URL('../wrangler.toml', import.meta.url));
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
const run = (cmd, opts = {}) => execSync(cmd, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], ...opts });

function findDatabaseId() {
  const list = JSON.parse(run('npx wrangler d1 list --json'));
  return list.find(d => d.name === 'rl-sync')?.uuid || null;
}

let toml = readFileSync(TOML, 'utf8');
if (toml.includes(PLACEHOLDER)) {
  let id = findDatabaseId();
  if (!id) {
    console.log('Creo il database D1 "rl-sync"…');
    run('npx wrangler d1 create rl-sync');
    id = findDatabaseId();
  }
  if (!id) throw new Error('Database non trovato dopo la creazione');
  toml = toml.replace(PLACEHOLDER, id);
  writeFileSync(TOML, toml);
  console.log(`Database: ${id} (salvato in wrangler.toml)`);
}

console.log('Applico le migrazioni…');
execSync('npx wrangler d1 migrations apply rl-sync --remote', { stdio: 'inherit' });

console.log('Pubblico il Worker…');
const out = run('npx wrangler deploy');
process.stdout.write(out);
const url = /https:\/\/[a-z0-9.-]+\.workers\.dev/.exec(out)?.[0];
if (url) {
  console.log(`\n✔ Server online: ${url}\n  Metti questo indirizzo in js/config.js (SYNC_API).`);
}
