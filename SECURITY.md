# Sicurezza e privacy

## In breve

- Niente account, niente email, niente password, niente tracciamento.
- Senza collegamento tra dispositivi, i dati restano solo nel `localStorage` del browser.
- Con il collegamento i dati vengono **cifrati sul dispositivo** (AES-256-GCM) prima di partire. Il server conserva byte illeggibili e non ha le chiavi.

## Come funziona il collegamento

**Segreto.** Il segreto è di 160 bit casuali, generati con `crypto.getRandomValues` sul primo dispositivo. È il "codice di recupero": 32 caratteri base32 Crockford. Resta nel `localStorage` di ogni dispositivo collegato e non finisce nei backup.

**Derivazioni.** Con HKDF-SHA256 (salt `rl-sync-v1`) dal segreto si ottengono tre valori indipendenti:

| Valore | Uso | Cosa ne sa il server |
|---|---|---|
| `vaultId` (128 bit) | indirizzo della cassaforte | lo vede |
| `token` (256 bit) | autorizza lettura e scrittura | conserva solo SHA-256(token) |
| `key` (256 bit) | AES-GCM sui dati | non la vede mai |

**Formato cifrato.** `versione ‖ flag ‖ iv(96 bit, casuale) ‖ AES-GCM(gzip(JSON))`. Come dato associato si usa `vault:<vaultId>`, così un blob spostato in un'altra cassaforte non si decifra.

**Codice di collegamento.** È di 10 caratteri (50 bit), dura 10 minuti e si usa una volta sola. Da questo codice PBKDF2-SHA256 (210.000 iterazioni, salt `rl-pair-v1`) deriva:
- l'id del deposito sul server;
- la chiave AES che cifra il segreto.

Il server riceve solo id e segreto cifrato. Per indovinare il codice andrebbero provate fino a 2⁵⁰ combinazioni, ognuna con 210.000 iterazioni, entro 10 minuti. Online la prova è limitata a 20 tentativi al minuto per IP. Dopo il primo ritiro il deposito viene cancellato.

**QR code.** Contiene l'indirizzo dell'app con `#collega=<codice>`. La parte dopo `#` non viene mai inviata a nessun server (né a GitHub Pages né al Worker), e l'app la cancella dalla barra degli indirizzi appena la legge.

## Cosa protegge

- **Fuga del database o gestore del server malevolo:** vede solo dati cifrati, dimensioni e orari. Non può leggere i contenuti né scriverci (servirebbe il token, di cui ha solo l'hash).
- **Rete:** HTTPS. Anche chi intercetta il traffico vede solo dati cifrati.
- **Concorrenza:** le scritture sono condizionate alla versione (`If-Match`, poi `412`). Nessuna modifica si perde: il client riscarica, unisce e riprova.
- **Eliminazione:** "Elimina i dati dal cloud" cancella i dati e lascia una lapide per 90 giorni. Gli altri dispositivi la vedono e si scollegano.
- **Input:** tutto ciò che arriva da cloud, backup o `localStorage` passa da `sanitizeState` prima di finire nell'HTML. L'HTML viene sempre generato con escape.

## Cosa NON protegge (limiti noti)

- **Chi ha il segreto ha i dati.** Codice di recupero, codice di collegamento ancora valido e QR sono equivalenti a una chiave: vanno trattati come password.
- **Il dispositivo stesso:** malware, estensioni del browser o qualcuno con il telefono sbloccato possono leggere `localStorage`.
- **Stessa origine:** su `matteobaisini.github.io` tutte le pagine GitHub Pages dello stesso utente condividono l'origine, e quindi il `localStorage`. Per isolare l'app del tutto serve un dominio dedicato (anche gratuito, per esempio un sottodominio `*.pages.dev`).
- **Metadati:** il server vede quante volte e quando una cassaforte viene usata, quanto è grande e da quale IP (Cloudflare registra le richieste).
- **Orologi sbagliati:** in caso di conflitto vince la modifica con l'orario più recente secondo l'orologio del dispositivo. Un orologio molto sbagliato può far prevalere una modifica più vecchia.
- **Revoca selettiva:** non si può scollegare da remoto un singolo dispositivo perso. Si può però eliminare la cassaforte e ricollegare gli altri dispositivi, che genera un segreto nuovo.

## Segnalare un problema

Apri una issue privata (Security advisories) sul repository, senza dettagli pubblici finché non è risolto.
