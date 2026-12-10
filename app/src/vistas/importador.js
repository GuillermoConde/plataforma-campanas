/**
 * Asistente de importación masiva de votantes desde Excel (.xlsx) o CSV:
 *   1. Elegir archivo  2. Relacionar columnas (se proponen solas)  3. Vista previa con los errores
 *   fila por fila (descargables)  4. Declaración de autorizaciones (Ley 1581)  5. Importación por lotes.
 * La validación es la MISMA del servidor (shared/core.js), así que lo que pasa la vista previa entra.
 */
import { h, limpiar, tarjeta, tabla, aviso, errorAviso, indicador, descargar } from '../ui.js';
import { llamar } from '../api.js';
import { validarVotante, normalizarTexto, soloDigitos } from '../../../shared/core.js';
import { leerArchivoTabla, normalizarFecha, normalizarSiNo } from '../hojas.js';

export const CAMPOS_IMPORTACION = [
  { campo: 'cedula', titulo: 'Cédula', obligatorio: true, sinonimos: ['cedula', 'cc', 'documento', 'numero de documento', 'identificacion', 'no documento'] },
  { campo: 'nombres', titulo: 'Nombres', obligatorio: true, sinonimos: ['nombres', 'nombre', 'primer nombre'] },
  { campo: 'apellidos', titulo: 'Apellidos', obligatorio: true, sinonimos: ['apellidos', 'apellido', 'primer apellido'] },
  { campo: 'direccion', titulo: 'Dirección', obligatorio: true, sinonimos: ['direccion', 'dir', 'direccion de residencia', 'domicilio'] },
  { campo: 'telefono', titulo: 'Celular', sinonimos: ['telefono', 'celular', 'movil', 'tel', 'whatsapp'] },
  { campo: 'email', titulo: 'Correo', sinonimos: ['email', 'correo', 'correo electronico', 'e mail'] },
  { campo: 'fechaNacimiento', titulo: 'Fecha de nacimiento', sinonimos: ['fecha de nacimiento', 'fecha nacimiento', 'nacimiento', 'fechanacimiento'] },
  { campo: 'genero', titulo: 'Género (F/M/O)', sinonimos: ['genero', 'sexo'] },
  { campo: 'barrio', titulo: 'Barrio / vereda', sinonimos: ['barrio', 'vereda', 'sector'] },
  { campo: 'municipio', titulo: 'Municipio', sinonimos: ['municipio', 'ciudad'] },
  { campo: 'puesto', titulo: 'Puesto de votación', sinonimos: ['puesto', 'puesto de votacion', 'lugar de votacion'] },
  { campo: 'mesa', titulo: 'Mesa', sinonimos: ['mesa', 'mesa de votacion'] },
  { campo: 'zonaId', titulo: 'Zona (id)', sinonimos: ['zona', 'zonaid', 'comuna'] },
  { campo: 'etiquetas', titulo: 'Etiquetas', sinonimos: ['etiquetas', 'grupo', 'segmento'] },
  { campo: 'aceptaComunicaciones', titulo: 'Acepta mensajes (sí/no)', sinonimos: ['acepta comunicaciones', 'aceptacomunicaciones', 'acepta mensajes', 'whatsapp autorizado'] },
  { campo: 'aceptaDatoSensible', titulo: 'Autoriza dato sensible (sí/no)', sinonimos: ['acepta dato sensible', 'aceptadatosensible', 'autoriza afiliacion'] },
  { campo: 'afiliacion', titulo: 'Afiliación (código)', sinonimos: ['afiliacion', 'simpatia', 'preferencia'] },
  { campo: 'fechaConsentimiento', titulo: 'Fecha de la autorización', sinonimos: ['fecha consentimiento', 'fechaconsentimiento', 'fecha autorizacion'] },
  { campo: 'referenciaFormato', titulo: 'Referencia del formato firmado', sinonimos: ['referencia formato', 'referenciaformato', 'formato', 'folio'] }
];

/** Propone qué columna del archivo corresponde a cada campo. */
export function proponerMapa(encabezados) {
  const norm = encabezados.map((e) => normalizarTexto(e));
  const mapa = {};
  CAMPOS_IMPORTACION.forEach((c) => {
    const i = norm.findIndex((n) => c.sinonimos.includes(n) || n === normalizarTexto(c.campo));
    if (i >= 0 && !Object.values(mapa).includes(encabezados[i])) mapa[c.campo] = encabezados[i];
  });
  return mapa;
}

/** Convierte filas del archivo en votantes y los valida como lo hará el servidor. */
export function prepararFilas(filas, mapa, versionPolitica) {
  const vistas = {};
  return filas.map((f, i) => {
    const v = {};
    CAMPOS_IMPORTACION.forEach((c) => { if (mapa[c.campo]) v[c.campo] = String(f[mapa[c.campo]] ?? '').trim(); });
    if (v.fechaNacimiento) v.fechaNacimiento = normalizarFecha(v.fechaNacimiento);
    if (v.fechaConsentimiento) v.fechaConsentimiento = normalizarFecha(v.fechaConsentimiento);
    v.aceptaComunicaciones = normalizarSiNo(v.aceptaComunicaciones);
    v.aceptaDatoSensible = normalizarSiNo(v.aceptaDatoSensible);
    if (v.genero) v.genero = ({ f: 'F', femenino: 'F', m: 'M', masculino: 'M' })[normalizarTexto(v.genero)] || 'O';
    if (v.afiliacion) v.afiliacion = v.afiliacion.toUpperCase();
    const val = validarVotante(Object.assign({}, v, { consentimiento: { acepta: true, versionPolitica: versionPolitica || '1', aceptaDatoSensible: v.aceptaDatoSensible === 'true' } }), {});
    const errores = val.errores.slice();
    const ced = soloDigitos(v.cedula);
    if (ced && vistas[ced]) errores.push('Cédula repetida en el archivo (fila ' + vistas[ced] + ')');
    else if (ced) vistas[ced] = i + 2;
    return { fila: i + 2, datos: v, errores };
  });
}

