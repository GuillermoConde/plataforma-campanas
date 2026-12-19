/**
 * Lector del código de barras PDF417 de la cédula amarilla.
 *  - Modo cámara en vivo: lector nativo del navegador (BarcodeDetector, Chrome Android) o ZXing
 *    con "esfuerzo máximo", enfoque continuo y linterna si el celular la tiene.
 *  - Modo foto: se toma (o se escoge) una foto nítida del reverso y se decodifica probando
 *    varios tamaños y giros. Es lo más confiable en celulares sin lector nativo y en computadores.
 *  - Cédula digital (la nueva, desde 2020): su QR va cifrado, así que se lee con OCR la zona de
 *    letras y números del reverso (las 3 líneas con "<<<"). Todo en el celular, sin enviar la foto.
 * Devuelve el texto crudo del código (cédula amarilla), un objeto { tipo: 'digital', cedula, … }
 * (cédula digital) o null si la persona cancela.
 * Los datos se interpretan con leerCedulaPDF417 (shared/core.js) y SIEMPRE se muestran
 * para que la persona los revise antes de guardar.
 */
import { h } from './ui.js';
import { leerCedulaDigital } from './ocr.js';

async function detectorNativo() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formatos = await window.BarcodeDetector.getSupportedFormats();
    return formatos.includes('pdf417') ? new window.BarcodeDetector({ formats: ['pdf417'] }) : null;
  } catch (e) { return null; }
}

async function lectorZxing() {
  const [{ BrowserPDF417Reader }, lib] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
  const pistas = new Map([[lib.DecodeHintType.TRY_HARDER, true], [lib.DecodeHintType.POSSIBLE_FORMATS, [lib.BarcodeFormat.PDF_417]]]);
  return { lector: new BrowserPDF417Reader(pistas), lib, pistas };
}

const CAMARA = {
  video: {
    facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 },
    advanced: [{ focusMode: 'continuous' }]
  }
};

// Giros: derecho, de lado y de cabeza, más inclinaciones leves (la mano nunca queda recta;
// el lector PDF417 falla con más de ~3° de inclinación).
const GIROS_FOTO = [0, 90, 180, 270, -4, 4, 86, 94, -8, 8, 82, 98, 176, 184, 266, 274];
const GIROS_VIDEO = [-4, 4, -8, 8];

async function probarGiros(lector, fuente, ancho, alto, giros, tamanos) {
  const lado = Math.max(ancho, alto);
  for (const max of tamanos) {
    const escala = Math.min(1, max / lado);
    const w = Math.round(ancho * escala), hh = Math.round(alto * escala);
    for (const giro of giros) {
      const rad = giro * Math.PI / 180;
      const c = document.createElement('canvas');
      c.width = Math.round(Math.abs(w * Math.cos(rad)) + Math.abs(hh * Math.sin(rad)));
      c.height = Math.round(Math.abs(w * Math.sin(rad)) + Math.abs(hh * Math.cos(rad)));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(rad);
      ctx.drawImage(fuente, -w / 2, -hh / 2, w, hh);
      try { return lector.decodeFromCanvas(c).getText(); } catch (e) { /* prueba el siguiente */ }
      await new Promise((r) => setTimeout(r, 0)); // no congela la pantalla
    }
    if (escala === 1) break;
  }
  return null;
}

/** Decodifica una imagen (foto) probando tamaños y giros. Devuelve el texto o null. */
export async function decodificarFoto(archivo) {
  const bmp = await createImageBitmap(archivo);
  const nativo = await detectorNativo();
  if (nativo) {
    try { const r = await nativo.detect(bmp); if (r.length && r[0].rawValue) return r[0].rawValue; } catch (e) { /* sigue con ZXing */ }
  }
  const { lector } = await lectorZxing();
  return probarGiros(lector, bmp, bmp.width, bmp.height, GIROS_FOTO, [1600, 2400, 1100]);
}

