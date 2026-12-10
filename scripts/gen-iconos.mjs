#!/usr/bin/env node
/**
 * Genera los íconos PNG de la PWA/APK sin dependencias (codificador PNG mínimo).
 * Uso: node scripts/gen-iconos.mjs [colorHex] [dirSalida]
 * Para marca blanca por candidato, el workflow de GitHub lo ejecuta con su color.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const color = (process.argv[2] || '#0D47A1').replace('#', '');
const salida = process.argv[3] || 'app/public/iconos';
const [R, G, B] = [0, 2, 4].map((i) => parseInt(color.substr(i, 2), 16));

const tablaCrc = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = tablaCrc[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function bloque(tipo, datos) {
  const t = Buffer.from(tipo, 'ascii');
  const l = Buffer.alloc(4); l.writeUInt32BE(datos.length);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, datos])));
  return Buffer.concat([l, t, datos, c]);
}

/** Ícono: fondo de color con una urna (rectángulo) y marca de verificación blanca. */
function icono(tam, margenSeguro) {
  const filas = [];
  const m = margenSeguro ? tam * 0.18 : tam * 0.08;
  for (let y = 0; y < tam; y++) {
    const fila = Buffer.alloc(1 + tam * 4);
    for (let x = 0; x < tam; x++) {
      const u = (x - m) / (tam - 2 * m), v = (y - m) / (tam - 2 * m);
      let [r, g, b] = [R, G, B];
      const enUrna = u > 0.18 && u < 0.82 && v > 0.45 && v < 0.85;
      const ranura = u > 0.35 && u < 0.65 && v > 0.40 && v < 0.45;
      const papel = u > 0.38 && u < 0.62 && v > 0.12 && v < 0.43;
      const d1 = Math.abs((v - 0.30) - (u - 0.43)) < 0.035 && u > 0.42 && u < 0.50;
      const d2 = Math.abs((v - 0.36) + (u - 0.50) * 1.0) < 0.035 && u >= 0.48 && u < 0.60;
      if (enUrna || papel) [r, g, b] = [255, 255, 255];
      if (ranura) [r, g, b] = [R * 0.6, G * 0.6, B * 0.6];
      if (papel && (d1 || d2)) [r, g, b] = [R, G, B];
      fila.writeUInt8(Math.round(r), 1 + x * 4); fila.writeUInt8(Math.round(g), 2 + x * 4); fila.writeUInt8(Math.round(b), 3 + x * 4); fila.writeUInt8(255, 4 + x * 4);
    }
    filas.push(fila);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tam, 0); ihdr.writeUInt32BE(tam, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloque('IHDR', ihdr), bloque('IDAT', deflateSync(Buffer.concat(filas))), bloque('IEND', Buffer.alloc(0))]);
}

mkdirSync(salida, { recursive: true });
writeFileSync(salida + '/icono-192.png', icono(192, false));
writeFileSync(salida + '/icono-512.png', icono(512, false));
writeFileSync(salida + '/icono-512-maskable.png', icono(512, true));
writeFileSync(salida + '/icono-1024.png', icono(1024, true));
console.log('Íconos generados en', salida);
