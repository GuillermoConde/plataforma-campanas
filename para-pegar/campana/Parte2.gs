/* Plataforma de campañas v1.1.0 – campana – Parte2 de 4. Pegue TODO este texto en un archivo llamado Parte2. */

/* ===== Router.js ===== */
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


/* ===== Analisis.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Análisis de datos (indicadores en tiempo real) y datos del mapa
 * demográfico por colores.
 */
var Analisis = (function () {

  function contar(lista, campo) {
    var r = {};
    lista.forEach(function (x) { var k = x[campo] || '(sin dato)'; r[k] = (r[k] || 0) + 1; });
    return r;
  }

  function tablero(ctx, d) {
    var votantes = Sesion.filtrarAlcance(ctx, Db.todos('Votantes')).filter(function (v) { return v.estado !== 'suprimido'; });
    var hoy = new Date();
    var hace30 = new Date(hoy.getTime() - 30 * 86400000).toISOString().substring(0, 10);
    var porDia = {};
    votantes.forEach(function (v) {
      var dia = String(v.creado).substring(0, 10);
      if (dia >= hace30) porDia[dia] = (porDia[dia] || 0) + 1;
    });
    var nombres = {};
    Db.todos('Usuarios').forEach(function (u) { nombres[u.id] = u.nombre; });
    var porRegistrador = contar(votantes, 'registradoPor');
    var top = Object.keys(porRegistrador).map(function (k) { return { usuarioId: k, nombre: nombres[k] || k, registros: porRegistrador[k] }; })
      .sort(function (a, b) { return b.registros - a.registros; }).slice(0, 10);
    var zonas = {};
    Db.todos('Zonas').forEach(function (z) { zonas[z.id] = { nombre: z.nombre, meta: Number(z.metaVotantes || 0) }; });
    var porZona = contar(votantes, 'zonaId');
    var metaTotal = Object.keys(zonas).reduce(function (s, k) { return s + zonas[k].meta; }, 0);
    var tareas = Sesion.filtrarAlcance(ctx, Db.todos('Tareas'), { registradoPor: 'asignadoA', lider: 'asignadoPor', zona: 'zonaId' });
    var conTelefono = votantes.filter(function (v) { return v.telefono; }).length;
    var conGps = votantes.filter(function (v) { return v.lat; }).length;
    var conMesa = votantes.filter(function (v) { return v.mesa; }).length;
    return {
      totalVotantes: votantes.length,
      metaTotal: metaTotal,
      avanceMeta: metaTotal ? Math.round(100 * votantes.length / metaTotal) : null,
      calidad: {
        conTelefono: conTelefono, conGps: conGps, conMesa: conMesa,
        aceptanComunicaciones: votantes.filter(function (v) { return v.aceptaComunicaciones === true; }).length
      },
      porAfiliacion: contar(votantes, 'afiliacion'),
      porZona: Object.keys(porZona).map(function (k) {
        return { zonaId: k, nombre: (zonas[k] || {}).nombre || k, registrados: porZona[k], meta: (zonas[k] || {}).meta || 0 };
      }),
      porDia: porDia,
      porGenero: contar(votantes, 'genero'),
      topRegistradores: top,
      tareas: contar(tareas, 'estado'),
      equipo: { usuariosActivos: Db.todos('Usuarios').filter(function (u) { return u.activo === true; }).length },
      generado: Db.ahora()
    };
  }

  /**
   * Puntos del mapa en formato compacto [lat, lng, indiceAfiliacion, zonaId].
   * No incluye nombres ni cédulas: el mapa no expone identidad.
   */
  function puntosMapa(ctx, d) {
    var afis = Db.todos('Afiliaciones').map(function (a) { return a.codigo; });
    var idx = {};
    afis.forEach(function (c, i) { idx[c] = i; });
    var filtros = d || {};
    var vots = Sesion.filtrarAlcance(ctx, Db.todos('Votantes')).filter(function (v) {
      return v.lat && v.estado !== 'suprimido' && (!filtros.zonaId || v.zonaId === filtros.zonaId) &&
        (!filtros.afiliacion || v.afiliacion === filtros.afiliacion);
    });
    var puntos = vots.map(function (v) {
      return [Math.round(Number(v.lat) * 1e5) / 1e5, Math.round(Number(v.lng) * 1e5) / 1e5, idx[v.afiliacion] !== undefined ? idx[v.afiliacion] : -1, v.zonaId];
    });
    var anonimos = Db.todos('PuntosAfinidad').filter(function (p) { return !filtros.zonaId || p.zonaId === filtros.zonaId; })
      .map(function (p) { return [Number(p.lat), Number(p.lng), idx[p.afiliacion] !== undefined ? idx[p.afiliacion] : -1, p.zonaId]; });
    return {
      afiliaciones: Db.todos('Afiliaciones').map(function (a) { return Db.publico('Afiliaciones', a); }),
      puntos: puntos, anonimos: anonimos, registros: puntos.length,
      zonas: Territorio.listarZonas(ctx).filter(function (z) { return z.poligono; }),
      puestos: Territorio.listarPuestos().filter(function (p) { return p.lat; })
    };
  }

  /** Marcador anónimo de presencia de otra candidatura (sin datos personales). */
  function crearPuntoAfinidad(ctx, d) {
    if (!Core.coordenadaValida(d.lat, d.lng)) throw new ErrorApp('VALIDACION', 'Ubicación inválida');
    if (!d.afiliacion) throw new ErrorApp('VALIDACION', 'Seleccione la afiliación');
    var p = {
      id: Db.nuevoId('afi'), afiliacion: d.afiliacion, lat: Number(d.lat).toFixed(5), lng: Number(d.lng).toFixed(5),
      zonaId: d.zonaId || (ctx.usuario.zonaIds || [])[0] || '', nota: String(d.nota || '').substring(0, 140),
      registradoPor: ctx.usuario.id, creado: Db.ahora()
    };
    Db.insertar('PuntosAfinidad', p);
    return { id: p.id };
  }

  /** Métricas AGREGADAS (sin datos personales) para la hoja maestra del proveedor. */
  function reportarMetricasCentral() {
    var v = Db.todos('Votantes').filter(function (x) { return x.estado !== 'suprimido'; }).length;
    var u = Db.todos('Usuarios').filter(function (x) { return x.activo === true; }).length;
    Central.llamar('instancia.metricas', { votantes: v, usuarios: u, versionApi: APP.VERSION_API });
  }

  return { tablero: tablero, puntosMapa: puntosMapa, crearPuntoAfinidad: crearPuntoAfinidad, reportarMetricasCentral: reportarMetricasCentral };
})();

