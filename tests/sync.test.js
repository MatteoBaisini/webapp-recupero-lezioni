// Test end-to-end della sincronizzazione: client vero (crypto + api + engine) contro il Worker
// vero (con D1 simulato su SQLite). Nessuna rete.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { handle } from '../server/src/index.js';
import { createD1 } from './helpers/d1.js';
import { createApi } from '../js/sync/api.js';
import { syncOnce, createPairing, redeemCode } from '../js/sync/engine.js';
import {
  base32Encode, base32Decode, normalizeCode, groupCode, isValidCode,
  generateSecret, deriveVault, sealJson, openJson, generatePairCode, derivePairing
} from '../js/sync/crypto.js';
import { freshState, sanitizeState } from '../js/core/model.js';
import { sameContent } from '../js/core/merge.js';

const MIGRATIONS = fileURLToPath(new URL('../server/migrations', import.meta.url));
const FAST = 1000; // iterazioni PBKDF2 ridotte solo nei test

let env, api;
beforeEach(() => {
  env = { DB: createD1(MIGRATIONS), ALLOWED_ORIGINS: 'http://localhost:8080' };
  api = createApi('https://sync.test', (url, init = {}) =>
    handle(new Request(url, { method: init.method, headers: init.headers, body: init.body }), env));
});

const T = n => new Date(Date.UTC(2026, 10, 1 + n, 10)).toISOString();
function stateWith(lessons = [], extra = {}) {
  return sanitizeState({
    ...freshState(),
    onboarded: true,
    courses: [{ id: 'c_ana', name: 'Analisi 2', color: '#2563EB', schedule: [], createdAt: '2026-11-01', updatedAt: T(0) }],
    lessons,
    ...extra
  });
}
const lesson = (id, over = {}) => ({ id, courseId: 'c_ana', date: '2026-11-10', type: 'Lezione', duration: 90, stage: 0, progress: 0, updatedAt: T(1), ...over });

// ---------------------------------------------------------------- crypto
test('base32: andata e ritorno, normalizzazione, gruppi', () => {
  const bytes = Uint8Array.from({ length: 20 }, (_, i) => i * 13);
  const code = base32Encode(bytes);
  assert.equal(code.length, 32);
  assert.deepEqual(base32Decode(code), bytes);
  assert.deepEqual(base32Decode(groupCode(code).toLowerCase()), bytes);
  assert.equal(normalizeCode(' ab-cd o il u '), 'ABCD0115'.replace('5', 'V'));
  assert.equal(groupCode('ABCDEFGHJK', 5), 'ABCDE-FGHJK');
  assert.ok(isValidCode(generatePairCode(), 10));
  assert.ok(isValidCode(generateSecret(), 32));
  assert.throws(() => base32Decode('A!B'), /non valido/);
});

test('derivazioni: deterministiche e indipendenti', async () => {
  const s = generateSecret();
  const a = await deriveVault(s);
  const b = await deriveVault(groupCode(s).toLowerCase());
  const c = await deriveVault(generateSecret());
  assert.match(a.id, /^[0-9a-f]{32}$/);
  assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.id, b.id);
  assert.equal(a.token, b.token);
  assert.notEqual(a.id, c.id);
  assert.ok(!a.token.includes(a.id));
  await assert.rejects(deriveVault('ABC'), /non valido/);
});

test('cifratura: andata e ritorno, chiave sbagliata, manomissione, altra cassaforte', async () => {
  const v = await deriveVault(generateSecret());
  const data = { hello: 'Lezione di Fourier', n: [1, 2, 3] };
  const blob = await sealJson(v, data);
  assert.deepEqual(await openJson(v, blob), data);
  assert.ok(!new TextDecoder().decode(blob).includes('Fourier'));
  await assert.rejects(openJson(await deriveVault(generateSecret()), blob), /decifrare/);
  const tampered = blob.slice();
  tampered[tampered.length - 1] ^= 1;
  await assert.rejects(openJson(v, tampered), /decifrare/);
  await assert.rejects(openJson({ ...v, id: 'f'.repeat(32) }, blob), /decifrare/);
  // due cifrature dello stesso dato sono diverse (iv casuale)
  assert.notDeepEqual(await sealJson(v, data), blob);
});

test('codice di collegamento: deterministico e diverso per ogni codice', async () => {
  const a = await derivePairing('abcde-fghjk', FAST);
  const b = await derivePairing('ABCDEFGHJK', FAST);
  const c = await derivePairing('ABCDEFGHJM', FAST);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
  await assert.rejects(derivePairing('123', FAST), /10 caratteri/);
});

