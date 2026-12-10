/** Directorio de contactos y red de voluntarios. */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso } from '../ui.js';
import { llamar } from '../api.js';
import { puede } from '../estado.js';
import { zonas as catZonas, opciones, nombreDe } from '../catalogos.js';
import { bloqueConsentimiento } from './consentimientoCorto.js';

const TIPOS = [['voluntario', 'Voluntario'], ['aliado', 'Aliado'], ['lider_comunitario', 'Líder comunitario'], ['medio', 'Medio de comunicación'], ['proveedor', 'Proveedor'], ['otro', 'Otro']].map(([valor, texto]) => ({ valor, texto }));

export async function render(cont) {
  const zs = await catZonas();
  const filtros = formulario([{ nombre: 'texto', etiqueta: 'Buscar' }, { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: TIPOS, vacio: 'Todos' }, { nombre: 'habilidad', etiqueta: 'Habilidad' }]);
  const lista = h('div');
  const cargar = async () => {
    try {
      const r = await llamar('contactos.listar', Object.assign(filtros.leer(), { tamano: 200 }));
      limpiar(lista, h('p', { class: 'nota' }, r.total + ' contactos'), tabla([
        { titulo: 'Nombre', valor: (c) => c.nombres + ' ' + c.apellidos }, { titulo: 'Tipo', valor: (c) => (TIPOS.find((t) => t.valor === c.tipo) || {}).texto },
        { titulo: 'Organización', valor: (c) => c.organizacion }, { titulo: 'Zona', valor: (c) => nombreDe(zs, c.zonaId) },
        { titulo: 'Habilidades', valor: (c) => c.habilidades }, { titulo: 'Celular', valor: (c) => c.telefono ? h('a', { href: 'tel:+' + c.telefono }, c.telefono.substring(2)) : '' }
      ], r.items, puede('contactos', 'editar') ? editar : null));
    } catch (e) { limpiar(lista, h('p', { class: 'error' }, e.message)); }
  };
  async function editar(c) {
    const nuevo = !c || !c.id;
    const f = formulario([
      { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', requerido: true, opciones: TIPOS }, { nombre: 'nombres', etiqueta: 'Nombres', requerido: true },
      { nombre: 'apellidos', etiqueta: 'Apellidos' }, { nombre: 'documento', etiqueta: 'Documento' }, { nombre: 'telefono', etiqueta: 'Celular', tipo: 'tel' },
      { nombre: 'email', etiqueta: 'Correo', tipo: 'email' }, { nombre: 'organizacion', etiqueta: 'Organización' },
      { nombre: 'zonaId', etiqueta: 'Zona', tipo: 'select', opciones: opciones(zs) }, { nombre: 'habilidades', etiqueta: 'Habilidades (coma)', ayuda: 'transporte, redes sociales, logística, abogado…' },
      { nombre: 'disponibilidad', etiqueta: 'Disponibilidad' }, { nombre: 'notas', etiqueta: 'Notas', tipo: 'textarea' }
    ], c || {});
    const cons = nuevo ? bloqueConsentimiento() : null;
    const r = await modal(nuevo ? 'Nuevo contacto' : 'Contacto', h('div', null, f.el, cons ? cons.el : null),
      [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() && (!cons || cons.valido() || (aviso('Falta la autorización de datos', 'error'), false)) }]);
    if (r !== 'ok') return;
    try { await llamar('contactos.guardar', Object.assign({ id: c && c.id }, f.leer(), cons ? { consentimiento: cons.valor() } : {})); aviso('Contacto guardado', 'ok'); cargar(); } catch (e) { errorAviso(e); }
  }
  cont.append(tarjeta(null, h('div', { class: 'filtros' }, filtros.el, h('div', { class: 'acciones' }, h('button', { onclick: cargar }, 'Buscar'),
    puede('contactos', 'crear') ? h('button', { class: 'primario', onclick: () => editar(null) }, '+ Contacto') : null)), lista));
  cargar();
}
