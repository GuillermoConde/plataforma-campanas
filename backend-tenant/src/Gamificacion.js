var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Gamificación: puntos por acciones verificables, insignias automáticas,
 * reconocimientos manuales y ranking.
 */
var Gamificacion = (function () {

  function moduloActivo() {
    var m = Conf.obtener().modulos || {};
    return m.gamificacion !== false;
  }

  /** Otorga puntos. `puntosFijos` reemplaza la regla configurada (p.ej. tareas con puntaje propio). */
  function otorgar(usuarioId, evento, referencia, motivo, otorgadoPor, puntosFijos) {
    if (!usuarioId || !moduloActivo()) return 0;
    var pts = puntosFijos !== undefined ? Number(puntosFijos) : Core.puntosPorEvento(evento, Conf.obtener().opciones.reglasPuntos);
    if (!pts) return 0;
    Db.insertar('Puntos', {
      id: Db.nuevoId('pts'), usuarioId: usuarioId, evento: evento, puntos: pts, referencia: referencia || '',
      motivo: String(motivo || '').substring(0, 200), otorgadoPor: otorgadoPor || 'sistema', fecha: Db.ahora()
    });
    revisarInsignias(usuarioId);
    return pts;
  }

  function metricas(usuarioId) {
    var m = { puntos: 0, registros: 0, tareas: 0, actas: 0, checkins: 0, asistencias: 0 };
    Db.todos('Puntos').forEach(function (p) {
      if (p.usuarioId !== usuarioId) return;
      m.puntos += Number(p.puntos || 0);
      if (p.evento === 'registro_votante') m.registros++;
      if (p.evento === 'tarea_cumplida') m.tareas++;
      if (p.evento === 'acta_e14') m.actas++;
      if (p.evento === 'checkin_testigo') m.checkins++;
      if (p.evento === 'asistencia_evento') m.asistencias++;
    });
    return m;
  }

  function insigniasDe(usuarioId) {
    return Db.todos('InsigniasUsuarios').filter(function (i) { return i.usuarioId === usuarioId; }).map(function (i) { return i.insigniaCodigo; });
  }

  function revisarInsignias(usuarioId) {
    var nuevas = Core.insigniasNuevas(metricas(usuarioId), Db.todos('Insignias').map(function (i) {
      return { codigo: i.codigo, metrica: i.metrica, minimo: Number(i.minimo) };
    }), insigniasDe(usuarioId));
    if (nuevas.length) {
      Db.insertarVarios('InsigniasUsuarios', nuevas.map(function (c) { return { usuarioId: usuarioId, insigniaCodigo: c, fecha: Db.ahora() }; }));
    }
    return nuevas;
  }

  function ranking(ctx, d) {
    var totales = {};
    var desde = d && d.desde ? d.desde : '';
    Db.todos('Puntos').forEach(function (p) {
      if (desde && p.fecha < desde) return;
      totales[p.usuarioId] = (totales[p.usuarioId] || 0) + Number(p.puntos || 0);
    });
    var usuarios = Db.todos('Usuarios').filter(function (u) { return u.activo === true; });
    if (d && d.ambito === 'equipos') {
      // Ranking ENTRE equipos: cada integrante suma a su líder más cercano (premia el trabajo colectivo).
      var lideres = {};
      Db.todos('Roles').forEach(function (r) { if (r.alcance === 'equipo') lideres[r.codigo] = true; });
      if (d.zonaId) usuarios = usuarios.filter(function (u) { return (u.zonaIds || []).indexOf(d.zonaId) >= 0; });
      return Core.rankingEquipos(usuarios.map(function (u) { return { id: u.id, nombre: u.nombre, superiorId: u.superiorId, rolCodigo: u.rolCodigo }; }),
        function (u) { return lideres[u.rolCodigo] === true; }, totales).slice(0, Number(d.limite || 50));
    }
    if (d && d.ambito === 'equipo') {
      var eq = Core.subordinados(usuarios.map(function (u) { return { id: u.id, superiorId: u.superiorId }; }), ctx.usuario.superiorId || ctx.usuario.id);
      usuarios = usuarios.filter(function (u) { return eq.indexOf(u.id) >= 0; });
    }
    if (d && d.zonaId) usuarios = usuarios.filter(function (u) { return (u.zonaIds || []).indexOf(d.zonaId) >= 0; });
    var ins = {};
    Db.todos('InsigniasUsuarios').forEach(function (i) { (ins[i.usuarioId] = ins[i.usuarioId] || []).push(i.insigniaCodigo); });
    return usuarios.map(function (u) {
      return { usuarioId: u.id, nombre: u.nombre, rol: u.rolCodigo, puntos: totales[u.id] || 0, insignias: ins[u.id] || [] };
    }).sort(function (a, b) { return b.puntos - a.puntos; }).slice(0, Number(d && d.limite || 50)).map(function (r, i) { r.posicion = i + 1; return r; });
  }

  function miResumen(ctx) {
    var m = metricas(ctx.usuario.id);
    var historial = Db.todos('Puntos').filter(function (p) { return p.usuarioId === ctx.usuario.id; }).slice(-30).reverse()
      .map(function (p) { return { evento: p.evento, puntos: Number(p.puntos), motivo: p.motivo, fecha: p.fecha }; });
    var catalogo = Db.todos('Insignias').map(function (i) { return Db.publico('Insignias', i); });
    return { metricas: m, insignias: insigniasDe(ctx.usuario.id), catalogo: catalogo, historial: historial };
  }

  /** Reconocimiento manual de un superior a alguien de su equipo. */
  function reconocer(ctx, d) {
    var eq = Sesion.idsEquipo(ctx);
    if (d.usuarioId === ctx.usuario.id) throw new ErrorApp('PERMISO', 'No puede otorgarse puntos a sí mismo');
    if (eq !== null && eq.indexOf(d.usuarioId) < 0) throw new ErrorApp('PERMISO', 'Solo puede reconocer a su equipo');
    var pts = Math.max(1, Math.min(Number(d.puntos || 0), 500));
    otorgar(d.usuarioId, 'reconocimiento', '', d.motivo || 'Reconocimiento', ctx.usuario.id, pts);
    return { puntos: pts };
  }

  function guardarInsignia(ctx, d) {
    if (!d.codigo || !d.nombre || !d.metrica || !(Number(d.minimo) > 0)) throw new ErrorApp('VALIDACION', 'Datos incompletos');
    return Db.guardar('Insignias', { codigo: String(d.codigo).toUpperCase(), nombre: d.nombre, descripcion: d.descripcion || '', metrica: d.metrica, minimo: Number(d.minimo), icono: d.icono || '🏅' });
  }

  return { otorgar: otorgar, metricas: metricas, revisarInsignias: revisarInsignias, ranking: ranking, miResumen: miResumen, reconocer: reconocer, guardarInsignia: guardarInsignia };
})();

MODULOS_API.push(function (R) {
  R.accion('gamificacion.ranking', { modulo: 'gamificacion', permiso: 'ver', handler: Gamificacion.ranking });
  R.accion('gamificacion.miResumen', { modulo: 'gamificacion', permiso: 'ver', handler: Gamificacion.miResumen });
  R.accion('gamificacion.reconocer', { modulo: 'gamificacion', permiso: 'crear', escritura: true, auditar: 'cambio', handler: Gamificacion.reconocer });
  R.accion('gamificacion.guardarInsignia', { modulo: 'gamificacion', permiso: 'admin', escritura: true, auditar: 'config', handler: Gamificacion.guardarInsignia });
});
