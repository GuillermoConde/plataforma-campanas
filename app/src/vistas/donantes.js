/** Donantes: registro, segmentación automática por aporte y manual, historial de aportes. */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt } from '../ui.js';
import { llamar } from '../api.js';
import { puede, moduloActivo } from '../estado.js';
import { bloqueConsentimiento } from './consentimientoCorto.js';

const SEGMENTOS = ['mayor', 'medio', 'menor', 'prospecto'].map((s) => ({ valor: s, texto: s }));

export async function render(cont) {
  const filtros = formulario([{ nombre: 'texto', etiqueta: 'Buscar' }, { nombre: 'segmento', etiqueta: 'Segmento', tipo: 'select', opciones: SEGMENTOS, vacio: 'Todos' }]);
  const lista = h('div');
  const cargar = async () => {
    try {
      const r = await llamar('donantes.listar', Object.assign(filtros.leer(), { tamano: 200 }));
      limpiar(lista, tabla([{ titulo: 'Donante', valor: (d) => d.nombre }, { titulo: 'Documento', valor: (d) => d.documento }, { titulo: 'Tipo', valor: (d) => d.tipoPersona },
        { titulo: 'Total aportado', valor: (d) => fmt.moneda(d.totalAportado) }, { titulo: 'Segmento', valor: (d) => h('span', { class: 'chip' }, d.segmento || d.segmentoAuto) }], r.items, abrir));
    } catch (e) { limpiar(lista, h('p', { class: 'error' }, e.message)); }
  };
  async function editar(d) {
    const nuevo = !d.id;
    const f = formulario([{ nombre: 'tipoPersona', etiqueta: 'Tipo de persona', tipo: 'select', requerido: true, opciones: [{ valor: 'natural', texto: 'Natural' }, { valor: 'juridica', texto: 'Jurídica' }] },
      { nombre: 'documento', etiqueta: 'Cédula / NIT', requerido: true }, { nombre: 'nombre', etiqueta: 'Nombre / razón social', requerido: true },
      { nombre: 'telefono', etiqueta: 'Celular', tipo: 'tel' }, { nombre: 'email', etiqueta: 'Correo', tipo: 'email' }, { nombre: 'municipio', etiqueta: 'Municipio' },
      { nombre: 'segmento', etiqueta: 'Segmento manual (opcional)', tipo: 'select', opciones: SEGMENTOS }, { nombre: 'notas', etiqueta: 'Notas', tipo: 'textarea' }], d);
    const cons = nuevo ? bloqueConsentimiento() : null;
    if (await modal('Donante', h('div', null, f.el, cons ? cons.el : null), [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() && (!cons || cons.valido() || (aviso('Falta la autorización de datos', 'error'), false)) }]) !== 'ok') return;
    try { await llamar('donantes.guardar', Object.assign({ id: d.id }, f.leer(), cons ? { consentimiento: cons.valor() } : {})); aviso('Donante guardado', 'ok'); cargar(); } catch (e) { errorAviso(e); }
  }
  async function abrir(d) {
    let aportes = { items: [] };
    if (moduloActivo('recaudacion') && puede('recaudacion', 'ver')) { try { aportes = await llamar('recaudacion.aportes', { donanteId: d.id }); } catch (e) { /* */ } }
    const r = await modal(d.nombre, h('div', null, h('p', null, 'Total aportado: ', h('strong', null, fmt.moneda(d.totalAportado))),
      tabla([{ titulo: 'Fecha', valor: (a) => a.fecha }, { titulo: 'Tipo', valor: (a) => a.tipo }, { titulo: 'Valor', valor: (a) => fmt.moneda(a.valor) }, { titulo: 'Validado', valor: (a) => (a.validado ? '✓' : '—') }], aportes.items)),
    [{ texto: 'Cerrar', valor: null }, puede('donantes', 'editar') ? { texto: 'Editar', valor: 'editar', clase: 'secundario' } : null,
      puede('recaudacion', 'crear') ? { texto: 'Registrar aporte', valor: 'aporte' } : null].filter(Boolean));
    if (r === 'editar') editar(d);
    if (r === 'aporte') (await import('./recaudacion.js')).registrarAporte(d, cargar);
  }
  cont.append(tarjeta(null, h('div', { class: 'filtros' }, filtros.el, h('div', { class: 'acciones' }, h('button', { onclick: cargar }, 'Buscar'),
    puede('donantes', 'crear') ? h('button', { class: 'primario', onclick: () => editar({}) }, '+ Donante') : null)), lista));
  cargar();
}
