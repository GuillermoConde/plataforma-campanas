/** Mi perfil: datos, cambio de clave, ubicación compartida, sesiones y borrado local. */
import { h, tarjeta, aviso, errorAviso, confirmar } from '../ui.js';
import { llamar } from '../api.js';
import { estado, guardar } from '../estado.js';
import { pantallaCambioClave } from './acceso.js';
import { APP_VERSION, plataforma } from '../config.js';

export async function render(cont) {
  const p = estado.perfil;
  cont.append(tarjeta('Mis datos', h('p', null, h('strong', null, p.nombre), h('br'), p.email || '', ' ', p.telefono || '', h('br'), p.rolNombre + ' · nivel ' + p.nivel + ' · alcance: ' + p.alcance)));
  const claveCont = h('div');
  cont.append(tarjeta('Cambiar clave', claveCont));
  pantallaCambioClave(claveCont, false, async (token) => { await guardar('token', token); });
  const ubic = h('input', { type: 'checkbox', checked: p.compartirUbicacion });
  cont.append(tarjeta('Privacidad', h('label', { class: 'check' }, ubic, h('span', null, 'Compartir mi ubicación aproximada con la coordinación mientras uso la app')),
    h('button', { onclick: async () => {
      try { await llamar('sesion.aceptarPolitica', { version: estado.conf.politica.version, compartirUbicacion: ubic.checked }); p.compartirUbicacion = ubic.checked; await guardar('perfil', p); aviso('Preferencia guardada', 'ok'); } catch (e) { errorAviso(e); }
    } }, 'Guardar')));
  cont.append(tarjeta('Seguridad', h('button', { onclick: async () => {
    if (!await confirmar('Se cerrará la sesión en TODOS sus dispositivos.')) return;
    const { cerrarSesion } = await import('../main.js');
    cerrarSesion(false);
  } }, 'Cerrar sesión en todos los dispositivos'), ' ', h('button', { class: 'peligro', onclick: async () => {
    if (!await confirmar('Se borrarán los datos guardados en este dispositivo (incluidos pendientes no enviados). Úselo en equipos compartidos.')) return;
    const { cerrarSesion } = await import('../main.js');
    cerrarSesion(true);
  } }, 'Cerrar sesión y borrar datos de este equipo')));
  cont.append(h('p', { class: 'nota' }, 'Versión ' + APP_VERSION + ' · ' + plataforma()));
}
