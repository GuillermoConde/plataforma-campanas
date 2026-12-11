/**
 * Arranque de la aplicación única multicliente.
 *  1. ¿Hay campaña elegida? Si no, pide el código de campaña (resuelto por el servidor central).
 *  2. Aplica la marca blanca (logo, colores) de esa campaña.
 *  3. Inicio de sesión → cambio de clave temporal → aceptación de política de datos.
 *  4. Menú según módulos habilitados y permisos del rol.
 */
import 'leaflet/dist/leaflet.css';
import './estilos.css';
import { estado, cargarEstado, guardar, bus } from './estado.js';
import { llamar, llamarConCache, esErrorDeRed } from './api.js';
import { aplicarTema } from './tema.js';
import { h, limpiar, aviso, errorAviso } from './ui.js';
import { RUTAS, rutasVisibles, rutaPermitida, leerHash, ir } from './rutas.js';
import { iniciarSync, sincronizar } from './sync.js';
import { registrarServiceWorker, revisarVersionNativa } from './actualizaciones.js';
import { pantallaCodigo, pantallaLogin, pantallaCambioClave, pantallaPolitica } from './vistas/acceso.js';
import { borrarTodo } from './almacen.js';
import { desconectar } from './tiempoReal.js';
import { APP_VERSION, CODIGO_FIJO } from './config.js';

const app = document.getElementById('app');
let limpiezaVista = null;
let contadorCola = { pendientes: 0, errores: 0 };

async function refrescarConfiguracion() {
  try {
    const r = await llamarConCache('config.publica', {});
    await guardar('conf', r.datos);
  } catch (e) { if (!estado.conf) throw e; }
  aplicarTema(Object.assign({}, estado.campana && estado.campana.marca, estado.conf && estado.conf.marca));
  document.title = (estado.conf && estado.conf.campana && estado.conf.campana.nombre) || 'Campaña';
}

async function refrescarPerfil() {
  try {
    const p = await llamar('sesion.perfil', {}, { reintentos: 1 });
    await guardar('perfil', p);
  } catch (e) {
    if (!esErrorDeRed(e) && e.codigo !== 'DEBE_CAMBIAR_CLAVE') throw e;
  }
}

export async function cerrarSesion(borrarDatos) {
  try { await llamar('sesion.cerrarTodas', {}, { reintentos: 0 }); } catch (e) { /* offline */ }
  desconectar();
  if (borrarDatos) await borrarTodo();
  await guardar('token', null);
  await guardar('perfil', null);
  iniciar();
}

/** Mientras se espera al servidor se muestra cuánto lleva y qué hacer, en vez de un "Cargando…" mudo. */
let relojEspera = null;
function pantallaEspera() {
  clearInterval(relojEspera);
  const inicio = Date.now();
  const seg = h('span', null, '0');
  const ayuda = h('p', { class: 'nota oculto' },
    'El servidor de Google de la campaña está tardando más de lo normal. Revise su conexión a internet. ',
    h('button', { onclick: () => location.reload() }, 'Reintentar'));
  limpiar(app, h('div', { class: 'cargando-inicial' }, h('p', null, 'Conectando con el servidor de la campaña… ', seg, ' s'), ayuda));
  relojEspera = setInterval(() => {
    if (!seg.isConnected) return clearInterval(relojEspera);
    const s = Math.round((Date.now() - inicio) / 1000);
    seg.textContent = String(s);
    if (s >= 15) ayuda.classList.remove('oculto');
  }, 1000);
}

