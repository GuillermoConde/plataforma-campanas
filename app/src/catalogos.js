/** Catálogos usados en formularios (con respaldo offline). */
import { llamarConCache } from './api.js';
import { estado } from './estado.js';

const memoria = {};

export async function catalogo(accion, datos = {}) {
  const k = accion + JSON.stringify(datos);
  if (memoria[k]) return memoria[k];
  try {
    const r = await llamarConCache(accion, datos);
    memoria[k] = r.datos;
    setTimeout(() => { delete memoria[k]; }, 5 * 60 * 1000);
    return r.datos;
  } catch (e) {
    return [];
  }
}

export const puestos = () => catalogo('territorio.puestos');
export const zonas = () => catalogo('territorio.zonas');
export const roles = () => catalogo('roles.listar');
export const equipo = () => catalogo('equipo.listar');

export function afiliaciones() { return (estado.conf && estado.conf.afiliaciones) || []; }

export function opciones(lista, valor = 'id', texto = 'nombre') {
  return (lista || []).map((x) => ({ valor: x[valor], texto: typeof texto === 'function' ? texto(x) : x[texto] }));
}

export function nombreDe(lista, id, campo = 'nombre') {
  const x = (lista || []).find((i) => i.id === id || i.codigo === id);
  return x ? x[campo] : (id || '');
}
