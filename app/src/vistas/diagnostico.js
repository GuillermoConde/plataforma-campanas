/**
 * Prueba de conexión: mide cuánto tarda Google en responder sin abrir la hoja (salud)
 * y abriéndola (config.publica). Sirve para saber si la demora es de Google o de la hoja.
 */
import { h, limpiar } from '../ui.js';
import { estado } from '../estado.js';

async function medir(nombre, fn) {
  const t0 = performance.now();
  try {
    const r = await fn();
    return { nombre, ms: Math.round(performance.now() - t0), servidor: r && r.servidor && r.servidor.ms, ok: !!(r && r.ok) };
  } catch (e) {
    return { nombre, ms: Math.round(performance.now() - t0), error: String(e && e.message || e) };
  }
}

const conLimite = (url, op) => {
  const c = new AbortController();
  setTimeout(() => c.abort(), 90000);
  return fetch(url, Object.assign({ signal: c.signal, redirect: 'follow' }, op)).then((r) => r.json());
};

export async function pantallaDiagnostico(contenedor, alVolver) {
  const url = estado.campana && estado.campana.apiUrl;
  const tabla = h('tbody');
  const estadoTxt = h('p', null, 'Probando… no cierre esta pantalla (puede tardar hasta 2 minutos).');
  limpiar(contenedor, h('div', { class: 'acceso' },
    h('h1', null, 'Prueba de conexión'),
    h('p', null, 'Servidor: …' + String(url || '').slice(-14)),
    estadoTxt,
    h('table', null, h('thead', null, h('tr', null, h('th', null, 'Prueba'), h('th', null, 'Tiempo total'), h('th', null, 'Dentro del servidor'), h('th', null, 'Resultado'))), tabla),
    h('button', { class: 'enlace', onclick: alVolver }, 'Volver')));
  if (!url) { estadoTxt.textContent = 'No hay campaña seleccionada.'; return; }
  const pruebas = [
    ['1. Google, sin abrir la hoja', () => conLimite(url + '?accion=salud')],
    ['2. Google, sin abrir la hoja', () => conLimite(url + '?accion=salud')],
    ['3. Abriendo la hoja', () => conLimite(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ accion: 'config.publica', datos: {} }) })],
    ['4. Abriendo la hoja', () => conLimite(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ accion: 'config.publica', datos: {} }) })]
  ];
  for (const [nombre, fn] of pruebas) {
    const r = await medir(nombre, fn);
    tabla.append(h('tr', null, h('td', null, r.nombre), h('td', null, (r.ms / 1000).toFixed(1) + ' s'),
      h('td', null, r.servidor != null ? (r.servidor / 1000).toFixed(1) + ' s' : '—'),
      h('td', null, r.error ? 'Error: ' + r.error : (r.ok ? 'Bien' : 'Respondió'))));
  }
  estadoTxt.textContent = 'Listo. Tómele una foto a esta pantalla y envíela.';
}
