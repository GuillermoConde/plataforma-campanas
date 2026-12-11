var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Configuración de la instancia: módulos habilitados, marca blanca,
 * política de tratamiento de datos, afiliaciones, tarjetón y opciones.
 */
var Conf = (function () {
  var _memo = null;

  function mezclar(base, extra) {
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return extra === undefined || extra === null ? base : extra;
    var r = {};
    Object.keys(base || {}).forEach(function (k) { r[k] = base[k]; });
    Object.keys(extra).forEach(function (k) {
      r[k] = (base && typeof base[k] === 'object' && !Array.isArray(base[k]) && base[k] !== null) ? mezclar(base[k], extra[k]) : extra[k];
    });
    return r;
  }

  function obtener() {
    if (_memo) return _memo;
    var cache = CacheService.getScriptCache();
    var c = cache.get('config');
    if (c) { _memo = JSON.parse(c); return _memo; }
    var conf = configPorDefecto();
    Db.todos('Config').forEach(function (f) { conf[f.clave] = mezclar(conf[f.clave], f.valor); });
    _memo = conf;
    try { cache.put('config', JSON.stringify(conf), 900); } catch (e) { /* logo grande */ }
    return conf;
  }

  function guardar(clave, valor, usuario) {
    Db.conBloqueo(function () {
      var fila = { clave: clave, valor: valor, actualizado: Db.ahora(), actualizadoPor: usuario ? usuario.id : 'sistema' };
      if (Db.obtener('Config', clave)) Db.actualizar('Config', clave, fila); else Db.insertar('Config', fila);
    });
    _memo = null;
    CacheService.getScriptCache().remove('config');
  }

  /** Texto de la política con los datos del responsable reemplazados. */
  function politicaRender(conf) {
    var r = conf.responsable || {};
    var reemplazar = function (t) {
      return String(t || '')
        .replace(/\{responsable\}/g, r.nombre || conf.campana.candidato || '[Responsable]')
        .replace(/\{documentoResponsable\}/g, r.documento || '[documento]')
        .replace(/\{domicilio\}/g, r.domicilio || '[domicilio]')
        .replace(/\{correoResponsable\}/g, r.correo || '[correo]')
        .replace(/\{urlPolitica\}/g, r.urlPolitica || '[URL política]');
    };
    return {
      version: conf.politica.version,
      texto: reemplazar(conf.politica.texto),
      textoSensible: reemplazar(conf.politica.textoSensible),
      textoComunicaciones: reemplazar(conf.politica.textoComunicaciones)
    };
  }

  /** Lo que el cliente necesita aun antes de iniciar sesión. */
  function publica() {
    var c = obtener();
    return {
      campana: c.campana, marca: c.marca, modulos: c.modulos, politica: politicaRender(c),
      opciones: { exigirFirma: c.opciones.exigirFirma, radioCheckinMetros: c.opciones.radioCheckinMetros, horarioMarketing: c.opciones.horarioMarketing },
      afiliaciones: Db.todos('Afiliaciones').map(function (a) { return Db.publico('Afiliaciones', a); }),
      firebase: c.firebase && c.firebase.config ? { modo: c.firebase.modo, config: c.firebase.config } : null,
      licencia: Licencia.estado(),
      versionApi: APP.VERSION_API
    };
  }

  function _reiniciar() { _memo = null; }

  return { obtener: obtener, guardar: guardar, publica: publica, politicaRender: politicaRender, _reiniciar: _reiniciar };
})();

