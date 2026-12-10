/** Puntos, insignias, ranking y reconocimientos. */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt, indicador } from '../ui.js';
import { llamar } from '../api.js';
import { puede } from '../estado.js';
import { equipo as catEquipo, opciones } from '../catalogos.js';

export async function render(cont) {
  const mio = h('div'), ranking = h('div');
  cont.append(tarjeta('Mis logros', mio), tarjeta('Ranking', ranking));
  try {
    const r = await llamar('gamificacion.miResumen', {});
    limpiar(mio, h('div', { class: 'indicadores' }, indicador('Puntos', fmt.numero(r.metricas.puntos)), indicador('Registros', r.metricas.registros), indicador('Tareas', r.metricas.tareas), indicador('Actas', r.metricas.actas)),
      h('div', { class: 'insignias' }, r.catalogo.map((i) => h('span', { class: 'insignia' + (r.insignias.includes(i.codigo) ? ' ganada' : ''), title: i.descripcion }, i.icono + ' ' + i.nombre))),
      h('h4', null, 'Últimos puntos'), tabla([{ titulo: 'Fecha', valor: (p) => fmt.fecha(p.fecha) }, { titulo: 'Motivo', valor: (p) => p.motivo }, { titulo: 'Puntos', valor: (p) => '+' + p.puntos }], r.historial));
  } catch (e) { limpiar(mio, h('p', { class: 'error' }, e.message)); }
  const ambito = h('select', null, h('option', { value: '' }, 'Toda la campaña'), h('option', { value: 'equipo' }, 'Mi equipo'), h('option', { value: 'equipos' }, 'Entre equipos (por líder)'));
  const cargarRanking = async () => {
    try {
      const r = await llamar('gamificacion.ranking', { ambito: ambito.value });
      const medalla = { titulo: '#', valor: (x) => (x.posicion <= 3 ? ['🥇', '🥈', '🥉'][x.posicion - 1] : x.posicion) };
      const columnas = ambito.value === 'equipos'
        ? [medalla, { titulo: 'Equipo de', valor: (x) => x.nombre }, { titulo: 'Integrantes', valor: (x) => x.integrantes }, { titulo: 'Puntos', valor: (x) => fmt.numero(x.puntos) }, { titulo: 'Promedio', valor: (x) => fmt.numero(x.promedio) }]
        : [medalla, { titulo: 'Integrante', valor: (x) => x.nombre }, { titulo: 'Puntos', valor: (x) => fmt.numero(x.puntos) }, { titulo: 'Insignias', valor: (x) => x.insignias.length }];
      limpiar(ranking, ambito, tabla(columnas, r),
      puede('gamificacion', 'crear') ? h('button', { class: 'primario', onclick: reconocer }, '🏅 Reconocer a alguien de mi equipo') : null);
    } catch (e) { limpiar(ranking, h('p', { class: 'error' }, e.message)); }
  };
  ambito.addEventListener('change', cargarRanking);
  async function reconocer() {
    const eq = await catEquipo();
    const f = formulario([{ nombre: 'usuarioId', etiqueta: 'Integrante', tipo: 'select', requerido: true, opciones: opciones(eq) },
      { nombre: 'puntos', etiqueta: 'Puntos (1-500)', tipo: 'number', requerido: true, defecto: 50 }, { nombre: 'motivo', etiqueta: 'Motivo', requerido: true }]);
    if (await modal('Reconocimiento', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Otorgar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
    try { await llamar('gamificacion.reconocer', f.leer()); aviso('Reconocimiento otorgado', 'ok'); cargarRanking(); } catch (e) { errorAviso(e); }
  }
  cargarRanking();
}