export function escanearCedula() {
  return new Promise((resolver) => {
    const video = h('video', { playsinline: true, muted: true, autoplay: true, class: 'escaner-video' });
    const estadoTxt = h('p', { class: 'nota' }, 'Cédula AMARILLA: enfoque el código de barras grande del reverso. Cédula DIGITAL (la nueva): toque "📸 Tomar foto del reverso" y fotografíe la parte de atrás, donde están las 3 líneas con <<<.');
    const entradaFoto = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'oculto' });
    const botonFoto = h('button', { type: 'button', class: 'primario', onclick: () => entradaFoto.click() }, '📸 Tomar foto del reverso');
    const botonLuz = h('button', { type: 'button', class: 'secundario oculto' }, '🔦 Linterna');
    const fondo = h('div', { class: 'modal-fondo', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leer cédula' });
    let terminado = false, stream = null, controles = null, temporizador = null, ayuda = null, luz = false;
    const cerrar = (valor) => {
      if (terminado) return;
      terminado = true;
      clearInterval(temporizador); clearTimeout(ayuda);
      try { controles && controles.stop(); } catch (e) { /* ya detenido */ }
      if (stream) stream.getTracks().forEach((t) => t.stop());
      fondo.remove();
      resolver(valor);
    };
    entradaFoto.addEventListener('change', async () => {
      const archivo = entradaFoto.files && entradaFoto.files[0];
      if (!archivo) return;
      estadoTxt.textContent = 'Leyendo la foto…'; estadoTxt.className = 'nota';
      botonFoto.disabled = true;
      try {
        const texto = await decodificarFoto(archivo);
        if (texto) return cerrar(texto);
        if (terminado) return;
        estadoTxt.textContent = 'Leyendo la cédula digital…';
        const digital = await leerCedulaDigital(archivo, (m) => { if (!terminado) estadoTxt.textContent = m; });
        if (digital && digital.cedula) return cerrar(digital);
        estadoTxt.textContent = 'No se pudo leer esa foto. Tómela de nuevo: la cédula derecha, cerca (que ocupe casi toda la foto), con buena luz y sin reflejos ni dedos encima de las líneas con <<<.';
        estadoTxt.className = 'error';
      } catch (e) {
        estadoTxt.textContent = 'No se pudo leer la foto: ' + (e && e.message ? e.message : e); estadoTxt.className = 'error';
      } finally { botonFoto.disabled = false; entradaFoto.value = ''; }
    });
    fondo.append(h('div', { class: 'modal' }, h('h3', null, 'Leer cédula'), video, estadoTxt,
      h('div', { class: 'acciones' }, botonFoto, botonLuz, h('button', { type: 'button', onclick: () => cerrar(null) }, 'Cancelar')), entradaFoto));
    document.body.appendChild(fondo);

    const activarLuz = () => {
      const pista = stream && stream.getVideoTracks()[0];
      const cap = pista && pista.getCapabilities ? pista.getCapabilities() : {};
      if (!cap.torch) return;
      botonLuz.classList.remove('oculto');
      botonLuz.onclick = () => { luz = !luz; pista.applyConstraints({ advanced: [{ torch: luz }] }).catch(() => {}); };
    };

    (async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('este navegador no permite la cámara en vivo');
        const nativo = await detectorNativo();
        if (nativo) {
          stream = await navigator.mediaDevices.getUserMedia(CAMARA);
          video.srcObject = stream;
          await video.play();
          activarLuz();
          temporizador = setInterval(async () => {
            if (terminado || video.readyState < 2) return;
            try {
              const r = await nativo.detect(video);
              if (r.length && r[0].rawValue) cerrar(r[0].rawValue);
            } catch (e) { /* cuadro no legible: sigue intentando */ }
          }, 250);
        } else {
          const { lector } = await lectorZxing();
          controles = await lector.decodeFromConstraints(CAMARA, video, (res) => {
            if (res && !terminado) cerrar(res.getText());
          });
          stream = video.srcObject;
          activarLuz();
          // Además del cuadro derecho, prueba cada 1.5 s el cuadro con leves inclinaciones.
          let ocupado = false;
          temporizador = setInterval(async () => {
            if (terminado || ocupado || video.readyState < 2) return;
            ocupado = true;
            try {
              const t = await probarGiros(lector, video, video.videoWidth, video.videoHeight, GIROS_VIDEO, [1600]);
              if (t) cerrar(t);
            } finally { ocupado = false; }
          }, 1500);
        }
        ayuda = setTimeout(() => {
          if (terminado) return;
          estadoTxt.textContent = '¿No lee? Toque "📸 Tomar foto del reverso": una foto nítida se lee mejor que el video, y es la única forma de leer la cédula digital.';
        }, 10000);
      } catch (e) {
        video.classList.add('oculto');
        estadoTxt.textContent = 'No se pudo abrir la cámara en vivo (' + (e && e.message ? e.message : e) + '). Use "📸 Tomar foto del reverso".';
        estadoTxt.className = 'error';
      }
    })();
  });
}
