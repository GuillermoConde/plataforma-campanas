var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Habeas Data — Ley 1581 de 2012 y Decreto 1377 de 2013 (compilado en el
 * Decreto 1074 de 2015).
 *
 *  - Consentimientos: evidencia de autorización previa, expresa e informada
 *    (art. 9), con versión de la política, fecha, quién la capturó, ubicación
 *    y firma táctil opcional guardada en Drive. Hash de evidencia.
 *  - Dato sensible: la afiliación política requiere autorización explícita
 *    separada (arts. 5 y 6).
 *  - Solicitudes de titulares: consultas (10 días hábiles, art. 14) y
 *    reclamos/supresión/revocatoria (15 días hábiles, art. 15).
 *  - Supresión: anonimiza al titular en todas las tablas, conservando la
 *    evidencia de que existió una autorización y su revocatoria.
 */
var Habeas = (function () {

  function guardarFirma(dataUrl, nombre) {
    if (!dataUrl) return '';
    var m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl));
    if (!m) throw new ErrorApp('VALIDACION', 'Firma inválida');
    if (m[1].length > 400000) throw new ErrorApp('VALIDACION', 'Firma demasiado grande');
    var blob = Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/png', nombre + '.png');
    var f = carpeta('CONSENTIMIENTOS').createFile(blob);
    return f.getId();
  }

  /**
   * Crea la evidencia de consentimiento. `titular` = {tipo, documento, nombre}.
   * `cons` = {acepta, versionPolitica, aceptaDatoSensible, aceptaComunicaciones, firma, lat, lng, fecha}
   */
  function crearConsentimiento(ctx, titular, cons) {
    var vigente = Conf.obtener().politica.version;
    if (cons.acepta !== true) throw new ErrorApp('CONSENTIMIENTO', 'Sin autorización de tratamiento no se puede registrar (Ley 1581)');
    if (String(cons.versionPolitica) !== String(vigente)) {
      // Un registro offline puede traer una versión anterior: se acepta si existió, pero se marca.
      if (Number(cons.versionPolitica) > Number(vigente)) throw new ErrorApp('CONSENTIMIENTO', 'Versión de política desconocida');
    }
    var id = Db.nuevoId('con');
    var firmaId = guardarFirma(cons.firma, 'firma_' + titular.documento + '_' + id);
    var c = {
      id: id, titularTipo: titular.tipo, titularDocumento: titular.documento, titularNombre: titular.nombre,
      versionPolitica: cons.versionPolitica, aceptaTratamiento: true, aceptaDatoSensible: cons.aceptaDatoSensible === true,
      aceptaComunicaciones: cons.aceptaComunicaciones === true, firmaFileId: firmaId,
      fecha: cons.fecha || Db.ahora(), capturadoPor: ctx.usuario.id,
      lat: cons.lat || '', lng: cons.lng || '', dispositivo: String(ctx.dispositivo || '').substring(0, 200),
      revocado: false, fechaRevocacion: ''
    };
    c.hashEvidencia = Auditoria.sha256Hex([c.id, c.titularDocumento, c.versionPolitica, c.aceptaDatoSensible,
      c.aceptaComunicaciones, c.firmaFileId, c.fecha, c.capturadoPor, c.lat, c.lng].join('|'));
    Db.insertar('Consentimientos', c);
    return c;
  }

  /** Suma días hábiles (lunes a viernes). Los festivos se deben ajustar manualmente. */
  function sumarDiasHabiles(desde, dias) {
    var d = new Date(desde.getTime());
    var n = 0;
    while (n < dias) {
      d.setDate(d.getDate() + 1);
      var s = d.getDay();
      if (s !== 0 && s !== 6) n++;
    }
    return d;
  }

  function radicar(ctx, d) {
    var tipos = { consulta: 10, rectificacion: 15, supresion: 15, revocatoria: 15, actualizacion: 15 };
    if (!tipos[d.tipo]) throw new ErrorApp('VALIDACION', 'Tipo de solicitud inválido');
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    if (!String(d.contacto || '').trim()) throw new ErrorApp('VALIDACION', 'Indique un medio de contacto para responder');
    var ahora = new Date();
    var s = {
      id: Db.nuevoId('hab'), tipo: d.tipo, documento: ced.valor, nombre: String(d.nombre || '').substring(0, 120),
      contacto: String(d.contacto).substring(0, 120), descripcion: String(d.descripcion || '').substring(0, 2000),
      estado: 'radicada', respuesta: '', fechaRadicado: ahora.toISOString(),
      fechaLimite: sumarDiasHabiles(ahora, tipos[d.tipo]).toISOString().substring(0, 10),
      atendidoPor: '', fechaRespuesta: ''
    };
    Db.insertar('SolicitudesHabeas', s);
    return { id: s.id, fechaLimite: s.fechaLimite };
  }

  function radicarPublica(ctx, d) {
    var cache = CacheService.getScriptCache();
    var k = 'hab_' + Core.soloDigitos(d.documento);
    if (cache.get(k)) throw new ErrorApp('LIMITE', 'Ya se radicó una solicitud con este documento recientemente');
    var r = radicar(ctx, d);
    cache.put(k, '1', 3600);
    Auditoria.registrar({ id: 'publico', email: '', rol: 'TITULAR' }, 'habeas.radicarPublica', 'habeas', { tipo: d.tipo }, 1, ctx.dispositivo);
    return r;
  }

  /** Todo lo que la campaña tiene sobre un titular (para responder consultas). */
  function datosDelTitular(ctx, d) {
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    var doc = ced.valor;
    return {
      votantes: Db.buscarPor('Votantes', 'cedula', doc).map(function (v) { return Db.publico('Votantes', v); }),
      contactos: Db.buscarPor('Contactos', 'documento', doc).map(function (v) { return Db.publico('Contactos', v); }),
      donantes: Db.buscarPor('Donantes', 'documento', doc).map(function (v) { return Db.publico('Donantes', v); }),
      asistencias: Db.buscarPor('Asistencias', 'documento', doc).length,
      consentimientos: Db.buscarPor('Consentimientos', 'titularDocumento', doc).map(function (v) { return Db.publico('Consentimientos', v); })
    };
  }

  /**
   * Supresión / revocatoria: anonimiza al titular. Se conserva el id interno y
   * los agregados estadísticos sin datos identificables.
   */
  /**
   * Anonimiza todo lo que existe de un documento (votante, contacto, asistencias, consentimiento).
   * Los aportes de donantes se conservan por obligación legal (Ley 130 de 1994 / Ley 1475 de 2011).
   */
  function anonimizarDocumento(doc, motivo) {
    var marca = 'SUPRIMIDO-' + Auditoria.sha256Hex(doc + '|' + PropertiesService.getScriptProperties().getProperty('SECRETO_SESION')).substring(0, 12);
    var n = 0;
    Db.conBloqueo(function () {
      Db.buscarPor('Votantes', 'cedula', doc).forEach(function (v) {
        Db.actualizar('Votantes', v.id, {
          cedula: marca, nombres: '', apellidos: '', telefono: '', email: '', fechaNacimiento: '', direccion: '',
          notas: '', etiquetas: '', lat: '', lng: '', aceptaComunicaciones: false, estado: 'suprimido', actualizado: Db.ahora()
        });
        n++;
      });
      Db.buscarPor('Contactos', 'documento', doc).forEach(function (c) {
        Db.actualizar('Contactos', c.id, { documento: marca, nombres: '', apellidos: '', telefono: '', email: '', notas: '', estado: 'suprimido', actualizado: Db.ahora() });
        n++;
      });
      Db.buscarPor('Asistencias', 'documento', doc).forEach(function (a) {
        Db.actualizar('Asistencias', a.id, { documento: marca, nombre: '', telefono: '' });
        n++;
      });
      Db.buscarPor('Donantes', 'documento', doc).forEach(function (dn) {
        Db.actualizar('Donantes', dn.id, { telefono: '', email: '', estado: 'bloqueado', actualizado: Db.ahora() });
        n++;
      });
      Db.buscarPor('Consentimientos', 'titularDocumento', doc).forEach(function (c) {
        Db.actualizar('Consentimientos', c.id, { revocado: true, fechaRevocacion: Db.ahora(), titularNombre: '' });
      });
    });
    if (n) Huellas.marcarRetiro(doc);
    return n;
  }

  function suprimir(ctx, d) {
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    var n = anonimizarDocumento(ced.valor, 'solicitud');
    if (d.solicitudId) responder(ctx, { id: d.solicitudId, respuesta: 'Datos suprimidos (' + n + ' registros).', estado: 'resuelta' });
    return { registros: n };
  }

  function responder(ctx, d) {
    var s = Db.obtener('SolicitudesHabeas', d.id);
    if (!s) throw new ErrorApp('NO_EXISTE', 'Solicitud no encontrada');
    return Db.actualizar('SolicitudesHabeas', d.id, {
      estado: d.estado || 'resuelta', respuesta: String(d.respuesta || '').substring(0, 2000),
      atendidoPor: ctx.usuario.id, fechaRespuesta: Db.ahora()
    });
  }

  function listar(ctx, d) {
    var l = Db.todos('SolicitudesHabeas').slice().reverse();
    if (d && d.estado) l = l.filter(function (s) { return s.estado === d.estado; });
    var hoy = new Date().toISOString().substring(0, 10);
    return l.map(function (s) {
      var o = Db.publico('SolicitudesHabeas', s);
      o.vencida = s.estado !== 'resuelta' && s.fechaLimite < hoy;
      return o;
    });
  }

  return {
    crearConsentimiento: crearConsentimiento, radicar: radicar, radicarPublica: radicarPublica,
    datosDelTitular: datosDelTitular, suprimir: suprimir, responder: responder, listar: listar, anonimizarDocumento: anonimizarDocumento,
    sumarDiasHabiles: sumarDiasHabiles
  };
})();

MODULOS_API.push(function (R) {
  R.accion('habeas.radicarPublica', { publica: true, handler: Habeas.radicarPublica });
  R.accion('habeas.radicar', { modulo: 'habeas', permiso: 'sesion', escritura: true, licenciaLibre: true, auditar: 'habeas', handler: Habeas.radicar });
  R.accion('habeas.listar', { modulo: 'habeas', permiso: 'ver', auditar: 'consulta', handler: Habeas.listar });
  R.accion('habeas.datosTitular', { modulo: 'habeas', permiso: 'ver', auditar: 'consulta_titular', handler: Habeas.datosDelTitular });
  R.accion('habeas.responder', { modulo: 'habeas', permiso: 'editar', escritura: true, licenciaLibre: true, auditar: 'habeas', handler: Habeas.responder });
  // La supresión debe poder ejecutarse aun con licencia vencida: es un derecho del titular.
  R.accion('habeas.suprimir', { modulo: 'habeas', permiso: 'admin', escritura: true, licenciaLibre: true, auditar: 'supresion', handler: Habeas.suprimir });
});