MODULOS_API.push(function (R) {
  R.accion('analisis.tablero', { modulo: 'analisis', permiso: 'ver', handler: Analisis.tablero });
  R.accion('mapa.puntos', {
    modulo: 'mapa', permiso: 'ver', auditar: 'consulta_mapa', handler: Analisis.puntosMapa,
    detalleAuditoria: function (d, r) { return { filtros: d, puntos: r.registros }; }
  });
  R.accion('mapa.puntoAfinidad', { modulo: 'mapa', permiso: 'ver', escritura: true, handler: Analisis.crearPuntoAfinidad });
});


/* ===== Auditoria.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Auditoría por diseño.
 *
 * El router registra AUTOMÁTICAMENTE toda acción marcada con `auditar` en su
 * definición (consultas de datos personales, exportaciones, cambios). Si el
 * registro de auditoría falla, la operación falla ("fail closed"): nunca se
 * devuelven datos personales sin dejar rastro.
 *
 * Cada fila guarda el hash SHA-256 de la anterior (cadena de hashes), de modo
 * que borrar o alterar una fila es detectable con `auditoria.verificar`.
 * La pestaña se protege en la instalación para que solo el propietario edite.
 */
var Auditoria = (function () {

  function sha256Hex(texto) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8);
    return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
  }

  function contenido(f) {
    return [f.id, f.fecha, f.usuarioId, f.email, f.rol, f.accion, f.modulo, f.detalle, f.registros, f.dispositivo, f.hashPrevio].join('|');
  }

  /**
   * @param usuario {id,email,rol}
   * @param accion  p.ej. 'votantes.listar', 'exportacion', 'login'
   * @param detalle objeto (filtros, ids) — NO incluir datos personales completos
   * @param registros cantidad de registros devueltos/afectados
   */
  function registrar(usuario, accion, modulo, detalle, registros, dispositivo) {
    return Db.conBloqueo(function () {
      var props = PropertiesService.getScriptProperties();
      var previo = props.getProperty('AUDITORIA_ULTIMO_HASH') || 'GENESIS';
      var fila = {
        id: Db.nuevoId('aud'),
        fecha: Db.ahora(),
        usuarioId: usuario && usuario.id || '',
        email: usuario && usuario.email || '',
        rol: usuario && (usuario.rol || usuario.rolCodigo) || '',
        accion: accion,
        modulo: modulo || '',
        detalle: JSON.stringify(detalle || {}).substring(0, 2000),
        registros: String(registros || 0),
        dispositivo: String(dispositivo || '').substring(0, 200),
        hashPrevio: previo
      };
      fila.hash = sha256Hex(contenido(fila));
      Db.insertar('Auditoria', fila);
      props.setProperty('AUDITORIA_ULTIMO_HASH', fila.hash);
      return fila;
    });
  }

  function listar(ctx, datos) {
    var d = datos || {};
    var filas = Db.todos('Auditoria').slice().reverse();
    if (d.usuarioId) filas = filas.filter(function (f) { return f.usuarioId === d.usuarioId; });
    if (d.accion) filas = filas.filter(function (f) { return String(f.accion).indexOf(d.accion) >= 0; });
    if (d.desde) filas = filas.filter(function (f) { return f.fecha >= d.desde; });
    if (d.hasta) filas = filas.filter(function (f) { return f.fecha <= d.hasta + 'T23:59:59'; });
    var p = Core.paginar(filas, d.pagina, d.tamano || 100);
    p.items = p.items.map(function (f) { var o = Db.publico('Auditoria', f); return o; });
    return p;
  }

  /** Recalcula la cadena completa. Devuelve la primera fila alterada, si existe. */
  function verificar() {
    var filas = Db.todos('Auditoria');
    // Si se archivaron años anteriores, la cadena continúa desde el último hash archivado.
    var previo = PropertiesService.getScriptProperties().getProperty('AUDITORIA_INICIO_HASH') || 'GENESIS';
    for (var i = 0; i < filas.length; i++) {
      var f = filas[i];
      if (f.hashPrevio !== previo) return { integra: false, fila: f._fila, motivo: 'Cadena rota (fila eliminada o insertada)' };
      if (sha256Hex(contenido(f)) !== f.hash) return { integra: false, fila: f._fila, motivo: 'Contenido alterado' };
      previo = f.hash;
    }
    var ultimo = PropertiesService.getScriptProperties().getProperty('AUDITORIA_ULTIMO_HASH') || 'GENESIS';
    if (filas.length && ultimo !== previo) return { integra: false, fila: null, motivo: 'Faltan filas al final del registro' };
    return { integra: true, filas: filas.length };
  }

  return { registrar: registrar, listar: listar, verificar: verificar, sha256Hex: sha256Hex };
})();

MODULOS_API.push(function (R) {
  // Consultar la auditoría también queda auditado.
  R.accion('auditoria.listar', { modulo: 'auditoria', permiso: 'ver', auditar: 'consulta_auditoria', handler: Auditoria.listar });
  R.accion('auditoria.verificar', { modulo: 'auditoria', permiso: 'admin', handler: function () { return Auditoria.verificar(); } });
});


/* ===== Auth.js ===== */
/**
 * Autenticación propia (los voluntarios no necesitan cuenta de Google).
 *
 * - Claves con sal e iteraciones de HMAC-SHA256.
 * - Bloqueo temporal tras intentos fallidos.
 * - Token de sesión firmado (HMAC) sin estado: {u: id, v: tokenVersion, e: expiración}.
 *   Cambiar la clave o desactivar al usuario incrementa tokenVersion e invalida sesiones.
 */
