# Webapp recupero lezioni

Una webapp gratuita per gli studenti universitari (di qualsiasi ateneo) che perdono lezioni e devono recuperarle dalle registrazioni.

Ti dice **cosa ti manca**, **quanto tempo ci vuole davvero** alla tua velocità di riproduzione, **quando sarai in pari** e **quanto studiare ogni giorno per arrivare pronto all'esame**.

## Cosa fa

- **"Hai seguito questa lezione?"**: imposti l'orario una volta sola e, dopo ogni lezione, l'app ti chiede se l'hai persa. Basta un tocco e finisce in lista.
- **Stati della lezione**: *Da vedere*, *Iniziata* (con il minuto a cui sei arrivato), *Completata*.
- **Tempi reali**: durata effettiva dello slot (tutto lo slot, quarto accademico o 15 minuti in meno ogni ora) e velocità da 1x a 2x.
- **Ritmo per l'esame**: con la data d'esame ti dice quanti minuti al giorno servono e ti avvisa se non bastano.
- **"Quanto tempo hai?"**: scegli 15, 30 o 60 minuti e ti suggerisce cosa finire, dando priorità agli esami più vicini.
- **Calendario**: pianifica il recupero su Google Calendar o con un file `.ics` (Apple, Outlook…).
- **Argomento, link alla registrazione e note** per ogni lezione. Ricerca e filtri.
- **Backup**: esporti e importi un file JSON, che viene unito ai dati esistenti senza perdere niente. Legge anche i backup della vecchia app personale.
- **App installabile** (PWA), funziona offline, ha tema chiaro e scuro.
- **Privacy**: niente account, niente tracciamento. I dati restano nel browser.

## Sviluppo

Non c'è nessun passaggio di build: HTML, CSS e moduli JavaScript nativi. Node.js (≥ 20.11) serve solo per i test e il server locale.

```bash
npm start        # http://localhost:8080
npm test         # test della logica (node --test, nessuna dipendenza)
npm run icons    # rigenera icon.svg e le icone PNG
```

### Struttura

```
index.html            markup di base (barra, schede, contenitori)
css/app.css           stile, temi chiaro/scuro
js/app.js             avvio, navigazione, delegazione eventi
js/store.js           stato e salvataggio su localStorage
js/core/              logica pura, testata
  model.js            modello dati, validazione (sanitizeState)
  merge.js            unione tra dispositivi/backup (l'ultima modifica vince, con lapidi)
  schedule.js         orario, durate effettive, "hai seguito?"
  plan.js             tempo rimanente, in pari entro, ritmo per l'esame, prossima lezione
  calendar.js         Google Calendar e .ics
  backup.js           esporta/importa (anche dal formato della vecchia app)
js/ui/                schermate, fogli modali, procedura guidata, editor dell'orario
sw.js                 service worker (offline, prima la rete)
tests/                test con node:test
scripts/              server locale, generatore di icone
```

Quando pubblichi una nuova versione, aggiorna `VERSION` in `js/version.js` e `CACHE` in `sw.js`.

### Pubblicazione

È un sito statico: GitHub Pages (branch `main`, cartella `/`) o Cloudflare Pages funzionano senza nessuna configurazione.

## Roadmap

1. **MVP locale** ✅: procedura guidata, tutte le funzioni qui sopra.
2. **Collegamento tra dispositivi**: QR code o codice di 8 caratteri, dati cifrati sul dispositivo (AES-GCM) e server su Cloudflare Workers + D1 che non può leggerli. Niente account. Codice di recupero.
3. **Comodità**: import dell'orario da `.ics` dell'ateneo, pacchetti materia condivisibili tra compagni (argomenti e link), archivio del semestre.
4. **Extra**: notifiche push, statistiche settimanali.
