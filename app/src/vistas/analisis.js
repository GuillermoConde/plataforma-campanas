/** Análisis: indicadores de avance de la campaña en tiempo real. */
import { h, limpiar, tarjeta, indicador, barras, fmt, tabla } from '../ui.js';
import { llamar } from '../api.js';
import { afiliaciones } from '../catalogos.js';

export async function render(cont) {
  const cuerpo = h('div');
  cont.append(h('button', { onclick: () => cargar() }, '↻ Actualizar'), cuerpo);
  const cargar = async () => {
    limpiar(cuerpo, h('p', { class: 'cargando' }, 'Calculando…'));
    try {
      const t = await llamar('analisis.tablero', {});
      const afis = afiliaciones();
      const pct = (n) => (t.totalVotantes ? Math.round(100 * n / t.totalVotantes) + '%' : '—');
      limpiar(cuerpo,
        h('div', { class: 'indicadores' }, indicador('Votantes registrados', fmt.numero(t.totalVotantes)),
          indicador('Avance de meta', t.avanceMeta === null ? '—' : t.avanceMeta + '%', 'Meta ' + fmt.numero(t.metaTotal)),
          indicador('Equipo activo', fmt.numero(t.equipo.usuariosActivos))),
        tarjeta('Calidad de la base', h('div', { class: 'indicadores' }, indicador('Con celular', pct(t.calidad.conTelefono)), indicador('Con GPS', pct(t.calidad.conGps)),
          indicador('Con mesa', pct(t.calidad.conMesa)), indicador('Aceptan mensajes', pct(t.calidad.aceptanComunicaciones)))),
        tarjeta('Registros por día (últimos 30)', barras(Object.entries(t.porDia).sort().map(([d, n]) => ({ etiqueta: d.substring(5), valor: n })))),
        tarjeta('Por afiliación', barras(Object.entries(t.porAfiliacion).map(([k, n]) => { const a = afis.find((x) => x.codigo === k); return { etiqueta: a ? a.nombre : k, valor: n, color: a && a.color }; }))),
        tarjeta('Por zona', tabla([{ titulo: 'Zona', valor: (z) => z.nombre }, { titulo: 'Registrados', valor: (z) => fmt.numero(z.registrados) }, { titulo: 'Meta', valor: (z) => fmt.numero(z.meta) },
          { titulo: '%', valor: (z) => (z.meta ? Math.round(100 * z.registrados / z.meta) + '%' : '—') }], t.porZona)),
        tarjeta('Top registradores', tabla([{ titulo: '#', valor: (x) => t.topRegistradores.indexOf(x) + 1 }, { titulo: 'Integrante', valor: (x) => x.nombre }, { titulo: 'Registros', valor: (x) => x.registros }], t.topRegistradores)),
        tarjeta('Tareas', barras(Object.entries(t.tareas).map(([k, n]) => ({ etiqueta: k, valor: n })))),
        h('small', null, 'Generado ' + fmt.fecha(t.generado)));
    } catch (e) { limpiar(cuerpo, h('p', { class: 'error' }, e.message)); }
  };
  cargar();
}