async function iniciar() {
  await cargarEstado();
  if (!estado.campana) {
    aplicarTema(null);
    return pantallaCodigo(app, CODIGO_FIJO, async (campana) => { await guardar('campana', campana); iniciar(); });
  }
  aplicarTema(Object.assign({}, estado.campana.marca, estado.conf && estado.conf.marca));
  if (location.hash === '#prueba') {
    const { pantallaDiagnostico } = await import('./vistas/diagnostico.js');
    return pantallaDiagnostico(app, () => { location.hash = ''; iniciar(); });
  }
  pantallaEspera();
  // Arranque rápido: con sesión y datos guardados se muestra la app YA y se actualiza por detrás
  // (cada consulta a Apps Script tarda 1–10 s; antes la pantalla quedaba en "Cargando…").
  if (estado.token && estado.conf && estado.perfil && !estado.perfil.debeCambiarClave &&
      estado.perfil.consentimientoVersion === (estado.conf.politica && estado.conf.politica.version)) {
    montarShell();
    actualizarPorDetras();
    return;
  }
  try { await refrescarConfiguracion(); } catch (e) { errorAviso(e); }
  if (!estado.token) {
    return pantallaLogin(app, async (r) => {
      await guardar('token', r.token);
      await guardar('perfil', r.usuario);
      iniciar();
    }, async () => { await guardar('campana', null); await guardar('conf', null); iniciar(); });
  }
  await refrescarPerfil();
  if (estado.perfil && estado.perfil.debeCambiarClave) {
    return pantallaCambioClave(app, true, async (token) => { await guardar('token', token); iniciar(); });
  }
  if (estado.perfil && estado.conf && estado.perfil.consentimientoVersion !== estado.conf.politica.version && navigator.onLine) {
    return pantallaPolitica(app, async () => { await refrescarPerfil(); iniciar(); });
  }
  montarShell();
}

/** Huella de lo que cambia el menú o exige otra pantalla: si cambia tras actualizar, se rearma la app. */
function huellaSesion() {
  const p = estado.perfil || {}, c = estado.conf || {};
  return JSON.stringify([p.rol, p.permisos, p.alcance, p.puestoAsignado, p.debeCambiarClave, p.consentimientoVersion,
    c.modulos, c.politica && c.politica.version, c.campana && c.campana.nombre, c.marca && c.marca.logo]);
}

async function actualizarPorDetras() {
  const antes = huellaSesion();
  try {
    await Promise.all([refrescarConfiguracion(), refrescarPerfil()]);
  } catch (e) {
    if (e && e.codigo === 'SESION') return cerrarSesion(false);
    if (!esErrorDeRed(e)) errorAviso(e);
    return;
  }
  if (huellaSesion() !== antes) iniciar();
}

