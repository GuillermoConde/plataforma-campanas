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
