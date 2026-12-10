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
