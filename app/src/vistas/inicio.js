/** Inicio: resumen personal (puntos, tareas, pendientes) y accesos rápidos. */
import { h, tarjeta, indicador, fmt, aviso, pedirTexto } from '../ui.js';
import { llamarConCache, llamar } from '../api.js';
import { estado, puede, moduloActivo } from '../estado.js';
import { colaContar } from '../almacen.js';
import { ir } from '../rutas.js';

export async function render(cont) {
  const p = estado.perfil;
  const marca = (estado.conf && estado.conf.marca) || {};
  if (marca.logo || marca.eslogan) {
    cont.append(h('div', { class: 'portada' },
      marca.logo ? h('img', { class: 'portada-logo', src: marca.logo, alt: 'Logo de la campaña' }) : null,
      marca.eslogan ? h('p', { class: 'portada-eslogan' }, marca.eslogan) : null));
  }
  cont.append(h('p', { class: 'saludo' }, 'Hola, ' + p.nombre.split(' ')[0] + '. ', h('span', { class: 'etiqueta' }, p.rolNombre)));
  const accesos = h('div', { class: 'accesos' });
  const agregar = (cond, texto, ruta) => { if (cond) accesos.append(h('button', { class: 'acceso-rapido', onclick: () => ir(ruta) }, texto)); };
  agregar(puede('votantes', 'crear') && moduloActivo('votantes'), '➕ Registrar votante', 'registrar');
  agregar(puede('diae', 'crear') && moduloActivo('diae'), '✅ Día "E"', 'diae');
  agregar(puede('chat', 'ver') && moduloActivo('chat'), '💬 Chat', 'chat');
  agregar(puede('mapa', 'ver') && moduloActivo('mapa'), '🗺️ Mapa', 'mapa');
  cont.append(accesos);

  const cola = await colaContar();
  if (cola.pendientes || cola.errores) {
    cont.append(tarjeta('Pendientes de envío', h('p', null, cola.pendientes + ' pendientes, ' + cola.errores + ' con error. '), h('button', { onclick: () => ir('pendientes') }, 'Ver')));
  }

  if (moduloActivo('gamificacion') && puede('gamificacion', 'ver')) {
    try {
      const r = (await llamarConCache('gamificacion.miResumen')).datos;
      cont.append(tarjeta('Mis logros', h('div', { class: 'indicadores' },
        indicador('Puntos', fmt.numero(r.metricas.puntos)), indicador('Registros', r.metricas.registros), indicador('Tareas aprobadas', r.metricas.tareas)),
      h('div', { class: 'insignias' }, r.catalogo.filter((i) => r.insignias.includes(i.codigo)).map((i) => h('span', { class: 'insignia', title: i.descripcion }, i.icono + ' ' + i.nombre)))));
    } catch (e) { /* sin datos */ }
  }

  if (moduloActivo('territorio') && puede('territorio', 'ver')) {
    try {
      const tareas = (await llamarConCache('tareas.listar', { mias: true })).datos.filter((t) => ['pendiente', 'rechazada'].includes(t.estado));
      cont.append(tarjeta('Mis tareas', tareas.length ? h('ul', { class: 'lista' }, tareas.map((t) => h('li', null,
        h('strong', null, t.titulo), ' ', t.fechaLimite ? h('small', null, 'vence ' + fmt.dia(t.fechaLimite)) : null,
        h('button', { class: 'secundario', onclick: async () => {
          const ev = await pedirTexto('Reportar tarea', '¿Qué hizo? (evidencia breve)');
          if (ev === null) return;
          try { await llamar('tareas.reportar', { id: t.id, evidencia: ev }); aviso('Tarea reportada a su coordinador', 'ok'); ir('inicio'); } catch (e) { aviso(e.message, 'error'); }
        } }, 'Reportar cumplida')))) : h('p', { class: 'vacio' }, 'No tiene tareas pendientes.')));
    } catch (e) { /* */ }
  }
}
