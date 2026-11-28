// Server di sincronizzazione (Cloudflare Worker + D1).
//
// Principio: il server non sa niente. Riceve e restituisce dati cifrati sul dispositivo,
// indicizzati da identificativi derivati da una chiave segreta che non vede mai.
//
//   GET    /v1/health
//   GET    /v1/vaults/:id                 → dati cifrati + ETag "<versione>"
//   PUT    /v1/vaults/:id                 → crea (If-None-Match: *) o aggiorna (If-Match: "<versione>")
//   DELETE /v1/vaults/:id                 → elimina (resta una lapide: gli altri dispositivi ricevono 410)
//   PUT    /v1/pairings/:id               → deposita un codice di collegamento (10 minuti)
//   POST   /v1/pairings/:id/claim         → lo ritira e lo cancella (monouso)
//
// Le richieste sulle cassaforti richiedono `Authorization: Bearer <token>`; il server conserva
// solo SHA-256(token).

export const LIMITS = {
  vaultBytes: 1_000_000,
  pairingBytes: 512,
  pairingTtlMs: 10 * 60 * 1000,
  tombstoneMs: 90 * 86_400_000,
  inactiveMs: 400 * 86_400_000,
  touchEveryMs: 86_400_000
};

const ID_RE = /^[0-9a-f]{32}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

// ---------------------------------------------------------------- HTTP helpers
class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
}

function corsHeaders(origin, env) {
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match',
    'Access-Control-Expose-Headers': 'ETag',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

function withHeaders(res, extra) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Cache-Control', 'no-store');
  return new Response(res.body, { status: res.status, headers: h });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function bearer(request) {
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
  if (!m || !TOKEN_RE.test(m[1])) throw new HttpError(401, 'unauthorized', 'Token mancante o non valido');
  return m[1];
}

async function readBody(request, max) {
  const declared = Number(request.headers.get('Content-Length'));
  if (declared > max) throw new HttpError(413, 'too_large', 'Dati troppo grandi');
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.byteLength > max) throw new HttpError(413, 'too_large', 'Dati troppo grandi');
  if (buf.byteLength === 0) throw new HttpError(400, 'empty', 'Corpo vuoto');
  return buf;
}

// D1 restituisce i BLOB come ArrayBuffer o (versioni vecchie) come array di numeri.
function toBytes(v) {
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return Uint8Array.from(v);
  return null;
}

function binary(status, bytes, headers = {}) {
  return new Response(bytes, { status, headers: { 'Content-Type': 'application/octet-stream', ...headers } });
}

const etag = v => `"${v}"`;
function parseEtag(h) {
  const m = /^"(\d{1,15})"$/.exec((h || '').trim());
  return m ? Number(m[1]) : null;
}

async function rateLimit(limiter, request) {
  if (!limiter) return; // in locale o senza binding: nessun limite
  const key = request.headers.get('CF-Connecting-IP') || 'local';
  const { success } = await limiter.limit({ key });
  if (!success) throw new HttpError(429, 'rate_limited', 'Troppe richieste, riprova tra poco', { 'Retry-After': '60' });
}

// ---------------------------------------------------------------- Vault
async function loadVault(db, id) {
  return db.prepare('SELECT token_hash, data, version, deleted_at, accessed_at FROM vaults WHERE id = ?').bind(id).first();
}

// Spiega perché una scrittura condizionata non è andata a buon fine.
function classify(row, tokenHash) {
  if (!row) return new HttpError(404, 'not_found', 'Cassaforte inesistente');
  if (row.token_hash !== tokenHash) return new HttpError(403, 'forbidden', 'Token non valido per questa cassaforte');
  if (row.deleted_at) return new HttpError(410, 'gone', 'Cassaforte eliminata');
  return new HttpError(412, 'version_conflict', 'Un altro dispositivo ha salvato nel frattempo', { ETag: etag(row.version) });
}

async function getVault(env, id, request, now) {
  const tokenHash = await sha256Hex(bearer(request));
  const row = await loadVault(env.DB, id);
  if (!row || row.token_hash !== tokenHash || row.deleted_at) throw classify(row, tokenHash);
  if (now - row.accessed_at > LIMITS.touchEveryMs) {
    await env.DB.prepare('UPDATE vaults SET accessed_at = ? WHERE id = ?').bind(now, id).run();
  }
  if (parseEtag(request.headers.get('If-None-Match')) === row.version) {
    return new Response(null, { status: 304, headers: { ETag: etag(row.version) } });
  }
  return binary(200, toBytes(row.data), { ETag: etag(row.version) });
}

async function putVault(env, id, request, now) {
  const tokenHash = await sha256Hex(bearer(request));
  const ifMatch = parseEtag(request.headers.get('If-Match'));
  const create = (request.headers.get('If-None-Match') || '').trim() === '*';
  if (!create && ifMatch === null) throw new HttpError(428, 'precondition_required', 'Serve If-Match o If-None-Match: *');
  const body = await readBody(request, LIMITS.vaultBytes);

  if (create) {
    const r = await env.DB.prepare(
      `INSERT INTO vaults (id, token_hash, data, version, size, created_at, updated_at, accessed_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`
    ).bind(id, tokenHash, body, body.byteLength, now, now, now).run();
    if (r.meta.changes === 1) return json(201, { version: 1 }, { ETag: etag(1) });
    throw classify(await loadVault(env.DB, id), tokenHash);
  }

  const r = await env.DB.prepare(
    `UPDATE vaults SET data = ?, size = ?, version = version + 1, updated_at = ?, accessed_at = ?
     WHERE id = ? AND token_hash = ? AND version = ? AND deleted_at IS NULL`
  ).bind(body, body.byteLength, now, now, id, tokenHash, ifMatch).run();
  if (r.meta.changes === 1) return json(200, { version: ifMatch + 1 }, { ETag: etag(ifMatch + 1) });
  throw classify(await loadVault(env.DB, id), tokenHash);
}

