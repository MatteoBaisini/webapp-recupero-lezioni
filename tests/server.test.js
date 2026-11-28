import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { handle, cleanup, LIMITS } from '../server/src/index.js';
import { createD1, fakeLimiter } from './helpers/d1.js';

const MIGRATIONS = fileURLToPath(new URL('../server/migrations', import.meta.url));
const ORIGIN = 'https://matteobaisini.github.io';
const ID = 'a'.repeat(32);
const TOKEN = 'T'.repeat(43);
const OTHER = 'X'.repeat(43);
const NOW = 1_800_000_000_000;

let env;
beforeEach(() => {
  env = { DB: createD1(MIGRATIONS), ALLOWED_ORIGINS: `${ORIGIN},http://localhost:8080` };
});

function req(method, path, { token, body, headers = {}, origin = ORIGIN } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (origin) h.Origin = origin;
  return new Request(`https://sync.test${path}`, { method, headers: h, body });
}
const bytes = (...b) => new Uint8Array(b);
const call = (r, now = NOW) => handle(r, env, now);

test('health e CORS', async () => {
  const r = await call(req('GET', '/v1/health'));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(r.headers.get('Access-Control-Expose-Headers'), 'ETag');
  const pre = await call(req('OPTIONS', `/v1/vaults/${ID}`));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /If-Match/);
  const evil = await call(req('GET', '/v1/health', { origin: 'https://evil.example' }));
  assert.equal(evil.status, 403);
  const curl = await call(req('GET', '/v1/health', { origin: null }));
  assert.equal(curl.status, 200);
});

test('cassaforte: crea, leggi, aggiorna con controllo di versione', async () => {
  assert.equal((await call(req('GET', `/v1/vaults/${ID}`, { token: TOKEN }))).status, 404);

  let r = await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(1, 2, 3), headers: { 'If-None-Match': '*' } }));
  assert.equal(r.status, 201);
  assert.equal(r.headers.get('ETag'), '"1"');

  r = await call(req('GET', `/v1/vaults/${ID}`, { token: TOKEN }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('ETag'), '"1"');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), bytes(1, 2, 3));

  r = await call(req('GET', `/v1/vaults/${ID}`, { token: TOKEN, headers: { 'If-None-Match': '"1"' } }));
  assert.equal(r.status, 304);

  r = await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(4), headers: { 'If-Match': '"1"' } }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('ETag'), '"2"');

  // Un secondo dispositivo con la versione vecchia viene fermato
  r = await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(5), headers: { 'If-Match': '"1"' } }));
  assert.equal(r.status, 412);
  assert.equal(r.headers.get('ETag'), '"2"');
  assert.equal((await r.json()).error, 'version_conflict');

  // Creare di nuovo una cassaforte esistente → conflitto, non sovrascrive
  r = await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(6), headers: { 'If-None-Match': '*' } }));
  assert.equal(r.status, 412);
});

test('cassaforte: token sbagliato, mancante o senza precondizione', async () => {
  await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(1), headers: { 'If-None-Match': '*' } }));
  assert.equal((await call(req('GET', `/v1/vaults/${ID}`, { token: OTHER }))).status, 403);
  assert.equal((await call(req('PUT', `/v1/vaults/${ID}`, { token: OTHER, body: bytes(9), headers: { 'If-Match': '"1"' } }))).status, 403);
  assert.equal((await call(req('PUT', `/v1/vaults/${ID}`, { token: OTHER, body: bytes(9), headers: { 'If-None-Match': '*' } }))).status, 403);
  assert.equal((await call(req('GET', `/v1/vaults/${ID}`))).status, 401);
  assert.equal((await call(req('GET', `/v1/vaults/${ID}`, { token: 'corto' }))).status, 401);
  assert.equal((await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(1) }))).status, 428);
  assert.equal((await call(req('GET', '/v1/vaults/NON-VALIDO', { token: TOKEN }))).status, 400);
  // il token non viene mai salvato in chiaro
  const row = env.DB.raw.prepare('SELECT token_hash FROM vaults').get();
  assert.notEqual(row.token_hash, TOKEN);
  assert.equal(row.token_hash.length, 64);
});

test('cassaforte: limite di dimensione e corpo vuoto', async () => {
  const big = new Uint8Array(LIMITS.vaultBytes + 1);
  assert.equal((await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: big, headers: { 'If-None-Match': '*' } }))).status, 413);
  assert.equal((await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: new Uint8Array(0), headers: { 'If-None-Match': '*' } }))).status, 400);
});

