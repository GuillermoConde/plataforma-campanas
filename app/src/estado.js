/**
 * Estado de la sesión en memoria + persistencia local.
 */
import { kvGet, kvSet, kvDel } from './almacen.js';

export const estado = {
  campana: null,     // {codigo, tenantId, nombre, apiUrl, marca, licencia}
  token: null,
  perfil: null,      // {id, nombre, rol, nivel, permisos, alcance, zonaIds...}
  conf: null,        // config.publica (marca, módulos, política, afiliaciones, firebase)
  dispositivo: '',
  enLinea: typeof navigator === 'undefined' ? true : navigator.onLine
};

export const bus = new EventTarget();
export function emitir(nombre, detalle) { bus.dispatchEvent(new CustomEvent(nombre, { detail: detalle })); }

export async function cargarEstado() {
  estado.campana = (await kvGet('campana')) || null;
  estado.token = (await kvGet('token')) || null;
  estado.perfil = (await kvGet('perfil')) || null;
  estado.conf = (await kvGet('conf')) || null;
  estado.dispositivo = (typeof navigator !== 'undefined' ? navigator.userAgent : 'node').substring(0, 180);
  return estado;
}

export async function guardar(clave, valor) {
  estado[clave] = valor;
  if (valor === null || valor === undefined) await kvDel(clave); else await kvSet(clave, valor);
}

export function moduloActivo(codigo) {
  const m = estado.conf && estado.conf.modulos;
  return !m || m[codigo] !== false;
}

export function puede(modulo, accion) {
  const p = (estado.perfil && estado.perfil.permisos) || [];
  return p.some((x) => x === '*' || x === modulo + '.*' || x === modulo + '.' + accion);
}
