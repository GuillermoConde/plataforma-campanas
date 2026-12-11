/**
 * Cliente de la API (Apps Script Web App).
 *
 * - POST con Content-Type text/plain: evita el preflight CORS que Apps Script no admite.
 * - Reintentos con espera exponencial ante errores de red o "servidor ocupado"
 *   (Apps Script admite ~30 ejecuciones simultáneas por cuenta).
 * - llamarConCache: si no hay red, devuelve la última respuesta guardada.
 */
import { estado, emitir, guardar } from './estado.js';
import { kvGet, kvSet } from './almacen.js';
import { MASTER_URL } from './config.js';

export class ErrorApi extends Error {
  constructor(codigo, mensaje, extra, reintentar) {
    super(mensaje);
    this.codigo = codigo;
    this.extra = extra || null;
    this.reintentar = !!reintentar;
  }
}

export function esErrorDeRed(e) {
  return e && (e.codigo === 'RED' || e.codigo === 'OCUPADO' || e.reintentar === true);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Últimos caracteres de la dirección del servidor: permiten saber a cuál se está llamando. */
function finUrl(url) {
  const m = String(url || '').match(/([A-Za-z0-9_-]{6})\/exec/);
  return 'servidor …' + (m ? m[1] : '?');
}

/** Apps Script a veces tarda 30–40 s en una consulta (arranque en frío o hoja ocupada): se espera hasta 60 s. */
const LIMITE_MS = (opciones) => opciones.limiteMs ?? 60000;
/** Consultas de la app: se corta a los 15 s y se repite (una ejecución normal tarda 2–6 s). */
const LIMITE_APP_MS = 15000;

export async function postJson(url, cuerpo, opciones = {}) {
  const reintentos = opciones.reintentos ?? 2;
  let ultimo, tiempos = 0;
  for (let i = 0; i <= reintentos; i++) {
    try {
      // Sin respuesta en 60 s se corta la espera (sin reintentar), para no quedar esperando para siempre.
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const reloj = ctrl ? setTimeout(() => ctrl.abort(), LIMITE_MS(opciones)) : null;
      const r = await fetch(url, {
        method: 'POST', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(cuerpo)
      });
      if (reloj) clearTimeout(reloj);
      if (!r.ok) throw new ErrorApi('RED', 'Sin conexión con el servidor (error ' + r.status + ', ' + finUrl(url) + ')', null, true);
      let json;
      try { json = await r.json(); } catch (_) {
        // Google devolvió una página de error en vez de datos (implementación vieja, permisos o falla del servidor).
        throw new ErrorApi('RED', 'Sin conexión con el servidor (respuesta no válida de Google, ' + finUrl(url) + ')', null, true);
      }
      if (!json.ok) {
        const e = new ErrorApi(json.codigo, json.mensaje, json.extra, json.reintentar);
        if (!e.reintentar) throw e;
        ultimo = e;
      } else {
        return json.datos;
      }
    } catch (e) {
      if (e instanceof ErrorApi && !e.reintentar) throw e;
      if (e && e.name === 'AbortError') {
        // Google a veces deja colgada una consulta que nunca llega a ejecutarse ("Fallida, 0 s"):
        // se repite enseguida, hasta 2 veces. Las escrituras llevan clienteId, así el servidor no las duplica.
        if (opciones.reintentarTiempo && tiempos < 2) { tiempos++; i--; continue; }
        throw new ErrorApi('RED', 'El servidor tardó más de ' + Math.round(LIMITE_MS(opciones) / 1000) + ' s en responder (' + finUrl(url) + '). Intente de nuevo en un momento.', { tiempo: true }, true);
      }
      ultimo = e instanceof ErrorApi ? e : new ErrorApi('RED', 'Sin conexión con el servidor (sin red, ' + finUrl(url) + ')', null, true);
    }
    if (i < reintentos) await esperar((opciones.base ?? 800) * Math.pow(2, i) + Math.random() * 400);
  }
  throw ultimo;
}

/**
 * Lecturas que se pueden reutilizar unos segundos (volver a una pantalla es instantáneo).
 * No incluye datos de votantes ni de titulares: esas consultas se auditan una por una (Ley 1581).
 */
export const LECTURAS_REUTILIZABLES = new Set([
  'config.obtener', 'config.publica', 'roles.listar', 'territorio.zonas', 'equipo.listar', 'tareas.listar', 'territorio.puestos',
  'territorio.avance', 'eventos.listar', 'contactos.listar', 'donantes.listar', 'recaudacion.resumen', 'recaudacion.aportes',
  'gamificacion.ranking', 'gamificacion.miResumen', 'diae.config', 'diae.candidatos', 'diae.testigos', 'diae.misAsignaciones',
  'marketing.campanas', 'mantenimiento.estado', 'analisis.tablero', 'chat.canales', 'mapa.puntos'
]);
const VIGENCIA_MS = 90000;
const SOLO_LECTURA = /\.(listar|obtener|buscar\w*|perfil|resumen|consolidado|actas|ranking|exportar|verificar|datosTitular|previsualizar|puntos|bandeja|tablero|ubicaciones|compararPreconteo|candidatos|estado|config|canales|publica|testigos|misAsignaciones|miResumen|avance|puestos|zonas|aportes|campanas|firebaseToken)$/;
const memoria = new Map(); // clave -> { fecha, promesa }

export function olvidarLecturas() { memoria.clear(); }

export async function llamar(accion, datos = {}, opciones = {}) {
  if (!estado.campana || !estado.campana.apiUrl) throw new ErrorApi('SIN_CAMPANA', 'Seleccione una campaña');
  const reutilizable = LECTURAS_REUTILIZABLES.has(accion) && !opciones.fresco;
  const clave = reutilizable ? [estado.campana.apiUrl, estado.token || '', accion, JSON.stringify(datos)].join('|') : null;
  if (clave) {
    const m = memoria.get(clave);
    if (m && Date.now() - m.fecha < VIGENCIA_MS) return m.promesa; // también comparte una consulta en curso
  }
  const promesa = (SOLO_LECTURA.test(accion) && estado.token && !opciones.clienteId && !opciones.solo && accion !== 'votantes.exportar')
    ? encolarLectura(accion, datos, opciones)
    : llamarServidor(accion, datos, opciones);
  if (clave) {
    memoria.set(clave, { fecha: Date.now(), promesa });
    promesa.catch(() => memoria.delete(clave));
  } else {
    // Cualquier escritura deja viejas las lecturas guardadas.
    if (!SOLO_LECTURA.test(accion)) promesa.then(() => { memoria.clear(); emitir('escritura', accion); }, () => {});
  }
  return promesa;
}

/* ---- Lote de lecturas: las consultas que salen juntas viajan en UNA petición (api.lote) ---- */
let colaLecturas = [];
let temporizadorLote = null;
let loteNoDisponible = false; // servidor sin api.lote (código anterior): se envían sueltas

function encolarLectura(accion, datos, opciones) {
  if (loteNoDisponible) return llamarServidor(accion, datos, opciones);
  return new Promise((resolver, rechazar) => {
    colaLecturas.push({ accion, datos, opciones, resolver, rechazar });
    if (!temporizadorLote) temporizadorLote = setTimeout(enviarLote, 30);
  });
}

async function enviarLote() {
  const items = colaLecturas.splice(0, 20);
  temporizadorLote = colaLecturas.length ? setTimeout(enviarLote, 0) : null;
  if (items.length === 1) {
    const it = items[0];
    return llamarServidor(it.accion, it.datos, it.opciones).then(it.resolver, it.rechazar);
  }
  let r;
  try {
    r = await llamarServidor('api.lote', { items: items.map((it) => ({ accion: it.accion, datos: it.datos })) }, { reintentos: 1 });
  } catch (e) {
    if (e.codigo === 'NO_ACCION') {
      loteNoDisponible = true;
      items.forEach((it) => llamarServidor(it.accion, it.datos, it.opciones).then(it.resolver, it.rechazar));
      return;
    }
    items.forEach((it) => it.rechazar(e));
    return;
  }
  items.forEach((it, i) => {
    const x = r[i] || { ok: false, codigo: 'INTERNO', mensaje: 'Sin respuesta' };
    if (x.ok) return it.resolver(x.datos);
    if (x.reintentar) return llamarServidor(it.accion, it.datos, it.opciones).then(it.resolver, it.rechazar);
    if (x.codigo === 'SESION') emitir('sesion-expirada');
    if (x.codigo === 'LICENCIA') emitir('licencia', x.mensaje);
    it.rechazar(new ErrorApi(x.codigo, x.mensaje, x.extra, false));
  });
}

let ultimaVerificacionUrl = 0;

/**
 * Si el servidor de la campaña no responde, pregunta al servidor central si su dirección cambió
 * (nueva implementación) y la actualiza sola. Como mucho una vez por minuto.
 */
async function verificarDireccion() {
  const c = estado.campana;
  if (!c || !c.codigo || !MASTER_URL || Date.now() - ultimaVerificacionUrl < 60000) return false;
  ultimaVerificacionUrl = Date.now();
  try {
    const n = await resolverCampana(c.codigo);
    if (!n || !n.apiUrl || n.apiUrl === c.apiUrl) return false;
    await guardar('campana', Object.assign({}, c, n, { codigo: c.codigo }));
    olvidarLecturas();
    return true;
  } catch (_) { return false; }
}

function nuevoId() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'c' + Date.now() + Math.random().toString(36).slice(2);
}

