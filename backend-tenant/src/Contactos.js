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
