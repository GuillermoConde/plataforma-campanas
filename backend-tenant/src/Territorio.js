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

  function importarPuestos(ctx, d) {
    var n = 0;
    (d.filas || []).slice(0, 3000).forEach(function (f) { guardarPuesto(ctx, f); n++; });
    return { registros: n };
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
