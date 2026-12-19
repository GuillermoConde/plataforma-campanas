/**
 * OCR de la zona MRZ de la cédula digital, en el propio celular (Tesseract, sin enviar la foto a nadie).
 * Los archivos del motor (unos 5 MB) se descargan la primera vez y quedan en caché.
 */
import { leerMRZCedula } from './mrz.js';

let trabajador = null;
const IDIOMA = 'ocrb_int';
const VARIANTES = [[0.8, 1800], [0.85, 1800], [0.8, 1500], [0.75, 1800], [0.85, 2200]];

async function obtenerTrabajador(alProgreso) {
  if (trabajador) return trabajador;
  const { createWorker } = await import('tesseract.js');
  const base = new URL('./ocr/', document.baseURI).href;
  trabajador = await createWorker(IDIOMA, 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    gzip: false,
    logger: (m) => { if (alProgreso && m.status === 'loading language traineddata') alProgreso('Preparando el lector (solo la primera vez)…'); }
  });
  await trabajador.setParameters({
    tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
    tessedit_pageseg_mode: '6',
    preserve_interword_spaces: '0'
  });
  return trabajador;
}

/** Gira, escala a gris con contraste y deja un margen blanco (Tesseract pierde letras pegadas al borde). */
function preparar(fuente, { x = 0, y = 0, w = fuente.width, h = fuente.height }, giro, anchoMax, filtro = 'grayscale(1) contrast(1.6)') {
  const lado = giro % 180 ? h : w;
  const escala = Math.min(3, anchoMax / lado);
  const rw = Math.round((giro % 180 ? h : w) * escala), rh = Math.round((giro % 180 ? w : h) * escala);
  const m = 40;
  const c = document.createElement('canvas');
  c.width = rw + 2 * m; c.height = rh + 2 * m;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(giro * Math.PI / 180);
  ctx.filter = filtro;
  const dw = w * escala, dh = h * escala;
  ctx.drawImage(fuente, x, y, w, h, -dw / 2, -dh / 2, dw, dh);
  return c;
}

/** Umbral adaptativo (media local): quita sombras y reflejos desparejos, deja letras negras sobre blanco. */
function binarizar(c, ventana, k) {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const { width: W, height: H } = c;
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  const gris = new Float64Array(W * H);
  for (let i = 0; i < W * H; i++) gris[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const integral = new Float64Array((W + 1) * (H + 1));
  for (let y = 1; y <= H; y++) {
    let fila = 0;
    for (let x = 1; x <= W; x++) { fila += gris[(y - 1) * W + (x - 1)]; integral[y * (W + 1) + x] = integral[(y - 1) * (W + 1) + x] + fila; }
  }
  const r = Math.max(4, Math.round(ventana / 2));
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const suma = integral[y1 * (W + 1) + x1] - integral[y0 * (W + 1) + x1] - integral[y1 * (W + 1) + x0] + integral[y0 * (W + 1) + x0];
      const media = suma / ((x1 - x0) * (y1 - y0));
      const v = gris[y * W + x] < media * k ? 0 : 255;
      const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const puntaje = (r) => (r ? (r.cedula ? 1 : 0) + (r.fechaNacimiento ? 1 : 0) + (r.nombres ? 1 : 0) + (r.apellidos ? 1 : 0) : -1);

/** Mayoría por dato entre varias lecturas. `acuerdo` = cuántas lecturas coinciden en cédula y nombres. */
function votar(lecturas) {
  const masComun = (campo) => {
    const cuenta = new Map();
    lecturas.forEach((r) => { if (r[campo]) cuenta.set(r[campo], (cuenta.get(r[campo]) || 0) + 1); });
    let mejor = '', n = 0;
    cuenta.forEach((c, v) => { if (c > n) { mejor = v; n = c; } });
    return [mejor, n];
  };
  const datos = { tipo: 'digital' };
  let acuerdo = Infinity;
  for (const campo of ['cedula', 'apellidos', 'nombres', 'genero', 'fechaNacimiento']) {
    const [v, n] = masComun(campo);
    datos[campo] = v;
    if (campo === 'cedula' || campo === 'apellidos' || campo === 'nombres') acuerdo = Math.min(acuerdo, n);
  }
  return { datos, acuerdo };
}

/** Endereza la foto unos grados (la cédula casi nunca queda derecha) y deja el lienzo completo. */
function enderezar(c, grados) {
  const a = grados * Math.PI / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const W = Math.ceil(c.width * cos + c.height * sin), H = Math.ceil(c.width * sin + c.height * cos);
  const o = document.createElement('canvas');
  o.width = W; o.height = H;
  const ctx = o.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2); ctx.rotate(a);
  ctx.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}

const pareceLinea2 = (t) => /[MF<X][0-9OQDUILTZSBGA]{7}C[O0Q]{1,2}L/.test(String(t).toUpperCase().replace(/[^A-Z0-9<]/g, ''));

/** Líneas con su recuadro (Tesseract v5+: hay que pedir los bloques). */
function lineasDe(data) {
  const out = [];
  (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => out.push(l))));
  return out;
}

