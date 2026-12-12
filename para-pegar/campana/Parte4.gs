/* Plataforma de campañas v1.1.0 – campana – Parte4 de 4. Pegue TODO este texto en un archivo llamado Parte4. */

/* ===== Licencia.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Licencia de la campaña y comunicación con la hoja maestra del proveedor.
 *
 * La fecha de vencimiento vive en la hoja maestra del proveedor. La instancia
 * la consulta a diario (activador) y guarda una copia local, de modo que el
 * control funciona aun si el servidor central no responde.
 * Con licencia vencida la instancia queda en SOLO LECTURA: el candidato
 * conserva acceso y exportación de SUS datos (son de su propiedad), pero no
 * puede registrar ni modificar.
 */
var Central = (function () {
  function props() { return PropertiesService.getScriptProperties(); }

  function llamar(accion, datos) {
    var url = props().getProperty('MASTER_URL');
    if (!url) throw new ErrorApp('SIN_CENTRAL', 'MASTER_URL no configurada');
    var cuerpo = {
      accion: accion,
      datos: Object.assign({ tenantId: props().getProperty('TENANT_ID'), secreto: props().getProperty('TENANT_SECRETO') }, datos || {})
    };
    var r = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'text/plain', payload: JSON.stringify(cuerpo),
      muteHttpExceptions: true, followRedirects: true
    });
    var json = JSON.parse(r.getContentText());
    if (!json.ok) throw new ErrorApp(json.codigo || 'CENTRAL', json.mensaje || 'Error del servidor central');
    return json.datos;
  }

  return { llamar: llamar };
})();

var Licencia = (function () {

  function estado() {
    var l = Conf.obtener().licencia || {};
    if (!l.vencimiento) return { estado: 'sin_verificar', dias: null, soloLectura: false, vencimiento: '' };
    var e = Core.estadoLicencia(l.vencimiento, new Date(), Number(l.diasGracia || 15), 30, l.suspendida === true);
    e.vencimiento = l.vencimiento;
    e.revisado = l.revisado;
    return e;
  }

  function soloLectura() { return estado().soloLectura === true; }

  /** Consulta la hoja maestra y actualiza la copia local. */
  function revisar() {
    var datos = Central.llamar('instancia.licencia', {});
    Conf.guardar('licencia', {
      vencimiento: datos.vencimiento, diasGracia: datos.diasGracia, suspendida: datos.suspendida === true,
      plan: datos.plan, revisado: Db.ahora()
    }, null);
    if (datos.pimienta) PropertiesService.getScriptProperties().setProperty('HUELLA_PIMIENTA', datos.pimienta);
    return estado();
  }

  return { estado: estado, soloLectura: soloLectura, revisar: revisar };
})();

/** Activador diario (creado por instalar()). */
function tareaDiaria() {
  Db._reiniciar(); Conf._reiniciar();
  try { asegurarActivadorActivo(); } catch (e0) { console.warn('Activador de velocidad: ' + e0.message); }
  try { Licencia.revisar(); } catch (e) { console.warn('No se pudo revisar la licencia: ' + e.message); }
  try { Analisis.reportarMetricasCentral(); } catch (e2) { console.warn('Métricas: ' + e2.message); }
  try { limpiarIdempotencia(); } catch (e3) { console.warn('Limpieza: ' + e3.message); }
  try { Huellas.enviar(); } catch (e4) { console.warn('Huellas: ' + e4.message); }
  try { Mantenimiento.archivarAuditoria(); } catch (e5) { console.warn('Archivo de auditoría: ' + e5.message); }
  try { Mantenimiento.aplicarRetencion(); } catch (e6) { console.warn('Retención: ' + e6.message); }
}

/**
 * Aviso al proveedor de personas registradas en varias campañas, SIN revelar la cédula:
 * se envía sha256(pimienta|cédula) recortado a 32 caracteres. La pimienta la entrega el
 * servidor central junto con la licencia.
 */
var Huellas = (function () {
  function props() { return PropertiesService.getScriptProperties(); }

  function huella(cedula) {
    var pim = props().getProperty('HUELLA_PIMIENTA');
    if (!pim) return null;
    return Auditoria.sha256Hex(pim + '|' + String(cedula)).substring(0, 32);
  }

  /** Envía las huellas de los votantes nuevos desde el último envío (y las retiradas por supresión). */
  function enviar() {
    if (!props().getProperty('HUELLA_PIMIENTA') || !props().getProperty('MASTER_URL')) return { enviadas: 0 };
    var desde = props().getProperty('HUELLAS_ULTIMO') || '';
    var hasta = Db.ahora();
    var nuevas = Db.todos('Votantes').filter(function (v) { return v.estado !== 'suprimido' && String(v.actualizado || v.creado) > desde && Core.validarCedula(v.cedula).ok; })
      .map(function (v) { return huella(v.cedula); });
    var quitar = JSON.parse(props().getProperty('HUELLAS_QUITAR') || '[]');
    for (var i = 0; i < Math.max(nuevas.length, 1); i += 5000) {
      Central.llamar('instancia.huellas', { agregar: nuevas.slice(i, i + 5000), quitar: i === 0 ? quitar : [] });
    }
    props().setProperty('HUELLAS_ULTIMO', hasta);
    props().deleteProperty('HUELLAS_QUITAR');
    return { enviadas: nuevas.length, retiradas: quitar.length };
  }

  /** Tras una supresión, la huella se retira en el siguiente envío (o de inmediato si la cola se llena). */
  function marcarRetiro(cedula) {
    var h = huella(cedula);
    if (!h) return;
    var l = JSON.parse(props().getProperty('HUELLAS_QUITAR') || '[]');
    if (l.indexOf(h) < 0) l.push(h);
    if (l.length >= 200) { // una propiedad de script admite ~9 KB
      try { Central.llamar('instancia.huellas', { agregar: [], quitar: l }); l = []; } catch (e) { l = l.slice(-200); }
    }
    props().setProperty('HUELLAS_QUITAR', JSON.stringify(l));
  }

  /** Retiro masivo (política de retención): se envía directamente en bloques. */
  function retirarVarias(hashes) {
    for (var i = 0; i < hashes.length; i += 5000) Central.llamar('instancia.huellas', { agregar: [], quitar: hashes.slice(i, i + 5000) });
  }

  return { enviar: enviar, huella: huella, marcarRetiro: marcarRetiro, retirarVarias: retirarVarias };
})();

function limpiarIdempotencia() {
  var limite = new Date(Date.now() - 30 * 86400000).toISOString();
  var filas = Db.todos('Idempotencia');
  var quedan = filas.filter(function (f) { return f.fecha >= limite; });
  if (quedan.length < filas.length) Db.reemplazarTodo('Idempotencia', quedan);
}

MODULOS_API.push(function (R) {
  R.accion('config.revisarLicencia', {
    modulo: 'config', permiso: 'admin', licenciaLibre: true,
    handler: function () { return Licencia.revisar(); }
  });
});


/**
 * Velocidad: cada 10 minutos, de 6 a. m. a 10 p. m., deja lista en caché la configuración
 * (la consulta más frecuente) y mantiene "despierto" el script. Usa ~100 ejecuciones cortas al día,
 * muy por debajo del límite gratuito de 90 minutos diarios de activadores.
 */
function mantenerActivo() {
  var hora = Number(Utilities.formatDate(new Date(), 'America/Bogota', 'H'));
  if (hora < 6 || hora >= 22) return;
  var t0 = Date.now();
  Db._reiniciar();
  Conf._reiniciar();
  CacheService.getScriptCache().remove('config');
  Conf.obtener();
  var t = Db._tiempos();
  console.log('TIEMPO mantenerActivo total=' + (Date.now() - t0) + 'ms abrirHoja=' + t.abrir + 'ms leer=' + t.leer + 'ms');
}

function asegurarActivadorActivo() {
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'mantenerActivo'; });
  if (!existe) ScriptApp.newTrigger('mantenerActivo').timeBased().everyMinutes(10).create();
}


/* ===== Main.js ===== */
/**
 * Puntos de entrada HTTP del Web App de la campaña.
 *
 * El frontend envía POST con Content-Type "text/plain" (evita el preflight
 * CORS, que Apps Script no soporta) y cuerpo JSON:
 *   { accion, token, datos, clienteId, dispositivo }
 */