function montarShell() {
  const marca = (estado.conf && estado.conf.marca) || {};
  const nombre = (estado.conf && estado.conf.campana && estado.conf.campana.nombre) || estado.campana.nombre;
  const indicador = h('button', { class: 'indicador-sync', title: 'Pendientes de envío', onclick: () => ir('pendientes') });
  const estadoRed = h('span', { class: 'estado-red' });
  const menu = h('nav', { class: 'menu', 'aria-label': 'Menú principal' });
  const contenido = h('main', { class: 'contenido', id: 'contenido', tabindex: '-1' });
  const licencia = h('div', { class: 'licencia' });
  const botonMenu = h('button', { class: 'boton-menu', 'aria-label': 'Abrir menú', onclick: () => document.body.classList.toggle('menu-abierto') }, '☰');

  limpiar(app,
    h('header', { class: 'cabecera' }, botonMenu,
      marca.logo ? h('img', { class: 'logo', src: marca.logo, alt: '' }) : null,
      h('div', { class: 'titulo-campana' }, h('strong', null, nombre), h('small', null, (estado.perfil && estado.perfil.nombre) + ' · ' + (estado.perfil && estado.perfil.rolNombre))),
      estadoRed, indicador),
    licencia, menu, contenido);

  const pintarMenu = () => limpiar(menu, rutasVisibles().map((r) =>
    h('a', { href: '#' + r.ruta, class: 'menu-item', 'data-ruta': r.ruta, onclick: () => document.body.classList.remove('menu-abierto') },
      h('span', { class: 'icono', 'aria-hidden': 'true' }, r.icono), r.titulo)),
  h('button', { class: 'menu-item salir', onclick: () => cerrarSesion(false) }, '🚪 Cerrar sesión'),
  h('small', { class: 'version' }, 'v' + APP_VERSION));
  pintarMenu();

  const pintarRed = () => {
    estado.enLinea = navigator.onLine;
    estadoRed.textContent = navigator.onLine ? '● En línea' : '○ Sin conexión';
    estadoRed.className = 'estado-red ' + (navigator.onLine ? 'ok' : 'off');
  };
  const pintarCola = () => {
    indicador.textContent = contadorCola.errores ? '⚠ ' + contadorCola.errores : (contadorCola.pendientes ? '⏳ ' + contadorCola.pendientes : '✓');
    indicador.className = 'indicador-sync' + (contadorCola.errores ? ' error' : contadorCola.pendientes ? ' pendiente' : '');
  };
  const pintarLicencia = () => {
    const l = estado.conf && estado.conf.licencia;
    if (!l) return limpiar(licencia);
    if (l.estado === 'por_vencer') limpiar(licencia, h('p', { class: 'alerta' }, 'La licencia vence en ' + l.dias + ' días (' + l.vencimiento + ').'));
    else if (l.estado === 'gracia') limpiar(licencia, h('p', { class: 'alerta' }, 'Licencia vencida: periodo de gracia. Renueve para evitar el modo solo lectura.'));
    else if (l.soloLectura) limpiar(licencia, h('p', { class: 'alerta error' }, 'Licencia ' + l.estado + ': modo SOLO LECTURA. Puede consultar y exportar sus datos.'));
    else limpiar(licencia);
  };
  window.addEventListener('online', pintarRed);
  window.addEventListener('offline', pintarRed);
  pintarRed(); pintarCola(); pintarLicencia();

  bus.addEventListener('cola', (e) => { contadorCola = e.detail; pintarCola(); });
  bus.addEventListener('sesion-expirada', () => { aviso('Su sesión venció. Ingrese de nuevo.', 'error'); guardar('token', null).then(iniciar); });
  bus.addEventListener('sincronizado', (e) => aviso('Enviado: ' + e.detail.item.descripcion, 'ok', 2000));

  const navegar = async () => {
    const { ruta, params } = leerHash();
    const def = RUTAS.find((r) => r.ruta === ruta) || RUTAS[0];
    if (typeof limpiezaVista === 'function') { try { limpiezaVista(); } catch (e) { /* */ } }
    limpiezaVista = null;
    menu.querySelectorAll('.menu-item').forEach((a) => a.classList.toggle('activo', a.dataset.ruta === def.ruta));
    if (!rutaPermitida(def)) { limpiar(contenido, h('p', { class: 'error' }, 'No tiene acceso a esta sección.')); return; }
    limpiar(contenido, h('p', { class: 'cargando' }, 'Cargando…'));
    try {
      const mod = await def.vista();
      limpiar(contenido, h('h2', { class: 'titulo-vista' }, def.titulo));
      limpiezaVista = await mod.render(contenido, params);
      contenido.focus({ preventScroll: true });
    } catch (e) {
      limpiar(contenido, h('p', { class: 'error' }, e.message || String(e)));
    }
  };
  window.onhashchange = navegar;
  // Tras guardar algo que cambia catálogos (zonas, roles…), la vista se vuelve a dibujar sin recargar la página.
  bus.addEventListener('recargar-vista', () => navegar());
  navegar();
  iniciarSync();
  sincronizar().catch(() => {});
  revisarVersionNativa();
  // Ubicación del equipo (solo si el integrante lo autorizó): para coordinación por ubicación.
  if (estado.perfil && estado.perfil.compartirUbicacion) {
    import('./geo.js').then(({ obtenerUbicacion }) => {
      const enviar = async () => { const p = await obtenerUbicacion({ maximumAge: 120000 }); if (p) llamar('sesion.ubicacion', p, { reintentos: 0 }).catch(() => {}); };
      enviar();
      setInterval(enviar, 10 * 60 * 1000);
    });
  }
}

registrarServiceWorker();
iniciar().catch((e) => limpiar(app, h('p', { class: 'error' }, 'Error al iniciar: ' + e.message)));