test('cassaforte: eliminazione lascia una lapide (410) ed è idempotente', async () => {
  await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(1), headers: { 'If-None-Match': '*' } }));
  assert.equal((await call(req('DELETE', `/v1/vaults/${ID}`, { token: OTHER }))).status, 403);
  assert.equal((await call(req('DELETE', `/v1/vaults/${ID}`, { token: TOKEN }))).status, 204);
  assert.equal((await call(req('DELETE', `/v1/vaults/${ID}`, { token: TOKEN }))).status, 204);
  assert.equal((await call(req('GET', `/v1/vaults/${ID}`, { token: TOKEN }))).status, 410);
  assert.equal((await call(req('PUT', `/v1/vaults/${ID}`, { token: TOKEN, body: bytes(2), headers: { 'If-Match': '"2"' } }))).status, 410);
  const row = env.DB.raw.prepare('SELECT data FROM vaults').get();
  assert.equal(row.data, null);
});

test('collegamento: deposito, ritiro monouso, scadenza', async () => {
  const PID = 'b'.repeat(32);
  assert.equal((await call(req('PUT', `/v1/pairings/${PID}`, { body: bytes(7, 7) }))).status, 201);
  assert.equal((await call(req('PUT', `/v1/pairings/${PID}`, { body: bytes(8) }))).status, 409);
  let r = await call(req('POST', `/v1/pairings/${PID}/claim`));
  assert.equal(r.status, 200);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), bytes(7, 7));
  assert.equal((await call(req('POST', `/v1/pairings/${PID}/claim`))).status, 404);

  await call(req('PUT', `/v1/pairings/${PID}`, { body: bytes(1) }));
  r = await call(req('POST', `/v1/pairings/${PID}/claim`), NOW + LIMITS.pairingTtlMs + 1);
  assert.equal(r.status, 404);
  // Scaduto: lo stesso id si può riusare
  assert.equal((await call(req('PUT', `/v1/pairings/${PID}`, { body: bytes(2) }), NOW + LIMITS.pairingTtlMs + 1)).status, 201);
  assert.equal((await call(req('PUT', `/v1/pairings/${PID}`, { body: new Uint8Array(LIMITS.pairingBytes + 1) }))).status, 413);
  assert.equal((await call(req('GET', `/v1/pairings/${PID}`))).status, 405);
});

test('limite di richieste', async () => {
  env.RL_PAIR = fakeLimiter(2);
  const PID = 'c'.repeat(32);
  assert.equal((await call(req('POST', `/v1/pairings/${PID}/claim`))).status, 404);
  assert.equal((await call(req('POST', `/v1/pairings/${PID}/claim`))).status, 404);
  const r = await call(req('POST', `/v1/pairings/${PID}/claim`));
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('Retry-After'), '60');
});

test('pulizia: codici scaduti, lapidi vecchie, cassaforti abbandonate', async () => {
  const day = 86_400_000;
  await call(req('PUT', `/v1/pairings/${'d'.repeat(32)}`, { body: bytes(1) }));
  await call(req('PUT', `/v1/vaults/${'1'.repeat(32)}`, { token: TOKEN, body: bytes(1), headers: { 'If-None-Match': '*' } }));
  await call(req('PUT', `/v1/vaults/${'2'.repeat(32)}`, { token: TOKEN, body: bytes(1), headers: { 'If-None-Match': '*' } }));
  await call(req('DELETE', `/v1/vaults/${'2'.repeat(32)}`, { token: TOKEN }));
  // A 100 giorni: codice scaduto e lapide eliminati, la cassaforte attiva resta
  assert.deepEqual(await cleanup(env, NOW + 100 * day), [1, 1, 0]);
  // Una lettura aggiorna "ultimo accesso"
  await call(req('GET', `/v1/vaults/${'1'.repeat(32)}`, { token: TOKEN }), NOW + 300 * day);
  assert.deepEqual(await cleanup(env, NOW + 600 * day), [0, 0, 0]);
  assert.deepEqual(await cleanup(env, NOW + 800 * day), [0, 0, 1]);
});

test('errori: percorsi e metodi sconosciuti', async () => {
  assert.equal((await call(req('GET', '/nope'))).status, 404);
  assert.equal((await call(req('POST', `/v1/vaults/${ID}`, { token: TOKEN }))).status, 405);
});
