/**
 * Registro de votantes (funciona sin conexión).
 * - Captura la ubicación GPS del registro en tiempo real.
 * - Autorización Ley 1581 OBLIGATORIA (casilla) + autorización explícita
 *   separada para el dato sensible (afiliación política) + firma táctil.
 */
import { h, formulario, aviso, errorAviso, limpiar } from '../ui.js';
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
    { nombre: 'email', etiqueta: 'Correo', tipo: 'email' },
    { nombre: 'fechaNacimiento', etiqueta: 'Fecha de nacimiento', tipo: 'date' },
    { nombre: 'genero', etiqueta: 'Género', tipo: 'select', opciones: [{ valor: 'F', texto: 'Femenino' }, { valor: 'M', texto: 'Masculino' }, { valor: 'O', texto: 'Otro / prefiere no decir' }] },
    { tipo: 'titulo', etiqueta: 'Ubicación electoral' },
    { nombre: 'puesto', etiqueta: 'Puesto de votación', tipo: 'select', opciones: opciones(ps, 'codigo', (p) => p.codigo + ' - ' + p.nombre) },
    { nombre: 'mesa', etiqueta: 'Mesa', tipo: 'number', atributos: { min: 1, max: 9999, inputmode: 'numeric' } },
    { nombre: 'zonaId', etiqueta: 'Zona / barrio', tipo: 'select', opciones: opciones(zs) },
    { nombre: 'direccion', etiqueta: 'Dirección', requerido: true },
    { nombre: 'barrio', etiqueta: 'Barrio / vereda' },
    { nombre: 'municipio', etiqueta: 'Municipio', defecto: (estado.conf.campana && estado.conf.campana.municipio) || '' },
    { nombre: 'etiquetas', etiqueta: 'Etiquetas', ayuda: 'Separadas por coma: jóvenes, deporte, comerciante…' },
    { nombre: 'notas', etiqueta: 'Notas', tipo: 'textarea' }
  ]);

  // Afiliación (color del mapa): solo con autorización explícita del dato sensible.
  const afiSel = h('select', { disabled: true, id: 'f_afiliacion' }, afiliaciones().map((a) => h('option', { value: a.codigo }, a.nombre)));
  afiSel.value = 'SIN_DATO';
  const muestraColor = h('span', { class: 'muestra-color' });
  const pintarColor = () => { const a = afiliaciones().find((x) => x.codigo === afiSel.value); muestraColor.style.background = a ? a.color : '#999'; };
  afiSel.addEventListener('change', pintarColor);
  pintarColor();

  const chkAcepta = h('input', { type: 'checkbox', required: true });
  const chkSensible = h('input', { type: 'checkbox' });
  const chkComunic = h('input', { type: 'checkbox' });
  chkSensible.addEventListener('change', () => { afiSel.disabled = !chkSensible.checked; if (!chkSensible.checked) { afiSel.value = 'SIN_DATO'; pintarColor(); } });
  const firma = crearPanelFirma();

  const estadoGps = h('span', { class: 'gps' }, 'Obteniendo ubicación…');
  const capturar = async () => {
    estadoGps.textContent = 'Obteniendo ubicación…';
    ubicacion = await obtenerUbicacion();
    estadoGps.textContent = ubicacion ? '📍 Ubicación capturada (±' + ubicacion.precision + ' m)' : '⚠ Sin GPS: active la ubicación o registre sin ella';
    estadoGps.className = 'gps ' + (ubicacion ? 'ok' : 'off');
  };
  capturar();

  const aviso1581 = h('div', { class: 'consentimiento' },
    h('h4', null, 'Autorización de tratamiento de datos (Ley 1581 de 2012) · v' + pol.version),
    h('div', { class: 'politica' }, pol.texto),
    h('label', { class: 'check obligatorio' }, chkAcepta, h('span', null, 'El titular declara ser mayor de 18 años y AUTORIZA el tratamiento de sus datos personales *')),
    h('label', { class: 'check' }, chkSensible, h('span', null, pol.textoSensible)),
    h('div', { class: 'fila' }, h('label', { class: 'campo' }, h('span', null, 'Afiliación / color en el mapa'), afiSel), muestraColor),
    h('label', { class: 'check' }, chkComunic, h('span', null, pol.textoComunicaciones)),
    h('p', null, h('strong', null, 'Firma del titular' + (exigirFirma ? ' *' : ' (opcional)'))), firma.el);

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
    if (c.fechaNacimiento) f.entradas.fechaNacimiento.value = c.fechaNacimiento;
    if (c.genero) f.entradas.genero.value = c.genero;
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
  });

  const boton = h('button', { class: 'primario grande', onclick: guardarRegistro }, 'Guardar registro');
  const resultado = h('div');
  cont.append(h('div', { class: 'registro' }, f.el, h('p', null, estadoGps, ' ', h('button', { type: 'button', class: 'secundario', onclick: capturar }, 'Volver a capturar')), aviso1581, boton, resultado));

  async function guardarRegistro() {
    if (!f.validar()) return;
    const d = f.leer();
    const datos = Object.assign({}, d, {
      afiliacion: chkSensible.checked ? afiSel.value : 'SIN_DATO',
      lat: ubicacion ? ubicacion.lat : '', lng: ubicacion ? ubicacion.lng : '', precisionGps: ubicacion ? ubicacion.precision : '',
      origenUbicacion: ubicacion ? 'gps_registro' : '', creadoOffline: new Date().toISOString(),
      puestoVerificado: marcarVerificado && d.puesto && d.mesa ? new Date().toISOString() : '',
      consentimiento: {
        acepta: chkAcepta.checked, versionPolitica: pol.version, aceptaDatoSensible: chkSensible.checked,
        aceptaComunicaciones: chkComunic.checked, firma: firma.valor(), fecha: new Date().toISOString()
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
    ['cedula', 'nombres', 'apellidos', 'telefono', 'email', 'fechaNacimiento', 'genero', 'mesa', 'direccion', 'etiquetas', 'notas'].forEach((k) => { f.entradas[k].value = ''; });
    Object.entries(ultimo).forEach(([k, v]) => { if (f.entradas[k]) f.entradas[k].value = v || ''; });
    chkAcepta.checked = chkSensible.checked = chkComunic.checked = false;
    afiSel.disabled = true; afiSel.value = 'SIN_DATO'; pintarColor();
    firma.limpiar(); verificacion.textContent = ''; marcarVerificado = false;
    capturar();
    f.entradas.cedula.focus();
  }
}