/**
 * Lee la cédula digital en una foto, en dos pasadas: 1) busca en la foto la línea de la MRZ que tiene
 * "COL" y las fechas; 2) recorta las 3 líneas de la MRZ, las agranda y las vuelve a leer con más detalle.
 */
export async function leerCedulaDigital(archivo, alProgreso) {
  const bmp = await createImageBitmap(archivo);
  const w = await obtenerTrabajador(alProgreso);
  const giros = bmp.height > bmp.width ? [0, 90, 270, 180] : [0, 180, 90, 270];
  let mejor = null, intento = 0;
  for (const giro of giros) {
    intento++;
    if (alProgreso) alProgreso('Buscando los datos en la foto… (' + intento + ' de ' + giros.length + ')');
    let lienzo = preparar(bmp, {}, giro, 1600);
    let { data } = await w.recognize(lienzo, {}, { text: true, blocks: true });
    const directo = leerMRZCedula(data.text);
    if (directo && directo.nombres && !mejor) mejor = directo;
    let l2 = lineasDe(data).find((l) => pareceLinea2(l.text));
    if (!l2) { if (mejor) return mejor; continue; }
    // Si la línea quedó torcida, se endereza la foto con su ángulo y se vuelve a ubicar.
    const b = l2.baseline;
    const inclinacion = b && b.x1 !== b.x0 ? Math.atan2(b.y1 - b.y0, b.x1 - b.x0) * 180 / Math.PI : 0;
    if (Math.abs(inclinacion) > 0.7 && Math.abs(inclinacion) < 25) {
      const derecho = enderezar(lienzo, -inclinacion);
      const r2 = await w.recognize(derecho, {}, { text: true, blocks: true });
      const l2b = lineasDe(r2.data).find((l) => pareceLinea2(l.text));
      if (l2b) { lienzo = derecho; data = r2.data; l2 = l2b; }
    }
    // Segunda pasada: se recorta el bloque de las 3 líneas de la MRZ, se agranda, se limpia de sombras
    // (umbral adaptativo) y se vuelve a leer.
    const alto = l2.bbox.y1 - l2.bbox.y0;
    const ancho = l2.bbox.x1 - l2.bbox.x0;
    // El borde izquierdo se toma de la línea MRZ que empiece más a la izquierda (a veces la línea 2
    // se detecta cortada y se perdían las primeras letras del apellido).
    const vecinas = lineasDe(data).filter((l) => Math.abs(l.bbox.y0 - l2.bbox.y0) < alto * 3 &&
      /<{2,}|[A-Z0-9<]{20,}/.test(String(l.text).replace(/\s/g, '')) && l.bbox.x0 > l2.bbox.x0 - ancho * 0.4);
    const izquierda = Math.min(l2.bbox.x0, ...vecinas.map((l) => l.bbox.x0));
    const x = Math.max(0, izquierda - ancho * 0.15);
    // Alto: de la línea 1 a la línea 3 si se ven; si no, un margen fijo alrededor de la línea 2.
    const arriba = Math.min(l2.bbox.y0 - alto * 1.9, ...vecinas.map((l) => l.bbox.y0 - alto * 0.6));
    const abajo = Math.max(l2.bbox.y1 + alto * 1.9, ...vecinas.map((l) => l.bbox.y1 + alto * 0.6));
    const y = Math.max(0, arriba);
    const zona = { x, y, w: Math.min(lienzo.width - x, ancho * 1.3), h: Math.min(lienzo.height - y, abajo - y) };
    // Varias lecturas con distinto umbral y tamaño; cada dato se decide por mayoría (una letra borrosa
    // en una lectura no pasa). Se para apenas 3 lecturas coinciden.
    const lecturas = directo ? [directo] : [];
    for (const [k, anchoObjetivo] of VARIANTES) {
      if (alProgreso) alProgreso('Leyendo la cédula… (' + (lecturas.length + 1) + ')');
      const recorte = binarizar(preparar(lienzo, zona, 0, anchoObjetivo, 'grayscale(1)'), Math.round(alto * (anchoObjetivo / zona.w) * 1.2), k);
      const { data: d2 } = await w.recognize(recorte);
      const r = leerMRZCedula(d2.text);
      if (!r) continue;
      lecturas.push(r);
      const v = votar(lecturas);
      if (v.acuerdo >= 3) return v.datos;
    }
    if (lecturas.length) return votar(lecturas).datos;
    if (mejor) return mejor;
  }
  return mejor;
}
