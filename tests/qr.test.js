// Verifica che i QR code generati si leggano davvero (decodifica con jsQR).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qrMatrix, qrSvg } from '../js/ui/qr.js';

function decode(text) {
  const m = qrMatrix(text);
  const scale = 6, margin = 4;
  const size = (m.length + margin * 2) * scale;
  const px = new Uint8ClampedArray(size * size * 4).fill(255);
  m.forEach((row, r) => row.forEach((dark, c) => {
    if (!dark) return;
    for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
      const i = (((r + margin) * scale + y) * size + (c + margin) * scale + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = 0;
    }
  }));
  return jsQR(px, size, size)?.data;
}

test('il QR del link di collegamento si legge', () => {
  const url = 'https://matteobaisini.github.io/webapp-recupero-lezioni/#collega=7K3M9-QX2TB';
  assert.equal(decode(url), url);
});

test('QR di testi diversi', () => {
  for (const t of ['A', 'ABCDEFGHJK', 'https://example.com/' + 'x'.repeat(120)]) assert.equal(decode(t), t);
});

test('SVG con sfondo bianco e moduli neri', () => {
  const svg = qrSvg('ciao');
  assert.match(svg, /^<svg viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /fill="#fff"/);
  assert.match(svg, /<path d="M\d/);
});
