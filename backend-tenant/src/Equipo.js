var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Equipo: usuarios, roles, jerarquías, perfil y ubicación de equipos.
 * Reglas:
 *  - Solo se crean/gestionan usuarios de nivel INFERIOR al propio (salvo ADMIN).
 *  - No se permiten ciclos en la jerarquía.
 *  - Desactivar o restablecer clave invalida las sesiones (tokenVersion).
 */
var Equipo = (function () {

  function validarGestion(ctx, rolCodigo, usuarioObjetivo) {
    var rol = Sesion.rolDe(rolCodigo);
    if (!rol) throw new ErrorApp('VALIDACION', 'Rol inexistente: ' + rolCodigo);
    if (!Core.puedeGestionarNivel(ctx.usuario.nivel, rol.nivel)) {
      throw new ErrorApp('PERMISO', 'Solo puede asignar roles de nivel inferior al suyo');
    }
    if (usuarioObjetivo && usuarioObjetivo.id !== ctx.usuario.id) {
      var rolObj = Sesion.rolDe(usuarioObjetivo.rolCodigo);
      if (rolObj && !Core.puedeGestionarNivel(ctx.usuario.nivel, rolObj.nivel)) throw new ErrorApp('PERMISO', 'No puede gestionar a un usuario de nivel igual o superior');
      if (!Sesion.puedeVer(ctx, usuarioObjetivo, { registradoPor: 'id', lider: 'superiorId', zona: null })) {
        throw new ErrorApp('PERMISO', 'El usuario no pertenece a su equipo');
      }
    }
    return rol;
  }

  function mensajeBienvenida(nombre, identificador, clave) {
    var conf = Conf.obtener();
    return 'Hola ' + nombre + ', te damos la bienvenida al equipo de ' + conf.campana.nombre +
      '. Ingresa a la app con: ' + identificador + ' / clave temporal: ' + clave + ' (la cambiarás al entrar).';
  }

  function crear(ctx, d) {
    var rol = validarGestion(ctx, d.rolCodigo, null);
    var email = d.email ? Core.validarEmail(d.email) : { ok: true, valor: '' };
    var tel = d.telefono ? Core.normalizarTelefono(d.telefono) : { ok: true, valor: '' };
    if (!email.ok) throw new ErrorApp('VALIDACION', 'Correo inválido');
    if (!tel.ok) throw new ErrorApp('VALIDACION', tel.error);
    if (!email.valor && !tel.valor) throw new ErrorApp('VALIDACION', 'Indique correo o celular para el ingreso');
    if (!email.valor && APP.ROLES_DOS_PASOS.indexOf(rol.codigo) >= 0 && (Conf.obtener().seguridad || {}).dosPasos !== false) {
      throw new ErrorApp('VALIDACION', 'Este rol ingresa con verificación en dos pasos: registre su correo');
    }
    if (!String(d.nombre || '').trim()) throw new ErrorApp('VALIDACION', 'Nombre obligatorio');
    // Decisión del cliente: todo integrante del equipo debe ser mayor de 18 años.
    if (d.mayorDeEdad !== true) throw new ErrorApp('VALIDACION', 'Confirme que la persona es mayor de 18 años');
    var superiorId = d.superiorId || ctx.usuario.id;
    if (superiorId !== ctx.usuario.id && Sesion.idsEquipo(ctx) && Sesion.idsEquipo(ctx).indexOf(superiorId) < 0) {
      throw new ErrorApp('PERMISO', 'El superior debe pertenecer a su equipo');
    }
    return Db.conBloqueo(function () {
      if (email.valor && Db.buscarPor('Usuarios', 'email', email.valor).length) throw new ErrorApp('DUPLICADO', 'Ya existe un usuario con ese correo');
      if (tel.valor && Db.buscarPor('Usuarios', 'telefono', tel.valor).length) throw new ErrorApp('DUPLICADO', 'Ya existe un usuario con ese celular');
      var cred = Auth.credencialesTemporales();
      var u = {
        id: Db.nuevoId('usr'), email: email.valor, telefono: tel.valor, nombre: String(d.nombre).trim(),
        rolCodigo: rol.codigo, superiorId: superiorId,
        zonaIds: zonasPermitidas(rol.codigo, d.zonaIds && d.zonaIds.length ? d.zonaIds : (ctx.usuario.zonaIds || []).slice(0, 1)),
        puestoAsignado: d.puestoAsignado || '', mesasAsignadas: d.mesasAsignadas || [],
        passHash: cred.passHash, passSalt: cred.passSalt, debeCambiarClave: true, tokenVersion: 0, activo: true,
        intentosFallidos: 0, compartirUbicacion: false, mayorDeEdad: true, creadoPor: ctx.usuario.id, creado: Db.ahora(), actualizado: Db.ahora()
      };
      Db.insertar('Usuarios', u);
      Gamificacion.otorgar(ctx.usuario.id, 'referido_voluntario', u.id, 'Sumó a ' + u.nombre + ' al equipo', 'sistema');
      var identificador = u.email || u.telefono.substring(2);
      var msj = mensajeBienvenida(u.nombre, identificador, cred.clave);
      return {
        usuario: Db.publico('Usuarios', u), claveTemporal: cred.clave,
        enlaceWhatsApp: u.telefono ? Core.enlaceWhatsApp(u.telefono, msj) : null, mensaje: msj
      };
    });
  }

  /**
   * Un líder, voluntario o testigo pertenece a UNA sola zona y a UN solo superior
   * (definición de la campaña). Solo los roles de alcance "zona" o "todo" pueden cubrir varias.
   */
  function zonasPermitidas(rolCodigo, zonaIds) {
    var z = (zonaIds || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var r = Db.obtener('Roles', rolCodigo);
    var alcance = r ? r.alcance : 'propio';
    if ((alcance === 'equipo' || alcance === 'propio') && z.length > 1) {
      throw new ErrorApp('VALIDACION', 'Un integrante con rol ' + (r ? r.nombre : rolCodigo) + ' solo puede pertenecer a una zona');
    }
    return z;
  }

  function editar(ctx, d) {
    var u = Db.obtener('Usuarios', d.id);
    if (!u) throw new ErrorApp('NO_EXISTE', 'Usuario no encontrado');
    validarGestion(ctx, d.rolCodigo || u.rolCodigo, u);
    var cambios = { actualizado: Db.ahora() };
    if (d.nombre) cambios.nombre = String(d.nombre).trim();
    if (d.rolCodigo) cambios.rolCodigo = d.rolCodigo;
    if (d.zonaIds || d.rolCodigo) cambios.zonaIds = zonasPermitidas(d.rolCodigo || u.rolCodigo, d.zonaIds || u.zonaIds || []);
    if (d.puestoAsignado !== undefined) cambios.puestoAsignado = d.puestoAsignado;
    if (d.mesasAsignadas) cambios.mesasAsignadas = d.mesasAsignadas;
    if (d.superiorId !== undefined && d.superiorId !== u.superiorId) {
      var lista = Db.todos('Usuarios').map(function (x) { return { id: x.id, superiorId: x.superiorId }; });
      if (Core.creaCiclo(lista, u.id, d.superiorId)) throw new ErrorApp('VALIDACION', 'La jerarquía resultante tendría un ciclo');
      cambios.superiorId = d.superiorId;
    }
    if (d.activo === false || d.activo === true) {
      cambios.activo = d.activo;
      cambios.tokenVersion = Number(u.tokenVersion || 0) + 1;
    }
    if (d.rolCodigo && d.rolCodigo !== u.rolCodigo) cambios.tokenVersion = Number(u.tokenVersion || 0) + 1;
    return Db.publico('Usuarios', Db.actualizar('Usuarios', u.id, cambios));
  }

  function restablecerClave(ctx, d) {
    var u = Db.obtener('Usuarios', d.id);
    if (!u) throw new ErrorApp('NO_EXISTE', 'Usuario no encontrado');
    validarGestion(ctx, u.rolCodigo, u);
    var cred = Auth.credencialesTemporales();
    Db.actualizar('Usuarios', u.id, {
      passHash: cred.passHash, passSalt: cred.passSalt, debeCambiarClave: true, intentosFallidos: 0,
      bloqueadoHasta: '', tokenVersion: Number(u.tokenVersion || 0) + 1
    });
    var msj = mensajeBienvenida(u.nombre, u.email || String(u.telefono).substring(2), cred.clave);
    return { claveTemporal: cred.clave, enlaceWhatsApp: u.telefono ? Core.enlaceWhatsApp(u.telefono, msj) : null };
  }

  function listar(ctx, d) {
    var nombres = {};
    var todos = Db.todos('Usuarios');
    todos.forEach(function (u) { nombres[u.id] = u.nombre; });
    var lista = Sesion.filtrarAlcance(ctx, todos, { registradoPor: 'id', lider: 'superiorId', zona: null });
    if (ctx.usuario.alcance === 'zona') {
      var zs = Sesion.zonasVisibles(ctx);
      lista = todos.filter(function (u) {
        return lista.indexOf(u) >= 0 || (u.zonaIds || []).some(function (z) { return zs.indexOf(z) >= 0; });
      });
    }
    if (d && d.rol) lista = lista.filter(function (u) { return u.rolCodigo === d.rol; });
    if (d && d.texto) {
      var t = String(d.texto).toLowerCase();
      lista = lista.filter(function (u) { return (u.nombre + ' ' + u.email + ' ' + u.telefono).toLowerCase().indexOf(t) >= 0; });
    }
    return lista.map(function (u) {
      var o = Db.publico('Usuarios', u);
      o.superiorNombre = nombres[u.superiorId] || '';
      delete o.ubicacionLat; delete o.ubicacionLng;
      return o;
    });
  }

  function guardarRol(ctx, d) {
    if (!d.codigo || !d.nombre) throw new ErrorApp('VALIDACION', 'Código y nombre obligatorios');
    var codigo = String(d.codigo).toUpperCase().replace(/[^A-Z0-9_]/g, '');
    if (codigo === 'ADMIN') throw new ErrorApp('VALIDACION', 'El rol ADMIN no se puede modificar');
    var nivel = Number(d.nivel);
    if (!(nivel >= 2 && nivel <= 9)) throw new ErrorApp('VALIDACION', 'Nivel entre 2 y 9');
    if (Core.ALCANCES.indexOf(d.alcance) < 0) throw new ErrorApp('VALIDACION', 'Alcance inválido');
    var permisos = (d.permisos || []).filter(function (p) {
      var partes = String(p).split('.');
      return p === '*' ? false : Core.MODULOS.some(function (m) { return m.codigo === partes[0]; }) &&
        (partes[1] === '*' || Core.ACCIONES.indexOf(partes[1]) >= 0);
    });
    return Db.guardar('Roles', { codigo: codigo, nombre: d.nombre, nivel: nivel, alcance: d.alcance, permisos: permisos, activo: d.activo !== false });
  }

  function aceptarPolitica(ctx, d) {
    var version = Conf.obtener().politica.version;
    if (d.version !== version) throw new ErrorApp('VALIDACION', 'Versión de política desactualizada, recargue');
    Db.actualizar('Usuarios', ctx.usuario.id, {
      consentimientoVersion: version, consentimientoFecha: Db.ahora(), compartirUbicacion: d.compartirUbicacion === true
    });
    return { version: version };
  }

  function actualizarUbicacion(ctx, d) {
    if (ctx.registro.compartirUbicacion !== true) return { guardado: false, motivo: 'El usuario no autorizó compartir su ubicación' };
    if (!Core.coordenadaValida(d.lat, d.lng)) throw new ErrorApp('VALIDACION', 'Coordenadas inválidas');
    Db.actualizar('Usuarios', ctx.usuario.id, { ubicacionLat: Number(d.lat).toFixed(5), ubicacionLng: Number(d.lng).toFixed(5), ubicacionFecha: Db.ahora() });
    return { guardado: true };
  }

  /** Ubicación reciente de los equipos visibles (para coordinación por ubicación). */
  function ubicaciones(ctx) {
    var limite = new Date(Date.now() - 6 * 3600000).toISOString();
    return listarConUbicacion(ctx).filter(function (u) { return u.ubicacionFecha >= limite; }).map(function (u) {
      return { id: u.id, nombre: u.nombre, rol: u.rolCodigo, lat: Number(u.ubicacionLat), lng: Number(u.ubicacionLng), fecha: u.ubicacionFecha };
    });
  }

  function listarConUbicacion(ctx) {
    var todos = Db.todos('Usuarios').filter(function (u) { return u.activo === true && u.compartirUbicacion === true && u.ubicacionLat; });
    return ctx.usuario.alcance === 'todo' ? todos : Sesion.filtrarAlcance(ctx, todos, { registradoPor: 'id', lider: 'superiorId', zona: null });
  }

  return {
    crear: crear, editar: editar, restablecerClave: restablecerClave, listar: listar, guardarRol: guardarRol,
    aceptarPolitica: aceptarPolitica, actualizarUbicacion: actualizarUbicacion, ubicaciones: ubicaciones,
    listarConUbicacion: listarConUbicacion
  };
})();

MODULOS_API.push(function (R) {
  R.accion('auth.login', { publica: true, handler: function (ctx, d) { d.dispositivo = ctx.dispositivo; return Auth.login(d); } });
  R.accion('auth.verificarCodigo', { publica: true, handler: function (ctx, d) { d.dispositivo = ctx.dispositivo; return Auth.verificarCodigo(d); } });
  R.accion('auth.cambiarClave', { modulo: 'equipo', permiso: 'sesion', escritura: true, licenciaLibre: true, auditar: 'seguridad', handler: Auth.cambiarClave });
  R.accion('sesion.perfil', {
    modulo: 'equipo', permiso: 'sesion',
    handler: function (ctx) {
      var p = ctx.usuario;
      p.debeCambiarClave = ctx.registro.debeCambiarClave === true;
      p.politicaVigente = Conf.obtener().politica.version;
      return p;
    }
  });
  R.accion('sesion.renovar', { modulo: 'equipo', permiso: 'sesion', handler: function (ctx) { return { token: Auth.emitirToken(ctx.registro) }; } });
  R.accion('sesion.aceptarPolitica', { modulo: 'equipo', permiso: 'sesion', escritura: true, licenciaLibre: true, auditar: 'consentimiento', handler: Equipo.aceptarPolitica });
  R.accion('sesion.ubicacion', { modulo: 'equipo', permiso: 'sesion', escritura: true, licenciaLibre: true, handler: Equipo.actualizarUbicacion });
  R.accion('sesion.cerrarTodas', {
    modulo: 'equipo', permiso: 'sesion', escritura: true, licenciaLibre: true, auditar: 'seguridad',
    handler: function (ctx) { Db.actualizar('Usuarios', ctx.usuario.id, { tokenVersion: Number(ctx.registro.tokenVersion || 0) + 1 }); return { cerradas: true }; }
  });

  R.accion('equipo.listar', { modulo: 'equipo', permiso: 'ver', auditar: 'consulta', handler: Equipo.listar });
  R.accion('equipo.crear', { modulo: 'equipo', permiso: 'crear', escritura: true, auditar: 'cambio', handler: Equipo.crear });
  R.accion('equipo.editar', { modulo: 'equipo', permiso: 'editar', escritura: true, auditar: 'cambio', handler: Equipo.editar });
  R.accion('equipo.restablecerClave', { modulo: 'equipo', permiso: 'editar', escritura: true, auditar: 'seguridad', handler: Equipo.restablecerClave });
  R.accion('equipo.ubicaciones', { modulo: 'equipo', permiso: 'ver', auditar: 'consulta_ubicacion', handler: Equipo.ubicaciones });
  R.accion('roles.listar', {
    modulo: 'equipo', permiso: 'ver',
    handler: function () { return Db.todos('Roles').map(function (r) { return Db.publico('Roles', r); }); }
  });
  R.accion('roles.guardar', { modulo: 'equipo', permiso: 'admin', escritura: true, auditar: 'config', handler: Equipo.guardarRol });
});