function doPost(e) {
  var peticion;
  try {
    peticion = JSON.parse(e && e.postData && e.postData.contents || '{}');
  } catch (err) {
    return respuestaJson({ ok: false, codigo: 'JSON', mensaje: 'Cuerpo JSON inválido' });
  }
  return respuestaJson(Router.manejar(peticion));
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.accion === 'salud') {
    return respuestaJson({ ok: true, version: APP.VERSION_API, instalada: !!PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') });
  }
  if (p.habeas === '1') {
    var t = HtmlService.createTemplateFromFile('Habeas');
    t.conf = Conf.publica();
    return t.evaluate().setTitle('Derechos del titular de datos').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  return HtmlService.createHtmlOutput(
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<h2>API de campaña activa</h2><p>Use la aplicación para ingresar. ' +
    '<a href="?habeas=1">Ejercer mis derechos sobre datos personales (Ley 1581)</a></p>');
}

function respuestaJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Usado por la página pública de Habeas Data (google.script.run). */
function radicarSolicitudPublica(datos) {
  return Router.manejar({ accion: 'habeas.radicarPublica', datos: datos });
}


/* ===== Mantenimiento.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Mantenimiento automático de la base de la campaña:
 *  - Respaldo semanal: copia completa del libro (y de los libros por municipio) en el Drive del candidato.
 *    Se conservan las últimas 8 semanas.
 *  - Archivo anual de la auditoría: al cambiar de año, las filas de años anteriores pasan a un libro
 *    "Auditoría <año>" protegido; la cadena de hashes continúa sin romperse.
 *  - Política de retención: N meses después de la fecha de elección se anonimizan los datos personales
 *    de votantes y contactos (los aportes de donantes se conservan por obligación legal). Se avisa por
 *    correo al Coordinador General 30, 7 y 1 día antes.
 *  - Base por municipio: para campañas de más de 100.000 registros, los votantes de un municipio pasan a
 *    su propio libro (Sheets se vuelve lento cerca de 2–3 millones de celdas por libro).
 */
var Mantenimiento = (function () {
  function props() { return PropertiesService.getScriptProperties(); }
  function hoyISO(d) { return (d || new Date()).toISOString().substring(0, 10); }

  function moverA(id, clave) {
    try { DriveApp.getFileById(id).moveTo(carpeta(clave)); } catch (e) { console.warn('No se pudo mover el archivo: ' + e.message); }
  }

  function protegerHoja(h) {
    var p = h.protect();
    p.setDescription('Archivo de auditoría: solo lectura');
    p.removeEditors(p.getEditors());
    if (p.canDomainEdit()) p.setDomainEdit(false);
  }

  /* ---------------- Respaldo semanal ---------------- */

  function respaldar(ahora) {
    var conf = Conf.obtener();
    if (conf.respaldo && conf.respaldo.activo === false) return { omitido: true };
    var fecha = hoyISO(ahora);
    var destino = carpeta('RESPALDOS');
    var nombre = (conf.campana && conf.campana.nombre) || 'Campaña';
    var ids = [Db.libro().getId()].concat(Db.librosDe('Votantes').filter(Boolean));
    var copias = ids.map(function (id, i) {
      return DriveApp.getFileById(id).makeCopy('Respaldo ' + fecha + ' - ' + nombre + (i ? ' - parte ' + (i + 1) : ''), destino).getId();
    });
    // Conserva las últimas N semanas (cada semana puede tener varias partes)
    var archivos = [];
    var it = destino.getFiles();
    while (it.hasNext()) archivos.push(it.next());
    archivos.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    var limite = APP.RESPALDOS_A_CONSERVAR * ids.length;
    var borrados = 0;
    archivos.slice(limite).forEach(function (f) { f.setTrashed(true); borrados++; });
    Conf.guardar('respaldo', { activo: true, ultimo: Db.ahora(), archivos: copias.length }, null);
    return { fecha: fecha, copias: copias.length, eliminadosAntiguos: borrados, carpetaUrl: destino.getUrl() };
  }

  /* ---------------- Archivo anual de la auditoría ---------------- */

  function archivarAuditoria(ahora) {
    var anio = String((ahora || new Date()).getUTCFullYear());
    var filas = Db.todos('Auditoria');
    var n = 0;
    while (n < filas.length && String(filas[n].fecha).substring(0, 4) < anio) n++;
    if (!n) return { archivadas: 0 };
    var viejas = filas.slice(0, n);
    var porAnio = {};
    viejas.forEach(function (f) { var a = String(f.fecha).substring(0, 4); (porAnio[a] = porAnio[a] || []).push(f); });
    var conf = Conf.obtener();
    var registro = (conf.archivosAuditoria && conf.archivosAuditoria.lista) || [];
    Object.keys(porAnio).sort().forEach(function (a) {
      var lista = porAnio[a];
      var ss = SpreadsheetApp.create('Auditoría ' + a + ' - ' + ((conf.campana && conf.campana.nombre) || 'Campaña'));
      Db.crearTablas(ss, ['Auditoria']);
      Db.escribirEn(ss, 'Auditoria', lista);
      protegerHoja(ss.getSheetByName('Auditoria'));
      moverA(ss.getId(), 'AUDITORIA_ARCHIVO');
      registro.push({ anio: a, spreadsheetId: ss.getId(), filas: lista.length, hashInicio: lista[0].hashPrevio, hashFinal: lista[lista.length - 1].hash, fecha: Db.ahora() });
    });
    Db.conBloqueo(function () {
      Db.reemplazarTodo('Auditoria', filas.slice(n));
      props().setProperty('AUDITORIA_INICIO_HASH', viejas[viejas.length - 1].hash);
    });
    Conf.guardar('archivosAuditoria', { lista: registro }, null);
    Auditoria.registrar(null, 'auditoria.archivo', 'auditoria', { anios: Object.keys(porAnio), filas: n }, n, 'sistema');
    return { archivadas: n, anios: Object.keys(porAnio) };
  }

  /* ---------------- Política de retención ---------------- */

  function estadoRetencion(ahora) {
    var conf = Conf.obtener();
    var r = conf.retencion || {};
    var eleccion = conf.campana && conf.campana.eleccion;
    if (!r.activo) return { estado: 'inactiva' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(eleccion || ''))) return { estado: 'sin_fecha', mensaje: 'Configure la fecha de elección para aplicar la retención' };
    var lim = new Date(eleccion + 'T00:00:00Z');
    lim.setUTCMonth(lim.getUTCMonth() + Number(r.meses || 6));
    var dias = Math.ceil((lim.getTime() - (ahora || new Date()).getTime()) / 86400000);
    return { estado: r.aplicada === eleccion ? 'aplicada' : (dias <= 0 ? 'vencida' : 'programada'), fechaLimite: hoyISO(lim), dias: dias, meses: Number(r.meses || 6), eleccion: eleccion };
  }

  function aplicarRetencion(ahora) {
    var e = estadoRetencion(ahora);
    if (e.estado !== 'programada' && e.estado !== 'vencida') return e;
    var conf = Conf.obtener();
    var r = conf.retencion;
    var avisos = r.avisos || {};
    var admin = props().getProperty('ADMIN_EMAIL');
    if (e.estado === 'programada') {
      [30, 7, 1].forEach(function (d) {
        var k = e.eleccion + ':' + d;
        if (e.dias <= d && !avisos[k] && admin) {
          try {
            MailApp.sendEmail(admin, 'Aviso: los datos personales de la campaña se anonimizarán en ' + e.dias + ' días',
              'La política de retención de "' + conf.campana.nombre + '" anonimizará el ' + e.fechaLimite + ' los datos personales de votantes y contactos ' +
              '(' + e.meses + ' meses después de la elección del ' + e.eleccion + ').\n\nSi la campaña continúa (por ejemplo, una nueva elección con la ' +
              'misma base y autorizaciones que lo permitan), cambie la fecha de elección o desactive la retención en Configuración antes de esa fecha. ' +
              'Exporte lo que necesite conservar.');
          } catch (err) { console.warn(err.message); }
          avisos[k] = true;
        }
      });
      Conf.guardar('retencion', { activo: true, meses: e.meses, avisos: avisos }, null);
      return estadoRetencion(ahora);
    }
    // Vencida: anonimización masiva (no se puede deshacer; los respaldos semanales caducan en 8 semanas)
    var marca = function (doc) { return 'SUPRIMIDO-' + Auditoria.sha256Hex(doc + '|' + props().getProperty('SECRETO_SESION')).substring(0, 12); };
    var huellas = [];
    var votantes = Db.transformarTodo('Votantes', function (v) {
      if (v.estado === 'suprimido') return null;
      var h = Huellas.huella(v.cedula);
      if (h) huellas.push(h);
      return Object.assign(v, { cedula: marca(v.cedula), nombres: '', apellidos: '', telefono: '', email: '', fechaNacimiento: '', direccion: '',
        notas: '', etiquetas: '', lat: '', lng: '', aceptaComunicaciones: false, estado: 'suprimido', actualizado: Db.ahora() });
    });
    var contactos = Db.transformarTodo('Contactos', function (c) {
      if (c.estado === 'suprimido') return null;
      return Object.assign(c, { documento: marca(c.documento), nombres: '', apellidos: '', telefono: '', email: '', notas: '', estado: 'suprimido', actualizado: Db.ahora() });
    });
    Db.transformarTodo('Asistencias', function (a) {
      if (String(a.documento).indexOf('SUPRIMIDO-') === 0 || !a.documento) return null;
      return Object.assign(a, { documento: marca(a.documento), nombre: '', telefono: '' });
    });
    Db.transformarTodo('Consentimientos', function (c) {
      if (c.revocado === true || c.titularTipo === 'donante') return null;
      return Object.assign(c, { revocado: true, fechaRevocacion: Db.ahora(), titularNombre: '' });
    });
    Conf.guardar('retencion', { activo: true, meses: e.meses, avisos: avisos, aplicada: e.eleccion, fechaAplicada: Db.ahora() }, null);
    Auditoria.registrar(null, 'retencion.aplicada', 'habeas', { eleccion: e.eleccion, votantes: votantes, contactos: contactos }, votantes + contactos, 'sistema');
    try { if (huellas.length) Huellas.retirarVarias(huellas); } catch (err2) { console.warn('Huellas: ' + err2.message); }
    return { estado: 'aplicada', votantes: votantes, contactos: contactos };
  }

  /* ---------------- Base por municipio ---------------- */

  function particionar(ctx, d) {
    var municipio = String(d.municipio || '').trim();
    if (!municipio) throw new ErrorApp('VALIDACION', 'Indique el municipio');
    var conf = Conf.obtener();
    var ss = SpreadsheetApp.create('Votantes - ' + municipio + ' - ' + ((conf.campana && conf.campana.nombre) || 'Campaña'));
    var movidos = Db.crearParticion('Votantes', municipio, ss);
    moverA(ss.getId(), 'PARTICIONES');
    return { municipio: municipio, movidos: movidos, spreadsheetId: ss.getId(), registros: movidos };
  }

  function particiones() {
    var mapa = Db.particiones('Votantes') || {};
    var conteo = {};
    Db.todos('Votantes').forEach(function (v) { conteo[v._libro] = (conteo[v._libro] || 0) + 1; });
    var lista = Object.keys(mapa).map(function (k) { return { municipio: k, spreadsheetId: mapa[k], votantes: conteo[mapa[k]] || 0 }; });
    return { principal: conteo[''] || 0, municipios: lista, total: Db.todos('Votantes').length };
  }

  function estado() {
    var conf = Conf.obtener();
    return {
      retencion: estadoRetencion(), respaldo: conf.respaldo || {}, archivosAuditoria: (conf.archivosAuditoria && conf.archivosAuditoria.lista) || [],
      particiones: particiones(), seguridad: conf.seguridad || {}
    };
  }

  return {
    respaldar: respaldar, archivarAuditoria: archivarAuditoria, aplicarRetencion: aplicarRetencion, estadoRetencion: estadoRetencion,
    particionar: particionar, particiones: particiones, estado: estado
  };
})();

/** Activador semanal (domingo 3 a. m.), creado por la instalación. */
function respaldoSemanal() {
  Db._reiniciar(); Conf._reiniciar();
  try { Mantenimiento.respaldar(); } catch (e) { console.warn('Respaldo: ' + e.message); }
}

MODULOS_API.push(function (R) {
  R.accion('mantenimiento.estado', { modulo: 'config', permiso: 'admin', handler: function () { return Mantenimiento.estado(); } });
  R.accion('mantenimiento.respaldarAhora', { modulo: 'config', permiso: 'admin', licenciaLibre: true, auditar: 'respaldo', handler: function () { return Mantenimiento.respaldar(); } });
  R.accion('mantenimiento.particionar', { modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config', handler: Mantenimiento.particionar });
  R.accion('config.guardarRetencion', {
    modulo: 'config', permiso: 'admin', escritura: true, licenciaLibre: true, auditar: 'config',
    handler: function (ctx, d) {
      var r = Conf.obtener().retencion || {};
      var meses = Number(d.meses);
      if (!(meses >= 1 && meses <= 120)) throw new ErrorApp('VALIDACION', 'Meses de retención entre 1 y 120');
      Conf.guardar('retencion', { activo: d.activo !== false, meses: meses, avisos: r.avisos || {}, aplicada: r.aplicada || '' }, ctx.usuario);
      return Mantenimiento.estadoRetencion();
    }
  });
  R.accion('config.guardarSeguridad', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      Conf.guardar('seguridad', { dosPasos: d.dosPasos !== false }, ctx.usuario);
      return Conf.obtener().seguridad;
    }
  });
  R.accion('config.guardarRespaldo', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      var r = Conf.obtener().respaldo || {};
      Conf.guardar('respaldo', Object.assign({}, r, { activo: d.activo !== false }), ctx.usuario);
      return Conf.obtener().respaldo;
    }
  });
});


