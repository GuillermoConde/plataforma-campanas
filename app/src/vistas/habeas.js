/** Habeas Data: solicitudes de titulares (consulta, rectificación, supresión, revocatoria). */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt, confirmar } from '../ui.js';
import { llamar } from '../api.js';
import { estado, puede } from '../estado.js';

const TIPOS = [['consulta', 'Consulta'], ['actualizacion', 'Actualización'], ['rectificacion', 'Rectificación'], ['supresion', 'Supresión'], ['revocatoria', 'Revocatoria']].map(([valor, texto]) => ({ valor, texto }));

export async function render(cont) {
  const lista = h('div');
  const urlPublica = estado.campana.apiUrl + '?habeas=1';
  cont.append(h('p', { class: 'nota' }, 'Formulario público para titulares: ', h('a', { href: urlPublica, target: '_blank', rel: 'noopener' }, urlPublica)),
    tarjeta(null, h('button', { class: 'primario', onclick: radicar }, '+ Radicar solicitud'), lista));
  const cargar = async () => {
    try {
      const s = await llamar('habeas.listar', {});
      limpiar(lista, tabla([{ titulo: 'Radicado', valor: (x) => fmt.fecha(x.fechaRadicado) }, { titulo: 'Tipo', valor: (x) => x.tipo }, { titulo: 'Documento', valor: (x) => x.documento },
        { titulo: 'Estado', valor: (x) => h('span', { class: 'chip' + (x.vencida ? ' estado-rechazada' : '') }, x.estado + (x.vencida ? ' (VENCIDA)' : '')) }, { titulo: 'Límite', valor: (x) => x.fechaLimite }], s, abrir));
    } catch (e) { limpiar(lista, h('p', { class: 'error' }, e.message)); }
  };
  async function radicar() {
    const f = formulario([{ nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', requerido: true, opciones: TIPOS }, { nombre: 'documento', etiqueta: 'Cédula del titular', requerido: true },
      { nombre: 'nombre', etiqueta: 'Nombre' }, { nombre: 'contacto', etiqueta: 'Correo o celular para responder', requerido: true }, { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' }]);
    if (await modal('Radicar solicitud', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Radicar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
    try { const r = await llamar('habeas.radicar', f.leer()); aviso('Radicada. Responder antes de ' + r.fechaLimite, 'ok'); cargar(); } catch (e) { errorAviso(e); }
  }
  async function abrir(s) {
    const datos = h('div');
    const acciones = [{ texto: 'Cerrar', valor: null }, { texto: 'Ver datos del titular', valor: 'ver', clase: 'secundario' }];
    if (puede('habeas', 'editar')) acciones.push({ texto: 'Responder', valor: 'responder' });
    if (puede('habeas', 'admin') && ['supresion', 'revocatoria'].includes(s.tipo) && s.estado !== 'resuelta') acciones.push({ texto: 'Suprimir datos', valor: 'suprimir', clase: 'peligro' });
    const r = await modal('Solicitud ' + s.tipo, h('div', null, h('p', null, s.descripcion || ''), h('p', null, 'Contacto: ' + s.contacto), s.respuesta ? h('p', null, 'Respuesta: ' + s.respuesta) : null, datos), acciones);
    try {
      if (r === 'ver') {
        const d = await llamar('habeas.datosTitular', { documento: s.documento });
        modal('Datos del titular ' + s.documento, h('pre', { class: 'json' }, JSON.stringify(d, null, 2)));
      } else if (r === 'responder') {
        const f = formulario([{ nombre: 'respuesta', etiqueta: 'Respuesta al titular', tipo: 'textarea', requerido: true }]);
        if (await modal('Responder', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) === 'ok') {
          await llamar('habeas.responder', { id: s.id, respuesta: f.leer().respuesta, estado: 'resuelta' }); cargar();
        }
      } else if (r === 'suprimir') {
        if (!await confirmar('Se anonimizarán TODOS los registros de la cédula ' + s.documento + '. Esta acción no se puede deshacer. ¿Continuar?')) return;
        const x = await llamar('habeas.suprimir', { documento: s.documento, solicitudId: s.id });
        aviso(x.registros + ' registros suprimidos', 'ok'); cargar();
      }
    } catch (e) { errorAviso(e); }
  }
  cargar();
}
