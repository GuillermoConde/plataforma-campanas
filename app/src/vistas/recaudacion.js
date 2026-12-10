/** Recaudación de fondos: tablero, metas, aportes y validación. */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt, barras, indicador } from '../ui.js';
import { llamar } from '../api.js';
import { puede } from '../estado.js';
import { comprimirImagen } from '../imagen.js';

export async function registrarAporte(donante, alTerminar) {
  const f = formulario([{ nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', requerido: true, opciones: [['dinero', 'Dinero'], ['especie', 'Especie'], ['credito', 'Crédito'], ['recursos_propios', 'Recursos propios']].map(([valor, texto]) => ({ valor, texto })) },
    { nombre: 'valor', etiqueta: 'Valor (COP)', tipo: 'number', requerido: true, atributos: { min: 1 } }, { nombre: 'fecha', etiqueta: 'Fecha', tipo: 'date', defecto: new Date().toISOString().substring(0, 10) },
    { nombre: 'medio', etiqueta: 'Medio (transferencia, efectivo…)' }, { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' }]);
  let soporte = '';
  const archivo = h('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: async () => { soporte = await comprimirImagen(archivo.files[0], 1600, 0.7); } });
  if (await modal('Aporte de ' + donante.nombre, h('div', null, f.el, h('label', { class: 'campo' }, h('span', null, 'Soporte (foto del recibo/consignación)'), archivo)),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Registrar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
  try {
    const r = await llamar('recaudacion.registrarAporte', Object.assign({ donanteId: donante.id, soporteBase64: soporte || undefined }, f.leer()));
    aviso('Aporte registrado', 'ok');
    if (r.alertaTope) aviso(r.alertaTope, 'error', 8000);
    if (alTerminar) alTerminar();
  } catch (e) { errorAviso(e); }
}

export async function render(cont) {
  const tablero = h('div'), aportes = h('div');
  cont.append(tarjeta('Resumen', tablero), tarjeta('Aportes recientes', aportes));
  const cargar = async () => {
    try {
      const r = await llamar('recaudacion.resumen', {});
      limpiar(tablero, h('div', { class: 'indicadores' }, indicador('Total recaudado', fmt.moneda(r.total)), indicador('Aportes', r.aportes), indicador('Por validar', r.pendientesValidar)),
        h('h4', null, 'Metas'), r.metas.length ? barras(r.metas.map((m) => ({ etiqueta: m.nombre + ' (' + m.porcentaje + '% de ' + fmt.moneda(m.meta) + ')', valor: m.recaudado })), { formato: fmt.moneda }) : h('p', { class: 'vacio' }, 'Sin metas'),
        h('h4', null, 'Por tipo'), barras(Object.entries(r.porTipo).map(([k, v]) => ({ etiqueta: k, valor: v })), { formato: fmt.moneda }),
        h('h4', null, 'Por mes'), barras(Object.entries(r.porMes).sort().map(([k, v]) => ({ etiqueta: k, valor: v })), { formato: fmt.moneda }),
        h('h4', null, 'Donantes por segmento'), barras(Object.entries(r.porSegmento).map(([k, v]) => ({ etiqueta: k, valor: v }))),
        puede('recaudacion', 'admin') ? h('button', { onclick: nuevaMeta }, '+ Meta de recaudación') : null);
      const a = await llamar('recaudacion.aportes', { tamano: 100 });
      limpiar(aportes, tabla([{ titulo: 'Fecha', valor: (x) => x.fecha }, { titulo: 'Donante', valor: (x) => x.donante }, { titulo: 'Tipo', valor: (x) => x.tipo },
        { titulo: 'Valor', valor: (x) => fmt.moneda(x.valor) },
        { titulo: 'Validado', valor: (x) => (x.validado ? '✓' : puede('recaudacion', 'admin') ? h('button', { onclick: async () => { await llamar('recaudacion.validarAporte', { id: x.id }); cargar(); } }, 'Validar') : '—') }], a.items));
    } catch (e) { errorAviso(e); }
  };
  async function nuevaMeta() {
    const f = formulario([{ nombre: 'nombre', etiqueta: 'Nombre', requerido: true }, { nombre: 'valorMeta', etiqueta: 'Valor meta (COP)', tipo: 'number', requerido: true },
      { nombre: 'fechaInicio', etiqueta: 'Desde', tipo: 'date' }, { nombre: 'fechaFin', etiqueta: 'Hasta', tipo: 'date' }]);
    if (await modal('Meta', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
    try { await llamar('recaudacion.guardarMeta', f.leer()); cargar(); } catch (e) { errorAviso(e); }
  }
  cargar();
}
