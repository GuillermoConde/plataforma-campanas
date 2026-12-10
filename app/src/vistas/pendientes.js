/** Operaciones guardadas en el celular pendientes de envío o con error. */
import { h, limpiar, tabla, aviso, fmt, confirmar } from '../ui.js';
import { colaListar } from '../almacen.js';
import { sincronizar, reintentar, descartar } from '../sync.js';
import { bus } from '../estado.js';

export async function render(cont) {
  const lista = h('div');
  const pintar = async () => {
    const items = await colaListar();
    limpiar(lista, h('div', { class: 'acciones' }, h('button', { class: 'primario', onclick: async () => { const n = await sincronizar({ forzar: true }); aviso(n + ' enviados', 'ok'); } }, '↑ Enviar ahora')),
      tabla([{ titulo: 'Creado', valor: (i) => fmt.fecha(i.creado) }, { titulo: 'Operación', valor: (i) => i.descripcion },
        { titulo: 'Estado', valor: (i) => h('span', { class: 'chip estado-' + (i.estado === 'error' ? 'rechazada' : 'pendiente') }, i.estado + (i.intentos ? ' (' + i.intentos + ' intentos)' : '')) },
        { titulo: 'Detalle', valor: (i) => i.mensaje || '' },
        { titulo: '', valor: (i) => h('span', null, i.estado === 'error' ? h('button', { onclick: () => reintentar(i).then(pintar) }, 'Reintentar') : null,
          h('button', { class: 'peligro', onclick: async () => { if (await confirmar('¿Descartar esta operación? Se perderá.')) { await descartar(i); pintar(); } } }, 'Descartar')) }], items),
      h('p', { class: 'nota' }, 'Los registros se guardan cifrados por el sistema del celular y se envían automáticamente al recuperar la conexión. No desinstale la app con pendientes.'));
  };
  const alCambiar = () => pintar();
  bus.addEventListener('cola', alCambiar);
  cont.append(lista);
  pintar();
  return () => bus.removeEventListener('cola', alCambiar);
}
