/**
 * Chat interno: comunicados de coordinación (jerarquía), pares, equipo, zona,
 * mensajes directos y buzón de mensajes por ubicación.
 * Tiempo real con Firebase; si no está configurado, consulta periódica a Sheets.
 */
import { h, limpiar, aviso, errorAviso, fmt, formulario, modal } from '../ui.js';
import { llamar } from '../api.js';
import { estado } from '../estado.js';
import { conectar, escucharCanal, enviarMensaje, escucharBuzon } from '../tiempoReal.js';
import { equipo as catEquipo } from '../catalogos.js';

export async function render(cont) {
  let canales;
  try { canales = await llamar('chat.canales', {}); } catch (e) { cont.append(h('p', { class: 'error' }, e.message)); return; }
  const rt = await conectar().catch(() => null);
  const lista = h('div', { class: 'canales' });
  const mensajes = h('div', { class: 'mensajes', 'aria-live': 'polite' });
  const entrada = h('textarea', { rows: 2, placeholder: 'Escriba un mensaje…', maxlength: 2000 });
  const enviar = h('button', { class: 'primario' }, 'Enviar');
  const zonaEscritura = h('div', { class: 'escribir' }, entrada, enviar);
  cont.append(h('p', { class: 'nota' }, rt ? '● Tiempo real activo' : '○ Modo básico (sin Firebase): los mensajes se actualizan cada 15 segundos'),
    h('div', { class: 'chat' }, lista, h('div', { class: 'conversacion' }, mensajes, zonaEscritura)));

  let actual = null, cancelar = null, intervalo = null;

  const pintar = (items) => {
    limpiar(mensajes, items.map((m) => h('div', { class: 'mensaje' + (String(m.autorId).endsWith(estado.perfil.id) ? ' propio' : '') },
      h('strong', null, m.autorNombre), h('p', null, m.texto), h('small', null, fmt.fecha(m.creado)))));
    mensajes.scrollTop = mensajes.scrollHeight;
  };

  const abrir = async (canal) => {
    actual = canal;
    if (cancelar) { cancelar(); cancelar = null; }
    clearInterval(intervalo);
    lista.querySelectorAll('button').forEach((b) => b.classList.toggle('activo', b.dataset.id === canal.id));
    zonaEscritura.style.display = canal.puedeEscribir === false ? 'none' : '';
    limpiar(mensajes, h('p', { class: 'cargando' }, 'Cargando…'));
    if (canal.id === 'buzon') {
      if (rt) cancelar = await escucharBuzon(pintar);
      else { const cargar = () => llamar('chat.bandeja', {}).then(pintar).catch(() => {}); cargar(); intervalo = setInterval(cargar, 15000); }
      return;
    }
    if (rt) {
      cancelar = await escucharCanal(canal.id, pintar);
    } else {
      const cargar = () => llamar('chat.listar', { canal: canal.id }).then(pintar).catch((e) => limpiar(mensajes, h('p', { class: 'error' }, e.message)));
      cargar();
      intervalo = setInterval(cargar, 15000);
    }
  };

  enviar.addEventListener('click', async () => {
    const texto = entrada.value.trim();
    if (!texto || !actual) return;
    enviar.disabled = true;
    try {
      if (rt) await enviarMensaje(actual.id, texto, estado.perfil.nombre);
      else { await llamar('chat.enviar', { canal: actual.id, texto }); abrir(actual); }
      entrada.value = '';
    } catch (e) { errorAviso(e); } finally { enviar.disabled = false; }
  });
  entrada.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar.click(); } });

  const todos = canales.concat([{ id: 'buzon', nombre: '📍 Mensajes por ubicación', puedeEscribir: false }]);
  limpiar(lista, todos.map((c) => h('button', { 'data-id': c.id, onclick: () => abrir(c) }, c.nombre)),
    h('button', { class: 'secundario', onclick: async () => {
      const u = (await catEquipo()).filter((x) => x.id !== estado.perfil.id);
      const f = formulario([{ nombre: 'para', etiqueta: 'Escribir a', tipo: 'select', requerido: true, opciones: u.map((x) => ({ valor: x.id, texto: x.nombre })) }]);
      if (await modal('Mensaje directo', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Abrir', valor: 'ok' }]) !== 'ok') return;
      const para = f.leer().para;
      const id = 'dm_' + [estado.perfil.id, para].sort().join('__');
      const nombre = (u.find((x) => x.id === para) || {}).nombre;
      const c = { id, nombre: '✉ ' + nombre, puedeEscribir: true };
      lista.insertBefore(h('button', { 'data-id': id, onclick: () => abrir(c) }, c.nombre), lista.lastChild);
      abrir(c);
    } }, '✉ Mensaje directo'));
  abrir(todos[0]);
  return () => { if (cancelar) cancelar(); clearInterval(intervalo); };
}
