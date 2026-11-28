// Configurazione pubblica dell'app.

// Indirizzo del server di sincronizzazione (Cloudflare Worker). Vuoto = collegamento tra
// dispositivi non disponibile (l'app funziona comunque in locale).
export const SYNC_API = 'https://rl-sync.rl-sync.workers.dev';

// Per lo sviluppo: aprendo l'app con ?api=http://localhost:8787 si usa un altro server
// (salvato su questo browser; ?api= vuoto torna a quello predefinito).
const OVERRIDE_KEY = 'rl_pub_api';

export function syncApiUrl() {
  try {
    const param = new URLSearchParams(location.search).get('api');
    if (param !== null) {
      if (param === '') localStorage.removeItem(OVERRIDE_KEY);
      else if (/^https?:\/\/[^\s/]+$/.test(param)) localStorage.setItem(OVERRIDE_KEY, param);
    }
    return localStorage.getItem(OVERRIDE_KEY) || SYNC_API;
  } catch {
    return SYNC_API;
  }
}
