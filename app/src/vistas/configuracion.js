/**
 * Configuración (solo Coordinador General): módulos, marca blanca, datos de la
 * campaña y del Responsable del tratamiento, política de datos, afiliaciones
 * (colores del mapa), tarjetón del Día "E", opciones, Firebase e importación.
 */
import { montarImportador } from './importador.js';
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso } from '../ui.js';
import { llamar } from '../api.js';
import { estado, guardar, emitir } from '../estado.js';
import { aplicarTema } from '../tema.js';
import { reducirLogo } from '../imagen.js';
import { MODULOS, CORPORACIONES } from '../../../shared/core.js';

export async function render(cont) {
  let conf;
  try { conf = await llamar('config.obtener', {}); } catch (e) { cont.append(h('p', { class: 'error' }, e.message)); return; }
  const refrescar = async () => {
    const p = await llamar('config.publica', {});
    await guardar('conf', p);
    estado.conf = p;
    aplicarTema(p.marca);
    actualizarLogoCabecera(p.marca && p.marca.logo);
  };
  const accion = async (nombre, datos, mensaje) => {
    try { const r = await llamar(nombre, datos); aviso(mensaje || 'Guardado', 'ok'); refrescar().catch(() => {}); return r; } catch (e) { errorAviso(e); return null; }
  };

  // Módulos
  const checks = {};
  cont.append(tarjeta('Módulos habilitados', h('div', { class: 'modulos' }, MODULOS.map((m) => {
    const c = h('input', { type: 'checkbox', checked: conf.modulos[m.codigo] !== false, disabled: m.obligatorio });
    checks[m.codigo] = c;
    return h('label', { class: 'check' }, c, h('span', null, m.nombre + (m.obligatorio ? ' (obligatorio)' : '')));
  })), h('button', { class: 'primario', onclick: () => accion('config.guardarModulos', { modulos: Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, c.checked])) }) }, 'Guardar módulos')));

  // Marca blanca
  let logo = conf.marca.logo || '';
  const vistaLogo = h('div', { class: 'vista-logo' }, logo ? h('img', { src: logo, alt: 'logo' }) : 'Sin logo');
  const fMarca = formulario([{ nombre: 'colorPrimario', etiqueta: 'Color primario', tipo: 'color' }, { nombre: 'colorSecundario', etiqueta: 'Color secundario', tipo: 'color' }, { nombre: 'eslogan', etiqueta: 'Eslogan' }], conf.marca);
  const archivoLogo = h('input', { type: 'file', accept: 'image/*', onchange: async () => { logo = await reducirLogo(archivoLogo.files[0]); limpiar(vistaLogo, h('img', { src: logo, alt: 'logo' })); } });
  cont.append(tarjeta('Marca blanca (logo y colores)', fMarca.el, h('label', { class: 'campo' }, h('span', null, 'Logo'), archivoLogo), vistaLogo,
    h('button', { class: 'primario', onclick: () => accion('config.guardarMarca', Object.assign(fMarca.leer(), { logo })) }, 'Guardar marca')));

  // Campaña y responsable del tratamiento
  const fCamp = formulario([
    { tipo: 'titulo', etiqueta: 'Campaña' }, { nombre: 'nombre', etiqueta: 'Nombre de la campaña', requerido: true }, { nombre: 'candidato', etiqueta: 'Candidato(a)' },
    { nombre: 'cargo', etiqueta: 'Cargo', tipo: 'select', opciones: ['Concejo', 'Alcaldía', 'Asamblea', 'JAL', 'Gobernación', 'Cámara', 'Senado', 'Otro'].map((x) => ({ valor: x, texto: x })) },
    { nombre: 'municipio', etiqueta: 'Municipio' }, { nombre: 'departamento', etiqueta: 'Departamento' }, { nombre: 'eleccion', etiqueta: 'Fecha de elección', tipo: 'date' }
  ], conf.campana);
  const fResp = formulario([
    { tipo: 'titulo', etiqueta: 'Responsable del tratamiento (Ley 1581)' }, { nombre: 'nombre', etiqueta: 'Nombre / razón social', requerido: true },
    { nombre: 'documento', etiqueta: 'Cédula / NIT', requerido: true }, { nombre: 'domicilio', etiqueta: 'Domicilio', requerido: true },
    { nombre: 'correo', etiqueta: 'Correo para derechos de titulares', tipo: 'email', requerido: true }, { nombre: 'urlPolitica', etiqueta: 'URL de la política publicada' }
  ], conf.responsable);
  cont.append(tarjeta('Campaña y responsable', fCamp.el, fResp.el, h('button', { class: 'primario', onclick: () => {
    if (fCamp.validar() && fResp.validar()) accion('config.guardarCampana', { campana: fCamp.leer(), responsable: fResp.leer() });
  } }, 'Guardar')));

  // Política
  const fPol = formulario([{ nombre: 'texto', etiqueta: 'Texto de autorización', tipo: 'textarea' }, { nombre: 'textoSensible', etiqueta: 'Autorización de dato sensible', tipo: 'textarea' },
    { nombre: 'textoComunicaciones', etiqueta: 'Autorización de comunicaciones', tipo: 'textarea' }], conf.politica);
  fPol.el.querySelectorAll('textarea').forEach((t) => { t.rows = 6; });
  cont.append(tarjeta('Política de tratamiento · versión ' + conf.politica.version, h('p', { class: 'nota' }, 'Variables: {responsable} {documentoResponsable} {domicilio} {correoResponsable} {urlPolitica}. Guardar crea una nueva versión; los consentimientos previos conservan la suya.'),
    fPol.el, h('button', { class: 'primario', onclick: () => accion('config.guardarPolitica', fPol.leer(), 'Nueva versión de la política publicada') }, 'Publicar nueva versión')));

  // Afiliaciones
  const afis = estado.conf.afiliaciones || [];
  const editarAfi = async (a) => {
    const f = formulario([{ nombre: 'codigo', etiqueta: 'Código', requerido: true }, { nombre: 'nombre', etiqueta: 'Nombre', requerido: true }, { nombre: 'color', etiqueta: 'Color', tipo: 'color', requerido: true },
      { nombre: 'esPropia', etiqueta: 'Es de nuestra campaña', tipo: 'checkbox' }, { nombre: 'orden', etiqueta: 'Orden', tipo: 'number' }], a);
    if (await modal('Afiliación', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) === 'ok') { await accion('config.guardarAfiliacion', f.leer()); emitir('recargar-vista'); }
  };
  cont.append(tarjeta('Afiliaciones y colores del mapa', tabla([{ titulo: 'Color', valor: (a) => h('span', { class: 'chip', style: { background: a.color } }, a.codigo) }, { titulo: 'Nombre', valor: (a) => a.nombre }], afis, editarAfi),
    h('button', { onclick: () => editarAfi({ color: '#888888' }) }, '+ Afiliación (otra candidatura)')));

  // Tarjetón
  const tarjeton = h('div');
  const pintarTarjeton = async () => {
    const c = await llamar('diae.candidatos', {}).catch(() => []);
    limpiar(tarjeton, tabla([{ titulo: 'Corporación', valor: (x) => (CORPORACIONES.find((k) => k.codigo === x.corporacion) || {}).nombre || x.corporacion }, { titulo: 'Orden', valor: (x) => x.orden }, { titulo: 'Código', valor: (x) => x.codigo }, { titulo: 'Candidato / lista', valor: (x) => x.nombre }, { titulo: 'Partido', valor: (x) => x.partido },
      { titulo: '', valor: (x) => h('button', { class: 'secundario', onclick: async (e) => { e.stopPropagation(); await accion('config.eliminarCandidatoTarjeton', { codigo: x.codigo }, 'Eliminado'); pintarTarjeton(); } }, 'Quitar') }], c, editarCand),
    h('button', { onclick: () => editarCand({}) }, '+ Opción del tarjetón'));
  };
  const editarCand = async (c) => {
    const f = formulario([{ nombre: 'corporacion', etiqueta: 'Corporación', tipo: 'select', vacio: false, opciones: CORPORACIONES.map((k) => ({ valor: k.codigo, texto: k.nombre })) },
      { nombre: 'codigo', etiqueta: 'Código (único en todo el tarjetón)', requerido: true }, { nombre: 'nombre', etiqueta: 'Candidato / lista', requerido: true }, { nombre: 'partido', etiqueta: 'Partido' },
      { nombre: 'esPropio', etiqueta: 'Es nuestro candidato', tipo: 'checkbox' }, { nombre: 'orden', etiqueta: 'Orden', tipo: 'number' }], c);
    if (await modal('Tarjetón', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) === 'ok') { await accion('config.guardarCandidatoTarjeton', f.leer()); pintarTarjeton(); }
  };
  cont.append(tarjeta('Tarjetón del Día "E"', h('p', { class: 'nota' }, 'Agregue las opciones de cada corporación. Las corporaciones activas de la jornada se eligen en Día "E" → Configurar jornada.'), tarjeton));
  pintarTarjeton();

  // Opciones
  const o = conf.opciones;
  const fOp = formulario([
    { nombre: 'exigirFirma', etiqueta: 'Exigir firma táctil en cada registro', tipo: 'checkbox' },
    { nombre: 'radioCheckinMetros', etiqueta: 'Radio de check-in de testigos (m)', tipo: 'number' },
    { nombre: 'topeAporteIndividual', etiqueta: 'Tope de aporte individual (COP, 0 = sin control)', tipo: 'number' },
    { nombre: 'segMayor', etiqueta: 'Donante "mayor" desde (COP)', tipo: 'number' }, { nombre: 'segMedio', etiqueta: 'Donante "medio" desde (COP)', tipo: 'number' },
    { nombre: 'horarioActivo', etiqueta: 'Limitar horario de envío de mensajes', tipo: 'checkbox' },
    { nombre: 'horaInicio', etiqueta: 'Hora inicio', tipo: 'number' }, { nombre: 'horaFin', etiqueta: 'Hora fin', tipo: 'number' }
  ], { exigirFirma: o.exigirFirma, radioCheckinMetros: o.radioCheckinMetros, topeAporteIndividual: o.topeAporteIndividual, segMayor: o.segmentosDonantes.mayor, segMedio: o.segmentosDonantes.medio,
    horarioActivo: o.horarioMarketing.activo, horaInicio: o.horarioMarketing.inicio, horaFin: o.horarioMarketing.fin });
  const reglas = formulario(Object.keys(o.reglasPuntos).map((k) => ({ nombre: k, etiqueta: 'Puntos: ' + k.replace(/_/g, ' '), tipo: 'number' })), o.reglasPuntos);
  cont.append(tarjeta('Opciones', fOp.el, h('h4', null, 'Reglas de puntos'), reglas.el, h('button', { class: 'primario', onclick: () => {
    const d = fOp.leer();
    accion('config.guardarOpciones', { exigirFirma: d.exigirFirma, radioCheckinMetros: d.radioCheckinMetros, topeAporteIndividual: d.topeAporteIndividual,
      segmentosDonantes: { mayor: d.segMayor, medio: d.segMedio }, horarioMarketing: { activo: d.horarioActivo, inicio: d.horaInicio, fin: d.horaFin, domingos: false }, reglasPuntos: reglas.leer() });
  } }, 'Guardar opciones')));

  // Firebase
  const fFb = formulario([{ nombre: 'modo', etiqueta: 'Modo', tipo: 'select', vacio: false, opciones: [{ valor: 'central', texto: 'Proyecto del proveedor (recomendado)' }, { valor: 'propio', texto: 'Proyecto propio de la campaña' }, { valor: 'ninguno', texto: 'Sin Firebase (chat básico)' }] },
    { nombre: 'config', etiqueta: 'firebaseConfig (JSON de la app web)', tipo: 'textarea' }], { modo: conf.firebase.modo, config: conf.firebase.config ? JSON.stringify(conf.firebase.config, null, 1) : '' });
  cont.append(tarjeta('Tiempo real (Firebase)', fFb.el, h('button', { class: 'primario', onclick: () => {
    const d = fFb.leer();
    let cfg = null;
    try { cfg = d.config ? JSON.parse(d.config) : null; } catch (e) { return aviso('JSON inválido', 'error'); }
    accion('config.guardarFirebase', { modo: d.modo, config: cfg });
  } }, 'Guardar'), h('p', { class: 'nota' }, 'En modo "propio" configure FIREBASE_SA_EMAIL y FIREBASE_SA_KEY en Propiedades del script (ver guía).')));

  // Seguridad, retención, respaldos, auditoría archivada y base por municipio
  const mant = h('div');
  cont.append(mant);
  pintarMantenimiento(mant, conf, accion);

  // Importación masiva (Excel o CSV) con vista previa de errores
  montarImportador(cont, conf.politica && conf.politica.version);
}