var Auth = (function () {

  function props() { return PropertiesService.getScriptProperties(); }

  function secreto() {
    var s = props().getProperty('SECRETO_SESION');
    if (!s) throw new ErrorApp('NO_INSTALADO', 'Falta SECRETO_SESION. Ejecute instalar().');
    return s;
  }

  function b64url(bytesOTexto) {
    return Utilities.base64EncodeWebSafe(bytesOTexto).replace(/=+$/, '');
  }

  function hmac(texto, clave) {
    return b64url(Utilities.computeHmacSha256Signature(texto, clave));
  }

  function hashClave(clave, sal) {
    var h = sal;
    for (var i = 0; i < APP.ITERACIONES_HASH; i++) h = hmac(h + '|' + clave, sal);
    return h;
  }

  function nuevaSal() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

  /** Clave temporal legible (sin caracteres ambiguos). */
  function claveTemporal() {
    var abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var u = Utilities.getUuid().replace(/-/g, '');
    var s = '';
    for (var i = 0; i < 8; i++) s += abc.charAt(parseInt(u.substr(i * 2, 2), 16) % abc.length);
    return s;
  }

  function validarFortaleza(clave) {
    var c = String(clave || '');
    if (c.length < 8) throw new ErrorApp('CLAVE_DEBIL', 'La clave debe tener al menos 8 caracteres');
    if (!/\d/.test(c) || !/[A-Za-z]/.test(c)) throw new ErrorApp('CLAVE_DEBIL', 'La clave debe combinar letras y números');
  }

  function emitirToken(usuario) {
    var carga = { u: usuario.id, v: Number(usuario.tokenVersion || 0), e: Date.now() + APP.SESION_HORAS * 3600000 };
    var c = b64url(JSON.stringify(carga));
    return c + '.' + hmac(c, secreto());
  }

  function leerToken(token) {
    var partes = String(token || '').split('.');
    if (partes.length !== 2) return null;
    if (hmac(partes[0], secreto()) !== partes[1]) return null;
    try {
      var json = Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0] + '==='.slice((partes[0].length + 3) % 4))).getDataAsString();
      var carga = JSON.parse(json);
      if (!carga.e || carga.e < Date.now()) return null;
      return carga;
    } catch (e) { return null; }
  }

  function buscarUsuarioPorIdentificador(identificador) {
    var id = String(identificador || '').trim().toLowerCase();
    if (!id) return null;
    if (id.indexOf('@') > 0) {
      var porEmail = Db.buscarPor('Usuarios', 'email', id);
      return porEmail[0] || null;
    }
    var t = Core.normalizarTelefono(id);
    if (!t.ok) return null;
    return Db.buscarPor('Usuarios', 'telefono', t.valor)[0] || null;
  }

  function login(datos) {
    var cache = CacheService.getScriptCache();
    var claveCache = 'login_' + String(datos.identificador || '').toLowerCase();
    var intentosCache = Number(cache.get(claveCache) || 0);
    if (intentosCache >= APP.MAX_INTENTOS_LOGIN * 2) throw new ErrorApp('BLOQUEADO', 'Demasiados intentos. Espere 15 minutos.');

    var u = buscarUsuarioPorIdentificador(datos.identificador);
    var fallo = function () {
      cache.put(claveCache, String(intentosCache + 1), APP.BLOQUEO_MINUTOS * 60);
      if (u) {
        var n = Number(u.intentosFallidos || 0) + 1;
        var cambios = { intentosFallidos: n };
        if (n >= APP.MAX_INTENTOS_LOGIN) cambios.bloqueadoHasta = new Date(Date.now() + APP.BLOQUEO_MINUTOS * 60000).toISOString();
        Db.actualizar('Usuarios', u.id, cambios);
      }
      Auditoria.registrar({ id: u ? u.id : '', email: u ? u.email : String(datos.identificador || '') }, 'login_fallido', 'equipo', {}, 0, datos.dispositivo);
      throw new ErrorApp('CREDENCIALES', 'Usuario o clave incorrectos');
    };
    if (!u || u.activo !== true) return fallo();
    if (u.bloqueadoHasta && new Date(u.bloqueadoHasta).getTime() > Date.now()) {
      throw new ErrorApp('BLOQUEADO', 'Cuenta bloqueada temporalmente por intentos fallidos');
    }
    if (hashClave(String(datos.clave || ''), u.passSalt) !== u.passHash) return fallo();

    cache.remove(claveCache);
    if (requiereDosPasos(u)) {
      if (u.email) return enviarCodigo(u, datos.dispositivo);
      Auditoria.registrar(u, 'login_sin_dos_pasos', 'equipo', { motivo: 'usuario sin correo' }, 0, datos.dispositivo);
    }
    return completarIngreso(u, datos.dispositivo, {});
  }

  function completarIngreso(u, dispositivo, detalle) {
    var actualizado = Db.actualizar('Usuarios', u.id, { intentosFallidos: 0, bloqueadoHasta: '', ultimoAcceso: Db.ahora() });
    Auditoria.registrar(u, 'login', 'equipo', detalle, 0, dispositivo);
    return { token: emitirToken(actualizado), usuario: Sesion.perfil(actualizado), debeCambiarClave: u.debeCambiarClave === true };
  }

  /* ---------- Verificación en dos pasos (código por correo) ---------- */

  function requiereDosPasos(u) {
    var seg = Conf.obtener().seguridad || {};
    return seg.dosPasos !== false && APP.ROLES_DOS_PASOS.indexOf(u.rolCodigo) >= 0;
  }

  function enmascarar(email) {
    var p = String(email).split('@');
    return p[0].substring(0, 2) + '***@' + (p[1] || '');
  }

  function enviarCodigo(u, dispositivo) {
    var codigo = String(parseInt(Utilities.getUuid().replace(/-/g, '').substring(0, 12), 16) % 1000000);
    while (codigo.length < 6) codigo = '0' + codigo;
    var desafio = Utilities.getUuid();
    CacheService.getScriptCache().put('mfa_' + desafio, JSON.stringify({ u: u.id, h: hashClave(codigo, desafio), n: 0 }), 600);
    var campana = (Conf.obtener().campana || {}).nombre || 'la campaña';
    MailApp.sendEmail(u.email, 'Código de ingreso: ' + codigo,
      'Su código para ingresar a ' + campana + ' es: ' + codigo + '\n\nVence en 10 minutos. Si usted no intentó ingresar, cambie su clave de inmediato.');
    Auditoria.registrar(u, 'login_codigo_enviado', 'equipo', {}, 0, dispositivo);
    return { requiereCodigo: true, desafio: desafio, destino: enmascarar(u.email) };
  }

  function verificarCodigo(datos) {
    var cache = CacheService.getScriptCache();
    var k = 'mfa_' + String(datos.desafio || '');
    var raw = cache.get(k);
    if (!raw) throw new ErrorApp('CODIGO_VENCIDO', 'El código venció. Ingrese de nuevo con su clave.');
    var r = JSON.parse(raw);
    var u = Db.obtener('Usuarios', r.u);
    if (!u || u.activo !== true) throw new ErrorApp('CREDENCIALES', 'Usuario no disponible');
    if (hashClave(String(datos.codigo || '').replace(/\D/g, ''), String(datos.desafio)) !== r.h) {
      r.n++;
      if (r.n >= 5) { cache.remove(k); Auditoria.registrar(u, 'login_codigo_bloqueado', 'equipo', {}, 0, datos.dispositivo); throw new ErrorApp('CODIGO_VENCIDO', 'Demasiados intentos. Ingrese de nuevo con su clave.'); }
      cache.put(k, JSON.stringify(r), 600);
      throw new ErrorApp('CODIGO_INVALIDO', 'Código incorrecto');
    }
    cache.remove(k);
    return completarIngreso(u, datos.dispositivo, { dosPasos: true });
  }

  function cambiarClave(ctx, datos) {
    var u = Db.obtener('Usuarios', ctx.usuario.id);
    if (u.debeCambiarClave !== true && hashClave(String(datos.claveActual || ''), u.passSalt) !== u.passHash) {
      throw new ErrorApp('CREDENCIALES', 'La clave actual no es correcta');
    }
    validarFortaleza(datos.claveNueva);
    var sal = nuevaSal();
    var nuevo = Db.actualizar('Usuarios', u.id, {
      passSalt: sal, passHash: hashClave(datos.claveNueva, sal), debeCambiarClave: false,
      tokenVersion: Number(u.tokenVersion || 0) + 1, actualizado: Db.ahora()
    });
    Sesion.invalidarCacheUsuario(u.id);
    return { token: emitirToken(nuevo) };
  }

  /** Genera credenciales temporales para un usuario (creación o restablecimiento). */
  function credencialesTemporales() {
    var clave = claveTemporal();
    var sal = nuevaSal();
    return { clave: clave, passSalt: sal, passHash: hashClave(clave, sal), debeCambiarClave: true };
  }

  return {
    login: login, verificarCodigo: verificarCodigo, requiereDosPasos: requiereDosPasos, cambiarClave: cambiarClave, emitirToken: emitirToken, leerToken: leerToken,
    hashClave: hashClave, nuevaSal: nuevaSal, credencialesTemporales: credencialesTemporales,
    validarFortaleza: validarFortaleza, hmac: hmac, b64url: b64url
  };
})();

