// Genera icon.svg e le icone PNG (192, 512, maskable, apple-touch) senza dipendenze.
// Disegno: quadrato arrotondato blu, freccia circolare "rivedi" e triangolo play bianchi.
// Uso: npm run icons
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x33, 0x55, 0xE0];
const C = 256, R = 132, W = 34;           // anello (in coordinate 512x512)
const A0 = -60, SWEEP = 255;              // l'arco parte in alto a destra e gira in senso orario
const rad = d => (d * Math.PI) / 180;
const pt = deg => [C + R * Math.cos(rad(deg)), C + R * Math.sin(rad(deg))];
const P0 = pt(A0);
const P1 = pt(A0 + SWEEP);
// Punta di freccia all'inizio dell'arco, rivolta in senso antiorario
const dir = [Math.sin(rad(A0)), -Math.cos(rad(A0))];
const nrm = [Math.cos(rad(A0)), Math.sin(rad(A0))];
const H = 46;
const ARROW = [
  [P0[0] + dir[0] * H * 1.1, P0[1] + dir[1] * H * 1.1],
  [P0[0] + nrm[0] * H, P0[1] + nrm[1] * H],
  [P0[0] - nrm[0] * H, P0[1] - nrm[1] * H]
];
const PLAY = [[220, 190], [220, 322], [334, 256]];

function inTri(x, y, [a, b, c]) {
  const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]);
  const p = [x, y];
  const d1 = s(p, a, b), d2 = s(p, b, c), d3 = s(p, c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

function isWhite(x, y) {
  const dx = x - C, dy = y - C;
  const dist = Math.hypot(dx, dy);
  if (Math.abs(dist - R) <= W / 2) {
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    const phi = (((ang - A0) % 360) + 360) % 360;
    if (phi <= SWEEP) return true;
  }
  if (Math.hypot(x - P1[0], y - P1[1]) <= W / 2) return true; // estremità arrotondata
  return inTri(x, y, ARROW) || inTri(x, y, PLAY);
}

function inRoundRect(x, y, size, r) {
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  return Math.hypot(x - cx, y - cy) <= r;
}

// size: lato in px · scale: quanto occupa il disegno (1 = tutto) · rounded: angoli trasparenti
function raster(size, { scale = 1, rounded = true } = {}) {
  const SS = 4;
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0, wh = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((x + (sx + 0.5) / SS) / size) * 512;
          const v = ((y + (sy + 0.5) / SS) / size) * 512;
          if (rounded && !inRoundRect(u, v, 512, 112)) continue;
          bg++;
          const gx = C + (u - C) / scale, gy = C + (v - C) / scale;
          if (isWhite(gx, gy)) wh++;
        }
      }
      const n = SS * SS, i = (y * size + x) * 4;
      const a = bg / n, w = bg ? wh / bg : 0;
      px[i] = Math.round(BG[0] + (255 - BG[0]) * w);
      px[i + 1] = Math.round(BG[1] + (255 - BG[1]) * w);
      px[i + 2] = Math.round(BG[2] + (255 - BG[2]) * w);
      px[i + 3] = Math.round(a * 255);
    }
  }
  return png(size, px);
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bit, RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

const f = n => n.toFixed(1);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#3355E0"/>
  <path d="M${f(P0[0])} ${f(P0[1])}A${R} ${R} 0 1 1 ${f(P1[0])} ${f(P1[1])}" fill="none" stroke="#fff" stroke-width="${W}" stroke-linecap="round"/>
  <path d="M${ARROW.map(p => `${f(p[0])} ${f(p[1])}`).join('L')}Z" fill="#fff"/>
  <path d="M${PLAY.map(p => p.join(' ')).join('L')}Z" fill="#fff"/>
</svg>
`;

writeFileSync('icon.svg', svg);
writeFileSync('icons/icon-192.png', raster(192));
writeFileSync('icons/icon-512.png', raster(512));
writeFileSync('icons/icon-maskable-512.png', raster(512, { scale: 0.78, rounded: false }));
writeFileSync('icons/apple-touch-icon.png', raster(180, { rounded: false }));
console.log('Icone generate.');