async function llamarServidor(accion, datos, opciones = {}) {
  opciones = Object.assign({ limiteMs: LIMITE_APP_MS, reintentarTiempo: true }, opciones);
  // Escritura directa: un identificador fijo para todos los intentos (el servidor no la aplica dos veces).
  if (!SOLO_LECTURA.test(accion) && !/^auth\./.test(accion) && !opciones.clienteId) opciones.clienteId = nuevoId();
  try {
    return await llamarServidorUnaVez(accion, datos, opciones);
  } catch (e) {
    if (esErrorDeRed(e) && !(e.extra && e.extra.tiempo) && await verificarDireccion()) return llamarServidorUnaVez(accion, datos, opciones);
    throw e;
  }
}

async function llamarServidorUnaVez(accion, datos, opciones) {
  try {
    return await postJson(estado.campana.apiUrl, {
      accion, datos, token: estado.token, clienteId: opciones.clienteId, dispositivo: estado.dispositivo
    }, opciones);
  } catch (e) {
    if (e.codigo === 'SESION') emitir('sesion-expirada');
    if (e.codigo === 'LICENCIA') emitir('licencia', e.message);
    throw e;
  }
}

/** Consulta con respaldo offline: guarda la respuesta y la devuelve si no hay red. */
export async function llamarConCache(accion, datos = {}) {
  const clave = 'cache:' + accion + ':' + JSON.stringify(datos);
  try {
    const r = await llamar(accion, datos, { reintentos: 1 });
    await kvSet(clave, { datos: r, fecha: new Date().toISOString() });
    return { datos: r, desdeCache: false };
  } catch (e) {
    if (!esErrorDeRed(e)) throw e;
    const c = await kvGet(clave);
    if (!c) throw e;
    return { datos: c.datos, desdeCache: true, fecha: c.fecha };
  }
}

/** Servidor central del proveedor. */
export async function central(accion, datos = {}) {
  if (!MASTER_URL) throw new ErrorApi('CONFIG', 'Esta compilación no tiene configurada la URL central (VITE_MASTER_URL)');
  return postJson(MASTER_URL, { accion, datos }, { reintentos: 1 });
}

export function resolverCampana(codigo) {
  return central('app.resolver', { codigo: String(codigo || '').trim().toUpperCase() });
}