/**
 * Contexto de sesión: usuario, rol, permisos y alcance de datos.
 */
var Sesion = (function () {

  function invalidarCacheUsuario(id) { CacheService.getScriptCache().remove('usr_' + id); }

  function rolDe(codigo) {
    var roles = Db.todos('Roles');
    for (var i = 0; i < roles.length; i++) if (roles[i].codigo === codigo && roles[i].activo !== false) return roles[i];
    return null;
  }

  function perfil(u) {
    var rol = rolDe(u.rolCodigo) || { codigo: u.rolCodigo, nombre: u.rolCodigo, nivel: 9, alcance: 'propio', permisos: [] };
    return {
      id: u.id, nombre: u.nombre, email: u.email, telefono: u.telefono, rol: rol.codigo, rolNombre: rol.nombre,
      nivel: Number(rol.nivel), alcance: rol.alcance, permisos: rol.permisos || [], superiorId: u.superiorId,
      zonaIds: u.zonaIds || [], puestoAsignado: u.puestoAsignado, mesasAsignadas: u.mesasAsignadas || [],
      compartirUbicacion: u.compartirUbicacion === true, consentimientoVersion: u.consentimientoVersion
    };
  }

  /** Construye el contexto a partir del token. Lanza SESION si no es válido. */
  function desdeToken(token) {
    var carga = Auth.leerToken(token);
    if (!carga) throw new ErrorApp('SESION', 'Sesión vencida. Ingrese de nuevo.');
    var u = Db.obtener('Usuarios', carga.u);
    if (!u || u.activo !== true || Number(u.tokenVersion || 0) !== carga.v) {
      throw new ErrorApp('SESION', 'Sesión revocada. Ingrese de nuevo.');
    }
    var p = perfil(u);
    return { usuario: p, registro: u };
  }

  /** Ids de usuarios visibles según el alcance del rol. null = todos. */
  function idsEquipo(ctx) {
    if (ctx.usuario.alcance === 'todo') return null;
    if (ctx._equipo) return ctx._equipo;
    var lista = Db.todos('Usuarios').map(function (u) { return { id: u.id, superiorId: u.superiorId }; });
    ctx._equipo = Core.subordinados(lista, ctx.usuario.id);
    return ctx._equipo;
  }

  /** Zonas visibles (incluye sub-zonas). null = todas. */
  function zonasVisibles(ctx) {
    if (ctx.usuario.alcance === 'todo') return null;
    if (ctx._zonas) return ctx._zonas;
    var zonas = Db.todos('Zonas').map(function (z) { return { id: z.id, superiorId: z.padreId }; });
    var res = {};
    (ctx.usuario.zonaIds || []).forEach(function (z) {
      Core.subordinados(zonas, z).forEach(function (s) { res[s] = true; });
    });
    ctx._zonas = Object.keys(res);
    return ctx._zonas;
  }

  /**
   * Filtra registros según alcance. campos: {registradoPor, lider, zona} (nombres de columnas).
   */
  function filtrarAlcance(ctx, registros, campos) {
    var a = ctx.usuario.alcance;
    if (a === 'todo') return registros;
    var c = campos || { registradoPor: 'registradoPor', lider: 'liderId', zona: 'zonaId' };
    if (a === 'propio') return registros.filter(function (r) { return r[c.registradoPor] === ctx.usuario.id; });
    if (a === 'equipo') {
      var eq = {};
      idsEquipo(ctx).forEach(function (i) { eq[i] = true; });
      return registros.filter(function (r) { return eq[r[c.registradoPor]] || (c.lider && eq[r[c.lider]]); });
    }
    if (a === 'zona') {
      var zs = {};
      zonasVisibles(ctx).forEach(function (z) { zs[z] = true; });
      var eq2 = {};
      idsEquipo(ctx).forEach(function (i) { eq2[i] = true; });
      return registros.filter(function (r) { return (c.zona && zs[r[c.zona]]) || eq2[r[c.registradoPor]]; });
    }
    return [];
  }

  function puedeVer(ctx, registro, campos) {
    return filtrarAlcance(ctx, [registro], campos).length === 1;
  }

  return {
    desdeToken: desdeToken, perfil: perfil, rolDe: rolDe, filtrarAlcance: filtrarAlcance, puedeVer: puedeVer,
    idsEquipo: idsEquipo, zonasVisibles: zonasVisibles, invalidarCacheUsuario: invalidarCacheUsuario
  };
})();


