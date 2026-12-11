/**
 * Enrutador de la API. Cada acción se declara con sus requisitos de
 * seguridad, de modo que el control de acceso, la licencia, la idempotencia
 * offline y la AUDITORÍA se aplican siempre, en un único punto.
 *
 * Definición:
 *   Router.accion('votantes.listar', {
 *     modulo: 'votantes',        // módulo que debe estar habilitado
 *     permiso: 'ver',            // ver|crear|editar|eliminar|exportar|admin|sesion
 *     permitirSi: fn(ctx),       // excepción puntual al permiso del rol (p. ej. testigo asignado)
 *     auditar: 'consulta',       // si existe, se registra en Auditoria antes de responder
 *     escritura: false,          // true = bloqueada en licencia vencida e idempotente offline
 *     publica: false,            // true = no requiere sesión
 *     handler: function (ctx, datos) { ... }
 *   });
 */
/* Registro diferido: cada archivo de módulo agrega su función a MODULOS_API.
 * Así el orden de carga de archivos en Apps Script no importa. */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : [];

var Router = (function () {
  var acciones = {};
  var _iniciado = false;
  function iniciar() {
    if (_iniciado) return;
    _iniciado = true;
    MODULOS_API.forEach(function (registrar) { registrar(api); });
  }
  var CAMPOS_PESADOS = ['foto', 'fotoBase64', 'firma', 'firmaBase64', 'logo', 'clave', 'claveActual', 'claveNueva', 'archivo', 'csv'];
  var PERMITIDAS_CAMBIO_CLAVE = ['auth.cambiarClave', 'sesion.perfil', 'config.publica', 'sesion.aceptarPolitica', 'api.lote'];

  function accion(nombre, def) {
    if (acciones[nombre]) throw new Error('Acción duplicada: ' + nombre);
    if (!def.publica && (!def.modulo || !def.permiso)) throw new Error('Acción sin modulo/permiso: ' + nombre);
    acciones[nombre] = def;
  }

  function lista() { iniciar(); return Object.keys(acciones).sort(); }
  function definicion(nombre) { iniciar(); return acciones[nombre]; }

  function detalleSeguro(datos) {
    var d = {};
    Object.keys(datos || {}).forEach(function (k) {
      if (CAMPOS_PESADOS.indexOf(k) >= 0) d[k] = '[omitido]';
      else if (k === 'consentimiento') d[k] = '[evidencia]';
      else d[k] = datos[k];
    });
    return d;
  }

  function contarRegistros(r) {
    if (r === null || r === undefined) return 0;
    if (Array.isArray(r)) return r.length;
    if (Array.isArray(r.items)) return r.items.length;
    if (typeof r.registros === 'number') return r.registros;
    return 1;
  }

  function moduloHabilitado(modulo) {
    var m = Core.MODULOS.filter(function (x) { return x.codigo === modulo; })[0];
    if (!m || m.obligatorio) return true;
    var conf = Conf.obtener();
    return !conf.modulos || conf.modulos[modulo] !== false;
  }

  /**
   * Ejecuta una acción. `ctxExterno` se usa en lotes de sincronización
   * para reutilizar la sesión ya validada.
   */
  function ejecutar(peticion, ctxExterno) {
    iniciar();
    var nombre = peticion.accion;
    var def = acciones[nombre];
    if (!def) throw new ErrorApp('NO_ACCION', 'Acción desconocida: ' + nombre);
    var datos = peticion.datos || {};
    var ctx;
    if (def.publica) {
      ctx = { usuario: null, dispositivo: peticion.dispositivo || '' };
    } else {
      ctx = ctxExterno || Sesion.desdeToken(peticion.token);
      ctx.dispositivo = peticion.dispositivo || ctx.dispositivo || '';
      if (ctx.registro && ctx.registro.debeCambiarClave === true && PERMITIDAS_CAMBIO_CLAVE.indexOf(nombre) < 0) {
        throw new ErrorApp('DEBE_CAMBIAR_CLAVE', 'Debe cambiar su clave temporal antes de continuar');
      }
      if (!moduloHabilitado(def.modulo)) throw new ErrorApp('MODULO_INACTIVO', 'El módulo ' + def.modulo + ' está deshabilitado');
      if (def.permiso !== 'sesion' && !Core.tienePermiso(ctx.usuario.permisos, def.modulo, def.permiso) &&
          !(def.permitirSi && def.permitirSi(ctx))) {
        throw new ErrorApp('PERMISO', 'No tiene permiso para ' + def.modulo + '.' + def.permiso);
      }
    }
    if (def.escritura && !def.licenciaLibre && Licencia.soloLectura()) {
      throw new ErrorApp('LICENCIA', 'La licencia de la campaña no está vigente: modo solo lectura. Contacte a su proveedor.');
    }

    var clienteId = peticion.clienteId || datos.clienteId || '';
    if (def.escritura && clienteId) {
      var previo = Idempotencia.buscar(clienteId);
      if (previo) return previo;
    }

    var resultado = def.handler(ctx, datos);

    if (def.auditar && ctx.usuario) {
      var detalle = def.detalleAuditoria ? def.detalleAuditoria(datos, resultado) : detalleSeguro(datos);
      Auditoria.registrar(ctx.usuario, nombre, def.modulo, detalle, contarRegistros(resultado), ctx.dispositivo);
    }
    if (def.escritura && clienteId) Idempotencia.guardar(clienteId, nombre, resultado);
    return resultado;
  }

  /** Punto de entrada HTTP: nunca lanza, siempre devuelve {ok, ...}. */
  function manejar(peticion) {
    var t0 = Date.now();
    try {
      Db._reiniciar();
      Conf._reiniciar();
      var datos = ejecutar(peticion);
      return { ok: true, datos: datos, servidor: { version: APP.VERSION_API, hora: Db.ahora(), ms: registrarTiempo(peticion, t0, 'ok') } };
    } catch (e) {
      registrarTiempo(peticion, t0, e && e.codigo || 'error');
      if (e && e.name === 'ErrorApp') return { ok: false, codigo: e.codigo, mensaje: e.message, extra: e.extra };
      console.error(e && e.stack || e);
      var msj = String(e && e.message || e);
      if (/Too many simultaneous|Service invoked too many times|Lock timeout|ocupado/i.test(msj)) {
        return { ok: false, codigo: 'OCUPADO', mensaje: 'Servidor ocupado, reintentando', reintentar: true };
      }
      return { ok: false, codigo: 'INTERNO', mensaje: 'Error interno del servidor', reintentar: true };
    }
  }

  /** Una línea por consulta en Ejecuciones (clic en la fila): cuánto tardó cada parte. */
  function registrarTiempo(peticion, t0, resultado) {
    var ms = Date.now() - t0;
    try {
      var t = Db._tiempos();
      var accionesLote = peticion && peticion.accion === 'api.lote' && peticion.datos && peticion.datos.items
        ? '[' + peticion.datos.items.map(function (i) { return i.accion; }).join(',') + ']' : '';
      console.log('TIEMPO ' + (peticion && peticion.accion) + accionesLote + ' ' + resultado + ' total=' + ms + 'ms abrirHoja=' + t.abrir +
        'ms leer=' + t.leer + 'ms esperaBloqueo=' + t.bloqueo + 'ms escribir=' + t.escribir + 'ms');
    } catch (e) { /* el registro nunca debe romper la respuesta */ }
    return ms;
  }

  var api = { accion: accion };
  return { accion: accion, ejecutar: ejecutar, manejar: manejar, lista: lista, definicion: definicion, detalleSeguro: detalleSeguro };
})();

