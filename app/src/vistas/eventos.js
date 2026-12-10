/** Eventos: planificación, convocatoria segmentada por WhatsApp y control de asistencia (offline). */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt } from '../ui.js';
import { llamar } from '../api.js';
import { puede } from '../estado.js';
import { encolar } from '../sync.js';
import { obtenerUbicacion } from '../geo.js';
import { zonas as catZonas, opciones, nombreDe } from '../catalogos.js';

export async function render(cont) {
  const zs = await catZonas();
  const lista = h('div');
  const cargar = async () => {
    try {
      const ev = await llamar('eventos.listar', {});
      limpiar(lista, puede('eventos', 'crear') ? h('button', { class: 'primario', onclick: () => editar({}) }, '+ Evento') : null,
        tabla([{ titulo: 'Fecha', valor: (e) => fmt.fecha(e.fechaInicio) }, { titulo: 'Evento', valor: (e) => e.titulo }, { titulo: 'Lugar', valor: (e) => e.lugar },
          { titulo: 'Zona', valor: (e) => nombreDe(zs, e.zonaId) }, { titulo: 'Convocados / confirmados / asistentes', valor: (e) => e.resumen.convocados + ' / ' + e.resumen.confirmados + ' / ' + e.resumen.asistentes }], ev, abrir));
    } catch (e) { limpiar(lista, h('p', { class: 'error' }, e.message)); }
  };
  async function editar(e) {
    const f = formulario([{ nombre: 'titulo', etiqueta: 'Título', requerido: true }, { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: ['reunion', 'caravana', 'foro', 'capacitacion', 'puerta_a_puerta', 'otro'].map((x) => ({ valor: x, texto: x })) },
      { nombre: 'fechaInicio', etiqueta: 'Inicio', tipo: 'datetime-local', requerido: true }, { nombre: 'fechaFin', etiqueta: 'Fin', tipo: 'datetime-local' },
      { nombre: 'lugar', etiqueta: 'Lugar' }, { nombre: 'zonaId', etiqueta: 'Zona', tipo: 'select', opciones: opciones(zs) }, { nombre: 'aforo', etiqueta: 'Aforo', tipo: 'number' },
      { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' }], e);
    if (await modal('Evento', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
    try { await llamar('eventos.guardar', Object.assign({ id: e.id }, f.leer())); aviso('Evento guardado', 'ok'); cargar(); } catch (err) { errorAviso(err); }
  }
  async function abrir(e) {
    const cuerpo = h('div', null, h('p', null, fmt.fecha(e.fechaInicio) + ' · ' + (e.lugar || '')), h('p', null, e.descripcion || ''));
    const cedula = h('input', { inputmode: 'numeric', placeholder: 'Cédula del asistente' });
    if (puede('eventos', 'editar')) {
      cuerpo.append(h('h4', null, 'Registrar asistencia (funciona sin señal)'), h('div', { class: 'fila' }, cedula, h('button', { class: 'primario', onclick: async () => {
        if (!cedula.value) return;
        const pos = await obtenerUbicacion({ timeout: 5000 });
        await encolar('eventos.asistencia', { eventoId: e.id, documento: cedula.value, fecha: new Date().toISOString(), lat: pos && pos.lat, lng: pos && pos.lng }, 'Asistencia ' + cedula.value);
        aviso('Asistencia registrada', 'ok'); cedula.value = ''; cedula.focus();
      } }, 'Registrar')));
    }
    const acciones = [{ texto: 'Cerrar', valor: null }];
    if (puede('eventos', 'crear')) { acciones.unshift({ texto: 'Editar', valor: 'editar', clase: 'secundario' }); acciones.push({ texto: 'Convocar', valor: 'convocar' }); }
    const r = await modal(e.titulo, cuerpo, acciones);
    if (r === 'editar') editar(e);
    if (r === 'convocar') convocar(e);
  }
  async function convocar(e) {
    const f = formulario([{ nombre: 'zonas', etiqueta: 'Zonas (vacío = todas)', tipo: 'multiselect', opciones: opciones(zs) },
      { nombre: 'plantilla', etiqueta: 'Mensaje', tipo: 'textarea', defecto: 'Hola {primerNombre}, te invitamos a ' + e.titulo + ' el ' + fmt.fecha(e.fechaInicio) + ' en ' + (e.lugar || '') + '. ¿Nos acompañas?' }]);
    if (await modal('Convocar votantes', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Generar lista', valor: 'ok' }]) !== 'ok') return;
    try {
      const d = f.leer();
      const r = await llamar('eventos.convocar', { eventoId: e.id, segmento: { zonas: d.zonas }, plantilla: d.plantilla });
      modal('Convocatoria (' + r.enlaces.length + ')', h('div', null, h('p', { class: 'nota' }, 'Toque cada nombre: se abrirá WhatsApp con el mensaje listo para "Enviar".'),
        h('ul', { class: 'lista-envio' }, r.enlaces.filter((x) => x.whatsapp).map((x) => h('li', null, h('a', { href: x.whatsapp, target: '_blank', rel: 'noopener', onclick: (ev) => ev.target.classList.add('enviado') }, x.nombre))))));
      cargar();
    } catch (err) { errorAviso(err); }
  }
  cont.append(tarjeta(null, lista));
  cargar();
}