async function deleteVault(env, id, request, now) {
  const tokenHash = await sha256Hex(bearer(request));
  const r = await env.DB.prepare(
    `UPDATE vaults SET data = NULL, size = 0, version = version + 1, deleted_at = ?, updated_at = ?
     WHERE id = ? AND token_hash = ? AND deleted_at IS NULL`
  ).bind(now, now, id, tokenHash).run();
  if (r.meta.changes === 1) return new Response(null, { status: 204 });
  const err = classify(await loadVault(env.DB, id), tokenHash);
  if (err.status === 410) return new Response(null, { status: 204 }); // già eliminata: idempotente
  throw err;
}

// ---------------------------------------------------------------- Pairing
async function putPairing(env, id, request, now) {
  const body = await readBody(request, LIMITS.pairingBytes);
  await env.DB.prepare('DELETE FROM pairings WHERE id = ? AND expires_at <= ?').bind(id, now).run();
  const r = await env.DB.prepare('INSERT INTO pairings (id, data, expires_at) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING')
    .bind(id, body, now + LIMITS.pairingTtlMs).run();
  if (r.meta.changes !== 1) throw new HttpError(409, 'exists', 'Codice già in uso');
  return json(201, { expiresAt: now + LIMITS.pairingTtlMs });
}

async function claimPairing(env, id, now) {
  const row = await env.DB.prepare('DELETE FROM pairings WHERE id = ? AND expires_at > ? RETURNING data').bind(id, now).first();
  if (!row) throw new HttpError(404, 'not_found', 'Codice non valido o scaduto');
  return binary(200, toBytes(row.data));
}

// ---------------------------------------------------------------- Router
async function route(request, env, now) {
  const { pathname } = new URL(request.url);
  const m = request.method;
  if (pathname === '/v1/health' && m === 'GET') return json(200, { ok: true });

  let match = /^\/v1\/vaults\/([^/]+)$/.exec(pathname);
  if (match) {
    if (!ID_RE.test(match[1])) throw new HttpError(400, 'bad_id', 'Identificativo non valido');
    await rateLimit(env.RL_VAULT, request);
    if (m === 'GET') return getVault(env, match[1], request, now);
    if (m === 'PUT') return putVault(env, match[1], request, now);
    if (m === 'DELETE') return deleteVault(env, match[1], request, now);
    throw new HttpError(405, 'method_not_allowed', 'Metodo non consentito');
  }

  match = /^\/v1\/pairings\/([^/]+?)(\/claim)?$/.exec(pathname);
  if (match) {
    if (!ID_RE.test(match[1])) throw new HttpError(400, 'bad_id', 'Identificativo non valido');
    await rateLimit(env.RL_PAIR, request);
    if (!match[2] && m === 'PUT') return putPairing(env, match[1], request, now);
    if (match[2] && m === 'POST') return claimPairing(env, match[1], now);
    throw new HttpError(405, 'method_not_allowed', 'Metodo non consentito');
  }

  throw new HttpError(404, 'not_found', 'Percorso inesistente');
}

export async function handle(request, env, now = Date.now()) {
  const origin = request.headers.get('Origin');
  const cors = corsHeaders(origin, env);
  if (request.method === 'OPTIONS') return withHeaders(new Response(null, { status: origin && cors['Access-Control-Allow-Origin'] ? 204 : 403 }), cors);
  // Le richieste da siti non autorizzati vengono rifiutate (quelle senza Origin, es. curl, passano:
  // la protezione vera è il token).
  if (origin && !cors['Access-Control-Allow-Origin']) return withHeaders(json(403, { error: 'origin_not_allowed' }), {});
  try {
    return withHeaders(await route(request, env, now), cors);
  } catch (err) {
    if (err instanceof HttpError) return withHeaders(json(err.status, { error: err.code, message: err.message }, err.headers), cors);
    console.error('Errore inatteso', err?.stack || err);
    return withHeaders(json(500, { error: 'internal', message: 'Errore del server' }), cors);
  }
}

// Pulizia giornaliera: codici scaduti, lapidi vecchie, cassaforti abbandonate.
export async function cleanup(env, now = Date.now()) {
  const results = await env.DB.batch([
    env.DB.prepare('DELETE FROM pairings WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM vaults WHERE deleted_at IS NOT NULL AND deleted_at <= ?').bind(now - LIMITS.tombstoneMs),
    env.DB.prepare('DELETE FROM vaults WHERE accessed_at <= ?').bind(now - LIMITS.inactiveMs)
  ]);
  return results.map(r => r.meta.changes);
}

export default {
  fetch: (request, env) => handle(request, env),
  scheduled: (_event, env, ctx) => ctx.waitUntil(cleanup(env).then(c => console.log('Pulizia', c)))
};
