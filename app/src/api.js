/**
 * Cliente de la API (Apps Script Web App).
 *
 * - POST con Content-Type text/plain: evita el preflight CORS que Apps Script no admite.
 * - Reintentos con espera exponencial ante errores de red o "servidor ocupado"
 *   (Apps Script admite ~30 ejecuciones simultáneas por cuenta).
 * - llamarConCache: si no hay red, devuelve la última respuesta guardada.
 */
import { estado, emitir } from './estado.js';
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

export async function postJson(url, cuerpo, opciones = {}) {
  const reintentos = opciones.reintentos ?? 2;
  let ultimo;
  for (let i = 0; i <= reintentos; i++) {
    try {
      // Sin respuesta en 45 s se trata como error de red (reintento), para no quedar esperando para siempre.
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const reloj = ctrl ? setTimeout(() => ctrl.abort(), opciones.limiteMs ?? 45000) : null;
      const r = await fetch(url, {
        method: 'POST', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(cuerpo)
      });
      if (!r.ok) throw new ErrorApi('RED', 'Error HTTP ' + r.status, null, true);
      const json = await r.json();
      if (reloj) clearTimeout(reloj);
      if (!json.ok) {
        const e = new ErrorApi(json.codigo, json.mensaje, json.extra, json.reintentar);
        if (!e.reintentar) throw e;
        ultimo = e;
      } else {
        return json.datos;
      }
    } catch (e) {
      if (e instanceof ErrorApi && !e.reintentar) throw e;
      ultimo = e instanceof ErrorApi ? e : new ErrorApi('RED', 'Sin conexión con el servidor', null, true);
    }
    if (i < reintentos) await esperar((opciones.base ?? 800) * Math.pow(2, i) + Math.random() * 400);
  }
  throw ultimo;
}

export async function llamar(accion, datos = {}, opciones = {}) {
  if (!estado.campana || !estado.campana.apiUrl) throw new ErrorApi('SIN_CAMPANA', 'Seleccione una campaña');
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
