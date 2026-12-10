/** Bloque de autorización Ley 1581 reutilizable (contactos, donantes). */
import { h } from '../ui.js';
import { estado } from '../estado.js';

export function bloqueConsentimiento() {
  const pol = estado.conf.politica;
  const acepta = h('input', { type: 'checkbox' });
  const com = h('input', { type: 'checkbox' });
  const el = h('div', { class: 'consentimiento' },
    h('details', null, h('summary', null, 'Política de tratamiento de datos v' + pol.version), h('div', { class: 'politica' }, pol.texto)),
    h('label', { class: 'check obligatorio' }, acepta, h('span', null, 'El titular AUTORIZA el tratamiento de sus datos (Ley 1581) *')),
    h('label', { class: 'check' }, com, h('span', null, pol.textoComunicaciones)));
  return {
    el,
    valor: () => ({ acepta: acepta.checked, versionPolitica: pol.version, aceptaComunicaciones: com.checked, fecha: new Date().toISOString() }),
    valido: () => acepta.checked
  };
}
