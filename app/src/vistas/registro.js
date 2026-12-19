/**
 * Registro de votantes (funciona sin conexión).
 * - Formulario corto: cédula, nombres, apellidos, celular, puesto/mesa, dirección.
 * - Ubicación GPS en vivo con mapa y dirección aproximada (OpenStreetMap).
 * - Autorización Ley 1581 OBLIGATORIA en una sola casilla (texto completo a un clic).
 *   La afiliación política es dato sensible: si se marca un color, aparece la casilla
 *   de autorización expresa (art. 6 Ley 1581) y es obligatoria.
 * - Firma táctil solo si la campaña la exige (Configuración).
 */
import L from 'leaflet';
import { h, formulario, aviso, errorAviso, limpiar, modal } from '../ui.js';
import { estado, puede } from '../estado.js';
import { encolar, sincronizar } from '../sync.js';
import { llamar } from '../api.js';
import { crearPanelFirma } from '../firma.js';
import { puestos, zonas, afiliaciones, opciones } from '../catalogos.js';
import { validarVotante, validarCedula, leerCedulaPDF417 } from '../../../shared/core.js';
import { escanearCedula } from '../escaner.js';

export async function render(cont) {
  const [ps, zs] = await Promise.all([puestos(), zonas()]);
  const ordenPuestos = ps.slice().sort((a, b) => String(a.municipio || '').localeCompare(String(b.municipio || '')) || String(a.nombre).localeCompare(String(b.nombre)));
  const pol = estado.conf.politica;
  const exigirFirma = estado.conf.opciones && estado.conf.opciones.exigirFirma;
  let ubicacion = null;
  let ultimo = {};

  const f = formulario([
    { tipo: 'titulo', etiqueta: 'Datos del votante' },
    { nombre: 'cedula', etiqueta: 'Cédula', requerido: true, atributos: { inputmode: 'numeric', autocomplete: 'off', maxlength: 13 } },
    { nombre: 'nombres', etiqueta: 'Nombres', requerido: true, atributos: { autocapitalize: 'words' } },
    { nombre: 'apellidos', etiqueta: 'Apellidos', requerido: true, atributos: { autocapitalize: 'words' } },
    { nombre: 'telefono', etiqueta: 'Celular', tipo: 'tel', atributos: { inputmode: 'tel' } },
    { tipo: 'titulo', etiqueta: 'Ubicación electoral' },
    { nombre: 'puesto', etiqueta: 'Puesto de votación', tipo: 'select', opciones: opciones(ordenPuestos, 'codigo', (p) => (p.municipio ? p.municipio + ' · ' : '') + p.nombre) },
    { nombre: 'mesa', etiqueta: 'Mesa', tipo: 'number', atributos: { min: 1, max: 9999, inputmode: 'numeric' } },
    { nombre: 'zonaId', etiqueta: 'Zona / barrio', tipo: 'select', opciones: opciones(zs) },
    { nombre: 'direccion', etiqueta: 'Dirección', requerido: true },
    { nombre: 'barrio', etiqueta: 'Barrio / vereda' },
    { nombre: 'municipio', etiqueta: 'Municipio', defecto: (estado.conf.campana && estado.conf.campana.municipio) || '' },
    { nombre: 'etiquetas', etiqueta: 'Etiquetas', ayuda: 'Separadas por coma: jóvenes, deporte, comerciante…' }
  ]);

  // Afiliación (color del mapa). Es dato sensible: elegir un color exige la autorización expresa.
  const afiSel = h('select', { id: 'f_afiliacion' }, afiliaciones().map((a) => h('option', { value: a.codigo }, a.nombre)));
  afiSel.value = 'SIN_DATO';
  const muestraColor = h('span', { class: 'muestra-color' });
  const chkAcepta = h('input', { type: 'checkbox', required: true });
  const chkSensible = h('input', { type: 'checkbox' });
  const chkComunic = h('input', { type: 'checkbox' });
  const filaSensible = h('label', { class: 'check obligatorio oculto' }, chkSensible,
    h('span', null, 'La persona autorizó registrar su preferencia política (dato sensible) *'));
  const pintarColor = () => {
    const a = afiliaciones().find((x) => x.codigo === afiSel.value);
    muestraColor.style.background = a ? a.color : '#999';
    const sensible = afiSel.value && afiSel.value !== 'SIN_DATO';
    filaSensible.classList.toggle('oculto', !sensible);
    if (!sensible) chkSensible.checked = false;
  };
  afiSel.addEventListener('change', pintarColor);
  pintarColor();
  const firma = exigirFirma ? crearPanelFirma() : null;

  const verPolitica = (e) => {
    e.preventDefault();
    modal('Política de tratamiento de datos · v' + pol.version, h('div', { class: 'politica' }, pol.texto, h('p', null, pol.textoSensible)));
  };
  const aviso1581 = h('div', { class: 'consentimiento' },
    h('label', { class: 'check obligatorio' }, chkAcepta, h('span', null,
      'La persona es mayor de 18 años y autorizó el tratamiento de sus datos (Ley 1581 de 2012). ',
      h('a', { href: '#', onclick: verPolitica }, 'Ver política'), ' *')),
    h('div', { class: 'fila' }, h('label', { class: 'campo' }, h('span', null, 'Afiliación / color en el mapa'), afiSel), muestraColor),
    filaSensible,
    h('label', { class: 'check' }, chkComunic, h('span', null, pol.textoComunicaciones)),
    firma ? h('p', null, h('strong', null, 'Firma del titular *')) : null, firma ? firma.el : null);

  // Ubicación: se captura UNA vez al tocar "Capturar en vivo" (no queda encendida). Llena la dirección,
  // el barrio y el municipio (que quedan justo debajo del botón) y muestra el mapa con las coordenadas.
  const estadoGps = h('span', { class: 'gps' }, 'Toque "Capturar en vivo" estando en la casa de la persona.');
  const coordTxt = h('small', { class: 'nota' });
  const lienzo = h('div', { class: 'mapa-registro' });
  const botonUbicar = h('button', { type: 'button', class: 'primario', onclick: () => ubicar() }, '📡 Capturar en vivo');
  let mapa = null, punto = null, circulo = null, buscando = false;
  const auto = { direccion: '', barrio: '', municipio: '' };
  const pintarMapa = () => {
    const ll = [ubicacion.lat, ubicacion.lng];
    lienzo.classList.remove('oculto');
    if (!mapa) {
      mapa = L.map(lienzo, { zoomControl: true, attributionControl: true }).setView(ll, 17);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
      circulo = L.circle(ll, { radius: ubicacion.precision, weight: 1, fillOpacity: 0.1 }).addTo(mapa);
      punto = L.circleMarker(ll, { radius: 8, weight: 3, color: '#fff', fillColor: '#1a73e8', fillOpacity: 1 }).addTo(mapa);
    } else {
      punto.setLatLng(ll); circulo.setLatLng(ll).setRadius(ubicacion.precision);
      mapa.setView(ll, 17);
    }
    setTimeout(() => mapa && mapa.invalidateSize(), 50);
    coordTxt.textContent = 'Coordenadas: ' + ubicacion.lat.toFixed(6) + ', ' + ubicacion.lng.toFixed(6) + ' · precisión ±' + ubicacion.precision + ' m';
  };
  const llenarDireccion = async () => {
    if (!navigator.onLine) { estadoGps.textContent += ' · Sin internet: escriba la dirección a mano.'; return; }
    const dir = await direccionDesdeCoordenadas(ubicacion.lat, ubicacion.lng);
    if (!dir || !dir.direccion) { estadoGps.textContent += ' · No se encontró la dirección en el mapa: escríbala a mano.'; return; }
    // Se llena (o se reemplaza lo que llenó una captura anterior); lo que la persona escribió a mano se respeta.
    const municipioDefecto = (estado.conf.campana && estado.conf.campana.municipio) || '';
    for (const k of ['direccion', 'barrio', 'municipio']) {
      const actual = f.entradas[k].value.trim();
      if (dir[k] && (!actual || actual === auto[k] || (k === 'municipio' && actual === municipioDefecto))) {
        f.entradas[k].value = dir[k]; auto[k] = dir[k];
      }
    }
    estadoGps.textContent += ' · Dirección llenada: revísela y agregue el número de la casa.';
  };
  /** Mejor lectura en hasta 12 s (se detiene antes si la precisión ya es buena). */
  const mejorUbicacion = () => new Promise((resolver) => {
    if (!('geolocation' in navigator)) return resolver(null);
    let mejor = null, fin = null;
    const listo = () => { clearTimeout(fin); navigator.geolocation.clearWatch(id); resolver(mejor); };
    const id = navigator.geolocation.watchPosition((p) => {
      const u = { lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.round(p.coords.accuracy), fecha: new Date(p.timestamp).toISOString() };
      if (!mejor || u.precision < mejor.precision) mejor = u;
      estadoGps.textContent = 'Buscando ubicación… ±' + mejor.precision + ' m';
      if (mejor.precision <= 25) listo();
    }, () => { if (!mejor) listo(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
    fin = setTimeout(listo, 12000);
  });
  async function ubicar() {
    if (buscando) return;
    buscando = true; botonUbicar.disabled = true;
    estadoGps.textContent = 'Buscando ubicación… (hasta 12 segundos)'; estadoGps.className = 'gps';
    try {
      const u = await mejorUbicacion();
      if (!u) { estadoGps.textContent = '⚠ No se pudo obtener la ubicación: active el GPS y dé permiso de ubicación.'; estadoGps.className = 'gps off'; return; }
      ubicacion = u;
      estadoGps.textContent = '📍 Ubicado (±' + u.precision + ' m)' + (u.precision > 100 ? ' · precisión baja: en el computador es aproximada, use el celular' : '');
      estadoGps.className = 'gps ok';
      pintarMapa();
      await llenarDireccion();
    } finally { buscando = false; botonUbicar.disabled = false; botonUbicar.textContent = '📡 Capturar de nuevo'; }
  }
  lienzo.classList.add('oculto');

  // Verificación de cédula en línea (solo si hay red y permiso de consulta; queda auditada)
  const verificacion = h('small', { class: 'verificacion' });
  f.entradas.cedula.addEventListener('blur', async () => {
    const c = validarCedula(f.entradas.cedula.value);
    if (!c.ok || !navigator.onLine || !puede('votantes', 'ver')) { verificacion.textContent = c.ok ? '' : c.error; return; }
    try {
      const r = await llamar('votantes.buscarCedula', { cedula: c.valor }, { reintentos: 0 });
      verificacion.textContent = r.existe ? '⚠ Esta cédula ya está registrada en la campaña' : '✓ Cédula nueva';
    } catch (e) { verificacion.textContent = ''; }
  });
  f.entradas.cedula.parentElement.appendChild(verificacion);

  // Lector de la cédula: código de barras de la amarilla o zona de letras (MRZ) de la digital.
  const leerCedula = async () => {
    const leido = await escanearCedula();
    if (!leido) return;
    const c = typeof leido === 'object' ? leido : leerCedulaPDF417(leido);
    if (!c || !c.cedula) return aviso('No se reconoció la cédula. Digite los datos a mano.', 'error', 6000);
    f.entradas.cedula.value = c.cedula;
    if (c.nombres) f.entradas.nombres.value = c.nombres;
    if (c.apellidos) f.entradas.apellidos.value = c.apellidos;
    f.entradas.cedula.dispatchEvent(new Event('blur'));
    aviso(c.tipo === 'digital'
      ? 'Cédula digital leída. Revise que nombres y apellidos estén completos antes de guardar.'
      : 'Datos leídos de la cédula: revíselos antes de guardar', 'ok', 7000);
    f.entradas.nombres.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  // Puesto y mesa: la Registraduría NO tiene servicio para programas (su página tiene captcha y bloqueo
  // antirobots de Cloudflare, que además bloquea algunos computadores y redes). La vía más fácil es su
  // chat oficial de WhatsApp (310 257 9432): se abre con la cédula ya escrita y responde puesto,
  // dirección y mesa. Al volver a la app, el cursor queda en "Puesto de votación".
  const conf = estado.conf.registraduria || {};
  const urlRegistraduria = conf.urlConsulta || 'https://www.registraduria.gov.co/';
  const whatsappRegistraduria = String(conf.whatsapp || '573102579432').replace(/\D/g, '');
  const alVolverDeConsulta = () => {
    const alVolver = () => {
      window.removeEventListener('focus', alVolver);
      document.removeEventListener('visibilitychange', alVisible);
      f.entradas.puesto.focus();
      f.entradas.puesto.scrollIntoView({ block: 'center', behavior: 'smooth' });
      aviso('Escoja el puesto y escriba la mesa que le respondieron.', 'info', 5000);
    };
    const alVisible = () => { if (document.visibilityState === 'visible') alVolver(); };
    setTimeout(() => { window.addEventListener('focus', alVolver); document.addEventListener('visibilitychange', alVisible); }, 800);
  };
  const cedulaParaConsulta = async () => {
    const c = validarCedula(f.entradas.cedula.value);
    if (!c.ok) { aviso('Escriba primero una cédula válida', 'error'); f.entradas.cedula.focus(); return null; }
    try { await navigator.clipboard.writeText(c.valor); } catch (e) { /* sin portapapeles */ }
    marcarVerificado = true;
    return c.valor;
  };
  const consultarWhatsapp = async () => {
    const ced = await cedulaParaConsulta();
    if (!ced) return;
    window.open('https://wa.me/' + whatsappRegistraduria + '?text=' + encodeURIComponent(ced), '_blank', 'noopener');
    alVolverDeConsulta();
  };
  const consultarPagina = async () => {
    const ced = await cedulaParaConsulta();
    if (!ced) return;
    aviso('Cédula ' + ced + ' copiada: péguela en la consulta de la Registraduría.', 'info', 8000);
    const ancho = Math.min(520, screen.availWidth), alto = Math.min(760, screen.availHeight);
    const vent = window.open(urlRegistraduria, 'consultaRegistraduria', 'popup,width=' + ancho + ',height=' + alto + ',left=' + (screen.availWidth - ancho) + ',top=0');
    if (vent) vent.focus();
    alVolverDeConsulta();
  };
  const panelConsulta = h('div', { class: 'panel-consulta oculto' },
    h('p', null, h('strong', null, '¿Dónde vota esta persona? '),
      'La Registraduría no deja que otros programas consulten por usted (tiene bloqueo antirobots), por eso se consulta en sus canales oficiales:'),
    h('div', { class: 'acciones' },
      h('button', { type: 'button', class: 'primario', onclick: consultarWhatsapp }, '💬 Consultar por WhatsApp (recomendado)'),
      h('button', { type: 'button', class: 'secundario', onclick: consultarPagina }, '🌐 Página de la Registraduría')),
    h('ol', { class: 'nota' },
      h('li', null, 'WhatsApp: se abre el chat oficial de la Registraduría (310 257 9432) con la cédula ya escrita. Envíela y elija "Lugar de votación". Le responde puesto, dirección y mesa.'),
      h('li', null, 'Si la página dice "Acceso bloqueado", es la Registraduría bloqueando ese computador o esa red (no es la app). Use WhatsApp o el celular con datos.'),
      h('li', null, 'Al volver aquí, escoja el puesto en la lista y escriba la mesa.')));
  const verificarPuesto = () => {
    panelConsulta.classList.toggle('oculto');
    if (!panelConsulta.classList.contains('oculto')) panelConsulta.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  let marcarVerificado = false;
  f.entradas.cedula.parentElement.appendChild(h('div', { class: 'acciones' },
    h('button', { type: 'button', class: 'secundario', onclick: leerCedula }, '📷 Leer cédula con la cámara'),
    h('button', { type: 'button', class: 'secundario', onclick: verificarPuesto }, '🔎 Consultar puesto y mesa')), panelConsulta);
  f.entradas.puesto.addEventListener('change', () => {
    const p = ps.find((x) => x.codigo === f.entradas.puesto.value);
    if (p && p.zonaId) f.entradas.zonaId.value = p.zonaId;
    if (p && p.municipio) f.entradas.municipio.value = p.municipio;
    if (p) f.entradas.mesa.focus();
  });

  const boton = h('button', { class: 'primario grande', onclick: guardarRegistro }, 'Guardar registro');
  const resultado = h('div');
  // Bloque de ubicación dentro del formulario: botón, y justo debajo dirección, barrio y municipio.
  const campoDe = (k) => f.entradas[k].closest('label');
  const bloqueUbicacion = h('div', { class: 'ubicacion-registro' },
    h('h4', { class: 'form-titulo' }, 'Dirección de la persona'),
    h('p', null, botonUbicar, ' ', estadoGps));
  campoDe('direccion').before(bloqueUbicacion);
  bloqueUbicacion.append(campoDe('direccion'), campoDe('barrio'), campoDe('municipio'), lienzo, coordTxt);
  cont.append(h('div', { class: 'registro' }, f.el, aviso1581, boton, resultado));
  return () => { if (mapa) { mapa.remove(); mapa = null; } };

  async function guardarRegistro() {
    if (!f.validar()) return;
    const d = f.leer();
    const datos = Object.assign({}, d, {
      afiliacion: afiSel.value || 'SIN_DATO',
      lat: ubicacion ? ubicacion.lat : '', lng: ubicacion ? ubicacion.lng : '', precisionGps: ubicacion ? ubicacion.precision : '',
      origenUbicacion: ubicacion ? 'gps_registro' : '', creadoOffline: new Date().toISOString(),
      puestoVerificado: marcarVerificado && d.puesto && d.mesa ? new Date().toISOString() : '',
      consentimiento: {
        acepta: chkAcepta.checked, versionPolitica: pol.version, aceptaDatoSensible: chkSensible.checked,
        aceptaComunicaciones: chkComunic.checked, firma: firma ? firma.valor() : '', fecha: new Date().toISOString()
      }
    });
    const v = validarVotante(datos, { exigirFirma });
    if (!v.ok) { limpiar(resultado, h('ul', { class: 'errores' }, v.errores.map((e) => h('li', null, e)))); return; }
    boton.disabled = true;
    try {
      await encolar('votantes.crear', datos, 'Votante ' + d.nombres + ' ' + d.apellidos);
      aviso(navigator.onLine ? 'Registro guardado y enviándose…' : 'Guardado en el celular. Se enviará al recuperar la señal.', 'ok');
      ultimo = { puesto: d.puesto, zonaId: d.zonaId, municipio: d.municipio, barrio: d.barrio };
      limpiar(resultado);
      reiniciar();
      sincronizar().catch(() => {});
    } catch (e) { errorAviso(e); } finally { boton.disabled = false; }
  }

  function reiniciar() {
    ['cedula', 'nombres', 'apellidos', 'telefono', 'mesa', 'direccion', 'etiquetas'].forEach((k) => { f.entradas[k].value = ''; });
    ubicacion = null; coordTxt.textContent = ''; lienzo.classList.add('oculto');
    botonUbicar.textContent = '📡 Capturar en vivo'; estadoGps.textContent = 'Toque "Capturar en vivo" estando en la casa de la persona.'; estadoGps.className = 'gps';
    Object.entries(ultimo).forEach(([k, v]) => { if (f.entradas[k]) f.entradas[k].value = v || ''; });
    // Barrio y municipio que quedan del registro anterior se pueden reemplazar con la próxima captura.
    auto.direccion = ''; auto.barrio = f.entradas.barrio.value; auto.municipio = f.entradas.municipio.value;
    chkAcepta.checked = chkSensible.checked = chkComunic.checked = false;
    afiSel.value = 'SIN_DATO'; pintarColor();
    if (firma) firma.limpiar();
    verificacion.textContent = ''; marcarVerificado = false;
    f.entradas.cedula.focus();
  }
}

/**
 * Dirección aproximada a partir de las coordenadas (OpenStreetMap Nominatim, gratuito, 1 consulta/10 s).
 * En zonas rurales puede no haber nomenclatura: la persona la corrige a mano.
 */
async function direccionDesdeCoordenadas(lat, lng) {
  try {
    const c = new AbortController();
    setTimeout(() => c.abort(), 8000);
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=es&lat=' +
      encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng), { signal: c.signal });
    if (!r.ok) return null;
    const j = await r.json();
    const a = j.address || {};
    const via = [a.road, a.house_number].filter(Boolean).join(' # ');
    return {
      direccion: via || a.neighbourhood || a.hamlet || a.village || '',
      barrio: a.neighbourhood || a.suburb || a.quarter || a.hamlet || a.village || '',
      municipio: a.city || a.town || a.municipality || a.village || ''
    };
  } catch (e) { return null; }
}
