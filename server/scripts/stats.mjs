// Statistiche d'uso del server (solo lettura). Uso: npm run stats
// Il server non può vedere i contenuti: conta solo cassaforti, dimensioni e date.
import { execSync } from 'node:child_process';

const DAY = 86_400_000;
const now = Date.now();
const SQL = `
SELECT
  (SELECT COUNT(*) FROM vaults WHERE deleted_at IS NULL)                              AS attive,
  (SELECT COUNT(*) FROM vaults WHERE deleted_at IS NULL AND accessed_at > ${now - 1 * DAY})  AS usate_24h,
  (SELECT COUNT(*) FROM vaults WHERE deleted_at IS NULL AND accessed_at > ${now - 7 * DAY})  AS usate_7g,
  (SELECT COUNT(*) FROM vaults WHERE deleted_at IS NULL AND accessed_at > ${now - 30 * DAY}) AS usate_30g,
  (SELECT COUNT(*) FROM vaults WHERE created_at > ${now - 7 * DAY})                    AS nuove_7g,
  (SELECT COUNT(*) FROM vaults WHERE deleted_at IS NOT NULL)                           AS eliminate,
  (SELECT COALESCE(SUM(size), 0) FROM vaults WHERE deleted_at IS NULL)                 AS byte_totali,
  (SELECT COALESCE(MAX(size), 0) FROM vaults)                                          AS byte_max,
  (SELECT COUNT(*) FROM pairings WHERE expires_at > ${now})                            AS codici_attivi;`;

// Una riga sola e nessuna virgoletta doppia nella query: funziona sia con cmd.exe sia con sh.
const oneLine = SQL.replace(/\s+/g, ' ').trim();
const out = execSync(`npx wrangler d1 execute rl-sync --remote --json --command "${oneLine}"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const row = JSON.parse(out.slice(out.indexOf('[')))[0].results[0];
const kb = n => `${(n / 1024).toFixed(1)} KB`;

console.log(`
Studenti (cassaforti) attivi ........ ${row.attive}
  usati nelle ultime 24 ore ......... ${row.usate_24h}
  usati negli ultimi 7 giorni ....... ${row.usate_7g}
  usati negli ultimi 30 giorni ...... ${row.usate_30g}
Nuovi negli ultimi 7 giorni ......... ${row.nuove_7g}
Eliminati (lapidi, max 90 giorni) ... ${row.eliminate}
Spazio usato ........................ ${kb(row.byte_totali)}  (limite gratuito D1: 5 GB)
Cassaforte più grande ............... ${kb(row.byte_max)}  (limite: 1000 KB)
Codici di collegamento in corso ..... ${row.codici_attivi}

Richieste, errori e limiti: dashboard Cloudflare → Workers e Pages → rl-sync → Metriche.
Nota: "usati" si aggiorna al massimo una volta al giorno per cassaforte.
`);