/* ===== Comunicacion.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Comunicación interna (chat por jerarquía, entre pares, por ubicación) y
 * Marketing por WhatsApp/SMS gratuito (enlaces que abren la app del celular).
 *
 * El chat en tiempo real usa Firebase (Firestore, plan gratuito). Este
 * backend emite el token de acceso a Firebase con los "claims" de la campaña
 * y rol, que las reglas de seguridad de Firestore verifican. Si Firebase no
 * está configurado, el chat funciona sobre la hoja "Mensajes" (consulta
 * periódica, sin tiempo real).
 */
var Chat = (function () {

  function canales(ctx) {
    var u = ctx.usuario;
    var lista = [{ id: 'general', nombre: 'Comunicados de la coordinación', puedeEscribir: u.nivel <= 2, tipo: 'jerarquia' }];
    lista.push({ id: 'nivel_' + u.nivel, nombre: 'Pares: ' + u.rolNombre, puedeEscribir: true, tipo: 'pares' });
    if (u.superiorId) lista.push({ id: 'equipo_' + u.superiorId, nombre: 'Mi equipo (con mi superior)', puedeEscribir: true, tipo: 'equipo' });
    var tieneEquipo = Db.todos('Usuarios').some(function (x) { return x.superiorId === u.id && x.activo === true; });
    if (tieneEquipo) lista.push({ id: 'equipo_' + u.id, nombre: 'Equipo que coordino', puedeEscribir: true, tipo: 'equipo' });
    var zonas = {};
    Db.todos('Zonas').forEach(function (z) { zonas[z.id] = z.nombre; });
    var vis = Sesion.zonasVisibles(ctx);
    (vis === null ? Object.keys(zonas) : (u.zonaIds || [])).forEach(function (z) {
      if (zonas[z]) lista.push({ id: 'zona_' + z, nombre: 'Zona: ' + zonas[z], puedeEscribir: true, tipo: 'zona' });
    });
    return lista;
  }

  function puedeAcceder(ctx, canal, escribir) {
    if (/^dm_/.test(canal)) return canal.split('__').indexOf(ctx.usuario.id) >= 0 || canal.replace(/^dm_/, '').split('__').indexOf(ctx.usuario.id) >= 0;
    var c = canales(ctx).filter(function (x) { return x.id === canal; })[0];
    return !!c && (!escribir || c.puedeEscribir);
  }

  function canalDirecto(a, b) { return 'dm_' + [a, b].sort().join('__'); }

  /* ---------- Firebase: token personalizado ---------- */

  function claims(ctx) {
    return {
      t: PropertiesService.getScriptProperties().getProperty('TENANT_ID'),
      n: ctx.usuario.nivel, r: ctx.usuario.rol, l: ctx.usuario.id,
      s: ctx.usuario.superiorId || '', z: (ctx.usuario.zonaIds || []).slice(0, 20),
      d: Core.tienePermiso(ctx.usuario.permisos, 'diae', 'ver') || !!(ctx.registro && ctx.registro.puestoAsignado)
    };
  }

  /** Firma un custom token de Firebase (RS256) con la cuenta de servicio propia de la campaña. */
  function firmarTokenPropio(uid, c) {
    var p = PropertiesService.getScriptProperties();
    var email = p.getProperty('FIREBASE_SA_EMAIL');
    var clave = String(p.getProperty('FIREBASE_SA_KEY') || '').replace(/\\n/g, '\n');
    if (!email || !clave) throw new ErrorApp('SIN_FIREBASE', 'Faltan FIREBASE_SA_EMAIL / FIREBASE_SA_KEY en Propiedades del script');
    var ahora = Math.floor(Date.now() / 1000);
    var cab = Auth.b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    var cuerpo = Auth.b64url(JSON.stringify({
      iss: email, sub: email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: ahora, exp: ahora + 3600, uid: uid, claims: c
    }));
    var firma = Auth.b64url(Utilities.computeRsaSha256Signature(cab + '.' + cuerpo, clave));
    return cab + '.' + cuerpo + '.' + firma;
  }

  function tokenFirebase(ctx) {
    var conf = Conf.obtener().firebase || {};
    if (!conf.config || conf.modo === 'ninguno') return { disponible: false };
    var c = claims(ctx);
    var uid = c.t + ':' + ctx.usuario.id;
    var token = conf.modo === 'propio' ? firmarTokenPropio(uid, c) : Central.llamar('firebase.token', { uid: uid, claims: c }).token;
    return { disponible: true, token: token, uid: uid, tenant: c.t, config: conf.config, canales: canales(ctx) };
  }

  /* ---------- Respaldo sin Firebase (hoja Mensajes) ---------- */

  function enviar(ctx, d) {
    var texto = String(d.texto || '').trim().substring(0, 2000);
    if (!texto) throw new ErrorApp('VALIDACION', 'Mensaje vacío');
    var canal = d.canal || (d.para ? canalDirecto(ctx.usuario.id, d.para) : '');
    if (!puedeAcceder(ctx, canal, true)) throw new ErrorApp('PERMISO', 'No puede escribir en este canal');
    var m = { id: Db.nuevoId('msg'), canal: canal, autorId: ctx.usuario.id, autorNombre: ctx.usuario.nombre, texto: texto, destinatarios: null, creado: Db.ahora() };
    Db.insertar('Mensajes', m);
    return m;
  }

  function listar(ctx, d) {
    var canal = d.canal;
    if (!puedeAcceder(ctx, canal, false)) throw new ErrorApp('PERMISO', 'Sin acceso al canal');
    var desde = d.desde || '';
    return Db.todos('Mensajes').filter(function (m) { return m.canal === canal && m.creado > desde; }).slice(-200)
      .map(function (m) { return Db.publico('Mensajes', m); });
  }

  /** Destinatarios para un mensaje segmentado por ubicación (círculo en el mapa). */
  function destinatariosGeo(ctx, d) {
    if (ctx.usuario.nivel > 3) throw new ErrorApp('PERMISO', 'Solo coordinación puede enviar mensajes por ubicación');
    var radio = Math.min(Number(d.radio || 1000), 50000);
    var candidatos = Equipo.listarConUbicacion(ctx).map(function (u) { return { id: u.id, nombre: u.nombre, lat: Number(u.ubicacionLat), lng: Number(u.ubicacionLng) }; });
    var dentro = Core.dentroDeCirculo(candidatos, Number(d.lat), Number(d.lng), radio);
    return dentro.map(function (u) { return { id: u.id, nombre: u.nombre }; });
  }

  function enviarGeo(ctx, d) {
    var dest = destinatariosGeo(ctx, d);
    var texto = String(d.texto || '').trim().substring(0, 2000);
    if (!texto) throw new ErrorApp('VALIDACION', 'Mensaje vacío');
    var m = {
      id: Db.nuevoId('msg'), canal: 'geo', autorId: ctx.usuario.id, autorNombre: ctx.usuario.nombre, texto: texto,
      destinatarios: dest.map(function (x) { return x.id; }), creado: Db.ahora()
    };
    Db.insertar('Mensajes', m);
    return { id: m.id, registros: dest.length, destinatarios: dest };
  }

  function bandeja(ctx, d) {
    var desde = d && d.desde || '';
    return Db.todos('Mensajes').filter(function (m) {
      return m.canal === 'geo' && m.creado > desde && (m.destinatarios || []).indexOf(ctx.usuario.id) >= 0;
    }).slice(-100).map(function (m) { return Db.publico('Mensajes', m); });
  }

  return {
    canales: canales, tokenFirebase: tokenFirebase, enviar: enviar, listar: listar, destinatariosGeo: destinatariosGeo,
    enviarGeo: enviarGeo, bandeja: bandeja, canalDirecto: canalDirecto, puedeAcceder: puedeAcceder, firmarTokenPropio: firmarTokenPropio
  };
})();

