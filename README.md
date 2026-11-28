# Webapp recupero lezioni

[![CI](https://github.com/MatteoBaisini/webapp-recupero-lezioni/actions/workflows/ci.yml/badge.svg)](https://github.com/MatteoBaisini/webapp-recupero-lezioni/actions/workflows/ci.yml)

**➜ Apri l'app: https://matteobaisini.github.io/webapp-recupero-lezioni/**

Una webapp gratuita per gli studenti universitari (di qualsiasi ateneo) che perdono lezioni e devono recuperarle dalle registrazioni.

Ti dice **cosa ti manca**, **quanto tempo ci vuole davvero** alla tua velocità di riproduzione, **quando sarai in pari** e **quanto studiare ogni giorno per arrivare pronto all'esame**.

## Cosa fa

- **"Hai seguito questa lezione?"**: imposti l'orario una volta sola e, dopo ogni lezione, l'app ti chiede se l'hai persa. Basta un tocco e finisce in lista.
- **Stati della lezione**: *Da vedere*, *Iniziata* (con il minuto a cui sei arrivato), *Completata*.
- **Tempi reali**: durata effettiva dello slot (tutto lo slot, quarto accademico o 15 minuti in meno ogni ora) e velocità da 1x a 2x.
- **Ritmo per l'esame**: con la data d'esame ti dice quanti minuti al giorno servono e ti avvisa se non bastano.
- **"Quanto tempo hai?"**: scegli 15, 30 o 60 minuti e ti suggerisce cosa finire, dando priorità agli esami più vicini.
- **Più dispositivi, senza account**: colleghi telefono, tablet e PC con un QR code o un codice di 10 caratteri. I dati sono cifrati sul dispositivo e il server non può leggerli. Vedi [SECURITY.md](SECURITY.md).
- **Calendario**: pianifica il recupero su Google Calendar o con un file `.ics` (Apple, Outlook…).
- **Argomento, link alla registrazione e note** per ogni lezione. Ricerca e filtri.
- **Backup**: esporti e importi un file JSON, che viene unito ai dati esistenti senza perdere niente.
- **App installabile** (PWA), funziona offline, ha tema chiaro e scuro.

## Architettura

```
 Browser (telefono, tablet, PC)                      Cloudflare
┌────────────────────────────────────┐            ┌──────────────────────────┐
│ UI (js/ui)  ←→  stato (store.js)   │            │ Worker  server/src       │
│                   │ localStorage   │   HTTPS    │   /v1/vaults/:id         │
│ sync/manager → engine → api ───────┼──────────► │   /v1/pairings/:id       │
│        crypto: HKDF, AES-256-GCM,  │  solo byte │ D1 (SQLite)              │
│        PBKDF2 per i codici         │  cifrati   │   vaults · pairings      │
└────────────────────────────────────┘            └──────────────────────────┘
```

- **App**: sito statico senza build (HTML, CSS, moduli JS nativi), pubblicato su GitHub Pages.
- **Server**: Cloudflare Worker + D1, nel piano gratuito. Vedi [server/README.md](server/README.md).
- **Sincronizzazione**: scarica, unisce con `mergeStates` (l'ultima modifica vince, con lapidi per le eliminazioni) e carica con `If-Match`. Se nel frattempo un altro dispositivo ha salvato, ricomincia. Parte all'avvio, dopo ogni modifica (con un attimo di attesa), quando torni sull'app e ogni 2 minuti.

## Sviluppo

Serve Node.js ≥ 22.13, solo per test e strumenti: l'app non ha build.

```bash
npm install          # solo strumenti di sviluppo (QR per i test)
npm start            # app su http://localhost:8080
npm test             # tutti i test: logica, server, cifratura, sync end-to-end, QR

cd server && npm install && npm run dev    # server locale su http://localhost:8787
# poi apri http://localhost:8080/?api=http://localhost:8787
```

### Struttura

```
index.html, css/, icons/, manifest.json, sw.js    app (PWA)
js/app.js            avvio, navigazione, delegazione eventi
js/store.js          stato e salvataggio su localStorage
js/config.js         indirizzo del server di sincronizzazione
js/core/             logica pura: modello, merge, orario, piano, calendario, backup
js/sync/             crypto (WebCrypto), api (HTTP), engine (algoritmo), manager (browser)
js/ui/               schermate, fogli, procedura guidata, dispositivi, QR
js/vendor/           qrcode-generator (MIT)
server/              Cloudflare Worker + migrazioni D1
tests/               node:test: il Worker vero contro D1 simulato con node:sqlite
.github/workflows/   CI (test e Pages) e deploy del Worker
```

Quando pubblichi una nuova versione, aggiorna `VERSION` in `js/version.js` e `CACHE` in `sw.js`.

### Pubblicazione

- **App**: a ogni push su `main` la CI esegue i test e, se passano, pubblica su GitHub Pages solo i file dell'app.
- **Server**: vedi [server/README.md](server/README.md) per il primo deploy e per quelli automatici.

## Roadmap

1. **MVP locale** ✅ procedura guidata, tutte le funzioni di base.
2. **Collegamento tra dispositivi** ✅ QR o codice, cifratura end-to-end, codice di recupero.
3. **Comodità**: import dell'orario da `.ics` dell'ateneo, pacchetti materia condivisibili tra compagni (argomenti e link), archivio del semestre.
4. **Extra**: notifiche push, statistiche settimanali, dominio dedicato.

## Licenza

Il codice dell'app è del suo autore. `js/vendor/qrcode.mjs` è © Kazuhiko Arase, licenza MIT.
