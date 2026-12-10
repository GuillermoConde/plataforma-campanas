/**
 * Marketing por WhatsApp y SMS 100% gratuito: la app arma listas segmentadas y
 * cada botón abre WhatsApp/SMS del celular del líder con el mensaje listo.
 * Solo incluye a quienes autorizaron recibir comunicaciones (Ley 1581).
 */
import { h, limpiar, tarjeta, tabla, formulario, aviso, errorAviso, fmt } from '../ui.js';
import { llamar } from '../api.js';
import { plataforma } from '../config.js';
import { zonas as catZonas, afiliaciones, puestos as catPuestos, opciones } from '../catalogos.js';

export async function render(cont) {
  const [zs, ps] = await Promise.all([catZonas(), catPuestos()]);
  const f = formulario([
    { nombre: 'nombre', etiqueta: 'Nombre de la difusión', requerido: true },
    { nombre: 'canal', etiqueta: 'Canal', tipo: 'select', requerido: true, vacio: false, opciones: [{ valor: 'whatsapp', texto: 'WhatsApp' }, { valor: 'sms', texto: 'SMS' }] },
    { nombre: 'plantilla', etiqueta: 'Mensaje', tipo: 'textarea', requerido: true, ayuda: 'Variables: {primerNombre} {nombre} {mesa} {puesto} {barrio}' },
    { tipo: 'titulo', etiqueta: 'Segmento' },
    { nombre: 'zonas', etiqueta: 'Zonas', tipo: 'multiselect', opciones: opciones(zs) },
    { nombre: 'afiliaciones', etiqueta: 'Afiliaciones', tipo: 'multiselect', opciones: opciones(afiliaciones(), 'codigo') },
    { nombre: 'puestos', etiqueta: 'Puestos', tipo: 'multiselect', opciones: opciones(ps, 'codigo', (p) => p.codigo + ' - ' + p.nombre) },
    { nombre: 'etiquetas', etiqueta: 'Etiquetas (coma)' },
    { nombre: 'edadMin', etiqueta: 'Edad mínima', tipo: 'number' }, { nombre: 'edadMax', etiqueta: 'Edad máxima', tipo: 'number' }
  ]);
  const conteo = h('p', { class: 'nota' });
  const listado = h('div');
  const historial = h('div');
  let campanaId = null, pagina = 1;
  const segmento = () => {
    const d = f.leer();
    return { zonas: d.zonas, afiliaciones: d.afiliaciones, puestos: d.puestos, etiquetas: d.etiquetas ? d.etiquetas.split(',').map((x) => x.trim()) : [], edadMin: d.edadMin || 0, edadMax: d.edadMax || 0 };
  };
  const previsualizar = async () => {
    try { const r = await llamar('marketing.previsualizar', { segmento: segmento() }); conteo.textContent = fmt.numero(r.registros) + ' destinatarios que autorizaron recibir mensajes'; } catch (e) { conteo.textContent = e.message; }
  };
  const generar = async () => {
    if (!f.validar()) return;
    const d = f.leer();
    try {
      const r = await llamar('marketing.generar', { nombre: d.nombre, canal: d.canal, plantilla: d.plantilla, segmento: segmento(), campanaId, pagina, tamano: 50, plataforma: plataforma() === 'ios' ? 'ios' : 'android' });
      campanaId = r.campanaId;
      const paginas = Math.max(1, Math.ceil(r.total / r.tamano));
      limpiar(listado, h('p', { class: 'nota' }, 'Toque "Enviar" en cada contacto: se abre ' + (d.canal === 'whatsapp' ? 'WhatsApp' : 'Mensajes') + ' con el texto listo. Página ' + pagina + ' de ' + paginas),
        h('ul', { class: 'lista-envio' }, r.items.map((x) => {
          const boton = h('a', { class: 'boton' + (x.enviado ? ' enviado' : ' primario'), href: x.enlace, target: '_blank', rel: 'noopener', onclick: () => {
            boton.classList.add('enviado'); boton.classList.remove('primario');
            llamar('marketing.registrarEnvio', { campanaId, votanteId: x.votanteId, canal: d.canal }).catch(() => {});
          } }, x.enviado ? 'Reenviar' : 'Enviar');
          return h('li', null, h('span', null, h('strong', null, x.nombre), h('br'), h('small', null, x.texto)), boton);
        })),
        h('div', { class: 'paginacion' }, h('button', { disabled: pagina <= 1, onclick: () => { pagina--; generar(); } }, '‹'), h('span', null, pagina + ' / ' + paginas),
          h('button', { disabled: pagina >= paginas, onclick: () => { pagina++; generar(); } }, '›')));
    } catch (e) { errorAviso(e); }
  };
  f.el.addEventListener('change', () => { campanaId = null; pagina = 1; previsualizar(); });
  cont.append(tarjeta('Nueva difusión', f.el, conteo, h('button', { class: 'primario', onclick: () => { pagina = 1; generar(); } }, 'Generar lista de envío')), listado, tarjeta('Difusiones anteriores', historial));
  previsualizar();
  try {
    const c = await llamar('marketing.campanas', {});
    limpiar(historial, tabla([{ titulo: 'Fecha', valor: (x) => fmt.fecha(x.creado) }, { titulo: 'Nombre', valor: (x) => x.nombre }, { titulo: 'Canal', valor: (x) => x.canal },
      { titulo: 'Enviados', valor: (x) => x.enviados + ' / ' + x.totalDestinatarios }], c));
  } catch (e) { /* */ }
}
