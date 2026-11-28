// Cifratura end-to-end per la sincronizzazione (WebCrypto: funziona nel browser e in Node).
//
// Segreto: 20 byte casuali, mostrati come "codice di recupero" (32 caratteri base32 Crockford).
// Dal segreto si derivano con HKDF-SHA256, in modo indipendente:
//   - vaultId  (16 byte, hex)    → dove stanno i dati sul server
//   - token    (32 byte, b64url) → per leggere/scrivere (il server ne conserva solo l'hash)
//   - chiave AES-GCM-256         → per cifrare i dati (non lascia mai il dispositivo)
//
// Codice di collegamento: 10 caratteri base32 (50 bit), valido 10 minuti e monouso.
// Da questo si derivano con PBKDF2 (lento apposta) l'id del deposito e la chiave che cifra il segreto,
// così nemmeno chi gestisce il server può indovinarlo provando tutte le combinazioni.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const SECRET_BYTES = 20;
export const PAIR_CODE_LEN = 10;
export const PBKDF2_ITERATIONS = 210_000;
const FORMAT_VERSION = 1;
const FLAG_GZIP = 1;

// ---------------------------------------------------------------- base32 (Crockford)
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function base32Encode(bytes) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

// Normalizza ciò che scrive una persona: maiuscole, niente spazi/trattini, O→0, I/L→1, U→V.
export function normalizeCode(input) {
  return String(input || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
}

export function base32Decode(text) {
  const s = normalizeCode(text);
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('Carattere non valido nel codice');
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function isValidCode(text, len) {
  const s = normalizeCode(text);
  return s.length === len && [...s].every(ch => ALPHABET.includes(ch));
}

export function groupCode(code, size = 4) {
  return normalizeCode(code).match(new RegExp(`.{1,${size}}`, 'g'))?.join('-') ?? '';
}

// ---------------------------------------------------------------- helper
export function randomBytes(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const b64url = bytes => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function hkdfBits(ikm, info, bits) {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('rl-sync-v1'), info: enc.encode(info) }, key, bits));
}

async function aesKey(raw) {
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function streamBytes(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const canGzip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

// ---------------------------------------------------------------- segreto e cassaforte
export function generateSecret() {
  return base32Encode(randomBytes(SECRET_BYTES)); // 32 caratteri
}

export async function deriveVault(secretCode) {
  const secret = base32Decode(secretCode);
  if (secret.length !== SECRET_BYTES) throw new Error('Codice di recupero non valido');
  const [idBytes, tokenBytes, keyBytes] = await Promise.all([
    hkdfBits(secret, 'vault-id', 128),
    hkdfBits(secret, 'vault-token', 256),
    hkdfBits(secret, 'vault-key', 256)
  ]);
  return { id: hex(idBytes), token: b64url(tokenBytes), key: await aesKey(keyBytes) };
}

// Formato: [versione][flag][iv 12 byte][testo cifrato + tag]. L'id della cassaforte è "dato
// associato": un blob copiato in un'altra cassaforte non si decifra.
export async function sealJson(vault, obj) {
  let plain = enc.encode(JSON.stringify(obj));
  let flags = 0;
  if (canGzip()) {
    plain = await streamBytes(plain, new CompressionStream('gzip'));
    flags |= FLAG_GZIP;
  }
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`vault:${vault.id}`) }, vault.key, plain));
  const out = new Uint8Array(2 + iv.length + ct.length);
  out.set([FORMAT_VERSION, flags]);
  out.set(iv, 2);
  out.set(ct, 2 + iv.length);
  return out;
}

export async function openJson(vault, blob) {
  const bytes = blob instanceof Uint8Array ? blob : new Uint8Array(blob);
  if (bytes.length < 2 + 12 + 16 || bytes[0] !== FORMAT_VERSION) throw new Error('Formato dei dati non riconosciuto');
  const flags = bytes[1];
  let plain;
  try {
    plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(2, 14), additionalData: enc.encode(`vault:${vault.id}`) }, vault.key, bytes.slice(14)));
  } catch {
    throw new Error('Impossibile decifrare i dati (chiave sbagliata o dati danneggiati)');
  }
  if (flags & FLAG_GZIP) {
    if (!canGzip()) throw new Error('Questo browser non sa decomprimere i dati');
    plain = await streamBytes(plain, new DecompressionStream('gzip'));
  }
  return JSON.parse(dec.decode(plain));
}

// ---------------------------------------------------------------- codice di collegamento
export function generatePairCode() {
  // 50 bit casuali → 10 caratteri base32 esatti
  return base32Encode(randomBytes(7)).slice(0, PAIR_CODE_LEN);
}

export async function derivePairing(code, iterations = PBKDF2_ITERATIONS) {
  const norm = normalizeCode(code);
  if (!isValidCode(norm, PAIR_CODE_LEN)) throw new Error('Il codice deve avere 10 caratteri');
  const base = await subtle.importKey('raw', enc.encode(norm), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('rl-pair-v1'), iterations }, base, 384));
  return { id: hex(bits.slice(0, 16)), key: await aesKey(bits.slice(16, 48)) };
}

export async function sealSecret(pairing, secretCode) {
  return sealJson({ id: pairing.id, key: pairing.key }, { secret: normalizeCode(secretCode) });
}

export async function openSecret(pairing, blob) {
  const { secret } = await openJson({ id: pairing.id, key: pairing.key }, blob);
  if (!isValidCode(secret, 32)) throw new Error('Il codice ricevuto non è valido');
  return secret;
}