/* ===== Setup.js ===== */
/**
 * Instalación de una instancia de campaña.
 *
 * Flujo (ver docs/CONFIGURACION_MANUAL.md):
 *  1. El proveedor comparte la PLANTILLA (hoja + este script vinculado).
 *  2. El candidato, con SU cuenta de Google, hace "Archivo > Crear una copia":
 *     la base de datos queda en SU Drive (propiedad del candidato).
 *  3. En la copia: menú "Campaña > 1. Instalar" (pide correo del administrador,
 *     código y secreto de la campaña entregados por el proveedor).
 *  4. Extensiones > Apps Script > Implementar > Nueva implementación > App web
 *     (Ejecutar como: Yo; Acceso: Cualquier persona).
 *  5. Menú "Campaña > 2. Registrar despliegue": avisa a la hoja maestra la URL.
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Campaña')
    .addItem('1. Instalar / actualizar estructura', 'instalarDesdeMenu')
    .addItem('2. Registrar despliegue en el proveedor', 'registrarDespliegueDesdeMenu')
    .addSeparator()
    .addItem('Ver estado', 'verEstadoDesdeMenu')
    .addItem('Restablecer clave del Coordinador General', 'restablecerAdminDesdeMenu')
    .addItem('Verificar integridad de la auditoría', 'verificarAuditoriaDesdeMenu')
    .addToUi();
}

function instalarDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getScriptProperties();
  var pedir = function (titulo, actual) {
    var r = ui.prompt(titulo, actual ? 'Actual: ' + actual + ' (deje vacío para conservar)' : '', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) throw new Error('Instalación cancelada');
    return r.getResponseText().trim() || actual || '';
  };
  var opciones = {
    adminEmail: pedir('Correo del Coordinador General (administrador principal)', props.getProperty('ADMIN_EMAIL')),
    nombreCampana: pedir('Nombre de la campaña', ''),
    tenantId: pedir('TENANT_ID entregado por el proveedor (ejemplo: carlos-perez-ab12)', props.getProperty('TENANT_ID')),
    tenantSecreto: pedir('TENANT_SECRETO entregado por el proveedor (se muestra una sola vez al crear la campaña)', props.getProperty('TENANT_SECRETO') ? '••••' : ''),
    masterUrl: pedir('URL del servidor central del proveedor', props.getProperty('MASTER_URL'))
  };
  if (opciones.tenantSecreto === '••••') opciones.tenantSecreto = props.getProperty('TENANT_SECRETO');
  var r = instalarInstancia(opciones);
  ui.alert('Instalación completa',
    'Administrador: ' + r.adminEmail + (r.claveTemporal ? '\nClave temporal: ' + r.claveTemporal + '\n(Se pedirá cambiarla en el primer ingreso. Anótela ahora: no se vuelve a mostrar.)' : '\nEl administrador ya existía; su clave no cambió.') +
    '\n\nSiguiente paso: Extensiones > Apps Script > Implementar > Nueva implementación > App web ' +
    '(Ejecutar como: Yo, Acceso: Cualquier persona). Luego use "Campaña > 2. Registrar despliegue".', ui.ButtonSet.OK);
}

/**
 * Instala o actualiza la estructura. Idempotente: puede ejecutarse varias veces
 * (por ejemplo, después de actualizar el código) sin perder datos.
 */
