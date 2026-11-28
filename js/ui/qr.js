// QR code come SVG (libreria qrcode-generator, MIT, in js/vendor).
import qrcode from '../vendor/qrcode.mjs';

export function qrMatrix(text, ecc = 'M') {
  const qr = qrcode(0, ecc); // 0 = versione scelta in automatico
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

// Sempre scuro su bianco (anche col tema scuro: le fotocamere leggono meglio così).
export function qrSvg(text, { margin = 4, label = 'QR code' } = {}) {
  const m = qrMatrix(text);
  const size = m.length + margin * 2;
  let d = '';
  m.forEach((row, r) => row.forEach((dark, c) => { if (dark) d += `M${c + margin} ${r + margin}h1v1h-1z`; }));
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