async function pintarMantenimiento(cont, conf, accion) {
  let e;
  try { e = await llamar('mantenimiento.estado', {}); } catch (err) { return; }
  const ret = e.retencion || {};
  const textoRet = {
    inactiva: 'Desactivada: los datos se conservan hasta que la campaña los suprima.',
    sin_fecha: 'Configure la fecha de elección (arriba) para programarla.',
    programada: 'Se anonimizarán el ' + ret.fechaLimite + ' (en ' + ret.dias + ' días). Se avisa por correo 30, 7 y 1 día antes.',
    vencida: 'La fecha llegó: se aplicará en la próxima revisión diaria.',
    aplicada: 'Ya aplicada para la elección del ' + ret.eleccion + '.'
  }[ret.estado] || '';
  const fRet = formulario([{ nombre: 'activo', etiqueta: 'Anonimizar automáticamente después de la elección', tipo: 'checkbox' },
    { nombre: 'meses', etiqueta: 'Meses después de la fecha de elección', tipo: 'number', atributos: { min: 1, max: 120 } }],
  { activo: (conf.retencion || {}).activo !== false, meses: (conf.retencion || {}).meses || 6 });
  const fSeg = formulario([{ nombre: 'dosPasos', etiqueta: 'Verificación en dos pasos (código por correo) para Coordinador General y Gerencia', tipo: 'checkbox' }],
    { dosPasos: (conf.seguridad || {}).dosPasos !== false });
  const fResp = formulario([{ nombre: 'activo', etiqueta: 'Respaldo semanal automático (domingos, se conservan 8 semanas)', tipo: 'checkbox' }], { activo: (e.respaldo || {}).activo !== false });
  const municipio = h('input', { placeholder: 'Municipio, p. ej. Neiva', 'aria-label': 'Municipio a separar' });
  const p = e.particiones || { municipios: [] };
  cont.append(
    tarjeta('Seguridad del ingreso', fSeg.el, h('button', { class: 'primario', onclick: () => accion('config.guardarSeguridad', fSeg.leer()) }, 'Guardar')),
    tarjeta('Retención de datos (Ley 1581)', h('p', null, textoRet), fRet.el,
      h('p', { class: 'nota' }, 'Se anonimizan votantes y contactos. Los aportes de donantes se conservan por obligación legal. Si renueva para otra elección, cambie la fecha de elección antes de la fecha límite.'),
      h('button', { class: 'primario', onclick: () => accion('config.guardarRetencion', fRet.leer()) }, 'Guardar')),
    tarjeta('Respaldos', fResp.el,
      h('p', null, (e.respaldo && e.respaldo.ultimo) ? 'Último respaldo: ' + new Date(e.respaldo.ultimo).toLocaleString('es-CO') : 'Aún no hay respaldos.'),
      h('button', { class: 'primario', onclick: () => accion('config.guardarRespaldo', fResp.leer()) }, 'Guardar'), ' ',
      h('button', { onclick: () => accion('mantenimiento.respaldarAhora', {}, 'Respaldo creado en su Drive') }, 'Respaldar ahora')),
    tarjeta('Auditoría archivada', (e.archivosAuditoria || []).length
      ? tabla([{ titulo: 'Año', valor: (x) => x.anio }, { titulo: 'Filas', valor: (x) => x.filas }, { titulo: 'Libro', valor: (x) => h('a', { href: 'https://docs.google.com/spreadsheets/d/' + x.spreadsheetId, target: '_blank', rel: 'noopener' }, 'Abrir') }], e.archivosAuditoria)
      : h('p', { class: 'nota' }, 'Cada 1 de enero la auditoría del año anterior pasa a un libro protegido en su Drive, sin romper la cadena de verificación.')),
    tarjeta('Base de votantes por municipio', h('p', { class: 'nota' }, 'Para campañas de más de 100.000 registros: los votantes de un municipio pasan a su propio libro. La app funciona igual.'),
      h('p', null, 'Libro principal: ' + (p.principal || 0).toLocaleString('es-CO') + ' votantes.'),
      p.municipios.length ? tabla([{ titulo: 'Municipio', valor: (x) => x.municipio }, { titulo: 'Votantes', valor: (x) => x.votantes.toLocaleString('es-CO') },
        { titulo: 'Libro', valor: (x) => h('a', { href: 'https://docs.google.com/spreadsheets/d/' + x.spreadsheetId, target: '_blank', rel: 'noopener' }, 'Abrir') }], p.municipios) : null,
      h('div', { class: 'acciones' }, municipio, h('button', { onclick: () => {
        if (!municipio.value.trim()) return aviso('Escriba el municipio', 'error');
        accion('mantenimiento.particionar', { municipio: municipio.value.trim() }, 'Municipio separado en su propio libro');
      } }, 'Separar municipio')))
  );
}

/** El logo de la cabecera se dibuja al entrar: al cambiarlo se actualiza sin recargar. */
function actualizarLogoCabecera(logo) {
  const cab = document.querySelector('.cabecera');
  if (!cab) return;
  let img = cab.querySelector('img.logo');
  if (!logo) { if (img) img.remove(); return; }
  if (!img) {
    img = document.createElement('img');
    img.className = 'logo';
    img.alt = '';
    const boton = cab.querySelector('.boton-menu');
    if (boton) boton.after(img); else cab.prepend(img);
  }
  img.src = logo;
}