function instalarInstancia(op) {
  var props = PropertiesService.getScriptProperties();
  var email = Core.validarEmail(op.adminEmail);
  if (!email.ok) throw new Error('Correo del administrador inválido');

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var existente = props.getProperty('SPREADSHEET_ID');
    ss = existente ? SpreadsheetApp.openById(existente) : SpreadsheetApp.create('Campaña - Base de datos');
  }
  props.setProperty('SPREADSHEET_ID', ss.getId());
  props.setProperty('ADMIN_EMAIL', email.valor);
  if (op.tenantId) props.setProperty('TENANT_ID', op.tenantId);
  if (op.tenantSecreto) props.setProperty('TENANT_SECRETO', op.tenantSecreto);
  if (op.masterUrl) props.setProperty('MASTER_URL', op.masterUrl);
  if (!props.getProperty('SECRETO_SESION')) props.setProperty('SECRETO_SESION', Utilities.getUuid() + Utilities.getUuid());
  Db._reiniciar();

  Db.crearTablas(ss);
  protegerHojasSensibles(ss);
  crearCarpetas(props);

  // Semillas (solo si están vacías)
  if (!Db.todos('Roles').length) {
    Db.insertarVarios('Roles', Core.ROLES_BASE.map(function (r) {
      return { codigo: r.codigo, nombre: r.nombre, nivel: r.nivel, alcance: r.alcance, permisos: r.permisos, activo: true };
    }));
  }
  if (!Db.todos('Afiliaciones').length) Db.insertarVarios('Afiliaciones', AFILIACIONES_BASE);
  if (!Db.todos('Insignias').length) Db.insertarVarios('Insignias', INSIGNIAS_BASE);
  if (!Db.obtener('Config', 'campana') && op.nombreCampana) {
    var c = configPorDefecto().campana;
    c.nombre = op.nombreCampana;
    Conf.guardar('campana', c, null);
  }

  var resultado = { adminEmail: email.valor, claveTemporal: null };
  var admin = Db.buscarPor('Usuarios', 'email', email.valor)[0];
  if (!admin) {
    var cred = Auth.credencialesTemporales();
    Db.insertar('Usuarios', {
      id: Db.nuevoId('usr'), email: email.valor, telefono: '', nombre: 'Coordinador General', rolCodigo: 'ADMIN',
      superiorId: '', zonaIds: [], mesasAsignadas: [], passHash: cred.passHash, passSalt: cred.passSalt,
      debeCambiarClave: true, tokenVersion: 0, activo: true, intentosFallidos: 0, creadoPor: 'instalacion',
      creado: Db.ahora(), actualizado: Db.ahora()
    });
    resultado.claveTemporal = cred.clave;
  }

  // Activador diario (licencia, métricas, limpieza)
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'tareaDiaria'; });
  if (!existe) ScriptApp.newTrigger('tareaDiaria').timeBased().everyDays(1).atHour(6).create();
  var existeRespaldo = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'respaldoSemanal'; });
  if (!existeRespaldo) ScriptApp.newTrigger('respaldoSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
  asegurarActivadorActivo();

  Auditoria.registrar({ id: 'sistema', email: Session.getEffectiveUser().getEmail(), rol: 'PROPIETARIO' }, 'instalacion', 'config', { tenantId: op.tenantId }, 0, 'Apps Script');
  return resultado;
}

/** Solo el propietario de la hoja puede editar Auditoría y Consentimientos. */
function protegerHojasSensibles(ss) {
  ['Auditoria', 'Consentimientos', 'Idempotencia'].forEach(function (nombre) {
    var h = ss.getSheetByName(nombre);
    var existentes = h.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    var p = existentes.length ? existentes[0] : h.protect();
    p.setDescription('Protegida por diseño (Ley 1581 / auditoría). Solo el propietario.');
    p.removeEditors(p.getEditors());
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
}

function crearCarpetas(props) {
  var raizId = props.getProperty('CARPETA_RAIZ');
  var raiz;
  try { raiz = raizId ? DriveApp.getFolderById(raizId) : null; } catch (e) { raiz = null; }
  if (!raiz) {
    raiz = DriveApp.createFolder(APP.CARPETAS.RAIZ);
    props.setProperty('CARPETA_RAIZ', raiz.getId());
  }
  Object.keys(APP.CARPETAS).filter(function (k) { return k !== 'RAIZ'; }).forEach(function (k) {
    var clave = 'CARPETA_' + k;
    var id = props.getProperty(clave);
    var ok = false;
    try { ok = !!(id && DriveApp.getFolderById(id)); } catch (e) { ok = false; }
    if (!ok) props.setProperty(clave, raiz.createFolder(APP.CARPETAS[k]).getId());
  });
}

/** Subcarpeta (creándola si no existe) dentro de una carpeta. */
function subcarpeta(padre, nombre) {
  var it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

/** Carpeta de trabajo; si falta (instancia instalada con una versión anterior) se crea. */
function carpeta(clave) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CARPETA_' + clave);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* borrada: se recrea */ } }
  crearCarpetas(props);
  return DriveApp.getFolderById(props.getProperty('CARPETA_' + clave));
}

function registrarDespliegueDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  // ScriptApp.getService().getUrl() a veces devuelve la URL de prueba (no sirve a usuarios anónimos):
  // se pide la URL que muestra "Implementar > Gestionar implementaciones".
  var r0 = ui.prompt('Dirección de la App web',
    'Copie la URL de "Implementar > Gestionar implementaciones > Aplicación web" (termina en /exec) y péguela aquí:', ui.ButtonSet.OK_CANCEL);
  if (r0.getSelectedButton() !== ui.Button.OK) return;
  var r = registrarDespliegue(r0.getResponseText());
  ui.alert('Despliegue registrado', 'URL: ' + r.url + '\nCódigo de campaña para la app: ' + r.codigo, ui.ButtonSet.OK);
}

function registrarDespliegue(urlManual) {
  var url = String(urlManual || '').trim() || ScriptApp.getService().getUrl();
  if (!url) throw new Error('Primero implemente como App web (Implementar > Nueva implementación).');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    throw new Error('La dirección debe empezar por https://script.google.com/macros/s/ y terminar en /exec');
  }
  PropertiesService.getScriptProperties().setProperty('WEBAPP_URL', url);
  var r = Central.llamar('instancia.registrarDespliegue', { apiUrl: url, versionApi: APP.VERSION_API });
  try { Licencia.revisar(); } catch (e) { console.warn(e.message); }
  return { url: url, codigo: r.codigoAcceso };
}

function verEstadoDesdeMenu() {
  var props = PropertiesService.getScriptProperties();
  var l = Licencia.estado();
  SpreadsheetApp.getUi().alert('Estado',
    'Campaña: ' + props.getProperty('TENANT_ID') + '\nWeb App: ' + (ScriptApp.getService().getUrl() || 'sin implementar') +
    '\nLicencia: ' + l.estado + ' (vence ' + (l.vencimiento || '?') + ')\nVotantes: ' + Db.todos('Votantes').length +
    '\nUsuarios: ' + Db.todos('Usuarios').length, SpreadsheetApp.getUi().ButtonSet.OK);
}