var Marketing = (function () {

  function dentroDeHorario(conf, ahora) {
    var h = conf.opciones.horarioMarketing || {};
    if (!h.activo) return true;
    var d = ahora || new Date();
    var hora = Number(Utilities.formatDate(d, 'America/Bogota', 'H'));
    var dia = Utilities.formatDate(d, 'America/Bogota', 'u'); // 1=lunes ... 7=domingo
    if (dia === '7' && !h.domingos) return false;
    return hora >= Number(h.inicio) && hora < Number(h.fin);
  }

  function segmentados(ctx, segmento) {
    return Core.filtrarSegmento(Sesion.filtrarAlcance(ctx, Db.todos('Votantes')), segmento || {});
  }

  function previsualizar(ctx, d) {
    return { registros: segmentados(ctx, d.segmento).length };
  }

  /**
   * Genera (paginada) la lista de envío con enlaces wa.me / sms: listos para
   * pulsar "Enviar" desde el celular del líder. Cero costo de mensajería.
   */
  function generar(ctx, d) {
    if (['whatsapp', 'sms'].indexOf(d.canal) < 0) throw new ErrorApp('VALIDACION', 'Canal inválido');
    if (!String(d.plantilla || '').trim()) throw new ErrorApp('VALIDACION', 'Escriba el mensaje');
    var conf = Conf.obtener();
    if (!dentroDeHorario(conf)) throw new ErrorApp('HORARIO', 'Fuera del horario de envío configurado por la campaña');
    var lista = segmentados(ctx, d.segmento);
    var campanaId = d.campanaId;
    if (!campanaId) {
      campanaId = Db.nuevoId('mkt');
      Db.insertar('CampanasMarketing', {
        id: campanaId, nombre: String(d.nombre || 'Difusión ' + Db.ahora().substring(0, 10)).substring(0, 100), canal: d.canal,
        plantilla: String(d.plantilla).substring(0, 1000), segmento: d.segmento || {}, totalDestinatarios: lista.length,
        creadoPor: ctx.usuario.id, creado: Db.ahora()
      });
    }
    var pag = Core.paginar(lista, d.pagina, d.tamano || 50);
    var enviados = {};
    Db.buscarPor('EnviosMarketing', 'campanaId', campanaId).forEach(function (e) { enviados[e.votanteId] = true; });
    pag.campanaId = campanaId;
    pag.items = pag.items.map(function (p) {
      var texto = Core.construirMensaje(d.plantilla, p);
      return {
        votanteId: p.id, nombre: p.nombres + ' ' + p.apellidos, telefono: p.telefono, texto: texto,
        enlace: d.canal === 'whatsapp' ? Core.enlaceWhatsApp(p.telefono, texto) : Core.enlaceSMS(p.telefono, texto, d.plataforma),
        enviado: !!enviados[p.id]
      };
    });
    return pag;
  }

  function registrarEnvio(ctx, d) {
    Db.insertar('EnviosMarketing', { id: Db.nuevoId('env'), campanaId: d.campanaId, votanteId: d.votanteId, canal: d.canal || '', enviadoPor: ctx.usuario.id, fecha: Db.ahora() });
    return { ok: true };
  }

  function campanas(ctx) {
    var envios = {};
    Db.todos('EnviosMarketing').forEach(function (e) { envios[e.campanaId] = (envios[e.campanaId] || 0) + 1; });
    return Db.todos('CampanasMarketing').filter(function (c) { return ctx.usuario.nivel <= 2 || c.creadoPor === ctx.usuario.id; })
      .reverse().map(function (c) { var o = Db.publico('CampanasMarketing', c); o.enviados = envios[c.id] || 0; return o; });
  }

  return { previsualizar: previsualizar, generar: generar, registrarEnvio: registrarEnvio, campanas: campanas, dentroDeHorario: dentroDeHorario };
})();

