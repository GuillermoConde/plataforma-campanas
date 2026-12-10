/**
 * Actualizaciones "como un programa convencional":
 *  - PWA (iPhone, Mac, navegador): el service worker descarga la nueva versión
 *    y la app muestra "Nueva versión disponible · Actualizar".
 *  - Android (APK): consulta la versión vigente en el servidor central y ofrece
 *    descargar la nueva APK, que se instala ENCIMA de la anterior (misma firma,
 *    versionCode mayor): no hay que desinstalar ni se pierden datos.
 *  - Windows/Mac (escritorio): electron-updater descarga e instala desde GitHub Releases.
 */
import { APP_VERSION, TENANT_FIJO, plataforma } from './config.js';
import { central } from './api.js';
import { h } from './ui.js';

let banner = null;

function mostrarBanner(texto, boton, accion, obligatoria) {
  if (banner) banner.remove();
  banner = h('div', { class: 'banner-actualizacion' + (obligatoria ? ' obligatoria' : '') }, h('span', null, texto),
    h('button', { onclick: accion }, boton), obligatoria ? null : h('button', { class: 'secundario', onclick: () => banner.remove() }, 'Luego'));
  document.body.appendChild(banner);
}

let actualizacionAceptada = false;

export function registrarServiceWorker() {
  if (!('serviceWorker' in navigator) || plataforma() === 'android') return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const ofrecer = (sw) => mostrarBanner('Nueva versión disponible', 'Actualizar', () => { actualizacionAceptada = true; sw.postMessage({ tipo: 'SALTAR_ESPERA' }); });
    if (reg.waiting && navigator.serviceWorker.controller) ofrecer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      nuevo && nuevo.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) ofrecer(nuevo);
      });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch(() => {});
  // Solo se recarga cuando el usuario aceptó una actualización. En la primera
  // instalación el SW toma control (clients.claim) y NO debe recargar la página
  // mientras la persona está escribiendo.
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargando || !actualizacionAceptada) return;
    recargando = true; location.reload();
  });
}

export async function revisarVersionNativa() {
  const p = plataforma();
  if (p === 'escritorio' && window.escritorio) {
    window.escritorio.alActualizacion((info) => mostrarBanner('Versión ' + info.version + ' lista para instalar', 'Reiniciar e instalar', () => window.escritorio.instalarActualizacion()));
    return;
  }
  if (p !== 'android') return;
  try {
    const v = await central('app.version', { plataforma: 'android', versionActual: APP_VERSION, tenantId: TENANT_FIJO || undefined });
    if (v.disponible) {
      mostrarBanner('Nueva versión ' + v.version + (v.notas ? ': ' + v.notas : ''), 'Descargar e instalar', () => window.open(v.url, '_system'), v.obligatoria);
    }
  } catch (e) { /* sin conexión: se revisa en el próximo inicio */ }
}