/** Resultados de operaciones offline ya aplicadas. */
var Idempotencia = (function () {
  function buscar(clienteId) {
    var c = CacheService.getScriptCache().get('idem_' + clienteId);
    if (c) return JSON.parse(c);
    var f = Db.obtener('Idempotencia', clienteId);
    return f ? f.resultado : null;
  }
  function guardar(clienteId, accion, resultado) {
    var r = resultado === undefined ? null : resultado;
    Db.insertar('Idempotencia', { clienteId: clienteId, accion: accion, resultado: r, fecha: Db.ahora() });
    try { CacheService.getScriptCache().put('idem_' + clienteId, JSON.stringify(r), 21600); } catch (e) { /* >100KB */ }
  }
  return { buscar: buscar, guardar: guardar };
})();

/* Lote de LECTURAS: la app junta las consultas que salen al mismo tiempo (inicio de una pantalla)
 * en una sola ejecución. Una ejecución de Apps Script cuesta 2–4 s aunque haga poco: 10 consultas
 * sueltas compiten entre sí; juntas comparten la sesión, la configuración y las hojas ya leídas. */
MODULOS_API.push(function (R) {
R.accion('api.lote', {
  modulo: 'equipo', permiso: 'sesion',
  handler: function (ctx, datos) {
    var items = (datos.items || []).slice(0, 20);
    return items.map(function (it) {
      try {
        var def = Router.definicion(it.accion);
        if (!def) throw new ErrorApp('NO_ACCION', 'Acción desconocida: ' + it.accion);
        if (def.escritura || it.accion === 'api.lote' || it.accion === 'sync.lote') throw new ErrorApp('NO_ACCION', 'Solo lecturas en un lote');
        return { ok: true, datos: Router.ejecutar({ accion: it.accion, datos: it.datos, dispositivo: ctx.dispositivo }, ctx) };
      } catch (e) {
        var negocio = e && e.name === 'ErrorApp';
        return { ok: false, codigo: negocio ? e.codigo : 'INTERNO', mensaje: negocio ? e.message : 'Error interno', extra: negocio ? e.extra : null, reintentar: !negocio || e.codigo === 'OCUPADO' };
      }
    });
  }
});
});

/* Lote de sincronización offline: varias operaciones en una sola petición
 * (reduce la concurrencia sobre Apps Script, que admite ~30 ejecuciones simultáneas). */
MODULOS_API.push(function (R) {
R.accion('sync.lote', {
  modulo: 'equipo', permiso: 'sesion',
  handler: function (ctx, datos) {
    var items = (datos.items || []).slice(0, APP.MAX_LOTE_SYNC);
    return items.map(function (it) {
      try {
        if (it.accion === 'sync.lote') throw new ErrorApp('NO_ACCION', 'Lote anidado');
        var r = Router.ejecutar({ accion: it.accion, datos: it.datos, clienteId: it.clienteId, dispositivo: ctx.dispositivo }, ctx);
        return { clienteId: it.clienteId, ok: true, datos: r };
      } catch (e) {
        var negocio = e && e.name === 'ErrorApp';
        return {
          clienteId: it.clienteId, ok: false,
          codigo: negocio ? e.codigo : 'INTERNO', mensaje: negocio ? e.message : 'Error interno',
          reintentar: !negocio || e.codigo === 'OCUPADO'
        };
      }
    });
  }
});
});
