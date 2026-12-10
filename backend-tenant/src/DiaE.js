var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Módulo Día "E": testigos electorales, check-in con GPS, escrutinio por mesa
 * y foto del formulario E-14 archivada en Drive por puesto y mesa:
 *
 *   Campaña - Archivos / Día E - Formularios E-14 / <codigo> - <puesto> / Mesa <n> / E14_<CORP>_<...>.jpg
 *   (en simulacro: ... / Día E - Formularios E-14 / SIMULACRO / ...)
 *
 * - Varias corporaciones en la misma jornada (Gobernación, Asamblea, Senado, Alcaldía, Concejo...),
 *   activables por la campaña. Cada acta es de UNA corporación.
 * - Doble digitación opcional: dos personas digitan la misma mesa; si no coinciden, la mesa no suma
 *   y un coordinador elige la versión correcta.
 * - Simulacro: los datos de práctica quedan marcados y se borran con un botón.
 * - Comparación con el preconteo oficial cargado por la campaña.
 * - Testigo = cualquier integrante del equipo con puesto asignado, sin importar su rol.
 *
 * Diseñado para operar offline: la app guarda el acta y la foto en el
 * celular y las envía al recuperar señal (idempotente por clienteId).
 */
var DiaE = (function () {

  function config() {
    var c = Conf.obtener();
    var d = c.diae || {};
    var corps = (d.corporaciones && d.corporaciones.length) ? d.corporaciones : [Core.corporacionDeCargo(c.campana && c.campana.cargo)];
    return {
      corporaciones: corps, dobleDigitacion: d.dobleDigitacion === true, simulacro: d.simulacro === true,
      compartirE14: d.compartirE14 || { activo: false, correos: [] }
    };
  }

  function nombreCorporacion(codigo) {
    var c = Core.CORPORACIONES.filter(function (x) { return x.codigo === codigo; })[0];
    return c ? c.nombre : codigo;
  }

  /** Corporación de un registro antiguo (sin columna) = la primera activa. */
  function corpDe(x, cfg) { return x.corporacion || cfg.corporaciones[0]; }

  function puestoPorId(id) {
    return Db.todos('Puestos').filter(function (p) { return p.id === id || p.codigo === id; })[0] || null;
  }

  function candidatos(ctx, d) {
    var cfg = config();
    var corp = d && d.corporacion;
    return Db.todos('CandidatosTarjeton')
      .map(function (c) { var o = Db.publico('CandidatosTarjeton', c); o.corporacion = corpDe(c, cfg); return o; })
      .filter(function (c) { return !corp || c.corporacion === corp; })
      .sort(function (a, b) { return Number(a.orden) - Number(b.orden); });
  }

  function esAsignado(ctx) { return !!(ctx.registro && ctx.registro.puestoAsignado); }

  function misAsignaciones(ctx) {
    var cfg = config();
    var u = ctx.registro;
    var p = u.puestoAsignado ? puestoPorId(u.puestoAsignado) : null;
    var checkins = Db.buscarPor('Checkins', 'usuarioId', u.id)
      .filter(function (c) { return (c.simulacro === true) === cfg.simulacro; })
      .map(function (c) { return Db.publico('Checkins', c); });
    var actas = Db.buscarPor('Actas', 'testigoId', u.id)
      .filter(function (a) { return (a.simulacro === true) === cfg.simulacro; })
      .map(function (a) { return { id: a.id, puestoId: a.puestoId, mesa: a.mesa, corporacion: corpDe(a, cfg), digitacion: a.digitacion, valida: a.valida, actualizado: a.actualizado }; });
    var cands = candidatos(ctx, {});
    return {
      puesto: p ? Db.publico('Puestos', p) : null, mesas: u.mesasAsignadas || [],
      corporaciones: cfg.corporaciones.map(function (k) {
        return { codigo: k, nombre: nombreCorporacion(k), candidatos: cands.filter(function (c) { return c.corporacion === k; }) };
      }),
      candidatos: cands, simulacro: cfg.simulacro, dobleDigitacion: cfg.dobleDigitacion,
      checkins: checkins, actas: actas, radioCheckin: Number(Conf.obtener().opciones.radioCheckinMetros || 300)
    };
  }

  function checkin(ctx, d) {
    var cfg = config();
    var puestoId = d.puestoId || ctx.registro.puestoAsignado;
    var p = puestoPorId(puestoId);
    if (!p) throw new ErrorApp('VALIDACION', 'No tiene un puesto de votación asignado');
    var ev = Core.evaluarCheckin({ lat: d.lat, lng: d.lng, precision: d.precision }, p, Number(Conf.obtener().opciones.radioCheckinMetros || 300));
    var c = {
      id: Db.nuevoId('chk'), usuarioId: ctx.usuario.id, puestoId: p.id, lat: d.lat || '', lng: d.lng || '', precision: d.precision || '',
      distancia: ev.distancia === null ? '' : ev.distancia, valido: ev.valido, motivo: ev.motivo, fecha: d.fecha || Db.ahora(),
      clienteId: d.clienteId || '', simulacro: cfg.simulacro
    };
    Db.insertar('Checkins', c);
    if (ev.valido && !cfg.simulacro) {
      var previos = Db.buscarPor('Checkins', 'usuarioId', ctx.usuario.id).filter(function (x) { return x.valido === true && x.simulacro !== true; });
      if (previos.length === 1) Gamificacion.otorgar(ctx.usuario.id, 'checkin_testigo', c.id, 'Check-in en ' + p.nombre, 'sistema');
    }
    return { id: c.id, valido: ev.valido, distancia: ev.distancia, motivo: ev.motivo, puesto: p.nombre, simulacro: cfg.simulacro };
  }

  function carpetaMesa(p, mesa, simulacro) {
    var raiz = carpeta('E14');
    if (simulacro) raiz = subcarpeta(raiz, 'SIMULACRO');
    var nombrePuesto = (p.codigo + ' - ' + p.nombre).replace(/[\\/:*?"<>|]+/g, '-').substring(0, 100);
    return subcarpeta(subcarpeta(raiz, nombrePuesto), 'Mesa ' + Number(mesa));
  }

  function guardarFoto(p, mesa, corp, dataUrl, testigoId, simulacro) {
    var m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(dataUrl || ''));
    if (!m) throw new ErrorApp('VALIDACION', 'Foto del E-14 inválida');
    if (m[2].length > 8000000) throw new ErrorApp('VALIDACION', 'Foto demasiado grande');
    var nombre = 'E14_' + corp + '_' + p.codigo + '_mesa' + Number(mesa) + '_' + Db.ahora().replace(/[:.]/g, '-') + '_' + testigoId + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
    var f = carpetaMesa(p, mesa, simulacro).createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), 'image/' + m[1], nombre));
    return { id: f.getId(), url: f.getUrl() };
  }

  function puedeReportar(ctx, p, mesa) {
    if (ctx.usuario.nivel <= 3) return true;
    var u = ctx.registro;
    var asignadoPuesto = u.puestoAsignado === p.id || u.puestoAsignado === p.codigo;
    var mesas = (u.mesasAsignadas || []).map(String);
    return asignadoPuesto && (!mesas.length || mesas.indexOf(String(Number(mesa))) >= 0);
  }

  /**
   * Guarda el acta de una mesa para una corporación.
   * - Sin doble digitación: una sola acta por mesa; gana la versión más reciente.
   * - Con doble digitación: la primera persona es la digitación 1, otra persona distinta la 2.
   *   Cada persona puede corregir la suya. Las fotos anteriores se conservan siempre.
   */
  function guardarActa(ctx, d) {
    var cfg = config();
    var corp = d.corporacion || (cfg.corporaciones.length === 1 ? cfg.corporaciones[0] : '');
    if (!corp) throw new ErrorApp('VALIDACION', 'Indique la corporación del acta');
    if (cfg.corporaciones.indexOf(corp) < 0) throw new ErrorApp('VALIDACION', 'La corporación ' + corp + ' no está activa en esta jornada');
    var p = puestoPorId(d.puestoId);
    if (!p) throw new ErrorApp('VALIDACION', 'Puesto inválido');
    var mesa = Number(d.mesa);
    if (!(mesa >= 1) || (Number(p.mesas) && mesa > Number(p.mesas))) throw new ErrorApp('VALIDACION', 'Mesa inválida para este puesto');
    if (!puedeReportar(ctx, p, mesa)) throw new ErrorApp('PERMISO', 'No está asignado a esta mesa');
    var cands = candidatos(ctx, { corporacion: corp });
    var val = Core.validarEscrutinio(d, cands);

    var mismas = Db.buscarPor('Actas', 'puestoId', p.id).filter(function (a) {
      return Number(a.mesa) === mesa && corpDe(a, cfg) === corp && (a.simulacro === true) === cfg.simulacro;
    });
    var existente, digitacion;
    if (cfg.dobleDigitacion) {
      existente = mismas.filter(function (a) { return a.testigoId === ctx.usuario.id; })[0];
      if (existente) digitacion = Number(existente.digitacion || 1);
      else if (mismas.length >= 2) throw new ErrorApp('VALIDACION', 'Esta mesa ya tiene sus dos digitaciones. Si hay diferencias, un coordinador debe resolverlas.');
      else digitacion = mismas.length ? (Number(mismas[0].digitacion || 1) === 1 ? 2 : 1) : 1;
    } else {
      existente = mismas.sort(function (a, b) { return String(b.actualizado).localeCompare(String(a.actualizado)); })[0];
      digitacion = 1;
    }

    var foto = d.fotoBase64 ? guardarFoto(p, mesa, corp, d.fotoBase64, ctx.usuario.id, cfg.simulacro) : null;
    var votos = {};
    cands.forEach(function (c) { votos[c.codigo] = Number((d.votos || {})[c.codigo] || 0); });
    var acta = {
      puestoId: p.id, mesa: String(mesa), sufragantes: Number(d.sufragantes || 0), votosUrna: Number(d.votosUrna || 0),
      votosIncinerados: Number(d.votosIncinerados || 0), votos: votos, blanco: Number(d.blanco || 0), nulos: Number(d.nulos || 0),
      noMarcados: Number(d.noMarcados || 0), testigoId: ctx.usuario.id, reclamacion: d.reclamacion === true,
      observaciones: String(d.observaciones || '').substring(0, 1000), valida: val.ok,
      errores: val.errores.concat(val.advertencias), actualizado: d.fecha || Db.ahora(), clienteId: d.clienteId || '',
      corporacion: corp, digitacion: digitacion, elegida: false, simulacro: cfg.simulacro
    };
    if (foto) { acta.fotoFileId = foto.id; acta.fotoUrl = foto.url; }
    var r;
    if (existente) {
      if (!cfg.dobleDigitacion) acta.testigoId = ctx.usuario.id;
      r = Db.actualizar('Actas', existente.id, acta);
      // Si se corrige una digitación, cualquier resolución anterior deja de valer.
      mismas.forEach(function (a) { if (a.id !== existente.id && a.elegida === true) Db.actualizar('Actas', a.id, { elegida: false }); });
    } else {
      acta.id = Db.nuevoId('act');
      acta.creado = Db.ahora();
      if (!foto) { acta.fotoFileId = ''; acta.fotoUrl = ''; }
      r = Db.insertar('Actas', acta);
      if (!cfg.simulacro) Gamificacion.otorgar(ctx.usuario.id, 'acta_e14', acta.id, 'Acta E-14 ' + nombreCorporacion(corp) + ' mesa ' + mesa + ' - ' + p.nombre, 'sistema');
    }
    var res = { id: r.id, valida: val.ok, errores: val.errores, advertencias: val.advertencias, fotoUrl: r.fotoUrl || '', corporacion: corp, digitacion: digitacion, simulacro: cfg.simulacro };
    if (cfg.dobleDigitacion) {
      var otra = mismas.filter(function (a) { return a.id !== r.id; })[0];
      if (otra) {
        var campos = Core.compararDigitaciones(acta, otra, cands);
        res.coincideConOtraDigitacion = campos.length === 0;
        res.camposDiferentes = campos;
      }
    }
    return res;
  }

  /** Un coordinador elige qué digitación vale cuando no coinciden. */
  function resolverDiscrepancia(ctx, d) {
    var a = Db.obtener('Actas', d.actaId);
    if (!a) throw new ErrorApp('NO_EXISTE', 'Acta no encontrada');
    var cfg = config();
    Db.buscarPor('Actas', 'puestoId', a.puestoId).forEach(function (x) {
      if (Number(x.mesa) === Number(a.mesa) && corpDe(x, cfg) === corpDe(a, cfg) && (x.simulacro === true) === (a.simulacro === true)) {
        Db.actualizar('Actas', x.id, { elegida: x.id === a.id });
      }
    });
    return { actaId: a.id, puestoId: a.puestoId, mesa: a.mesa, corporacion: corpDe(a, cfg), motivo: String(d.motivo || '').substring(0, 300) };
  }

  function actasDelModo(cfg) {
    return Db.todos('Actas').filter(function (a) { return (a.simulacro === true) === cfg.simulacro; });
  }

  function actas(ctx, d) {
    var cfg = config();
    var l = actasDelModo(cfg);
    if (ctx.usuario.nivel > 3) l = l.filter(function (a) { return a.testigoId === ctx.usuario.id; });
    if (d && d.puestoId) l = l.filter(function (a) { return a.puestoId === d.puestoId; });
    if (d && d.corporacion) l = l.filter(function (a) { return corpDe(a, cfg) === d.corporacion; });
    var puestos = {};
    Db.todos('Puestos').forEach(function (p) { puestos[p.id] = p.nombre; });
    return l.map(function (a) { var o = Db.publico('Actas', a); o.corporacion = corpDe(a, cfg); o.puestoNombre = puestos[a.puestoId] || ''; return o; });
  }

  function paraCore(a, cfg) {
    return { id: a.id, puesto: a.puestoId, mesa: a.mesa, corporacion: corpDe(a, cfg), digitacion: a.digitacion, elegida: a.elegida === true,
      votos: a.votos, blanco: a.blanco, nulos: a.nulos, noMarcados: a.noMarcados, votosUrna: a.votosUrna, sufragantes: a.sufragantes,
      votosIncinerados: a.votosIncinerados, actualizado: a.actualizado, reclamacion: a.reclamacion };
  }

  function consolidado(ctx) {
    var cfg = config();
    var todas = actasDelModo(cfg).map(function (a) { return paraCore(a, cfg); });
    var puestos = Db.todos('Puestos');
    var nombres = {};
    puestos.forEach(function (p) { nombres[p.id] = p.nombre; });
    var totalMesas = puestos.reduce(function (s, p) { return s + Number(p.mesas || 0); }, 0);
    var corporaciones = cfg.corporaciones.map(function (k) {
      var cands = candidatos(ctx, { corporacion: k });
      var propias = todas.filter(function (a) { return a.corporacion === k; });
      var ef = Core.actasEfectivas(propias, cands, { dobleDigitacion: cfg.dobleDigitacion });
      var c = Core.consolidarEscrutinio(ef.efectivas, cands);
      var nombrar = function (x) { x.puestoNombre = nombres[x.puesto] || x.puesto; return x; };
      return {
        codigo: k, nombre: nombreCorporacion(k), candidatos: cands, consolidado: c,
        avance: totalMesas ? Math.round(100 * c.mesas / totalMesas) : null,
        discrepancias: ef.discrepancias.map(nombrar), pendientesSegunda: ef.pendientesSegunda.length,
        reclamaciones: propias.filter(function (a) { return a.reclamacion === true; }).length
      };
    });
    var porPuesto = puestos.map(function (p) {
      var rep = {};
      todas.forEach(function (a) { if (a.puesto === p.id) rep[a.corporacion + '#' + Number(a.mesa)] = true; });
      return { puestoId: p.id, nombre: p.nombre, mesas: Number(p.mesas || 0), reportadas: Object.keys(rep).length, esperadas: Number(p.mesas || 0) * cfg.corporaciones.length };
    });
    var testigos = Db.todos('Usuarios').filter(function (u) { return u.activo === true && u.puestoAsignado; });
    var conCheckin = {};
    Db.todos('Checkins').forEach(function (k) { if (k.valido === true && (k.simulacro === true) === cfg.simulacro) conCheckin[k.usuarioId] = true; });
    var primera = corporaciones[0];
    return {
      simulacro: cfg.simulacro, dobleDigitacion: cfg.dobleDigitacion, corporaciones: corporaciones, totalMesas: totalMesas, porPuesto: porPuesto,
      testigos: { total: testigos.length, conCheckin: testigos.filter(function (t) { return conCheckin[t.id]; }).length },
      // Compatibilidad con la versión 1.0 (una sola corporación)
      candidatos: primera ? primera.candidatos : [], consolidado: primera ? primera.consolidado : null, avance: primera ? primera.avance : null,
      reclamaciones: corporaciones.reduce(function (s, c) { return s + c.reclamaciones; }, 0),
      generado: Db.ahora()
    };
  }

  /**
   * Asigna a un integrante como testigo de un puesto (y opcionalmente mesas).
   * Puede ser cualquier persona del equipo, sin importar su rol.
   */
  function asignarTestigo(ctx, d) {
    var u = Db.obtener('Usuarios', d.usuarioId);
    if (!u) throw new ErrorApp('NO_EXISTE', 'Usuario no encontrado');
    if (!d.puestoId) {
      return Db.publico('Usuarios', Db.actualizar('Usuarios', u.id, { puestoAsignado: '', mesasAsignadas: [], actualizado: Db.ahora() }));
    }
    var p = puestoPorId(d.puestoId);
    if (!p) throw new ErrorApp('VALIDACION', 'Puesto inválido');
    var mesas = (d.mesas || []).map(function (m) { return String(Number(m)); }).filter(function (m) { return Number(m) >= 1; });
    return Db.publico('Usuarios', Db.actualizar('Usuarios', u.id, { puestoAsignado: p.id, mesasAsignadas: mesas, actualizado: Db.ahora() }));
  }

  function testigos(ctx) {
    var cfg = config();
    var ult = {};
    Db.todos('Checkins').forEach(function (c) {
      if ((c.simulacro === true) !== cfg.simulacro) return;
      if (!ult[c.usuarioId] || c.fecha > ult[c.usuarioId].fecha) ult[c.usuarioId] = c;
    });
    return Db.todos('Usuarios').filter(function (u) { return u.activo === true && (u.rolCodigo === 'TESTIGO' || u.puestoAsignado); })
      .map(function (u) {
        var c = ult[u.id];
        return { id: u.id, nombre: u.nombre, rolCodigo: u.rolCodigo, telefono: u.telefono, puestoAsignado: u.puestoAsignado, mesas: u.mesasAsignadas || [],
          checkin: c ? { fecha: c.fecha, valido: c.valido, distancia: c.distancia } : null };
      });
  }

  /* ---------------- Configuración de la jornada ---------------- */

  function configurar(ctx, d) {
    var actual = Conf.obtener().diae || {};
    var nueva = {
      corporaciones: actual.corporaciones || [], dobleDigitacion: actual.dobleDigitacion === true,
      simulacro: actual.simulacro === true, compartirE14: actual.compartirE14 || { activo: false, correos: [] }
    };
    if (d.corporaciones) {
      var validas = Core.CORPORACIONES.map(function (c) { return c.codigo; });
      var lista = d.corporaciones.filter(function (c, i, a) { return validas.indexOf(c) >= 0 && a.indexOf(c) === i; });
      if (!lista.length) throw new ErrorApp('VALIDACION', 'Active al menos una corporación');
      nueva.corporaciones = lista;
    }
    if (d.dobleDigitacion !== undefined) nueva.dobleDigitacion = d.dobleDigitacion === true;
    if (d.simulacro !== undefined) nueva.simulacro = d.simulacro === true;
    if (d.compartirE14) nueva.compartirE14 = aplicarCompartirE14(actual.compartirE14 || {}, d.compartirE14);
    Conf.guardar('diae', nueva, ctx.usuario);
    return nueva;
  }

  /**
   * Comparte (solo lectura) la carpeta de fotos E-14 con el abogado o auditor de la campaña.
   * Al desactivar o quitar un correo, se le retira el acceso.
   */
  function aplicarCompartirE14(anterior, nuevo) {
    var correos = (nuevo.correos || []).map(function (c) { return Core.validarEmail(c); })
      .filter(function (r) { return r.ok; }).map(function (r) { return r.valor; })
      .filter(function (c, i, a) { return a.indexOf(c) === i; }).slice(0, 10);
    var activo = nuevo.activo === true && correos.length > 0;
    var antes = anterior.activo === true ? (anterior.correos || []) : [];
    var ahora = activo ? correos : [];
    var c = carpeta('E14');
    antes.filter(function (x) { return ahora.indexOf(x) < 0; }).forEach(function (x) { try { c.removeViewer(x); } catch (e) { /* ya no tenía acceso */ } });
    ahora.filter(function (x) { return antes.indexOf(x) < 0; }).forEach(function (x) { c.addViewer(x); });
    return { activo: activo, correos: correos, carpetaUrl: c.getUrl() };
  }

  /** Borra TODO lo registrado en modo simulacro (actas, check-ins y fotos de práctica). */
  function borrarSimulacro(ctx, d) {
    if (String(d.confirmacion || '').toUpperCase() !== 'BORRAR SIMULACRO') throw new ErrorApp('VALIDACION', 'Escriba BORRAR SIMULACRO para confirmar');
    var n = { actas: 0, checkins: 0, fotos: false };
    Db.conBloqueo(function () {
      ['Actas', 'Checkins'].forEach(function (t) {
        var quedan = Db.todos(t).filter(function (x) { return x.simulacro !== true; });
        var borradas = Db.todos(t).length - quedan.length;
        if (borradas) Db.reemplazarTodo(t, quedan);
        n[t === 'Actas' ? 'actas' : 'checkins'] = borradas;
      });
    });
    var it = carpeta('E14').getFoldersByName('SIMULACRO');
    if (it.hasNext()) { it.next().setTrashed(true); n.fotos = true; }
    n.registros = n.actas + n.checkins;
    return n;
  }

  /* ---------------- Preconteo oficial ---------------- */

  /**
   * Carga el preconteo de una corporación (reemplaza el anterior de esa corporación).
   * filas: [{ puesto (código o id), mesa, candidato (código del tarjetón, nombre, BLANCO, NULOS, NO_MARCADOS), votos }]
   */
  function cargarPreconteo(ctx, d) {
    var cfg = config();
    var corp = d.corporacion;
    if (cfg.corporaciones.indexOf(corp) < 0) throw new ErrorApp('VALIDACION', 'Corporación no activa');
    var filas = d.filas || [];
    if (!filas.length || filas.length > 40000) throw new ErrorApp('VALIDACION', 'El archivo debe tener entre 1 y 40.000 filas');
    var cands = candidatos(ctx, { corporacion: corp });
    var porNombre = {};
    cands.forEach(function (c) { porNombre[Core.normalizarTexto(c.codigo)] = c.codigo; porNombre[Core.normalizarTexto(c.nombre)] = c.codigo; });
    var especiales = { 'blanco': 'BLANCO', 'votos en blanco': 'BLANCO', 'en blanco': 'BLANCO', 'nulos': 'NULOS', 'votos nulos': 'NULOS', 'nulo': 'NULOS',
      'no marcados': 'NO_MARCADOS', 'no marcado': 'NO_MARCADOS', 'tarjetas no marcadas': 'NO_MARCADOS', 'votos no marcados': 'NO_MARCADOS', 'no_marcados': 'NO_MARCADOS' };
    var puestos = {};
    Db.todos('Puestos').forEach(function (p) { puestos[String(p.codigo)] = p.id; puestos[p.id] = p.id; });
    var sinPuesto = 0, sinCandidato = {}, nuevas = [];
    filas.forEach(function (f) {
      var pid = puestos[String(f.puesto || '').trim()];
      if (!pid) { sinPuesto++; return; }
      var n = Core.normalizarTexto(f.candidato);
      var cod = especiales[n] || porNombre[n];
      if (!cod) { sinCandidato[String(f.candidato)] = true; return; }
      nuevas.push({ id: Db.nuevoId('pre'), corporacion: corp, puesto: pid, mesa: String(Number(f.mesa)), candidato: cod, votos: Number(f.votos || 0), cargado: Db.ahora(), cargadoPor: ctx.usuario.id });
    });
    Db.conBloqueo(function () {
      Db.reemplazarTodo('Preconteo', Db.todos('Preconteo').filter(function (x) { return x.corporacion !== corp; }));
      Db.insertarVarios('Preconteo', nuevas);
    });
    return { cargadas: nuevas.length, sinPuesto: sinPuesto, candidatosNoReconocidos: Object.keys(sinCandidato).slice(0, 20), registros: nuevas.length };
  }

  function compararPreconteo(ctx, d) {
    var cfg = config();
    var corp = d.corporacion || cfg.corporaciones[0];
    var cands = candidatos(ctx, { corporacion: corp });
    var ef = Core.actasEfectivas(actasDelModo(cfg).map(function (a) { return paraCore(a, cfg); }).filter(function (a) { return a.corporacion === corp; }), cands, { dobleDigitacion: cfg.dobleDigitacion });
    var pre = Db.todos('Preconteo').filter(function (x) { return x.corporacion === corp; });
    var r = Core.compararConPreconteo(ef.efectivas, pre, cands);
    var nombres = {};
    Db.todos('Puestos').forEach(function (p) { nombres[p.id] = p.codigo + ' - ' + p.nombre; });
    r.mesas.forEach(function (m) { m.puestoNombre = nombres[m.puesto] || m.puesto; });
    r.corporacion = corp;
    r.candidatos = cands;
    r.filasPreconteo = pre.length;
    return r;
  }

  return {
    misAsignaciones: misAsignaciones, checkin: checkin, guardarActa: guardarActa, actas: actas, consolidado: consolidado,
    asignarTestigo: asignarTestigo, testigos: testigos, candidatos: candidatos, esAsignado: esAsignado, configurar: configurar,
    borrarSimulacro: borrarSimulacro, resolverDiscrepancia: resolverDiscrepancia, cargarPreconteo: cargarPreconteo,
    compararPreconteo: compararPreconteo, config: config
  };
})();