function restablecerAdminDesdeMenu() {
  var email = PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL');
  if (!email) throw new Error('La campaña todavía no está instalada. Use primero "Campaña > 1. Instalar / actualizar estructura".');
  var u = Db.buscarPor('Usuarios', 'email', email)[0];
  if (!u) throw new Error('No existe el administrador ' + email);
  var cred = Auth.credencialesTemporales();
  Db.actualizar('Usuarios', u.id, {
    passHash: cred.passHash, passSalt: cred.passSalt, debeCambiarClave: true, activo: true,
    intentosFallidos: 0, bloqueadoHasta: '', tokenVersion: Number(u.tokenVersion || 0) + 1
  });
  Auditoria.registrar({ id: 'sistema', email: Session.getEffectiveUser().getEmail(), rol: 'PROPIETARIO' }, 'restablecer_admin', 'equipo', { usuarioId: u.id }, 1, 'Apps Script');
  SpreadsheetApp.getUi().alert('Nueva clave temporal de ' + email + ': ' + cred.clave);
}

function verificarAuditoriaDesdeMenu() {
  var r = Auditoria.verificar();
  SpreadsheetApp.getUi().alert(r.integra ? 'Auditoría íntegra (' + r.filas + ' registros)' : 'ALERTA: ' + r.motivo + (r.fila ? ' en fila ' + r.fila : ''));
}


/* ===== Territorio.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Gestión territorial: zonas (municipio/comuna/barrio/vereda), puestos de
 * votación, tareas por equipo y avance por territorio.
 */
var Territorio = (function () {

  function guardarZona(ctx, d) {
    if (!String(d.nombre || '').trim()) throw new ErrorApp('VALIDACION', 'Nombre obligatorio');
    if (d.poligono && (!Array.isArray(d.poligono) || d.poligono.length < 3)) throw new ErrorApp('VALIDACION', 'Polígono inválido');
    if (d.id && d.padreId) {
      var zs = Db.todos('Zonas').map(function (z) { return { id: z.id, superiorId: z.padreId }; });
      if (Core.creaCiclo(zs, d.id, d.padreId)) throw new ErrorApp('VALIDACION', 'Jerarquía territorial cíclica');
    }
    var z = {
      id: d.id || Db.nuevoId('zon'), nombre: String(d.nombre).trim(), tipo: d.tipo || 'barrio', padreId: d.padreId || '',
      municipio: d.municipio || '', poligono: d.poligono || null, coordinadorId: d.coordinadorId || '',
      metaVotantes: Number(d.metaVotantes || 0), activo: d.activo !== false, creado: d.creado || Db.ahora()
    };
    return Db.guardar('Zonas', z);
  }

  function listarZonas(ctx) {
    var vis = Sesion.zonasVisibles(ctx);
    return Db.todos('Zonas').filter(function (z) { return z.activo !== false && (vis === null || vis.indexOf(z.id) >= 0); })
      .map(function (z) { return Db.publico('Zonas', z); });
  }

  function guardarPuesto(ctx, d) {
    if (!d.codigo || !d.nombre) throw new ErrorApp('VALIDACION', 'Código y nombre obligatorios');
    if (d.lat && !Core.coordenadaValida(d.lat, d.lng)) throw new ErrorApp('VALIDACION', 'Coordenadas inválidas');
    var existente = d.id ? null : Db.buscarPor('Puestos', 'codigo', d.codigo)[0];
    var p = {
      id: d.id || (existente && existente.id) || Db.nuevoId('pue'), codigo: String(d.codigo).trim(), nombre: d.nombre,
      direccion: d.direccion || '', municipio: d.municipio || '', zonaId: d.zonaId || '', lat: d.lat || '', lng: d.lng || '',
      mesas: Number(d.mesas || 0), activo: d.activo !== false
    };
    return Db.guardar('Puestos', p);
  }

  /** Importación masiva en UNA escritura (antes: una escritura por puesto, minutos para 150 puestos). */
  function importarPuestos(ctx, d) {
    var filas = (d.filas || []).slice(0, 3000);
    var existentes = {};
    Db.todos('Puestos').forEach(function (p) { existentes[p.codigo] = p; });
    var nuevos = [], cambios = {}, vistos = {};
    // Zonas por nombre (columnas opcionales "zona" y "zonaPadre"): se crean solas si no existen.
    var zonas = Db.todos('Zonas'), zonasNuevas = [];
    var norm = function (x) { return String(x || '').trim().toUpperCase(); };
    function zonaPorNombre(nombre, padreId, tipo, municipio) {
      var z = zonas.filter(function (x) { return norm(x.nombre) === norm(nombre) && (x.padreId || '') === (padreId || ''); })[0];
      if (z) return z.id;
      z = { id: Db.nuevoId('zon'), nombre: String(nombre).trim(), tipo: tipo, padreId: padreId || '', municipio: municipio || '',
        poligono: null, coordinadorId: '', metaVotantes: 0, activo: true, creado: Db.ahora() };
      zonas.push(z); zonasNuevas.push(z);
      return z.id;
    }
    filas.forEach(function (f, i) {
      if (!f.zonaId && String(f.zona || '').trim()) {
        var padre = String(f.zonaPadre || '').trim() ? zonaPorNombre(f.zonaPadre, '', f.zonaPadreTipo || 'departamento', '') : '';
        f.zonaId = zonaPorNombre(f.zona, padre, f.zonaTipo || 'municipio', f.municipio);
      }
      var codigo = String(f.codigo || '').trim();
      if (!codigo || !f.nombre) throw new ErrorApp('VALIDACION', 'Fila ' + (i + 2) + ': código y nombre obligatorios');
      if (f.lat && !Core.coordenadaValida(f.lat, f.lng)) throw new ErrorApp('VALIDACION', 'Fila ' + (i + 2) + ': coordenadas inválidas');
      if (vistos[codigo]) return;
      vistos[codigo] = true;
      var p = {
        codigo: codigo, nombre: String(f.nombre).trim(), direccion: f.direccion || '', municipio: f.municipio || '',
        zonaId: f.zonaId || '', lat: f.lat || '', lng: f.lng || '', mesas: Number(f.mesas || 0), activo: f.activo !== false && f.activo !== 'false'
      };
      if (existentes[codigo]) cambios[codigo] = p;
      else { p.id = Db.nuevoId('pue'); nuevos.push(p); }
    });
    var actualizados = Object.keys(cambios).length;
    if (actualizados) {
      Db.transformarTodo('Puestos', function (o) {
        var c = cambios[o.codigo];
        return c ? Object.assign({}, o, c, { id: o.id, zonaId: c.zonaId || o.zonaId }) : null;
      });
    }
    if (zonasNuevas.length) Db.insertarVarios('Zonas', zonasNuevas);
    if (nuevos.length) Db.insertarVarios('Puestos', nuevos);
    return { registros: nuevos.length + actualizados, nuevos: nuevos.length, actualizados: actualizados, zonasCreadas: zonasNuevas.length };
  }

  function listarPuestos() {
    return Db.todos('Puestos').filter(function (p) { return p.activo !== false; }).map(function (p) { return Db.publico('Puestos', p); });
  }

  /* ---------------- Tareas ---------------- */

  function crearTarea(ctx, d) {
    if (!String(d.titulo || '').trim()) throw new ErrorApp('VALIDACION', 'Título obligatorio');
    var asignados = Array.isArray(d.asignadoA) ? d.asignadoA : [d.asignadoA];
    var equipo = Sesion.idsEquipo(ctx);
    var creadas = [];
    asignados.filter(Boolean).forEach(function (uid) {
      if (equipo !== null && equipo.indexOf(uid) < 0) throw new ErrorApp('PERMISO', 'Solo puede asignar tareas a su equipo');
      var t = {
        id: Db.nuevoId('tar'), titulo: String(d.titulo).substring(0, 120), descripcion: String(d.descripcion || '').substring(0, 1000),
        asignadoA: uid, asignadoPor: ctx.usuario.id, zonaId: d.zonaId || '', fechaLimite: d.fechaLimite || '',
        estado: 'pendiente', puntos: Number(d.puntos || Conf.obtener().opciones.reglasPuntos.tarea_cumplida || 25),
        evidencia: '', reportadoEn: '', aprobadoPor: '', creado: Db.ahora(), actualizado: Db.ahora()
      };
      creadas.push(t);
    });
    if (!creadas.length) throw new ErrorApp('VALIDACION', 'Seleccione al menos un responsable');
    Db.insertarVarios('Tareas', creadas);
    return { registros: creadas.length, ids: creadas.map(function (t) { return t.id; }) };
  }

  function listarTareas(ctx, d) {
    var l = Sesion.filtrarAlcance(ctx, Db.todos('Tareas'), { registradoPor: 'asignadoA', lider: 'asignadoPor', zona: 'zonaId' });
    if (d && d.mias) l = l.filter(function (t) { return t.asignadoA === ctx.usuario.id; });
    if (d && d.estado) l = l.filter(function (t) { return t.estado === d.estado; });
    var nombres = {};
    Db.todos('Usuarios').forEach(function (u) { nombres[u.id] = u.nombre; });
    return l.slice().reverse().map(function (t) { var o = Db.publico('Tareas', t); o.asignadoNombre = nombres[t.asignadoA] || ''; return o; });
  }

  function reportarTarea(ctx, d) {
    var t = Db.obtener('Tareas', d.id);
    if (!t || t.asignadoA !== ctx.usuario.id) throw new ErrorApp('PERMISO', 'Solo el responsable puede reportar la tarea');
    if (['aprobada'].indexOf(t.estado) >= 0) throw new ErrorApp('VALIDACION', 'La tarea ya fue aprobada');
    return Db.actualizar('Tareas', t.id, { estado: 'reportada', evidencia: String(d.evidencia || '').substring(0, 1000), reportadoEn: Db.ahora(), actualizado: Db.ahora() });
  }

  /** El superior aprueba o rechaza. Al aprobar se otorgan puntos (gamificación). */
  function revisarTarea(ctx, d) {
    var t = Db.obtener('Tareas', d.id);
    if (!t) throw new ErrorApp('NO_EXISTE', 'Tarea no encontrada');
    var equipo = Sesion.idsEquipo(ctx);
    if (t.asignadoA === ctx.usuario.id) throw new ErrorApp('PERMISO', 'No puede aprobar su propia tarea');
    if (equipo !== null && equipo.indexOf(t.asignadoA) < 0) throw new ErrorApp('PERMISO', 'La tarea no es de su equipo');
    if (t.estado === 'aprobada') return t;
    var estado = d.aprobar ? 'aprobada' : 'rechazada';
    var r = Db.actualizar('Tareas', t.id, { estado: estado, aprobadoPor: ctx.usuario.id, actualizado: Db.ahora() });
    if (d.aprobar) {
      Gamificacion.otorgar(t.asignadoA, 'tarea_cumplida', t.id, 'Tarea: ' + t.titulo, ctx.usuario.id, Number(t.puntos));
    }
    return r;
  }

  /** Avance territorial: votantes registrados vs meta por zona. */
  function avance(ctx) {
    var zonas = listarZonas(ctx);
    var conteo = {};
    Sesion.filtrarAlcance(ctx, Db.todos('Votantes')).forEach(function (v) {
      if (v.estado === 'suprimido') return;
      conteo[v.zonaId] = (conteo[v.zonaId] || 0) + 1;
    });
    var tareas = {};
    Sesion.filtrarAlcance(ctx, Db.todos('Tareas'), { registradoPor: 'asignadoA', lider: 'asignadoPor', zona: 'zonaId' }).forEach(function (t) {
      var k = t.zonaId || '';
      tareas[k] = tareas[k] || { total: 0, aprobadas: 0 };
      tareas[k].total++;
      if (t.estado === 'aprobada') tareas[k].aprobadas++;
    });
    return zonas.map(function (z) {
      var n = conteo[z.id] || 0;
      return {
        zonaId: z.id, nombre: z.nombre, tipo: z.tipo, registrados: n, meta: Number(z.metaVotantes || 0),
        porcentaje: z.metaVotantes ? Math.round(100 * n / Number(z.metaVotantes)) : null,
        tareas: tareas[z.id] || { total: 0, aprobadas: 0 }
      };
    });
  }

  return {
    guardarZona: guardarZona, listarZonas: listarZonas, guardarPuesto: guardarPuesto, listarPuestos: listarPuestos,
    importarPuestos: importarPuestos, crearTarea: crearTarea, listarTareas: listarTareas, reportarTarea: reportarTarea,
    revisarTarea: revisarTarea, avance: avance
  };
})();

