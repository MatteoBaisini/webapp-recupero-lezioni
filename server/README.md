# Server di sincronizzazione (`rl-sync`)

Cloudflare Worker + database D1. Conserva **solo dati cifrati sul dispositivo**: non può leggere materie, lezioni o note, e non conosce le chiavi. Il modello di sicurezza completo è in [`../SECURITY.md`](../SECURITY.md).

## API

| Metodo | Percorso | Note |
|---|---|---|
| `GET` | `/v1/health` | `{"ok":true}` |
| `GET` | `/v1/vaults/:id` | `Authorization: Bearer <token>`. Restituisce i byte cifrati con `ETag: "<versione>"`. Con `If-None-Match` risponde `304`; se la cassaforte è stata eliminata, `410`. |
| `PUT` | `/v1/vaults/:id` | Crea con `If-None-Match: *` (`201`) o aggiorna con `If-Match: "<versione>"` (`200`). Se un altro dispositivo ha già scritto, `412`. Massimo 1 MB. |
| `DELETE` | `/v1/vaults/:id` | Lascia una lapide: gli altri dispositivi ricevono `410` e si scollegano. È idempotente. |
| `PUT` | `/v1/pairings/:id` | Deposita il segreto cifrato con il codice di collegamento. Dura 10 minuti, massimo 512 byte. |
| `POST` | `/v1/pairings/:id/claim` | Lo restituisce **e lo cancella** (si usa una volta sola). Se è scaduto o già usato, `404`. |

Gli errori sono JSON `{ "error": "<codice>", "message": "…" }`. I limiti per IP sono 120 richieste al minuto sulle cassaforti e 20 sui codici, con `429` e `Retry-After`. CORS è aperto solo alle origini in `ALLOWED_ORIGINS`.

Una pulizia giornaliera (cron alle 03:17 UTC) cancella:
- i codici scaduti;
- le lapidi più vecchie di 90 giorni;
- le cassaforti non aperte da 400 giorni.

## Sviluppo locale

Non serve un account Cloudflare: Wrangler simula Worker e D1 sul PC.

```bash
cd server
npm install
npm run dev          # http://localhost:8787 (applica le migrazioni al DB locale)
```

Poi apri l'app con `?api=http://localhost:8787`, per esempio `http://localhost:8080/?api=http://localhost:8787`. Con `?api=` vuoto torni al server predefinito.

I test (dalla cartella principale, `npm test`) eseguono il Worker vero contro un D1 simulato con `node:sqlite`. Non serve nemmeno Wrangler.

## Primo deploy (una volta sola)

1. Crea un account gratuito su [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Esegui:
   ```bash
   cd server
   npx wrangler login     # apre il browser per autorizzare
   npm run setup          # crea il DB, scrive l'id in wrangler.toml, applica le migrazioni, pubblica
   ```
3. Copia l'indirizzo stampato (`https://rl-sync.<tuo-sottodominio>.workers.dev`) in `SYNC_API` dentro `js/config.js`, poi fai commit e push. La sezione "Collega un dispositivo" compare nell'app.

### Deploy automatici (facoltativi)

Il workflow `.github/workflows/worker.yml` pubblica il server a ogni push che modifica `server/`. Per attivarlo:
- crea un token API su Cloudflare con il modello "Edit Cloudflare Workers" più il permesso D1 Edit;
- aggiungilo come secret del repository `CLOUDFLARE_API_TOKEN`;
- aggiungi anche `CLOUDFLARE_ACCOUNT_ID`.

## Costi

Bastano i piani gratuiti di Workers (100.000 richieste al giorno) e D1 (5 GB). Ogni dispositivo aperto sincronizza all'avvio, dopo una modifica e ogni 2 minuti mentre l'app è in primo piano. Un uso realistico è di 50–150 richieste al giorno per studente attivo, quindi il piano gratuito regge circa 700–2000 studenti attivi ogni giorno. Oltre, il piano Workers Paid costa 5 $ al mese.

## Comandi utili

```bash
npm run stats                                  # riepilogo: studenti attivi, nuovi, spazio usato
npm run logs                                   # log in tempo reale
npx wrangler d1 execute rl-sync --remote --command "SELECT COUNT(*), SUM(size) FROM vaults WHERE deleted_at IS NULL"
npm run migrate                                # applica nuove migrazioni (migrations/000N_*.sql)
```