// ---------------------------------------------------------------- collegamento
test('collegamento: il secondo dispositivo riceve lo stesso segreto, una volta sola', async () => {
  const { secret, code } = await createPairing({ api, iterations: FAST });
  assert.equal(await redeemCode({ api, input: groupCode(code, 5).toLowerCase(), iterations: FAST }), secret);
  await assert.rejects(redeemCode({ api, input: code, iterations: FAST }), /già usato/);
  await assert.rejects(redeemCode({ api, input: 'ZZZZZZZZZZ', iterations: FAST }), /non valido/);
  await assert.rejects(redeemCode({ api, input: '1234', iterations: FAST }), /10 caratteri/);
  // il codice di recupero (32 caratteri) funziona direttamente, senza server
  assert.equal(await redeemCode({ api, input: groupCode(secret), iterations: FAST }), secret);
  // il server non conserva il segreto in chiaro
  const raw = env.DB.raw.prepare('SELECT COUNT(*) AS n FROM pairings').get();
  assert.equal(raw.n, 0);
});

// ---------------------------------------------------------------- sincronizzazione
test('sync: primo dispositivo crea, secondo riceve, modifiche in entrambe le direzioni', async () => {
  const vault = await deriveVault(generateSecret());
  let A = stateWith([lesson('l_1')]);
  let B = freshState(); // dispositivo nuovo, mai configurato

  let r = await syncOnce({ api, vault, local: A });
  assert.equal(r.status, 'ok');
  assert.equal(r.version, 1);

  r = await syncOnce({ api, vault, local: B });
  B = r.state;
  assert.equal(r.changedLocal, true);
  assert.equal(B.onboarded, true);
  assert.deepEqual(B.lessons.map(l => l.id), ['l_1']);
  assert.equal(r.version, 1); // niente da caricare: B non aveva niente di nuovo

  // B segna la lezione come iniziata
  B = sanitizeState({ ...B, lessons: [{ ...B.lessons[0], stage: 1, progress: 30, updatedAt: T(5) }] });
  r = await syncOnce({ api, vault, local: B });
  assert.equal(r.version, 2);

  r = await syncOnce({ api, vault, local: A });
  A = r.state;
  assert.equal(A.lessons[0].stage, 1);
  assert.equal(A.lessons[0].progress, 30);
  assert.ok(sameContent(A, B));

  // il server vede solo byte cifrati
  const row = env.DB.raw.prepare('SELECT data FROM vaults').get();
  assert.ok(!Buffer.from(row.data).toString('latin1').includes('Analisi'));
});

test('sync: modifiche diverse su due dispositivi offline si uniscono', async () => {
  const vault = await deriveVault(generateSecret());
  const base = stateWith([lesson('l_1'), lesson('l_2')]);
  await syncOnce({ api, vault, local: base });
  const A = sanitizeState({ ...base, lessons: [{ ...base.lessons[0], stage: 2, updatedAt: T(6) }, base.lessons[1]] });
  const B = sanitizeState({ ...base, lessons: [base.lessons[0], { ...base.lessons[1], topic: 'Parseval', updatedAt: T(7) }, lesson('l_3', { updatedAt: T(7) })] });
  await syncOnce({ api, vault, local: A });
  const rb = await syncOnce({ api, vault, local: B });
  const ra = await syncOnce({ api, vault, local: A });
  for (const s of [ra.state, rb.state]) {
    const by = Object.fromEntries(s.lessons.map(l => [l.id, l]));
    assert.equal(by.l_1.stage, 2);
    assert.equal(by.l_2.topic, 'Parseval');
    assert.ok(by.l_3);
  }
});

test('sync: salvataggio contemporaneo → conflitto, ripresa e nessuna perdita', async () => {
  const vault = await deriveVault(generateSecret());
  await syncOnce({ api, vault, local: stateWith([lesson('l_1')]) });
  // Tra la lettura e la scrittura di B, A salva: B riceve 412 e riprova da capo
  let injected = false;
  const racyApi = {
    ...api,
    async putVault(...args) {
      if (!injected) {
        injected = true;
        await syncOnce({ api, vault, local: stateWith([lesson('l_1'), lesson('l_A', { updatedAt: T(8) })]) });
      }
      return api.putVault(...args);
    }
  };
  const r = await syncOnce({ api: racyApi, vault, local: stateWith([lesson('l_1'), lesson('l_B', { updatedAt: T(9) })]) });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.state.lessons.map(l => l.id).sort(), ['l_1', 'l_A', 'l_B']);
  assert.equal(r.version, 3);
});

test('sync: eliminazione dei dati dal cloud → gli altri dispositivi lo scoprono', async () => {
  const vault = await deriveVault(generateSecret());
  await syncOnce({ api, vault, local: stateWith() });
  await api.deleteVault(vault.id, vault.token);
  assert.equal((await syncOnce({ api, vault, local: stateWith() })).status, 'gone');
});

test('sync: errore di rete distinto da errore del server', async () => {
  const offline = createApi('https://sync.test', async () => { throw new TypeError('fetch failed'); });
  const vault = await deriveVault(generateSecret());
  await assert.rejects(syncOnce({ api: offline, vault, local: stateWith() }), err => err.constructor.name === 'SyncNetworkError');
});
