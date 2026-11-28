// Client HTTP del server di sincronizzazione. `fetchFn` è iniettabile per i test.

export class SyncHttpError extends Error {
  constructor(status, code, message) {
    super(message || `Errore ${status}`);
    this.status = status;
    this.code = code;
  }
}

// Errore di rete (offline, server irraggiungibile): da riprovare più tardi.
export class SyncNetworkError extends Error {}

const versionOf = res => {
  const m = /^"(\d+)"$/.exec(res.headers.get('ETag') || '');
  return m ? Number(m[1]) : null;
};

export function createApi(baseUrl, fetchFn = (...a) => globalThis.fetch(...a), { timeoutMs = 20000 } = {}) {
  const base = baseUrl.replace(/\/+$/, '');

  async function call(path, init = {}) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetchFn(`${base}${path}`, { ...init, signal: ctrl?.signal, cache: 'no-store' });
    } catch (err) {
      throw new SyncNetworkError(err?.name === 'AbortError' ? 'Il server non risponde' : 'Connessione assente');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fail(res) {
    let body = {};
    try { body = await res.json(); } catch { /* corpo non JSON */ }
    if (res.status >= 500 || res.status === 429) throw new SyncNetworkError(body.message || `Server non disponibile (${res.status})`);
    throw new SyncHttpError(res.status, body.error, body.message);
  }

  const auth = token => ({ Authorization: `Bearer ${token}` });

  return {
    // → { status: 'ok', version, data } | { status: 'missing' } | { status: 'gone' }
    async getVault(id, token) {
      const res = await call(`/v1/vaults/${id}`, { headers: auth(token) });
      if (res.status === 404) return { status: 'missing' };
      if (res.status === 410) return { status: 'gone' };
      if (!res.ok) return fail(res);
      return { status: 'ok', version: versionOf(res), data: new Uint8Array(await res.arrayBuffer()) };
    },

    // baseVersion = 0 → crea. → { status: 'ok', version } | { status: 'conflict' } | { status: 'gone' }
    async putVault(id, token, baseVersion, bytes) {
      const headers = { ...auth(token), 'Content-Type': 'application/octet-stream' };
      if (baseVersion === 0) headers['If-None-Match'] = '*';
      else headers['If-Match'] = `"${baseVersion}"`;
      const res = await call(`/v1/vaults/${id}`, { method: 'PUT', headers, body: bytes });
      if (res.status === 412) return { status: 'conflict' };
      if (res.status === 410) return { status: 'gone' };
      if (res.status === 404) return { status: 'conflict' }; // eliminata dalla pulizia nel frattempo: si ricrea
      if (!res.ok) return fail(res);
      return { status: 'ok', version: versionOf(res) };
    },

    async deleteVault(id, token) {
      const res = await call(`/v1/vaults/${id}`, { method: 'DELETE', headers: auth(token) });
      if (res.status !== 204 && res.status !== 404) return fail(res);
    },

    async putPairing(id, bytes) {
      const res = await call(`/v1/pairings/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
      if (res.status === 409) return { status: 'exists' };
      if (!res.ok) return fail(res);
      return { status: 'ok', ...(await res.json()) };
    },

    // → Uint8Array | null (codice sbagliato, scaduto o già usato)
    async claimPairing(id) {
      const res = await call(`/v1/pairings/${id}/claim`, { method: 'POST' });
      if (res.status === 404) return null;
      if (!res.ok) return fail(res);
      return new Uint8Array(await res.arrayBuffer());
    }
  };
}
