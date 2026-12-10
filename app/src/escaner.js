/**
 * Lector del código de barras PDF417 de la cédula con la cámara del celular.
 *  - Usa el lector nativo del navegador (BarcodeDetector) cuando existe (Chrome Android).
 *  - Si no, carga ZXing (incluido en la app, funciona sin conexión).
 * Devuelve el texto crudo del código o null si la persona cancela.
 * Los datos se interpretan con leerCedulaPDF417 (shared/core.js) y SIEMPRE se muestran
 * para que la persona los revise antes de guardar.
 */
import { h } from './ui.js';

async function detectorNativo() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formatos = await window.BarcodeDetector.getSupportedFormats();
    return formatos.includes('pdf417') ? new window.BarcodeDetector({ formats: ['pdf417'] }) : null;
  } catch (e) { return null; }
}

export function escanearCedula() {
  return new Promise((resolver) => {
    const video = h('video', { playsinline: true, muted: true, autoplay: true, class: 'escaner-video' });
    const estadoTxt = h('p', { class: 'nota' }, 'Enfoque el código de barras del REVERSO de la cédula (cédula amarilla con hologramas). Buena luz, sin reflejos.');
    const fondo = h('div', { class: 'modal-fondo', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leer cédula' });
    let terminado = false, stream = null, controles = null, temporizador = null;
    const cerrar = (valor) => {
      if (terminado) return;
      terminado = true;
      clearInterval(temporizador);
      try { controles && controles.stop(); } catch (e) { /* ya detenido */ }
      if (stream) stream.getTracks().forEach((t) => t.stop());
      fondo.remove();
      resolver(valor);
    };
    fondo.append(h('div', { class: 'modal' }, h('h3', null, 'Leer cédula'), video, estadoTxt,
      h('div', { class: 'acciones' }, h('button', { onclick: () => cerrar(null) }, 'Cancelar'))));
    document.body.appendChild(fondo);

    (async () => {
      try {
        const nativo = await detectorNativo();
        if (nativo) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } });
          video.srcObject = stream;
          await video.play();
          temporizador = setInterval(async () => {
            if (terminado || video.readyState < 2) return;
            try {
              const r = await nativo.detect(video);
              if (r.length && r[0].rawValue) cerrar(r[0].rawValue);
            } catch (e) { /* cuadro no legible: sigue intentando */ }
          }, 300);
        } else {
          const { BrowserPDF417Reader } = await import('@zxing/browser');
          const lector = new BrowserPDF417Reader();
          controles = await lector.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1920 } } }, video, (res) => {
            if (res && !terminado) cerrar(res.getText());
          });
        }
      } catch (e) {
        estadoTxt.textContent = 'No se pudo usar la cámara: ' + (e && e.message ? e.message : e) + '. Digite los datos a mano.';
        estadoTxt.className = 'error';
      }
    })();
  });
}