MODULOS_API.push(function (R) {
  R.accion('territorio.zonas', { modulo: 'territorio', permiso: 'ver', handler: Territorio.listarZonas });
  R.accion('territorio.guardarZona', { modulo: 'territorio', permiso: 'admin', escritura: true, auditar: 'config', handler: Territorio.guardarZona });
  R.accion('territorio.puestos', { modulo: 'equipo', permiso: 'sesion', handler: Territorio.listarPuestos });
  R.accion('territorio.guardarPuesto', { modulo: 'territorio', permiso: 'admin', escritura: true, auditar: 'config', handler: Territorio.guardarPuesto });
  R.accion('territorio.importarPuestos', { modulo: 'territorio', permiso: 'admin', escritura: true, auditar: 'config', handler: Territorio.importarPuestos });
  R.accion('territorio.avance', { modulo: 'territorio', permiso: 'ver', handler: Territorio.avance });
  R.accion('tareas.listar', { modulo: 'territorio', permiso: 'ver', handler: Territorio.listarTareas });
  R.accion('tareas.crear', { modulo: 'territorio', permiso: 'crear', escritura: true, auditar: 'cambio', handler: Territorio.crearTarea });
  R.accion('tareas.reportar', { modulo: 'territorio', permiso: 'ver', escritura: true, handler: Territorio.reportarTarea });
  R.accion('tareas.revisar', { modulo: 'territorio', permiso: 'editar', escritura: true, auditar: 'cambio', handler: Territorio.revisarTarea });
});


/* ===== Votantes.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Base de datos de votantes (cédula, mesa, puesto, ubicación, afiliación).
 *
 * Por diseño:
 *  - No se guarda ningún votante sin consentimiento (Core.validarVotante + Habeas.crearConsentimiento).
 *  - Toda consulta/exportación queda auditada (definición `auditar` en el router).
 *  - Cada usuario solo ve los votantes de su alcance (todo/zona/equipo/propio).
 *  - Cédula única por campaña (verificación con bloqueo).
 */
