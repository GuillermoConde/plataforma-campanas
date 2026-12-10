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
