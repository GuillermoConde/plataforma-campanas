/**
 * Rutas de la aplicación. Cada ruta declara el módulo y permiso que exige:
 * el menú solo muestra lo que el rol del usuario puede usar y lo que el
 * Coordinador General habilitó (el servidor vuelve a validar todo).
 */
import { estado, moduloActivo, puede } from './estado.js';

export const RUTAS = [
  { ruta: 'inicio', titulo: 'Inicio', icono: '🏠', vista: () => import('./vistas/inicio.js') },
  { ruta: 'registrar', titulo: 'Registrar votante', icono: '➕', modulo: 'votantes', accion: 'crear', vista: () => import('./vistas/registro.js') },
  { ruta: 'votantes', titulo: 'Votantes', icono: '🗳️', modulo: 'votantes', accion: 'ver', vista: () => import('./vistas/votantes.js') },
  { ruta: 'mapa', titulo: 'Mapa', icono: '🗺️', modulo: 'mapa', accion: 'ver', vista: () => import('./vistas/mapa.js') },
  { ruta: 'territorio', titulo: 'Territorio y tareas', icono: '📍', modulo: 'territorio', accion: 'ver', vista: () => import('./vistas/territorio.js') },
  { ruta: 'equipo', titulo: 'Equipo', icono: '👥', modulo: 'equipo', accion: 'ver', vista: () => import('./vistas/equipo.js') },
  { ruta: 'contactos', titulo: 'Contactos y voluntarios', icono: '📇', modulo: 'contactos', accion: 'ver', vista: () => import('./vistas/contactos.js') },
  { ruta: 'eventos', titulo: 'Eventos', icono: '📅', modulo: 'eventos', accion: 'ver', vista: () => import('./vistas/eventos.js') },
  { ruta: 'donantes', titulo: 'Donantes', icono: '🤝', modulo: 'donantes', accion: 'ver', vista: () => import('./vistas/donantes.js') },
  { ruta: 'recaudacion', titulo: 'Recaudación', icono: '💰', modulo: 'recaudacion', accion: 'ver', vista: () => import('./vistas/recaudacion.js') },
  { ruta: 'analisis', titulo: 'Análisis', icono: '📊', modulo: 'analisis', accion: 'ver', vista: () => import('./vistas/analisis.js') },
  { ruta: 'marketing', titulo: 'WhatsApp / SMS', icono: '📣', modulo: 'marketing', accion: 'ver', vista: () => import('./vistas/marketing.js') },
  { ruta: 'chat', titulo: 'Chat', icono: '💬', modulo: 'chat', accion: 'ver', vista: () => import('./vistas/chat.js') },
  { ruta: 'logros', titulo: 'Puntos e insignias', icono: '🏆', modulo: 'gamificacion', accion: 'ver', vista: () => import('./vistas/gamificacion.js') },
  { ruta: 'diae', titulo: 'Día "E"', icono: '✅', modulo: 'diae', accion: 'ver',
    // Testigo electoral = cualquier integrante del equipo con puesto asignado, sin importar su rol.
    permitirSi: (e) => !!(e.perfil && e.perfil.puestoAsignado), vista: () => import('./vistas/diae.js') },
  { ruta: 'habeas', titulo: 'Habeas Data', icono: '🔒', modulo: 'habeas', accion: 'ver', vista: () => import('./vistas/habeas.js') },
  { ruta: 'auditoria', titulo: 'Auditoría', icono: '🧾', modulo: 'auditoria', accion: 'ver', vista: () => import('./vistas/auditoria.js') },
  { ruta: 'config', titulo: 'Configuración', icono: '⚙️', modulo: 'config', accion: 'admin', vista: () => import('./vistas/configuracion.js') },
  { ruta: 'pendientes', titulo: 'Pendientes de envío', icono: '⏳', vista: () => import('./vistas/pendientes.js') },
  { ruta: 'perfil', titulo: 'Mi perfil', icono: '👤', vista: () => import('./vistas/perfil.js') }
];

export function rutaPermitida(r, est = estado) {
  if (!r.modulo) return true;
  if (!moduloActivo(r.modulo)) return false;
  return puede(r.modulo, r.accion) || !!(r.permitirSi && r.permitirSi(est));
}

export function rutasVisibles() { return RUTAS.filter((r) => rutaPermitida(r)); }

export function leerHash() {
  const [ruta, consulta] = (location.hash || '#inicio').substring(1).split('?');
  const params = Object.fromEntries(new URLSearchParams(consulta || ''));
  return { ruta: ruta || 'inicio', params };
}

export function ir(ruta, params) {
  const q = params ? '?' + new URLSearchParams(params).toString() : '';
  location.hash = '#' + ruta + q;
}
