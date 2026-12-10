var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Donantes (gestión y segmentación) y Recaudación de fondos (aportes, metas,
 * seguimiento). Pensado para alimentar los reportes de ingresos que la campaña
 * debe presentar en el aplicativo "Cuentas Claras" del CNE.
 */
var Finanzas = (function () {
  var TIPOS_APORTE = ['dinero', 'especie', 'credito', 'recursos_propios'];

  function guardarDonante(ctx, d) {
    if (['natural', 'juridica'].indexOf(d.tipoPersona) < 0) throw new ErrorApp('VALIDACION', 'Tipo de persona inválido');
    var doc = Core.soloDigitos(d.documento);
    if (doc.length < 4) throw new ErrorApp('VALIDACION', 'Documento (cédula o NIT) obligatorio');
    if (!String(d.nombre || '').trim()) throw new ErrorApp('VALIDACION', 'Nombre obligatorio');
    var tel = d.telefono ? Core.normalizarTelefono(d.telefono) : { ok: true, valor: '' };
    if (!tel.ok) throw new ErrorApp('VALIDACION', tel.error);
    var actual = d.id ? Db.obtener('Donantes', d.id) : Db.buscarPor('Donantes', 'documento', doc)[0];
    if (actual && !d.id) throw new ErrorApp('DUPLICADO', 'Ya existe un donante con ese documento', { id: actual.id });
    var consId = actual ? actual.consentimientoId : '';
    if (!actual) {
      var cons = d.consentimiento || {};
      consId = Habeas.crearConsentimiento(ctx, { tipo: 'donante', documento: doc, nombre: d.nombre }, {
        acepta: cons.acepta, versionPolitica: cons.versionPolitica, aceptaDatoSensible: false, aceptaComunicaciones: cons.aceptaComunicaciones, firma: cons.firma
      }).id;
    }
    return Db.guardar('Donantes', {
      id: actual ? actual.id : Db.nuevoId('don'), tipoPersona: d.tipoPersona, documento: doc, nombre: String(d.nombre).trim(),
      telefono: tel.valor, email: d.email ? Core.validarEmail(d.email).valor : '', municipio: d.municipio || '',
      segmento: d.segmento || '', consentimientoId: consId, notas: String(d.notas || '').substring(0, 500),
      estado: actual ? actual.estado : 'activo', registradoPor: actual ? actual.registradoPor : ctx.usuario.id,
      creado: actual ? actual.creado : Db.ahora(), actualizado: Db.ahora()
    });
  }

  function totalesPorDonante() {
    var t = {};
    Db.todos('Aportes').forEach(function (a) { t[a.donanteId] = (t[a.donanteId] || 0) + Number(a.valor || 0); });
    return t;
  }

  function segmentoAutomatico(total, umbrales) {
    if (total >= Number(umbrales.mayor)) return 'mayor';
    if (total >= Number(umbrales.medio)) return 'medio';
    if (total > 0) return 'menor';
    return 'prospecto';
  }

  function listarDonantes(ctx, d) {
    var umbrales = Conf.obtener().opciones.segmentosDonantes;
    var tot = totalesPorDonante();
    var l = Db.todos('Donantes').map(function (x) {
      var o = Db.publico('Donantes', x);
      o.totalAportado = tot[x.id] || 0;
      o.segmentoAuto = segmentoAutomatico(o.totalAportado, umbrales);
      return o;
    });
    if (d && d.segmento) l = l.filter(function (x) { return x.segmento === d.segmento || x.segmentoAuto === d.segmento; });
    if (d && d.texto) {
      var t = String(d.texto).toLowerCase();
      l = l.filter(function (x) { return (x.nombre + ' ' + x.documento).toLowerCase().indexOf(t) >= 0; });
    }
    return Core.paginar(l, d && d.pagina, d && d.tamano);
  }

  function registrarAporte(ctx, d) {
    var dn = Db.obtener('Donantes', d.donanteId);
    if (!dn) throw new ErrorApp('NO_EXISTE', 'Donante no encontrado');
    if (TIPOS_APORTE.indexOf(d.tipo) < 0) throw new ErrorApp('VALIDACION', 'Tipo de aporte inválido');
    var valor = Math.round(Number(d.valor));
    if (!(valor > 0)) throw new ErrorApp('VALIDACION', 'Valor inválido');
    var soporteId = '';
    if (d.soporteBase64) {
      var m = /^data:([\w\/+.-]+);base64,(.+)$/.exec(d.soporteBase64);
      if (!m) throw new ErrorApp('VALIDACION', 'Soporte inválido');
      soporteId = carpeta('SOPORTES').createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], 'soporte_' + dn.documento + '_' + Date.now())).getId();
    }
    var a = {
      id: Db.nuevoId('apo'), donanteId: dn.id, fecha: d.fecha || Db.ahora().substring(0, 10), tipo: d.tipo, valor: valor,
      medio: d.medio || '', descripcion: String(d.descripcion || '').substring(0, 300), soporteFileId: soporteId,
      validado: false, registradoPor: ctx.usuario.id, creado: Db.ahora()
    };
    Db.insertar('Aportes', a);
    var tope = Number(Conf.obtener().opciones.topeAporteIndividual || 0);
    var total = (totalesPorDonante()[dn.id] || 0);
    return { id: a.id, totalDonante: total, alertaTope: tope > 0 && total > tope ? 'El donante supera el tope individual configurado (' + tope + ')' : null };
  }

  function validarAporte(ctx, d) {
    return Db.actualizar('Aportes', d.id, { validado: d.validado !== false });
  }

  function listarAportes(ctx, d) {
    var nombres = {};
    Db.todos('Donantes').forEach(function (x) { nombres[x.id] = x.nombre; });
    var l = Db.todos('Aportes').slice().reverse();
    if (d && d.donanteId) l = l.filter(function (a) { return a.donanteId === d.donanteId; });
    return Core.paginar(l.map(function (a) { var o = Db.publico('Aportes', a); o.donante = nombres[a.donanteId] || ''; return o; }), d && d.pagina, d && d.tamano);
  }

  function guardarMeta(ctx, d) {
    if (!d.nombre || !(Number(d.valorMeta) > 0)) throw new ErrorApp('VALIDACION', 'Nombre y valor obligatorios');
    return Db.guardar('MetasRecaudacion', { id: d.id || Db.nuevoId('met'), nombre: d.nombre, valorMeta: Number(d.valorMeta), fechaInicio: d.fechaInicio || '', fechaFin: d.fechaFin || '' });
  }

  /** Tablero de recaudación: total, por tipo, por mes, por segmento y avance de metas. */
  function resumen() {
    var aportes = Db.todos('Aportes');
    var porTipo = {}, porMes = {}, total = 0, pendientes = 0;
    aportes.forEach(function (a) {
      var v = Number(a.valor || 0);
      total += v;
      porTipo[a.tipo] = (porTipo[a.tipo] || 0) + v;
      var mes = String(a.fecha).substring(0, 7);
      porMes[mes] = (porMes[mes] || 0) + v;
      if (a.validado !== true) pendientes++;
    });
    var umbrales = Conf.obtener().opciones.segmentosDonantes;
    var tot = totalesPorDonante();
    var porSegmento = {};
    Db.todos('Donantes').forEach(function (d) {
      var s = segmentoAutomatico(tot[d.id] || 0, umbrales);
      porSegmento[s] = (porSegmento[s] || 0) + 1;
    });
    var metas = Db.todos('MetasRecaudacion').map(function (m) {
      var rec = aportes.filter(function (a) { return (!m.fechaInicio || a.fecha >= m.fechaInicio) && (!m.fechaFin || a.fecha <= m.fechaFin); })
        .reduce(function (s, a) { return s + Number(a.valor || 0); }, 0);
      return { id: m.id, nombre: m.nombre, meta: Number(m.valorMeta), recaudado: rec, porcentaje: Math.round(100 * rec / Number(m.valorMeta)) };
    });
    return { total: total, aportes: aportes.length, pendientesValidar: pendientes, porTipo: porTipo, porMes: porMes, porSegmento: porSegmento, metas: metas };
  }

  return {
    guardarDonante: guardarDonante, listarDonantes: listarDonantes, registrarAporte: registrarAporte, validarAporte: validarAporte,
    listarAportes: listarAportes, guardarMeta: guardarMeta, resumen: resumen, segmentoAutomatico: segmentoAutomatico
  };
})();

MODULOS_API.push(function (R) {
  R.accion('donantes.listar', { modulo: 'donantes', permiso: 'ver', auditar: 'consulta', handler: Finanzas.listarDonantes });
  R.accion('donantes.guardar', { modulo: 'donantes', permiso: 'crear', escritura: true, auditar: 'cambio', handler: Finanzas.guardarDonante });
  R.accion('recaudacion.aportes', { modulo: 'recaudacion', permiso: 'ver', auditar: 'consulta', handler: Finanzas.listarAportes });
  R.accion('recaudacion.registrarAporte', { modulo: 'recaudacion', permiso: 'crear', escritura: true, auditar: 'registro', handler: Finanzas.registrarAporte });
  R.accion('recaudacion.validarAporte', { modulo: 'recaudacion', permiso: 'admin', escritura: true, auditar: 'cambio', handler: Finanzas.validarAporte });
  R.accion('recaudacion.guardarMeta', { modulo: 'recaudacion', permiso: 'admin', escritura: true, auditar: 'config', handler: Finanzas.guardarMeta });
  R.accion('recaudacion.resumen', { modulo: 'recaudacion', permiso: 'ver', handler: Finanzas.resumen });
});