MODULOS_API.push(function (R) {
  R.accion('config.publica', { publica: true, handler: function () { return Conf.publica(); } });
  // Diagnóstico de velocidad (pantalla "Probar conexión"): solo tiempos, ningún dato.
  R.accion('diagnostico.tiempos', { publica: true, handler: function () {
    var t = {}, t0 = Date.now(), m;
    m = Date.now(); var ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')); t.abrirHoja = Date.now() - m;
    m = Date.now(); var hojas = ss.getSheets(); t.listarPestanas = Date.now() - m;
    m = Date.now(); var filas = 0, mayor = 0; hojas.forEach(function (h) { var n = h.getLastRow(); filas += n; if (n > mayor) mayor = n; }); t.contarFilas = Date.now() - m;
    m = Date.now(); var u = ss.getSheetByName('Usuarios'); var nu = u ? u.getLastRow() : 0; if (nu > 0) u.getRange(1, 1, nu, 10).getValues(); t.leerUsuarios = Date.now() - m;
    m = Date.now(); var lock = LockService.getScriptLock(); var libre = lock.tryLock(5000); if (libre) lock.releaseLock(); t.bloqueo = Date.now() - m;
    t.total = Date.now() - t0;
    return { ms: t, bloqueoLibre: libre, pestanas: hojas.length, filasTotales: filas, filasMayorPestana: mayor };
  } });

  R.accion('config.obtener', {
    modulo: 'config', permiso: 'admin',
    handler: function () { return Conf.obtener(); }
  });

  R.accion('config.guardarModulos', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config', licenciaLibre: true,
    handler: function (ctx, d) {
      var mods = {};
      Core.MODULOS.forEach(function (m) { mods[m.codigo] = m.obligatorio ? true : d.modulos[m.codigo] !== false; });
      Conf.guardar('modulos', mods, ctx.usuario);
      return mods;
    }
  });

  R.accion('config.guardarMarca', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      if (d.colorPrimario && !Core.colorValido(d.colorPrimario)) throw new ErrorApp('VALIDACION', 'Color primario inválido');
      if (d.colorSecundario && !Core.colorValido(d.colorSecundario)) throw new ErrorApp('VALIDACION', 'Color secundario inválido');
      if (d.logo && (String(d.logo).indexOf('data:image/') !== 0 || String(d.logo).length > 45000)) {
        throw new ErrorApp('VALIDACION', 'El logo debe ser una imagen de menos de 30 KB (la app la reduce automáticamente)');
      }
      var marca = { colorPrimario: d.colorPrimario, colorSecundario: d.colorSecundario, logo: d.logo || '', eslogan: d.eslogan || '' };
      Conf.guardar('marca', marca, ctx.usuario);
      return marca;
    }
  });

  R.accion('config.guardarCampana', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      Conf.guardar('campana', d.campana, ctx.usuario);
      if (d.responsable) Conf.guardar('responsable', d.responsable, ctx.usuario);
      return Conf.obtener().campana;
    }
  });

  R.accion('config.guardarOpciones', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      var o = Conf.obtener().opciones;
      ['exigirFirma', 'radioCheckinMetros', 'topeAporteIndividual', 'segmentosDonantes', 'horarioMarketing', 'reglasPuntos']
        .forEach(function (k) { if (d[k] !== undefined) o[k] = d[k]; });
      Conf.guardar('opciones', o, ctx.usuario);
      return o;
    }
  });

  /** Cambiar el texto de la política crea una NUEVA versión: los consentimientos anteriores conservan la suya. */
  R.accion('config.guardarPolitica', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      var actual = Conf.obtener().politica;
      var partes = String(actual.version || '1.0').split('.');
      var nueva = {
        version: partes[0] + '.' + (Number(partes[1] || 0) + 1),
        texto: d.texto || actual.texto, textoSensible: d.textoSensible || actual.textoSensible,
        textoComunicaciones: d.textoComunicaciones || actual.textoComunicaciones
      };
      Conf.guardar('politica', nueva, ctx.usuario);
      return nueva;
    }
  });

  R.accion('config.guardarFirebase', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      if (['central', 'propio', 'ninguno'].indexOf(d.modo) < 0) throw new ErrorApp('VALIDACION', 'Modo inválido');
      Conf.guardar('firebase', { modo: d.modo, config: d.config || null }, ctx.usuario);
      return { modo: d.modo };
    }
  });

  R.accion('config.guardarAfiliacion', {
    modulo: 'config', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      if (!d.codigo || !d.nombre || !Core.colorValido(d.color)) throw new ErrorApp('VALIDACION', 'Código, nombre y color válidos son obligatorios');
      return Db.guardar('Afiliaciones', { codigo: String(d.codigo).toUpperCase(), nombre: d.nombre, color: d.color, esPropia: !!d.esPropia, orden: Number(d.orden || 9) });
    }
  });

  R.accion('config.guardarCandidatoTarjeton', {
    modulo: 'diae', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) {
      if (!d.codigo || !d.nombre) throw new ErrorApp('VALIDACION', 'Código y nombre obligatorios');
      var corp = d.corporacion || DiaE.config().corporaciones[0];
      if (!Core.CORPORACIONES.some(function (c) { return c.codigo === corp; })) throw new ErrorApp('VALIDACION', 'Corporación inválida');
      var codigo = String(d.codigo).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (['BLANCO', 'NULOS', 'NO_MARCADOS'].indexOf(codigo) >= 0) throw new ErrorApp('VALIDACION', 'Código reservado');
      var previo = Db.obtener('CandidatosTarjeton', codigo);
      if (previo && previo.corporacion && previo.corporacion !== corp) throw new ErrorApp('DUPLICADO', 'Ese código ya se usa en otra corporación (' + previo.corporacion + ')');
      return Db.guardar('CandidatosTarjeton', { codigo: codigo, nombre: d.nombre, partido: d.partido || '', esPropio: !!d.esPropio, orden: Number(d.orden || 9), corporacion: corp });
    }
  });

  R.accion('config.eliminarCandidatoTarjeton', {
    modulo: 'diae', permiso: 'admin', escritura: true, auditar: 'config',
    handler: function (ctx, d) { Db.eliminarFila('CandidatosTarjeton', d.codigo); return { eliminado: d.codigo }; }
  });

  R.accion('config.licencia', {
    modulo: 'config', permiso: 'sesion',
    handler: function () { return Licencia.estado(); }
  });
});
