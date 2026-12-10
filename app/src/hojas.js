/**
 * Lectura de archivos tabulares en el navegador, sin librerías pesadas:
 *  - CSV (coma o punto y coma, comillas, UTF-8 con o sin BOM)
 *  - Excel .xlsx (ZIP + XML). Se descomprime con DecompressionStream('deflate-raw'),
 *    disponible en Chrome/Edge, Safari 16.4+ y Firefox 113+.
 * Devuelve { encabezados: [...], filas: [{encabezado: valor}] } con la PRIMERA hoja del libro.
 */

export async function leerArchivoTabla(archivo) {
  const nombre = String(archivo.name || '').toLowerCase();
  const buf = new Uint8Array(await archivo.arrayBuffer());
  if (nombre.endsWith('.xlsx') || (buf[0] === 0x50 && buf[1] === 0x4b)) return aTabla(await leerXlsx(buf));
  if (nombre.endsWith('.xls')) throw new Error('El formato .xls (Excel 97-2003) no es compatible: guárdelo como .xlsx o .csv');
  return aTabla(parsearCSV(new TextDecoder('utf-8').decode(buf)));
}

/** Matriz [[...]] -> {encabezados, filas} (ignora filas vacías). */
export function aTabla(matriz) {
  const filasNoVacias = matriz.filter((f) => f.some((v) => String(v ?? '').trim() !== ''));
  if (!filasNoVacias.length) return { encabezados: [], filas: [] };
  const encabezados = filasNoVacias[0].map((h, i) => String(h ?? '').trim() || 'Columna ' + (i + 1));
  const filas = filasNoVacias.slice(1).map((f) => Object.fromEntries(encabezados.map((h, i) => [h, String(f[i] ?? '').trim()])));
  return { encabezados, filas };
}

export function parsearCSV(texto) {
  const t = texto.replace(/^﻿/, '');
  const primera = t.split(/\r?\n/, 1)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = [];
  let fila = [], campo = '', comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') comillas = false; else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

/* ---------------- XLSX ---------------- */

async function inflar(datos) {
  const ds = new DecompressionStream('deflate-raw');
  const salida = new Response(new Response(datos).body.pipeThrough(ds));
  return new Uint8Array(await salida.arrayBuffer());
}

/** Lee las entradas de un ZIP usando el directorio central. */
export async function leerZip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Archivo .xlsx dañado');
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder('utf-8');
  const entradas = {};
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Archivo .xlsx dañado');
    const metodo = dv.getUint16(p + 10, true);
    const comprimido = dv.getUint32(p + 20, true);
    const lnom = dv.getUint16(p + 28, true), lext = dv.getUint16(p + 30, true), lcom = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nombre = dec.decode(buf.subarray(p + 46, p + 46 + lnom));
    entradas[nombre] = { metodo, comprimido, local };
    p += 46 + lnom + lext + lcom;
  }
  return {
    nombres: Object.keys(entradas),
    async texto(nombre) {
      const e = entradas[nombre];
      if (!e) return null;
      const inicio = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
      const datos = buf.subarray(inicio, inicio + e.comprimido);
      return dec.decode(e.metodo === 0 ? datos : await inflar(datos));
    }
  };
}

const xmlTexto = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');

function columnaIndice(ref) {
  const letras = /^([A-Z]+)/.exec(ref)[1];
  let n = 0;
  for (const l of letras) n = n * 26 + (l.charCodeAt(0) - 64);
  return n - 1;
}

export async function leerXlsx(buf) {
  const zip = await leerZip(buf);
  const compartidos = [];
  const ss = await zip.texto('xl/sharedStrings.xml');
  if (ss) {
    for (const si of ss.match(/<si>[\s\S]*?<\/si>/g) || []) {
      compartidos.push(xmlTexto((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
    }
  }
  // Primera hoja según el libro (no siempre se llama sheet1.xml)
  let ruta = 'xl/worksheets/sheet1.xml';
  const libro = await zip.texto('xl/workbook.xml');
  const rels = await zip.texto('xl/_rels/workbook.xml.rels');
  if (libro && rels) {
    const rid = (/<sheet\b[^>]*r:id="([^"]+)"/.exec(libro) || [])[1];
    const destino = rid && (new RegExp('<Relationship\\b[^>]*Id="' + rid + '"[^>]*Target="([^"]+)"').exec(rels) || new RegExp('<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="' + rid + '"').exec(rels) || [])[1];
    if (destino) ruta = destino.startsWith('/') ? destino.substring(1) : 'xl/' + destino.replace(/^\.\//, '');
  }
  const hoja = await zip.texto(ruta);
  if (!hoja) throw new Error('El libro no tiene hojas legibles');
  const matriz = [];
  for (const f of hoja.match(/<row\b[^>]*>[\s\S]*?<\/row>|<row\b[^>]*\/>/g) || []) {
    const numFila = Number((/\br="(\d+)"/.exec(f) || [])[1] || matriz.length + 1) - 1;
    const fila = [];
    for (const c of f.match(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g) || []) {
      const ref = (/\br="([A-Z]+\d+)"/.exec(c) || [])[1];
      const tipo = (/\bt="([^"]+)"/.exec(c) || [])[1] || 'n';
      const v = (/<v>([\s\S]*?)<\/v>/.exec(c) || [])[1];
      let valor = '';
      if (tipo === 's') valor = compartidos[Number(v)] ?? '';
      else if (tipo === 'inlineStr') valor = xmlTexto(((/<is>([\s\S]*?)<\/is>/.exec(c) || [])[1] || '').replace(/<[^>]+>/g, ''));
      else if (tipo === 'b') valor = v === '1' ? 'true' : 'false';
      else if (v !== undefined) valor = xmlTexto(v);
      fila[ref ? columnaIndice(ref) : fila.length] = valor;
    }
    matriz[numFila] = Array.from(fila, (x) => x ?? '');
  }
  return Array.from(matriz, (x) => x || []);
}

/** Fecha de Excel (número de serie) o texto dd/mm/aaaa -> aaaa-mm-dd. */
export function normalizarFecha(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.toISOString().substring(0, 10);
  }
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return s;
}

/** Sí/No en cualquier forma habitual -> 'true' | 'false'. */
export function normalizarSiNo(v) {
  return /^(si|sí|s|x|1|true|verdadero|yes|y)$/i.test(String(v ?? '').trim()) ? 'true' : 'false';
}