export function montarImportador(cont, versionPolitica) {
  const cuerpo = h('div');
  const entrada = h('input', { type: 'file', accept: '.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  cont.append(tarjeta('Importar votantes desde Excel o CSV',
    h('p', { class: 'nota' }, 'Use la primera hoja del libro con una fila de encabezados. Las columnas se relacionan solas y puede corregirlas.'),
    entrada, cuerpo));
  entrada.addEventListener('change', async () => {
    const archivo = entrada.files[0];
    if (!archivo) return;
    limpiar(cuerpo, h('p', null, 'Leyendo ' + archivo.name + '…'));
    try {
      const t = await leerArchivoTabla(archivo);
      if (!t.filas.length) return limpiar(cuerpo, h('p', { class: 'error' }, 'El archivo no tiene filas de datos.'));
      pasoMapa(cuerpo, t, versionPolitica);
    } catch (e) { limpiar(cuerpo, h('p', { class: 'error' }, e.message)); }
  });
}

function pasoMapa(cuerpo, t, versionPolitica) {
  const mapa = proponerMapa(t.encabezados);
  const selects = {};
  const filasMapa = CAMPOS_IMPORTACION.map((c) => {
    const s = h('select', { 'aria-label': c.titulo }, h('option', { value: '' }, '— No importar —'),
      t.encabezados.map((e) => h('option', { value: e, selected: mapa[c.campo] === e }, e)));
    selects[c.campo] = s;
    return h('tr', null, h('td', null, c.titulo + (c.obligatorio ? ' *' : '')), h('td', null, s),
      h('td', { class: 'nota' }, mapa[c.campo] ? 'Ej.: ' + String(t.filas[0][mapa[c.campo]] || '').substring(0, 30) : ''));
  });
  limpiar(cuerpo,
    h('p', null, h('strong', null, t.filas.length.toLocaleString('es-CO')), ' filas encontradas. Revise la relación de columnas:'),
    h('div', { class: 'tabla-cont' }, h('table', { class: 'tabla' }, h('tbody', null, filasMapa))),
    h('button', { class: 'primario', onclick: () => {
      const m = {};
      Object.entries(selects).forEach(([k, s]) => { if (s.value) m[k] = s.value; });
      const faltan = CAMPOS_IMPORTACION.filter((c) => c.obligatorio && !m[c.campo]).map((c) => c.titulo);
      if (faltan.length) return aviso('Relacione las columnas obligatorias: ' + faltan.join(', '), 'error', 6000);
      pasoVistaPrevia(cuerpo, prepararFilas(t.filas, m, versionPolitica));
    } }, 'Revisar datos'));
}

function pasoVistaPrevia(cuerpo, preparadas) {
  const validas = preparadas.filter((p) => !p.errores.length);
  const conError = preparadas.filter((p) => p.errores.length);
  const declara = h('input', { type: 'checkbox' });
  const progreso = h('div');
  const boton = h('button', { class: 'primario', disabled: !validas.length, onclick: async () => {
    if (!declara.checked) return aviso('Debe declarar que conserva las autorizaciones de los titulares (Ley 1581)', 'error', 6000);
    boton.disabled = true;
    const total = { creados: 0, duplicados: 0, errores: 0 };
    try {
      for (let i = 0; i < validas.length; i += 1000) {
        limpiar(progreso, h('p', null, 'Importando ' + Math.min(i + 1000, validas.length) + ' de ' + validas.length + '…'));
        const r = await llamar('votantes.importar', { filas: validas.slice(i, i + 1000).map((p) => p.datos), declaracionConsentimiento: true });
        total.creados += r.creados; total.duplicados += r.duplicados; total.errores += r.errores.length;
      }
      limpiar(progreso, h('div', { class: 'indicadores' }, indicador('Creados', total.creados), indicador('Ya existían', total.duplicados), indicador('Rechazados por el servidor', total.errores)));
      aviso('Importación terminada', 'ok');
    } catch (e) { errorAviso(e); boton.disabled = false; }
  } }, 'Importar ' + validas.length.toLocaleString('es-CO') + ' registros válidos');
  limpiar(cuerpo,
    h('div', { class: 'indicadores' }, indicador('Filas válidas', validas.length.toLocaleString('es-CO')), indicador('Con errores', conError.length.toLocaleString('es-CO'))),
    conError.length ? h('div', null,
      h('h4', null, 'Errores (primeras 50 filas)'),
      tabla([{ titulo: 'Fila', valor: (p) => p.fila }, { titulo: 'Cédula', valor: (p) => p.datos.cedula || '—' }, { titulo: 'Errores', valor: (p) => p.errores.join('; ') }], conError.slice(0, 50)),
      h('button', { onclick: () => descargar('errores-importacion.csv', 'fila;cedula;errores\n' + conError.map((p) => [p.fila, p.datos.cedula || '', '"' + p.errores.join('; ').replace(/"/g, '""') + '"'].join(';')).join('\n')) }, '⬇ Descargar todos los errores'),
      h('p', { class: 'nota' }, 'Las filas con error no se importan. Corríjalas en el archivo y vuelva a cargarlo: las que ya entraron se detectan como existentes.')) : null,
    h('label', { class: 'check obligatorio' }, declara, h('span', null, 'Declaro que la campaña conserva la autorización firmada (física o digital) de cada titular incluido en el archivo (Ley 1581 de 2012).')),
    boton, progreso);
}
