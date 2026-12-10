/** Auditoría: quién consultó o exportó datos personales, y verificación de integridad. */
import { h, limpiar, tarjeta, tabla, formulario, aviso, errorAviso, fmt } from '../ui.js';
import { llamar } from '../api.js';
import { puede } from '../estado.js';

export async function render(cont) {
  const f = formulario([{ nombre: 'accion', etiqueta: 'Acción contiene', ayuda: 'p.ej. exportar, listar, login' }, { nombre: 'desde', etiqueta: 'Desde', tipo: 'date' }, { nombre: 'hasta', etiqueta: 'Hasta', tipo: 'date' }]);
  const lista = h('div');
  let pagina = 1;
  const cargar = async () => {
    try {
      const r = await llamar('auditoria.listar', Object.assign(f.leer(), { pagina, tamano: 100 }));
      limpiar(lista, h('p', { class: 'nota' }, fmt.numero(r.total) + ' eventos'), tabla([
        { titulo: 'Fecha', valor: (a) => fmt.fecha(a.fecha) }, { titulo: 'Usuario', valor: (a) => a.email || a.usuarioId }, { titulo: 'Rol', valor: (a) => a.rol },
        { titulo: 'Acción', valor: (a) => h('span', { class: 'chip' + (/exportar/.test(a.accion) ? ' estado-reportada' : '') }, a.accion) }, { titulo: 'Registros', valor: (a) => a.registros },
        { titulo: 'Detalle', valor: (a) => h('small', null, a.detalle) }
      ], r.items),
      h('div', { class: 'paginacion' }, h('button', { disabled: pagina <= 1, onclick: () => { pagina--; cargar(); } }, '‹'), h('span', null, 'Página ' + pagina), h('button', { disabled: pagina * r.tamano >= r.total, onclick: () => { pagina++; cargar(); } }, '›')));
    } catch (e) { limpiar(lista, h('p', { class: 'error' }, e.message)); }
  };
  const acciones = h('div', { class: 'acciones' }, h('button', { class: 'primario', onclick: () => { pagina = 1; cargar(); } }, 'Filtrar'));
  if (puede('auditoria', 'admin')) acciones.append(h('button', { onclick: async () => {
    try { const v = await llamar('auditoria.verificar', {}); aviso(v.integra ? '✓ Registro íntegro (' + v.filas + ' eventos)' : '✗ ALERTA: ' + v.motivo + (v.fila ? ' (fila ' + v.fila + ')' : ''), v.integra ? 'ok' : 'error', 8000); } catch (e) { errorAviso(e); }
  } }, '🔐 Verificar integridad'));
  cont.append(tarjeta(null, h('div', { class: 'filtros' }, f.el, acciones), lista));
  cargar();
}
