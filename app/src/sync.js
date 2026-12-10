/**
 * Sincronización offline.
 *
 * Las operaciones de escritura (registro de votantes, asistencias, check-in,
 * actas E-14 con foto...) se guardan PRIMERO en el celular (IndexedDB) y se
 * envían por lotes cuando hay conexión. Cada operación lleva un `clienteId`
 * único: si un envío se repite (señal intermitente), el servidor no duplica.
 *
 * Errores de negocio (p.ej. cédula duplicada) quedan en estado "error" para
 * que el usuario los revise; errores de red se reintentan con espera exponencial.
 */
import { colaGuardar, colaListar, colaEliminar, colaContar, kvSet } from './almacen.js';
import { llamar, esErrorDeRed } from './api.js';
import { emitir } from './estado.js';

const TAM_LOTE = 10;
const LIMITE_LOTE_BYTES = 1500000;
let enCurso = null;
let contadorOrden = 0;
let temporizador = null;

export function nuevoId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export function esperaReintento(intentos) {
  const base = Math.min(30 * 60000, 5000 * Math.pow(2, intentos));
  return base + Math.floor(Math.random() * 2000);
}

/** Encola una operación. Devuelve el clienteId. */
export async function encolar(accion, datos, descripcion) {
  const item = {
    clienteId: nuevoId(), accion, datos: Object.assign({}, datos), descripcion: descripcion || accion,
    estado: 'pendiente', intentos: 0, creado: new Date().toISOString(), orden: ++contadorOrden, siguienteIntento: 0, mensaje: ''
  };
  item.datos.clienteId = item.clienteId;
  await colaGuardar(item);
  await notificar();
  programar(300);
  return item.clienteId;
}

async function notificar() { emitir('cola', await colaContar()); }

/** Agrupa en lotes de hasta 10 operaciones sin superar ~1,5 MB (dos fotos nunca viajan juntas). */
export function armarLotes(items) {
  const lotes = [];
  let actual = [], bytes = 0;
  for (const it of items) {
    const tam = JSON.stringify(it.datos).length;
    if (actual.length && (actual.length >= TAM_LOTE || bytes + tam > LIMITE_LOTE_BYTES)) { lotes.push(actual); actual = []; bytes = 0; }
    actual.push(it);
    bytes += tam;
  }
  if (actual.length) lotes.push(actual);
  return lotes;
}

/**
 * Envía la cola. Con `forzar` ignora la espera exponencial (se usa cuando el
 * equipo recupera la señal o el usuario pide sincronizar: no tiene sentido
 * esperar minutos si la red acaba de volver).
 */
export function sincronizar(opciones = {}) {
  if (enCurso) return enCurso;
  // Nota: el cuerpo puede terminar de forma síncrona (p. ej. sin red). Por eso
  // `enCurso` se libera en un .finally encadenado DESPUÉS de asignarlo; si se
  // liberara dentro del cuerpo, quedaría apuntando a una promesa ya resuelta y
  // la cola no volvería a enviarse nunca.
  const p = (async () => {
    let enviados = 0;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
      const ahora = Date.now();
      const pendientes = (await colaListar('pendiente')).filter((i) => opciones.forzar || i.siguienteIntento <= ahora)
        .sort((x, y) => (x.creado < y.creado ? -1 : x.creado > y.creado ? 1 : (x.orden || 0) - (y.orden || 0)));
      for (const lote of armarLotes(pendientes)) {
        let resultados;
        try {
          resultados = await llamar('sync.lote', {
            items: lote.map((i) => ({ clienteId: i.clienteId, accion: i.accion, datos: i.datos }))
          }, { reintentos: 0 });
        } catch (e) {
          if (!esErrorDeRed(e)) {
            for (const it of lote) await colaGuardar(Object.assign(it, { estado: 'error', mensaje: e.message }));
          } else {
            for (const it of lote) await colaGuardar(Object.assign(it, { intentos: it.intentos + 1, siguienteIntento: Date.now() + esperaReintento(it.intentos) }));
          }
          if (esErrorDeRed(e)) break;
          continue;
        }
        for (const r of resultados) {
          const it = lote.find((x) => x.clienteId === r.clienteId);
          if (!it) continue;
          if (r.ok) {
            await colaEliminar(it.clienteId);
            await kvSet('resultado:' + it.clienteId, { accion: it.accion, datos: r.datos, fecha: new Date().toISOString() });
            emitir('sincronizado', { item: it, resultado: r.datos });
            enviados++;
          } else if (r.reintentar) {
            await colaGuardar(Object.assign(it, { intentos: it.intentos + 1, siguienteIntento: Date.now() + esperaReintento(it.intentos), mensaje: r.mensaje }));
          } else {
            await colaGuardar(Object.assign(it, { estado: 'error', mensaje: r.mensaje, codigo: r.codigo }));
          }
        }
      }
      return enviados;
    } finally {
      await notificar();
    }
  })();
  const envoltura = p.finally(() => { if (enCurso === envoltura) enCurso = null; });
  enCurso = envoltura;
  return envoltura;
}

/** Reintentar manualmente un elemento con error (tras corregirlo). */
export async function reintentar(item, datosCorregidos) {
  await colaGuardar(Object.assign(item, {
    estado: 'pendiente', intentos: 0, siguienteIntento: 0, mensaje: '',
    datos: datosCorregidos ? Object.assign({}, datosCorregidos, { clienteId: item.clienteId }) : item.datos
  }));
  programar(100);
}

export async function descartar(item) { await colaEliminar(item.clienteId); await notificar(); }

export function programar(ms, forzar = false) {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { sincronizar({ forzar }).catch(() => {}); }, ms);
}

export function iniciarSync() {
  window.addEventListener('online', () => programar(500, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) programar(500); });
  setInterval(() => sincronizar().catch(() => {}), 30000);
  programar(1000);
  notificar();
}