var Votantes = (function () {
  var CAMPOS_LISTA = ['id', 'cedula', 'nombres', 'apellidos', 'telefono', 'barrio', 'zonaId', 'puesto', 'mesa',
    'afiliacion', 'liderId', 'registradoPor', 'aceptaComunicaciones', 'creado', 'estado'];

  function normalizar(d) {
    var tel = d.telefono ? Core.normalizarTelefono(d.telefono) : null;
    return {
      cedula: Core.validarCedula(d.cedula).valor,
      nombres: String(d.nombres || '').trim().substring(0, 80),
      apellidos: String(d.apellidos || '').trim().substring(0, 80),
      telefono: tel && tel.ok ? tel.valor : '',
      email: d.email ? Core.validarEmail(d.email).valor : '',
      fechaNacimiento: d.fechaNacimiento || '',
      genero: d.genero || '',
      direccion: String(d.direccion || '').substring(0, 150),
      barrio: String(d.barrio || '').substring(0, 80),
      municipio: String(d.municipio || '').substring(0, 80),
      puesto: d.puesto || '',
      mesa: d.mesa === undefined || d.mesa === '' ? '' : String(Number(d.mesa)),
      afiliacion: d.afiliacion || 'SIN_DATO',
      etiquetas: Array.isArray(d.etiquetas) ? d.etiquetas.join(',') : String(d.etiquetas || ''),
      notas: String(d.notas || '').substring(0, 500)
    };
  }

  function resolverLider(ctx, liderId) {
    if (liderId) {
      var eq = Sesion.idsEquipo(ctx);
      if (eq === null || eq.indexOf(liderId) >= 0) return liderId;
    }
    return ctx.usuario.nivel <= 4 ? ctx.usuario.id : (ctx.usuario.superiorId || ctx.usuario.id);
  }

  function resolverZona(ctx, d) {
    if (d.zonaId) return d.zonaId;
    if (d.puesto) {
      var p = Db.todos('Puestos').filter(function (x) { return x.codigo === d.puesto || x.id === d.puesto; })[0];
      if (p && p.zonaId) return p.zonaId;
    }
    return (ctx.usuario.zonaIds || [])[0] || '';
  }

  function crear(ctx, d) {
    var conf = Conf.obtener();
    var v = Core.validarVotante(d, { exigirFirma: conf.opciones.exigirFirma === true });
    if (!v.ok) throw new ErrorApp('VALIDACION', v.errores.join('. '), { errores: v.errores });
    var datos = normalizar(d);
    if (!d.consentimiento.aceptaDatoSensible) datos.afiliacion = 'SIN_DATO';
    var cons = d.consentimiento;

    return Db.conBloqueo(function () {
      var existente = Db.buscarPor('Votantes', 'cedula', datos.cedula).filter(function (x) { return x.estado !== 'suprimido'; })[0];
      if (existente) {
        var visible = Sesion.puedeVer(ctx, existente);
        throw new ErrorApp('DUPLICADO', 'La cédula ya está registrada en la campaña', visible ? { id: existente.id } : null);
      }
      var c = Habeas.crearConsentimiento(ctx, { tipo: 'votante', documento: datos.cedula, nombre: datos.nombres + ' ' + datos.apellidos }, {
        acepta: cons.acepta, versionPolitica: cons.versionPolitica, aceptaDatoSensible: cons.aceptaDatoSensible,
        aceptaComunicaciones: cons.aceptaComunicaciones, firma: cons.firma, lat: d.lat, lng: d.lng, fecha: cons.fecha
      });
      var r = Object.assign(datos, {
        id: Db.nuevoId('vot'), zonaId: resolverZona(ctx, d), liderId: resolverLider(ctx, d.liderId),
        registradoPor: ctx.usuario.id,
        lat: Core.coordenadaValida(d.lat, d.lng) ? Number(d.lat).toFixed(6) : '',
        lng: Core.coordenadaValida(d.lat, d.lng) ? Number(d.lng).toFixed(6) : '',
        precisionGps: d.precisionGps ? Math.round(Number(d.precisionGps)) : '',
        origenUbicacion: d.origenUbicacion || (d.lat ? 'gps_registro' : ''),
        consentimientoId: c.id, aceptaComunicaciones: cons.aceptaComunicaciones === true, estado: 'activo',
        creado: d.creadoOffline || Db.ahora(), actualizado: Db.ahora(), version: 1, clienteId: d.clienteId || '',
        puestoVerificado: d.puestoVerificado ? Db.ahora() : '', verificadoPor: d.puestoVerificado ? ctx.usuario.id : ''
      });
      Db.insertar('Votantes', r);
      Gamificacion.otorgar(ctx.usuario.id, 'registro_votante', r.id, 'Registro de votante', 'sistema');
      return { id: r.id, consentimientoId: c.id };
    });
  }

  function aplicarFiltros(lista, f) {
    var filtros = f || {};
    var t = String(filtros.texto || '').toLowerCase().trim();
    return lista.filter(function (v) {
      if (v.estado === 'suprimido' && !filtros.incluirSuprimidos) return false;
      if (filtros.zonaId && v.zonaId !== filtros.zonaId) return false;
      if (filtros.puesto && v.puesto !== filtros.puesto) return false;
      if (filtros.mesa && String(v.mesa) !== String(filtros.mesa)) return false;
      if (filtros.afiliacion && v.afiliacion !== filtros.afiliacion) return false;
      if (filtros.liderId && v.liderId !== filtros.liderId) return false;
      if (filtros.registradoPor && v.registradoPor !== filtros.registradoPor) return false;
      if (t && (v.cedula + ' ' + v.nombres + ' ' + v.apellidos + ' ' + v.barrio).toLowerCase().indexOf(t) < 0) return false;
      return true;
    });
  }

  function listar(ctx, d) {
    var lista = aplicarFiltros(Sesion.filtrarAlcance(ctx, Db.todos('Votantes')), d);
    lista.sort(function (a, b) { return a.creado < b.creado ? 1 : -1; });
    var p = Core.paginar(lista, d.pagina, d.tamano);
    p.items = p.items.map(function (v) {
      var o = {};
      CAMPOS_LISTA.forEach(function (c) { o[c] = v[c]; });
      return o;
    });
    return p;
  }

  function obtener(ctx, d) {
    var v = Db.obtener('Votantes', d.id);
    if (!v || !Sesion.puedeVer(ctx, v)) throw new ErrorApp('NO_EXISTE', 'Votante no encontrado o fuera de su alcance');
    return Db.publico('Votantes', v);
  }

  function buscarCedula(ctx, d) {
    var c = Core.validarCedula(d.cedula);
    if (!c.ok) throw new ErrorApp('VALIDACION', c.error);
    var v = Db.buscarPor('Votantes', 'cedula', c.valor).filter(function (x) { return x.estado !== 'suprimido'; })[0];
    if (!v) return { existe: false };
    if (!Sesion.puedeVer(ctx, v)) return { existe: true, visible: false };
    return { existe: true, visible: true, votante: Db.publico('Votantes', v) };
  }

  function editar(ctx, d) {
    var v = Db.obtener('Votantes', d.id);
    if (!v || !Sesion.puedeVer(ctx, v)) throw new ErrorApp('NO_EXISTE', 'Votante no encontrado o fuera de su alcance');
    if (v.estado === 'suprimido') throw new ErrorApp('VALIDACION', 'Registro suprimido por solicitud del titular');
    if (d.version && Number(d.version) !== Number(v.version)) {
      throw new ErrorApp('CONFLICTO', 'Otro usuario modificó este registro. Revise los cambios.', { actual: Db.publico('Votantes', v) });
    }
    var cambios = {};
    var editables = ['nombres', 'apellidos', 'telefono', 'email', 'fechaNacimiento', 'genero', 'direccion', 'barrio',
      'municipio', 'zonaId', 'puesto', 'mesa', 'etiquetas', 'notas', 'liderId', 'afiliacion'];
    var n = normalizar(Object.assign({}, v, d, { cedula: v.cedula }));
    editables.forEach(function (k) { if (d[k] !== undefined) cambios[k] = n[k] !== undefined ? n[k] : d[k]; });
    if (cambios.liderId) cambios.liderId = resolverLider(ctx, cambios.liderId);
    if (cambios.afiliacion && cambios.afiliacion !== 'SIN_DATO') {
      var cons = Db.obtener('Consentimientos', v.consentimientoId);
      if (!cons || cons.aceptaDatoSensible !== true || cons.revocado === true) {
        throw new ErrorApp('CONSENTIMIENTO', 'El titular no autorizó el tratamiento de su afiliación política (dato sensible)');
      }
    }
    if (cambios.telefono === '' && d.telefono) throw new ErrorApp('VALIDACION', 'Teléfono inválido');
    var val = Core.validarVotante(Object.assign({}, v, cambios, { consentimiento: { acepta: true, versionPolitica: 'x', aceptaDatoSensible: true } }), {});
    if (!val.ok) throw new ErrorApp('VALIDACION', val.errores.join('. '));
    cambios.actualizado = Db.ahora();
    cambios.version = Number(v.version || 1) + 1;
    var r = Db.actualizar('Votantes', v.id, cambios);
    return { id: r.id, version: r.version };
  }

  function exportar(ctx, d) {
    var lista = aplicarFiltros(Sesion.filtrarAlcance(ctx, Db.todos('Votantes')), d);
    if (lista.length > APP.MAX_EXPORT_SIN_GERENCIA && ctx.usuario.nivel > 2) {
      throw new ErrorApp('PERMISO', 'Exportaciones de más de ' + APP.MAX_EXPORT_SIN_GERENCIA + ' registros requieren nivel de gerencia');
    }
    var cols = ['cedula', 'nombres', 'apellidos', 'telefono', 'email', 'barrio', 'municipio', 'zonaId', 'puesto', 'mesa',
      'afiliacion', 'liderId', 'aceptaComunicaciones', 'creado'];
    var esc = function (x) { var s = String(Core.sanitizarCelda(x == null ? '' : String(x))); return '"' + s.replace(/"/g, '""') + '"'; };
    var lineas = [
      '# EXPORTACIÓN AUDITADA - Uso exclusivo de la campaña conforme a la Ley 1581 de 2012',
      '# Exportado por: ' + ctx.usuario.nombre + ' (' + ctx.usuario.id + ') el ' + Db.ahora() + ' - ' + lista.length + ' registros',
      cols.join(',')
    ];
    lista.forEach(function (v) { lineas.push(cols.map(function (c) { return esc(v[c]); }).join(',')); });
    var csv = lineas.join('\n');
    var nombre = 'votantes_' + Db.ahora().replace(/[:.]/g, '-') + '_' + ctx.usuario.id + '.csv';
    var archivo = carpeta('EXPORTACIONES').createFile(nombre, csv, 'text/csv');
    return { registros: lista.length, archivo: nombre, fileId: archivo.getId(), csv: csv };
  }

  /**
   * Importación masiva (CSV ya parseado en el cliente). Cada fila DEBE traer la
   * evidencia del consentimiento físico (formato firmado) para cumplir Ley 1581.
   */
  function importar(ctx, d) {
    var filas = d.filas || [];
    if (filas.length > 2000) throw new ErrorApp('VALIDACION', 'Máximo 2.000 filas por lote');
    if (!d.declaracionConsentimiento) throw new ErrorApp('CONSENTIMIENTO', 'Debe declarar que cuenta con autorizaciones firmadas de cada titular');
    var version = Conf.obtener().politica.version;
    var resultado = { creados: 0, duplicados: 0, errores: [] };
    var existentes = {};
    Db.todos('Votantes').forEach(function (v) { existentes[v.cedula] = true; });
    var nuevos = [], consentimientos = [];
    filas.forEach(function (f, i) {
      f.consentimiento = { acepta: true, versionPolitica: f.versionPolitica || version, aceptaDatoSensible: String(f.aceptaDatoSensible) === 'true', aceptaComunicaciones: String(f.aceptaComunicaciones) === 'true' };
      var v = Core.validarVotante(f, {});
      if (!v.ok) { resultado.errores.push({ fila: i + 1, errores: v.errores }); return; }
      var n = normalizar(f);
      if (existentes[n.cedula]) { resultado.duplicados++; return; }
      existentes[n.cedula] = true;
      var conId = Db.nuevoId('con');
      var fecha = f.fechaConsentimiento || Db.ahora();
      var c = {
        id: conId, titularTipo: 'votante', titularDocumento: n.cedula, titularNombre: n.nombres + ' ' + n.apellidos,
        versionPolitica: f.consentimiento.versionPolitica, aceptaTratamiento: true, aceptaDatoSensible: f.consentimiento.aceptaDatoSensible,
        aceptaComunicaciones: f.consentimiento.aceptaComunicaciones, firmaFileId: 'FISICO:' + String(f.referenciaFormato || 'sin-ref').substring(0, 60),
        fecha: fecha, capturadoPor: ctx.usuario.id, lat: '', lng: '', dispositivo: 'importacion', revocado: false, fechaRevocacion: ''
      };
      c.hashEvidencia = Auditoria.sha256Hex([c.id, c.titularDocumento, c.versionPolitica, c.firmaFileId, c.fecha, c.capturadoPor].join('|'));
      consentimientos.push(c);
      if (!f.consentimiento.aceptaDatoSensible) n.afiliacion = 'SIN_DATO';
      nuevos.push(Object.assign(n, {
        id: Db.nuevoId('vot'), zonaId: f.zonaId || '', liderId: f.liderId || ctx.usuario.id, registradoPor: ctx.usuario.id,
        lat: '', lng: '', precisionGps: '', origenUbicacion: 'importacion', consentimientoId: conId,
        aceptaComunicaciones: f.consentimiento.aceptaComunicaciones, estado: 'activo', creado: Db.ahora(), actualizado: Db.ahora(), version: 1, clienteId: ''
      }));
    });
    Db.insertarVarios('Consentimientos', consentimientos);
    Db.insertarVarios('Votantes', nuevos);
    resultado.creados = nuevos.length;
    resultado.registros = nuevos.length;
    return resultado;
  }

  /**
   * Verificación del puesto de votación: la Registraduría no ofrece una API pública gratuita, así que
   * la persona consulta en el sitio oficial (la app abre la página y copia la cédula) y aquí registra
   * el resultado. Queda quién verificó y cuándo.
   */
  function verificarPuesto(ctx, d) {
    var v = Db.obtener('Votantes', d.id);
    if (!v || !Sesion.puedeVer(ctx, v)) throw new ErrorApp('NO_EXISTE', 'Votante no encontrado o fuera de su alcance');
    if (v.estado === 'suprimido') throw new ErrorApp('VALIDACION', 'Registro suprimido');
    var cambios = { puestoVerificado: Db.ahora(), verificadoPor: ctx.usuario.id, actualizado: Db.ahora(), version: Number(v.version || 1) + 1 };
    if (d.puesto !== undefined) cambios.puesto = String(d.puesto).substring(0, 120);
    if (d.mesa !== undefined && d.mesa !== '') {
      if (!/^\d{1,4}$/.test(String(d.mesa))) throw new ErrorApp('VALIDACION', 'Mesa inválida');
      cambios.mesa = String(Number(d.mesa));
    }
    if (d.municipio) cambios.municipio = String(d.municipio).substring(0, 80);
    var r = Db.actualizar('Votantes', v.id, cambios);
    return { id: r.id, puesto: r.puesto, mesa: r.mesa, puestoVerificado: r.puestoVerificado, version: r.version };
  }

  return { crear: crear, verificarPuesto: verificarPuesto, listar: listar, obtener: obtener, buscarCedula: buscarCedula, editar: editar, exportar: exportar, importar: importar, aplicarFiltros: aplicarFiltros };
})();

MODULOS_API.push(function (R) {
  R.accion('votantes.verificarPuesto', { modulo: 'votantes', permiso: 'crear', escritura: true, auditar: 'verificacion_puesto', handler: Votantes.verificarPuesto });
  R.accion('votantes.crear', {
    modulo: 'votantes', permiso: 'crear', escritura: true, auditar: 'registro',
    detalleAuditoria: function (d, r) { return { id: r && r.id, zonaId: d.zonaId, puesto: d.puesto, mesa: d.mesa }; },
    handler: Votantes.crear
  });
  R.accion('votantes.listar', { modulo: 'votantes', permiso: 'ver', auditar: 'consulta', handler: Votantes.listar });
  R.accion('votantes.obtener', { modulo: 'votantes', permiso: 'ver', auditar: 'consulta_detalle', handler: Votantes.obtener });
  R.accion('votantes.buscarCedula', {
    modulo: 'votantes', permiso: 'ver', auditar: 'consulta_cedula', handler: Votantes.buscarCedula,
    detalleAuditoria: function (d) { return { cedulaFinal: String(d.cedula || '').slice(-4) }; }
  });
  R.accion('votantes.editar', { modulo: 'votantes', permiso: 'editar', escritura: true, auditar: 'cambio', handler: Votantes.editar });
  R.accion('votantes.exportar', {
    modulo: 'votantes', permiso: 'exportar', auditar: 'exportacion', handler: Votantes.exportar,
    licenciaLibre: true,
    detalleAuditoria: function (d, r) { return { filtros: Router.detalleSeguro(d), archivo: r.archivo, fileId: r.fileId }; }
  });
  R.accion('votantes.importar', {
    modulo: 'votantes', permiso: 'admin', escritura: true, auditar: 'importacion', handler: Votantes.importar,
    detalleAuditoria: function (d, r) { return { filas: (d.filas || []).length, creados: r.creados, duplicados: r.duplicados }; }
  });
});