MODULOS_API.push(function (R) {
  R.accion('chat.canales', { modulo: 'chat', permiso: 'ver', handler: Chat.canales });
  R.accion('chat.firebaseToken', { modulo: 'chat', permiso: 'ver', handler: Chat.tokenFirebase });
  R.accion('chat.enviar', { modulo: 'chat', permiso: 'crear', escritura: true, handler: Chat.enviar });
  R.accion('chat.listar', { modulo: 'chat', permiso: 'ver', handler: Chat.listar });
  R.accion('chat.destinatariosGeo', { modulo: 'chat', permiso: 'crear', auditar: 'consulta_ubicacion', handler: Chat.destinatariosGeo });
  R.accion('chat.enviarGeo', { modulo: 'chat', permiso: 'crear', escritura: true, auditar: 'comunicado', handler: Chat.enviarGeo });
  R.accion('chat.bandeja', { modulo: 'chat', permiso: 'ver', handler: Chat.bandeja });

  R.accion('marketing.previsualizar', { modulo: 'marketing', permiso: 'ver', handler: Marketing.previsualizar });
  R.accion('marketing.generar', {
    modulo: 'marketing', permiso: 'crear', auditar: 'consulta_telefonos', handler: Marketing.generar,
    detalleAuditoria: function (d, r) { return { campanaId: r.campanaId, canal: d.canal, segmento: d.segmento, pagina: r.pagina, total: r.total }; }
  });
  R.accion('marketing.registrarEnvio', { modulo: 'marketing', permiso: 'crear', escritura: true, handler: Marketing.registrarEnvio });
  R.accion('marketing.campanas', { modulo: 'marketing', permiso: 'ver', handler: Marketing.campanas });
});


/* ===== ConfigTenant.js ===== */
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


/* ===== Contactos.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Directorio de contactos y red de voluntarios, y gestión de eventos
 * (planificación, convocatoria, confirmación y asistencia).
 */
var Contactos = (function () {
  var TIPOS = ['voluntario', 'aliado', 'lider_comunitario', 'medio', 'proveedor', 'otro'];

  function guardar(ctx, d) {
    if (TIPOS.indexOf(d.tipo) < 0) throw new ErrorApp('VALIDACION', 'Tipo de contacto inválido');
    if (!String(d.nombres || '').trim()) throw new ErrorApp('VALIDACION', 'Nombres obligatorios');
    var tel = d.telefono ? Core.normalizarTelefono(d.telefono) : { ok: true, valor: '' };
    if (!tel.ok) throw new ErrorApp('VALIDACION', tel.error);
    var actual = d.id ? Db.obtener('Contactos', d.id) : null;
    if (actual && !Sesion.puedeVer(ctx, actual, { registradoPor: 'registradoPor', lider: null, zona: 'zonaId' })) {
      throw new ErrorApp('PERMISO', 'Fuera de su alcance');
    }
    var consentimientoId = actual ? actual.consentimientoId : '';
    if (!actual) {
      var cons = d.consentimiento || {};
      var c = Habeas.crearConsentimiento(ctx, { tipo: 'contacto', documento: Core.soloDigitos(d.documento) || tel.valor, nombre: d.nombres + ' ' + (d.apellidos || '') }, {
        acepta: cons.acepta, versionPolitica: cons.versionPolitica, aceptaDatoSensible: false,
        aceptaComunicaciones: cons.aceptaComunicaciones, firma: cons.firma, lat: d.lat, lng: d.lng
      });
      consentimientoId = c.id;
    }
    return Db.guardar('Contactos', {
      id: d.id || Db.nuevoId('cto'), tipo: d.tipo, nombres: String(d.nombres).trim(), apellidos: String(d.apellidos || '').trim(),
      documento: Core.soloDigitos(d.documento), telefono: tel.valor, email: d.email ? Core.validarEmail(d.email).valor : '',
      organizacion: d.organizacion || '', zonaId: d.zonaId || (ctx.usuario.zonaIds || [])[0] || '',
      habilidades: Array.isArray(d.habilidades) ? d.habilidades.join(',') : (d.habilidades || ''),
      disponibilidad: d.disponibilidad || '', usuarioId: d.usuarioId || '', consentimientoId: consentimientoId,
      notas: String(d.notas || '').substring(0, 500), registradoPor: actual ? actual.registradoPor : ctx.usuario.id,
      estado: d.estado || 'activo', creado: actual ? actual.creado : Db.ahora(), actualizado: Db.ahora()
    });
  }

  function listar(ctx, d) {
    var l = Sesion.filtrarAlcance(ctx, Db.todos('Contactos'), { registradoPor: 'registradoPor', lider: null, zona: 'zonaId' })
      .filter(function (c) { return c.estado !== 'suprimido'; });
    if (d && d.tipo) l = l.filter(function (c) { return c.tipo === d.tipo; });
    if (d && d.habilidad) l = l.filter(function (c) { return String(c.habilidades).toLowerCase().indexOf(String(d.habilidad).toLowerCase()) >= 0; });
    if (d && d.texto) {
      var t = String(d.texto).toLowerCase();
      l = l.filter(function (c) { return (c.nombres + ' ' + c.apellidos + ' ' + c.organizacion).toLowerCase().indexOf(t) >= 0; });
    }
    return Core.paginar(l.map(function (c) { return Db.publico('Contactos', c); }), d && d.pagina, d && d.tamano);
  }

  return { guardar: guardar, listar: listar, TIPOS: TIPOS };
})();

