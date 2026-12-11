/* Plataforma de campañas v1.1.0 – campana – Parte3 de 4. Pegue TODO este texto en un archivo llamado Parte3. */

/* ===== DiaE.js ===== */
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


/* ===== Equipo.js ===== */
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


/* ===== Finanzas.js ===== */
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


/* ===== Gamificacion.js ===== */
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


/* ===== Habeas.js ===== */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Habeas Data — Ley 1581 de 2012 y Decreto 1377 de 2013 (compilado en el
 * Decreto 1074 de 2015).
 *
 *  - Consentimientos: evidencia de autorización previa, expresa e informada
 *    (art. 9), con versión de la política, fecha, quién la capturó, ubicación
 *    y firma táctil opcional guardada en Drive. Hash de evidencia.
 *  - Dato sensible: la afiliación política requiere autorización explícita
 *    separada (arts. 5 y 6).
 *  - Solicitudes de titulares: consultas (10 días hábiles, art. 14) y
 *    reclamos/supresión/revocatoria (15 días hábiles, art. 15).
 *  - Supresión: anonimiza al titular en todas las tablas, conservando la
 *    evidencia de que existió una autorización y su revocatoria.
 */
var Habeas = (function () {

  function guardarFirma(dataUrl, nombre) {
    if (!dataUrl) return '';
    var m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl));
    if (!m) throw new ErrorApp('VALIDACION', 'Firma inválida');
    if (m[1].length > 400000) throw new ErrorApp('VALIDACION', 'Firma demasiado grande');
    var blob = Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/png', nombre + '.png');
    var f = carpeta('CONSENTIMIENTOS').createFile(blob);
    return f.getId();
  }

  /**
   * Crea la evidencia de consentimiento. `titular` = {tipo, documento, nombre}.
   * `cons` = {acepta, versionPolitica, aceptaDatoSensible, aceptaComunicaciones, firma, lat, lng, fecha}
   */
  function crearConsentimiento(ctx, titular, cons) {
    var vigente = Conf.obtener().politica.version;
    if (cons.acepta !== true) throw new ErrorApp('CONSENTIMIENTO', 'Sin autorización de tratamiento no se puede registrar (Ley 1581)');
    if (String(cons.versionPolitica) !== String(vigente)) {
      // Un registro offline puede traer una versión anterior: se acepta si existió, pero se marca.
      if (Number(cons.versionPolitica) > Number(vigente)) throw new ErrorApp('CONSENTIMIENTO', 'Versión de política desconocida');
    }
    var id = Db.nuevoId('con');
    var firmaId = guardarFirma(cons.firma, 'firma_' + titular.documento + '_' + id);
    var c = {
      id: id, titularTipo: titular.tipo, titularDocumento: titular.documento, titularNombre: titular.nombre,
      versionPolitica: cons.versionPolitica, aceptaTratamiento: true, aceptaDatoSensible: cons.aceptaDatoSensible === true,
      aceptaComunicaciones: cons.aceptaComunicaciones === true, firmaFileId: firmaId,
      fecha: cons.fecha || Db.ahora(), capturadoPor: ctx.usuario.id,
      lat: cons.lat || '', lng: cons.lng || '', dispositivo: String(ctx.dispositivo || '').substring(0, 200),
      revocado: false, fechaRevocacion: ''
    };
    c.hashEvidencia = Auditoria.sha256Hex([c.id, c.titularDocumento, c.versionPolitica, c.aceptaDatoSensible,
      c.aceptaComunicaciones, c.firmaFileId, c.fecha, c.capturadoPor, c.lat, c.lng].join('|'));
    Db.insertar('Consentimientos', c);
    return c;
  }

  /** Suma días hábiles (lunes a viernes). Los festivos se deben ajustar manualmente. */
  function sumarDiasHabiles(desde, dias) {
    var d = new Date(desde.getTime());
    var n = 0;
    while (n < dias) {
      d.setDate(d.getDate() + 1);
      var s = d.getDay();
      if (s !== 0 && s !== 6) n++;
    }
    return d;
  }

  function radicar(ctx, d) {
    var tipos = { consulta: 10, rectificacion: 15, supresion: 15, revocatoria: 15, actualizacion: 15 };
    if (!tipos[d.tipo]) throw new ErrorApp('VALIDACION', 'Tipo de solicitud inválido');
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    if (!String(d.contacto || '').trim()) throw new ErrorApp('VALIDACION', 'Indique un medio de contacto para responder');
    var ahora = new Date();
    var s = {
      id: Db.nuevoId('hab'), tipo: d.tipo, documento: ced.valor, nombre: String(d.nombre || '').substring(0, 120),
      contacto: String(d.contacto).substring(0, 120), descripcion: String(d.descripcion || '').substring(0, 2000),
      estado: 'radicada', respuesta: '', fechaRadicado: ahora.toISOString(),
      fechaLimite: sumarDiasHabiles(ahora, tipos[d.tipo]).toISOString().substring(0, 10),
      atendidoPor: '', fechaRespuesta: ''
    };
    Db.insertar('SolicitudesHabeas', s);
    return { id: s.id, fechaLimite: s.fechaLimite };
  }

  function radicarPublica(ctx, d) {
    var cache = CacheService.getScriptCache();
    var k = 'hab_' + Core.soloDigitos(d.documento);
    if (cache.get(k)) throw new ErrorApp('LIMITE', 'Ya se radicó una solicitud con este documento recientemente');
    var r = radicar(ctx, d);
    cache.put(k, '1', 3600);
    Auditoria.registrar({ id: 'publico', email: '', rol: 'TITULAR' }, 'habeas.radicarPublica', 'habeas', { tipo: d.tipo }, 1, ctx.dispositivo);
    return r;
  }

  /** Todo lo que la campaña tiene sobre un titular (para responder consultas). */
  function datosDelTitular(ctx, d) {
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    var doc = ced.valor;
    return {
      votantes: Db.buscarPor('Votantes', 'cedula', doc).map(function (v) { return Db.publico('Votantes', v); }),
      contactos: Db.buscarPor('Contactos', 'documento', doc).map(function (v) { return Db.publico('Contactos', v); }),
      donantes: Db.buscarPor('Donantes', 'documento', doc).map(function (v) { return Db.publico('Donantes', v); }),
      asistencias: Db.buscarPor('Asistencias', 'documento', doc).length,
      consentimientos: Db.buscarPor('Consentimientos', 'titularDocumento', doc).map(function (v) { return Db.publico('Consentimientos', v); })
    };
  }

  /**
   * Supresión / revocatoria: anonimiza al titular. Se conserva el id interno y
   * los agregados estadísticos sin datos identificables.
   */
  /**
   * Anonimiza todo lo que existe de un documento (votante, contacto, asistencias, consentimiento).
   * Los aportes de donantes se conservan por obligación legal (Ley 130 de 1994 / Ley 1475 de 2011).
   */
  function anonimizarDocumento(doc, motivo) {
    var marca = 'SUPRIMIDO-' + Auditoria.sha256Hex(doc + '|' + PropertiesService.getScriptProperties().getProperty('SECRETO_SESION')).substring(0, 12);
    var n = 0;
    Db.conBloqueo(function () {
      Db.buscarPor('Votantes', 'cedula', doc).forEach(function (v) {
        Db.actualizar('Votantes', v.id, {
          cedula: marca, nombres: '', apellidos: '', telefono: '', email: '', fechaNacimiento: '', direccion: '',
          notas: '', etiquetas: '', lat: '', lng: '', aceptaComunicaciones: false, estado: 'suprimido', actualizado: Db.ahora()
        });
        n++;
      });
      Db.buscarPor('Contactos', 'documento', doc).forEach(function (c) {
        Db.actualizar('Contactos', c.id, { documento: marca, nombres: '', apellidos: '', telefono: '', email: '', notas: '', estado: 'suprimido', actualizado: Db.ahora() });
        n++;
      });
      Db.buscarPor('Asistencias', 'documento', doc).forEach(function (a) {
        Db.actualizar('Asistencias', a.id, { documento: marca, nombre: '', telefono: '' });
        n++;
      });
      Db.buscarPor('Donantes', 'documento', doc).forEach(function (dn) {
        Db.actualizar('Donantes', dn.id, { telefono: '', email: '', estado: 'bloqueado', actualizado: Db.ahora() });
        n++;
      });
      Db.buscarPor('Consentimientos', 'titularDocumento', doc).forEach(function (c) {
        Db.actualizar('Consentimientos', c.id, { revocado: true, fechaRevocacion: Db.ahora(), titularNombre: '' });
      });
    });
    if (n) Huellas.marcarRetiro(doc);
    return n;
  }

  function suprimir(ctx, d) {
    var ced = Core.validarCedula(d.documento);
    if (!ced.ok) throw new ErrorApp('VALIDACION', ced.error);
    var n = anonimizarDocumento(ced.valor, 'solicitud');
    if (d.solicitudId) responder(ctx, { id: d.solicitudId, respuesta: 'Datos suprimidos (' + n + ' registros).', estado: 'resuelta' });
    return { registros: n };
  }

  function responder(ctx, d) {
    var s = Db.obtener('SolicitudesHabeas', d.id);
    if (!s) throw new ErrorApp('NO_EXISTE', 'Solicitud no encontrada');
    return Db.actualizar('SolicitudesHabeas', d.id, {
      estado: d.estado || 'resuelta', respuesta: String(d.respuesta || '').substring(0, 2000),
      atendidoPor: ctx.usuario.id, fechaRespuesta: Db.ahora()
    });
  }

  function listar(ctx, d) {
    var l = Db.todos('SolicitudesHabeas').slice().reverse();
    if (d && d.estado) l = l.filter(function (s) { return s.estado === d.estado; });
    var hoy = new Date().toISOString().substring(0, 10);
    return l.map(function (s) {
      var o = Db.publico('SolicitudesHabeas', s);
      o.vencida = s.estado !== 'resuelta' && s.fechaLimite < hoy;
      return o;
    });
  }

  return {
    crearConsentimiento: crearConsentimiento, radicar: radicar, radicarPublica: radicarPublica,
    datosDelTitular: datosDelTitular, suprimir: suprimir, responder: responder, listar: listar, anonimizarDocumento: anonimizarDocumento,
    sumarDiasHabiles: sumarDiasHabiles
  };
})();

MODULOS_API.push(function (R) {
  R.accion('habeas.radicarPublica', { publica: true, handler: Habeas.radicarPublica });
  R.accion('habeas.radicar', { modulo: 'habeas', permiso: 'sesion', escritura: true, licenciaLibre: true, auditar: 'habeas', handler: Habeas.radicar });
  R.accion('habeas.listar', { modulo: 'habeas', permiso: 'ver', auditar: 'consulta', handler: Habeas.listar });
  R.accion('habeas.datosTitular', { modulo: 'habeas', permiso: 'ver', auditar: 'consulta_titular', handler: Habeas.datosDelTitular });
  R.accion('habeas.responder', { modulo: 'habeas', permiso: 'editar', escritura: true, licenciaLibre: true, auditar: 'habeas', handler: Habeas.responder });
  // La supresión debe poder ejecutarse aun con licencia vencida: es un derecho del titular.
  R.accion('habeas.suprimir', { modulo: 'habeas', permiso: 'admin', escritura: true, licenciaLibre: true, auditar: 'supresion', handler: Habeas.suprimir });
});


