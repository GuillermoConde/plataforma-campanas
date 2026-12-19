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
import { obtenerUbicacion } from '../geo.js';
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
    { nombre: 'etiquetas', etiqueta: 'Etiquetas', ayuda: 'Separadas por coma: jóvenes, deporte, comerciante…' },
    { nombre: 'notas', etiqueta: 'Notas', tipo: 'textarea' }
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

  // Ubicación en vivo: mapa con el punto, coordenadas y dirección aproximada.
  const estadoGps = h('span', { class: 'gps' }, 'Obteniendo ubicación…');
  const coordTxt = h('small', { class: 'nota' });
  const lienzo = h('div', { class: 'mapa-registro' });
  let mapa = null, punto = null, circulo = null, vigia = null, ultimaDireccion = 0, direccionAuto = '';
  const pintarMapa = () => {
    if (!ubicacion) return;
    const ll = [ubicacion.lat, ubicacion.lng];
    if (!mapa) {
      mapa = L.map(lienzo, { zoomControl: true, attributionControl: true }).setView(ll, 17);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
      circulo = L.circle(ll, { radius: ubicacion.precision, weight: 1, fillOpacity: 0.1 }).addTo(mapa);
      punto = L.circleMarker(ll, { radius: 8, weight: 3, color: '#fff', fillColor: '#1a73e8', fillOpacity: 1 }).addTo(mapa);
    } else {
      punto.setLatLng(ll); circulo.setLatLng(ll).setRadius(ubicacion.precision);
      mapa.setView(ll, mapa.getZoom() < 15 ? 17 : mapa.getZoom());
    }
    setTimeout(() => mapa && mapa.invalidateSize(), 50);
    coordTxt.textContent = 'Coordenadas: ' + ubicacion.lat.toFixed(6) + ', ' + ubicacion.lng.toFixed(6);
  };
  const llenarDireccion = async () => {
    if (!ubicacion || !navigator.onLine || ubicacion.precision > 200 || Date.now() - ultimaDireccion < 10000) return;
    ultimaDireccion = Date.now();
    const dir = await direccionDesdeCoordenadas(ubicacion.lat, ubicacion.lng);
    if (!dir) return;
    // Solo llena lo que está vacío o lo que la app misma había puesto antes (no pisa lo que escribió la persona)
    const libre = (k, auto) => !f.entradas[k].value || f.entradas[k].value === auto;
    if (dir.direccion && libre('direccion', direccionAuto)) { f.entradas.direccion.value = dir.direccion; direccionAuto = dir.direccion; }
    if (dir.barrio && !f.entradas.barrio.value) f.entradas.barrio.value = dir.barrio;
    if (dir.municipio && !f.entradas.municipio.value) f.entradas.municipio.value = dir.municipio;
  };
  const alUbicar = (u) => {
    if (!u) return;
    if (ubicacion && u.precision > ubicacion.precision && Date.now() - new Date(ubicacion.fecha).getTime() < 20000) return; // conserva la mejor lectura reciente
    ubicacion = u;
    estadoGps.textContent = '📍 Ubicación en vivo (±' + u.precision + ' m)' + (u.precision > 200 ? ' · señal débil: salga a cielo abierto o use el celular' : '');
    estadoGps.className = 'gps ok';
    pintarMapa();
    llenarDireccion();
  };
  const seguir = () => {
    detener();
    if (!('geolocation' in navigator)) { estadoGps.textContent = '⚠ Este equipo no tiene ubicación'; estadoGps.className = 'gps off'; return; }
    vigia = navigator.geolocation.watchPosition(
      (p) => alUbicar({ lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.round(p.coords.accuracy), fecha: new Date(p.timestamp).toISOString() }),
      () => { if (!ubicacion) { estadoGps.textContent = '⚠ Sin GPS: active la ubicación o registre sin ella'; estadoGps.className = 'gps off'; } },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  };
  const detener = () => { if (vigia !== null) { navigator.geolocation.clearWatch(vigia); vigia = null; } };
  const capturar = async () => {
    estadoGps.textContent = 'Obteniendo ubicación…';
    ubicacion = null; ultimaDireccion = 0;
    const u = await obtenerUbicacion({ maximumAge: 0 });
    if (u) alUbicar(u); else if (!('geolocation' in navigator)) { estadoGps.textContent = '⚠ Sin GPS: active la ubicación o registre sin ella'; estadoGps.className = 'gps off'; }
    seguir();
  };
  capturar();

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

  // Lector de la cédula con la cámara (PDF417 del reverso de la cédula amarilla)
  const leerCedula = async () => {
    const texto = await escanearCedula();
    if (!texto) return;
    const c = leerCedulaPDF417(texto);
    if (!c) return aviso('No se reconoció el formato. Si es la cédula digital, digite los datos a mano.', 'error', 6000);
    f.entradas.cedula.value = c.cedula;
    f.entradas.nombres.value = c.nombres;
    f.entradas.apellidos.value = c.apellidos;
    f.entradas.cedula.dispatchEvent(new Event('blur'));
    aviso('Datos leídos de la cédula: revíselos antes de guardar', 'ok', 5000);
  };
  // Verificación del puesto: la Registraduría no tiene API pública gratuita; se abre su consulta oficial
  const urlRegistraduria = (estado.conf.registraduria && estado.conf.registraduria.urlConsulta) || 'https://www.registraduria.gov.co/';
  const verificarPuesto = async () => {
    const c = validarCedula(f.entradas.cedula.value);
    if (!c.ok) return aviso('Escriba primero una cédula válida', 'error');
    try { await navigator.clipboard.writeText(c.valor); aviso('Cédula copiada: péguela en "Consulta tu lugar de votación"', 'info', 6000); } catch (e) { /* sin portapapeles */ }
    window.open(urlRegistraduria, '_blank', 'noopener');
    marcarVerificado = true;
  };
  let marcarVerificado = false;
  f.entradas.cedula.parentElement.appendChild(h('div', { class: 'acciones' },
    h('button', { type: 'button', class: 'secundario', onclick: leerCedula }, '📷 Leer cédula con la cámara'),
    h('button', { type: 'button', class: 'secundario', onclick: verificarPuesto }, '🔎 Consultar puesto en la Registraduría')));
  f.entradas.puesto.addEventListener('change', () => {
    const p = ps.find((x) => x.codigo === f.entradas.puesto.value);
    if (p && p.zonaId) f.entradas.zonaId.value = p.zonaId;
    if (p && p.municipio) f.entradas.municipio.value = p.municipio;
    if (p) f.entradas.mesa.focus();
  });

  const boton = h('button', { class: 'primario grande', onclick: guardarRegistro }, 'Guardar registro');
  const resultado = h('div');
  cont.append(h('div', { class: 'registro' }, f.el,
    h('div', { class: 'ubicacion-registro' },
      h('p', null, estadoGps, ' ', h('button', { type: 'button', class: 'secundario', onclick: capturar }, 'Volver a capturar')),
      lienzo, coordTxt),
    aviso1581, boton, resultado));
  // Al salir de la pantalla se apaga el GPS (ahorra batería)
  return () => { detener(); if (mapa) { mapa.remove(); mapa = null; } };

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
    ['cedula', 'nombres', 'apellidos', 'telefono', 'mesa', 'direccion', 'etiquetas', 'notas'].forEach((k) => { f.entradas[k].value = ''; });
    direccionAuto = '';
    Object.entries(ultimo).forEach(([k, v]) => { if (f.entradas[k]) f.entradas[k].value = v || ''; });
    chkAcepta.checked = chkSensible.checked = chkComunic.checked = false;
    afiSel.value = 'SIN_DATO'; pintarColor();
    if (firma) firma.limpiar();
    verificacion.textContent = ''; marcarVerificado = false;
    capturar();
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