var Eventos = (function () {

  function guardar(ctx, d) {
    if (!String(d.titulo || '').trim() || !d.fechaInicio) throw new ErrorApp('VALIDACION', 'Título y fecha obligatorios');
    var actual = d.id ? Db.obtener('Eventos', d.id) : null;
    return Db.guardar('Eventos', {
      id: d.id || Db.nuevoId('evt'), titulo: String(d.titulo).substring(0, 120), descripcion: String(d.descripcion || '').substring(0, 1000),
      tipo: d.tipo || 'reunion', fechaInicio: d.fechaInicio, fechaFin: d.fechaFin || '', lugar: d.lugar || '',
      lat: d.lat || '', lng: d.lng || '', zonaId: d.zonaId || '', responsableId: d.responsableId || ctx.usuario.id,
      aforo: Number(d.aforo || 0), estado: d.estado || 'programado', creadoPor: actual ? actual.creadoPor : ctx.usuario.id,
      creado: actual ? actual.creado : Db.ahora()
    });
  }

  function listar(ctx, d) {
    var l = Sesion.filtrarAlcance(ctx, Db.todos('Eventos'), { registradoPor: 'creadoPor', lider: 'responsableId', zona: 'zonaId' });
    // Todos ven los eventos generales (sin zona)
    var generales = Db.todos('Eventos').filter(function (e) { return !e.zonaId && l.indexOf(e) < 0; });
    l = l.concat(generales);
    if (d && d.desde) l = l.filter(function (e) { return e.fechaInicio >= d.desde; });
    var asist = {};
    Db.todos('Asistencias').forEach(function (a) {
      asist[a.eventoId] = asist[a.eventoId] || { convocados: 0, confirmados: 0, asistentes: 0 };
      asist[a.eventoId].convocados++;
      if (a.confirmado === true) asist[a.eventoId].confirmados++;
      if (a.asistio === true) asist[a.eventoId].asistentes++;
    });
    return l.sort(function (a, b) { return a.fechaInicio < b.fechaInicio ? -1 : 1; }).map(function (e) {
      var o = Db.publico('Eventos', e);
      o.resumen = asist[e.id] || { convocados: 0, confirmados: 0, asistentes: 0 };
      return o;
    });
  }

  /** Convoca votantes de un segmento: crea la lista y devuelve enlaces de WhatsApp listos. */
  function convocar(ctx, d) {
    var e = Db.obtener('Eventos', d.eventoId);
    if (!e) throw new ErrorApp('NO_EXISTE', 'Evento no encontrado');
    var visibles = Sesion.filtrarAlcance(ctx, Db.todos('Votantes'));
    var personas = Core.filtrarSegmento(visibles, d.segmento || {}).slice(0, 1000);
    var ya = {};
    Db.buscarPor('Asistencias', 'eventoId', e.id).forEach(function (a) { ya[a.personaId] = true; });
    var nuevas = personas.filter(function (p) { return !ya[p.id]; }).map(function (p) {
      return {
        id: Db.nuevoId('asi'), eventoId: e.id, personaTipo: 'votante', personaId: p.id, documento: p.cedula,
        nombre: p.nombres + ' ' + p.apellidos, telefono: p.telefono, confirmado: false, asistio: false,
        checkinFecha: '', lat: '', lng: '', registradoPor: ctx.usuario.id, clienteId: ''
      };
    });
    Db.insertarVarios('Asistencias', nuevas);
    var plantilla = d.plantilla || 'Hola {primerNombre}, te invitamos a ' + e.titulo + ' el ' + String(e.fechaInicio).replace('T', ' ').substring(0, 16) + ' en ' + e.lugar + '. ¿Nos acompañas?';
    return {
      registros: nuevas.length,
      enlaces: personas.map(function (p) {
        return { personaId: p.id, nombre: p.nombres + ' ' + p.apellidos, whatsapp: Core.enlaceWhatsApp(p.telefono, Core.construirMensaje(plantilla, p)) };
      })
    };
  }

  function confirmar(ctx, d) {
    var a = Db.obtener('Asistencias', d.asistenciaId);
    if (!a) throw new ErrorApp('NO_EXISTE', 'Convocatoria no encontrada');
    return Db.actualizar('Asistencias', a.id, { confirmado: d.confirmado !== false });
  }

  /** Registro de asistencia por cédula (funciona offline: idempotente por clienteId). */
  function registrarAsistencia(ctx, d) {
    var e = Db.obtener('Eventos', d.eventoId);
    if (!e) throw new ErrorApp('NO_EXISTE', 'Evento no encontrado');
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    var existente = Db.buscarPor('Asistencias', 'eventoId', e.id).filter(function (a) { return a.documento === ced.valor; })[0];
    var lat = Core.coordenadaValida(d.lat, d.lng) ? d.lat : '', lng = lat ? d.lng : '';
    if (existente) {
      if (existente.asistio === true) return { id: existente.id, yaRegistrado: true };
      Db.actualizar('Asistencias', existente.id, { asistio: true, checkinFecha: d.fecha || Db.ahora(), lat: lat, lng: lng });
      premiarAsistencia(existente.personaId, existente.personaTipo, e);
      return { id: existente.id, nombre: existente.nombre, esVotanteRegistrado: existente.personaTipo === 'votante' };
    }
    var votante = Db.buscarPor('Votantes', 'cedula', ced.valor)[0];
    var usuario = null;
    if (!votante) usuario = Db.todos('Usuarios').filter(function (u) { return u.id === d.usuarioId; })[0];
    var a = {
      id: Db.nuevoId('asi'), eventoId: e.id, personaTipo: votante ? 'votante' : (usuario ? 'usuario' : 'externo'),
      personaId: votante ? votante.id : (usuario ? usuario.id : ''), documento: ced.valor,
      nombre: votante ? votante.nombres + ' ' + votante.apellidos : String(d.nombre || '').substring(0, 120),
      telefono: '', confirmado: false, asistio: true, checkinFecha: d.fecha || Db.ahora(), lat: lat, lng: lng,
      registradoPor: ctx.usuario.id, clienteId: d.clienteId || ''
    };
    Db.insertar('Asistencias', a);
    premiarAsistencia(a.personaId, a.personaTipo, e);
    return { id: a.id, nombre: a.nombre, esVotanteRegistrado: !!votante };
  }

  function premiarAsistencia(personaId, tipo, e) {
    if (tipo === 'usuario' && personaId) Gamificacion.otorgar(personaId, 'asistencia_evento', e.id, 'Asistencia: ' + e.titulo, 'sistema');
  }

  function asistentes(ctx, d) {
    return Db.buscarPor('Asistencias', 'eventoId', d.eventoId).map(function (a) { return Db.publico('Asistencias', a); });
  }

  return { guardar: guardar, listar: listar, convocar: convocar, confirmar: confirmar, registrarAsistencia: registrarAsistencia, asistentes: asistentes };
})();

MODULOS_API.push(function (R) {
  R.accion('contactos.listar', { modulo: 'contactos', permiso: 'ver', auditar: 'consulta', handler: Contactos.listar });
  R.accion('contactos.guardar', { modulo: 'contactos', permiso: 'crear', escritura: true, auditar: 'cambio', handler: Contactos.guardar });

  R.accion('eventos.listar', { modulo: 'eventos', permiso: 'ver', handler: Eventos.listar });
  R.accion('eventos.guardar', { modulo: 'eventos', permiso: 'crear', escritura: true, auditar: 'cambio', handler: Eventos.guardar });
  R.accion('eventos.convocar', { modulo: 'eventos', permiso: 'crear', escritura: true, auditar: 'consulta', handler: Eventos.convocar });
  R.accion('eventos.confirmar', { modulo: 'eventos', permiso: 'editar', escritura: true, handler: Eventos.confirmar });
  R.accion('eventos.asistencia', { modulo: 'eventos', permiso: 'editar', escritura: true, auditar: 'registro', handler: Eventos.registrarAsistencia });
  R.accion('eventos.asistentes', { modulo: 'eventos', permiso: 'ver', auditar: 'consulta', handler: Eventos.asistentes });
});