MODULOS_API.push(function (R) {
  var asignado = function (ctx) { return DiaE.esAsignado(ctx); };
  R.accion('diae.misAsignaciones', { modulo: 'diae', permiso: 'ver', permitirSi: asignado, handler: DiaE.misAsignaciones });
  R.accion('diae.candidatos', { modulo: 'diae', permiso: 'ver', permitirSi: asignado, handler: DiaE.candidatos });
  R.accion('diae.checkin', { modulo: 'diae', permiso: 'crear', permitirSi: asignado, escritura: true, auditar: 'checkin', handler: DiaE.checkin });
  R.accion('diae.guardarActa', {
    modulo: 'diae', permiso: 'crear', permitirSi: asignado, escritura: true, auditar: 'acta', handler: DiaE.guardarActa,
    detalleAuditoria: function (d, r) { return { puestoId: d.puestoId, mesa: d.mesa, corporacion: r.corporacion, digitacion: r.digitacion, valida: r.valida, conFoto: !!d.fotoBase64, simulacro: r.simulacro }; }
  });
  R.accion('diae.actas', { modulo: 'diae', permiso: 'ver', handler: DiaE.actas });
  R.accion('diae.consolidado', { modulo: 'diae', permiso: 'ver', handler: DiaE.consolidado });
  R.accion('diae.asignarTestigo', { modulo: 'diae', permiso: 'admin', escritura: true, auditar: 'cambio', handler: DiaE.asignarTestigo });
  R.accion('diae.testigos', { modulo: 'diae', permiso: 'ver', auditar: 'consulta', handler: DiaE.testigos });
  R.accion('diae.config', { modulo: 'diae', permiso: 'ver', permitirSi: asignado, handler: function () { return DiaE.config(); } });
  R.accion('diae.configurar', {
    modulo: 'diae', permiso: 'admin', escritura: true, auditar: 'config', handler: DiaE.configurar,
    detalleAuditoria: function (d, r) { return { corporaciones: r.corporaciones, dobleDigitacion: r.dobleDigitacion, simulacro: r.simulacro, compartirE14: r.compartirE14 }; }
  });
  R.accion('diae.borrarSimulacro', { modulo: 'diae', permiso: 'admin', escritura: true, auditar: 'eliminacion', handler: DiaE.borrarSimulacro });
  R.accion('diae.resolverDiscrepancia', { modulo: 'diae', permiso: 'editar', escritura: true, auditar: 'cambio', handler: DiaE.resolverDiscrepancia });
  R.accion('diae.cargarPreconteo', {
    modulo: 'diae', permiso: 'admin', escritura: true, auditar: 'importacion', handler: DiaE.cargarPreconteo,
    detalleAuditoria: function (d, r) { return { corporacion: d.corporacion, filas: (d.filas || []).length, cargadas: r.cargadas }; }
  });
  R.accion('diae.compararPreconteo', { modulo: 'diae', permiso: 'ver', handler: DiaE.compararPreconteo });
});
