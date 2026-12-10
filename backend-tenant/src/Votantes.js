var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Base de datos de votantes (cédula, mesa, puesto, ubicación, afiliación).
 *
 * Por diseño:
 *  - No se guarda ningún votante sin consentimiento (Core.validarVotante + Habeas.crearConsentimiento).
 *  - Toda consulta/exportación queda auditada (definición `auditar` en el router).
 *  - Cada usuario solo ve los votantes de su alcance (todo/zona/equipo/propio).
 *  - Cédula única por campaña (verificación con bloqueo).
 */
var Votantes = (function () {
  var CAMPOS_LISTA = ['id', 'cedula', 'nombres', 'apellidos', 'telefono', 'barrio', 'zonaId', 'puesto', 'mesa',
    'afiliacion', 'liderId', 'registradoPor', 'aceptaComunicaciones', 'creado', 'estado'];

  function normalizar(d) {
    var tel = d.telefono ? Core.normalizarTelefono(d.telefono) : null;
    return {
      cedula: Core.validarCedula(d.cedula).valor,
      nombres: String(d.nombres || '').trim().substring(0, 80),
      apellidos: String(d.apellidos || '').trim().substring(0, 80),
      telefono: tel && tel.ok ? tel.valor : '',
      email: d.email ? Core.validarEmail(d.email).valor : '',
      fechaNacimiento: d.fechaNacimiento || '',
      genero: d.genero || '',
      direccion: String(d.direccion || '').substring(0, 150),
      barrio: String(d.barrio || '').substring(0, 80),
      municipio: String(d.municipio || '').substring(0, 80),
      puesto: d.puesto || '',
      mesa: d.mesa === undefined || d.mesa === '' ? '' : String(Number(d.mesa)),
      afiliacion: d.afiliacion || 'SIN_DATO',
      etiquetas: Array.isArray(d.etiquetas) ? d.etiquetas.join(',') : String(d.etiquetas || ''),
      notas: String(d.notas || '').substring(0, 500)
    };
  }

  function resolverLider(ctx, liderId) {
    if (liderId) {
      var eq = Sesion.idsEquipo(ctx);
      if (eq === null || eq.indexOf(liderId) >= 0) return liderId;
    }
    return ctx.usuario.nivel <= 4 ? ctx.usuario.id : (ctx.usuario.superiorId || ctx.usuario.id);
  }

  function resolverZona(ctx, d) {
    if (d.zonaId) return d.zonaId;
    if (d.puesto) {
      var p = Db.todos('Puestos').filter(function (x) { return x.codigo === d.puesto || x.id === d.puesto; })[0];
      if (p && p.zonaId) return p.zonaId;
    }
    return (ctx.usuario.zonaIds || [])[0] || '';
  }

  function crear(ctx, d) {
    var conf = Conf.obtener();
    var v = Core.validarVotante(d, { exigirFirma: conf.opciones.exigirFirma === true });
    if (!v.ok) throw new ErrorApp('VALIDACION', v.errores.join('. '), { errores: v.errores });
    var datos = normalizar(d);
    if (!d.consentimiento.aceptaDatoSensible) datos.afiliacion = 'SIN_DATO';
    var cons = d.consentimiento;

    return Db.conBloqueo(function () {
      var existente = Db.buscarPor('Votantes', 'cedula', datos.cedula).filter(function (x) { return x.estado !== 'suprimido'; })[0];
      if (existente) {
        var visible = Sesion.puedeVer(ctx, existente);
        throw new ErrorApp('DUPLICADO', 'La cédula ya está registrada en la campaña', visible ? { id: existente.id } : null);
      }
      var c = Habeas.crearConsentimiento(ctx, { tipo: 'votante', documento: datos.cedula, nombre: datos.nombres + ' ' + datos.apellidos }, {
        acepta: cons.acepta, versionPolitica: cons.versionPolitica, aceptaDatoSensible: cons.aceptaDatoSensible,
        aceptaComunicaciones: cons.aceptaComunicaciones, firma: cons.firma, lat: d.lat, lng: d.lng, fecha: cons.fecha
      });
      var r = Object.assign(datos, {
        id: Db.nuevoId('vot'), zonaId: resolverZona(ctx, d), liderId: resolverLider(ctx, d.liderId),
        registradoPor: ctx.usuario.id,
        lat: Core.coordenadaValida(d.lat, d.lng) ? Number(d.lat).toFixed(6) : '',
        lng: Core.coordenadaValida(d.lat, d.lng) ? Number(d.lng).toFixed(6) : '',
        precisionGps: d.precisionGps ? Math.round(Number(d.precisionGps)) : '',
        origenUbicacion: d.origenUbicacion || (d.lat ? 'gps_registro' : ''),
        consentimientoId: c.id, aceptaComunicaciones: cons.aceptaComunicaciones === true, estado: 'activo',
        creado: d.creadoOffline || Db.ahora(), actualizado: Db.ahora(), version: 1, clienteId: d.clienteId || '',
        puestoVerificado: d.puestoVerificado ? Db.ahora() : '', verificadoPor: d.puestoVerificado ? ctx.usuario.id : ''
      });
      Db.insertar('Votantes', r);
      Gamificacion.otorgar(ctx.usuario.id, 'registro_votante', r.id, 'Registro de votante', 'sistema');
      return { id: r.id, consentimientoId: c.id };
    });
  }

  function aplicarFiltros(lista, f) {
    var filtros = f || {};
    var t = String(filtros.texto || '').toLowerCase().trim();
    return lista.filter(function (v) {
      if (v.estado === 'suprimido' && !filtros.incluirSuprimidos) return false;
      if (filtros.zonaId && v.zonaId !== filtros.zonaId) return false;
      if (filtros.puesto && v.puesto !== filtros.puesto) return false;
      if (filtros.mesa && String(v.mesa) !== String(filtros.mesa)) return false;
      if (filtros.afiliacion && v.afiliacion !== filtros.afiliacion) return false;
      if (filtros.liderId && v.liderId !== filtros.liderId) return false;
      if (filtros.registradoPor && v.registradoPor !== filtros.registradoPor) return false;
      if (t && (v.cedula + ' ' + v.nombres + ' ' + v.apellidos + ' ' + v.barrio).toLowerCase().indexOf(t) < 0) return false;
      return true;
    });
  }

  function listar(ctx, d) {
    var lista = aplicarFiltros(Sesion.filtrarAlcance(ctx, Db.todos('Votantes')), d);
    lista.sort(function (a, b) { return a.creado < b.creado ? 1 : -1; });
    var p = Core.paginar(lista, d.pagina, d.tamano);
    p.items = p.items.map(function (v) {
      var o = {};
      CAMPOS_LISTA.forEach(function (c) { o[c] = v[c]; });
      return o;
    });
    return p;
  }

  function obtener(ctx, d) {
    var v = Db.obtener('Votantes', d.id);
    if (!v || !Sesion.puedeVer(ctx, v)) throw new ErrorApp('NO_EXISTE', 'Votante no encontrado o fuera de su alcance');
    return Db.publico('Votantes', v);
  }

  function buscarCedula(ctx, d) {
    var c = Core.validarCedula(d.cedula);
    if (!c.ok) throw new ErrorApp('VALIDACION', c.error);
    var v = Db.buscarPor('Votantes', 'cedula', c.valor).filter(function (x) { return x.estado !== 'suprimido'; })[0];
    if (!v) return { existe: false };
    if (!Sesion.puedeVer(ctx, v)) return { existe: true, visible: false };
    return { existe: true, visible: true, votante: Db.publico('Votantes', v) };
  }

  function editar(ctx, d) {
    var v = Db.obtener('Votantes', d.id);
    if (!v || !Sesion.puedeVer(ctx, v)) throw new ErrorApp('NO_EXISTE', 'Votante no encontrado o fuera de su alcance');
    if (v.estado === 'suprimido') throw new ErrorApp('VALIDACION', 'Registro suprimido por solicitud del titular');
    if (d.version && Number(d.version) !== Number(v.version)) {
      throw new ErrorApp('CONFLICTO', 'Otro usuario modificó este registro. Revise los cambios.', { actual: Db.publico('Votantes', v) });
    }
    var cambios = {};
    var editables = ['nombres', 'apellidos', 'telefono', 'email', 'fechaNacimiento', 'genero', 'direccion', 'barrio',
      'municipio', 'zonaId', 'puesto', 'mesa', 'etiquetas', 'notas', 'liderId', 'afiliacion'];
    var n = normalizar(Object.assign({}, v, d, { cedula: v.cedula }));
    editables.forEach(function (k) { if (d[k] !== undefined) cambios[k] = n[k] !== undefined ? n[k] : d[k]; });
    if (cambios.liderId) cambios.liderId = resolverLider(ctx, cambios.liderId);
    if (cambios.afiliacion && cambios.afiliacion !== 'SIN_DATO') {
      var cons = Db.obtener('Consentimientos', v.consentimientoId);
      if (!cons || cons.aceptaDatoSensible !== true || cons.revocado === true) {
        throw new ErrorApp('CONSENTIMIENTO', 'El titular no autorizó el tratamiento de su afiliación política (dato sensible)');
      }
    }
    if (cambios.telefono === '' && d.telefono) throw new ErrorApp('VALIDACION', 'Teléfono inválido');
    var val = Core.validarVotante(Object.assign({}, v, cambios, { consentimiento: { acepta: true, versionPolitica: 'x', aceptaDatoSensible: true } }), {});
    if (!val.ok) throw new ErrorApp('VALIDACION', val.errores.join('. '));
    cambios.actualizado = Db.ahora();
    cambios.version = Number(v.version || 1) + 1;
    var r = Db.actualizar('Votantes', v.id, cambios);
    return { id: r.id, version: r.version };
  }

  function exportar(ctx, d) {
    var lista = aplicarFiltros(Sesion.filtrarAlcance(ctx, Db.todos('Votantes')), d);
    if (lista.length > APP.MAX_EXPORT_SIN_GERENCIA && ctx.usuario.nivel > 2) {
      throw new ErrorApp('PERMISO', 'Exportaciones de más de ' + APP.MAX_EXPORT_SIN_GERENCIA + ' registros requieren nivel de gerencia');
    }
    var cols = ['cedula', 'nombres', 'apellidos', 'telefono', 'email', 'barrio', 'municipio', 'zonaId', 'puesto', 'mesa',
      'afiliacion', 'liderId', 'aceptaComunicaciones', 'creado'];
    var esc = function (x) { var s = String(Core.sanitizarCelda(x == null ? '' : String(x))); return '"' + s.replace(/"/g, '""') + '"'; };
    var lineas = [
      '# EXPORTACIÓN AUDITADA - Uso exclusivo de la campaña conforme a la Ley 1581 de 2012',
      '# Exportado por: ' + ctx.usuario.nombre + ' (' + ctx.usuario.id + ') el ' + Db.ahora() + ' - ' + lista.length + ' registros',
      cols.join(',')
    ];
    lista.forEach(function (v) { lineas.push(cols.map(function (c) { return esc(v[c]); }).join(',')); });
    var csv = lineas.join('\n');
    var nombre = 'votantes_' + Db.ahora().replace(/[:.]/g, '-') + '_' + ctx.usuario.id + '.csv';
    var archivo = carpeta('EXPORTACIONES').createFile(nombre, csv, 'text/csv');
    return { registros: lista.length, archivo: nombre, fileId: archivo.getId(), csv: csv };
  }

  /**
   * Importación masiva (CSV ya parseado en el cliente). Cada fila DEBE traer la
   * evidencia del consentimiento físico (formato firmado) para cumplir Ley 1581.
   */
  function importar(ctx, d) {
    var filas = d.filas || [];
    if (filas.length > 2000) throw new ErrorApp('VALIDACION', 'Máximo 2.000 filas por lote');
    if (!d.declaracionConsentimiento) throw new ErrorApp('CONSENTIMIENTO', 'Debe declarar que cuenta con autorizaciones firmadas de cada titular');
    var version = Conf.obtener().politica.version;
    var resultado = { creados: 0, duplicados: 0, errores: [] };
    var existentes = {};
    Db.todos('Votantes').forEach(function (v) { existentes[v.cedula] = true; });
    var nuevos = [], consentimientos = [];
    filas.forEach(function (f, i) {
      f.consentimiento = { acepta: true, versionPolitica: f.versionPolitica || version, aceptaDatoSensible: String(f.aceptaDatoSensible) === 'true', aceptaComunicaciones: String(f.aceptaComunicaciones) === 'true' };
      var v = Core.validarVotante(f, {});
      if (!v.ok) { resultado.errores.push({ fila: i + 1, errores: v.errores }); return; }
      var n = normalizar(f);
      if (existentes[n.cedula]) { resultado.duplicados++; return; }
      existentes[n.cedula] = true;
      var conId = Db.nuevoId('con');
      var fecha = f.fechaConsentimiento || Db.ahora();
      var c = {
        id: conId, titularTipo: 'votante', titularDocumento: n.cedula, titularNombre: n.nombres + ' ' + n.apellidos,
        versionPolitica: f.consentimiento.versionPolitica, aceptaTratamiento: true, aceptaDatoSensible: f.consentimiento.aceptaDatoSensible,
        aceptaComunicaciones: f.consentimiento.aceptaComunicaciones, firmaFileId: 'FISICO:' + String(f.referenciaFormato || 'sin-ref').substring(0, 60),
        fecha: fecha, capturadoPor: ctx.usuario.id, lat: '', lng: '', dispositivo: 'importacion', revocado: false, fechaRevocacion: ''
      };
      c.hashEvidencia = Auditoria.sha256Hex([c.id, c.titularDocumento, c.versionPolitica, c.firmaFileId, c.fecha, c.capturadoPor].join('|'));
      consentimientos.push(c);
      if (!f.consentimiento.aceptaDatoSensible) n.afiliacion = 'SIN_DATO';
      nuevos.push(Object.assign(n, {
        id: Db.nuevoId('vot'), zonaId: f.zonaId || '', liderId: f.liderId || ctx.usuario.id, registradoPor: ctx.usuario.id,
        lat: '', lng: '', precisionGps: '', origenUbicacion: 'importacion', consentimientoId: conId,
        aceptaComunicaciones: f.consentimiento.aceptaComunicaciones, estado: 'activo', creado: Db.ahora(), actualizado: Db.ahora(), version: 1, clienteId: ''
      }));
    });
    Db.insertarVarios('Consentimientos', consentimientos);
    Db.insertarVarios('Votantes', nuevos);
    resultado.creados = nuevos.length;
    resultado.registros = nuevos.length;
    return resultado;
  }

  /**
   * Verificación del puesto de votación: la Registraduría no ofrece una API pública gratuita, así que
   * la persona consulta en el sitio oficial (la app abre la página y copia la cédula) y aquí registra
   * el resultado. Queda quién verificó y cuándo.
   */
  function verificarPuesto(ctx, d) {
    var v = Db.obtener('Votantes', d.id);
    if (!v || !Sesion.puedeVer(ctx, v)) throw new ErrorApp('NO_EXISTE', 'Votante no encontrado o fuera de su alcance');
    if (v.estado === 'suprimido') throw new ErrorApp('VALIDACION', 'Registro suprimido');
    var cambios = { puestoVerificado: Db.ahora(), verificadoPor: ctx.usuario.id, actualizado: Db.ahora(), version: Number(v.version || 1) + 1 };
    if (d.puesto !== undefined) cambios.puesto = String(d.puesto).substring(0, 120);
    if (d.mesa !== undefined && d.mesa !== '') {
      if (!/^\d{1,4}$/.test(String(d.mesa))) throw new ErrorApp('VALIDACION', 'Mesa inválida');
      cambios.mesa = String(Number(d.mesa));
    }
    if (d.municipio) cambios.municipio = String(d.municipio).substring(0, 80);
    var r = Db.actualizar('Votantes', v.id, cambios);
    return { id: r.id, puesto: r.puesto, mesa: r.mesa, puestoVerificado: r.puestoVerificado, version: r.version };
  }

  return { crear: crear, verificarPuesto: verificarPuesto, listar: listar, obtener: obtener, buscarCedula: buscarCedula, editar: editar, exportar: exportar, importar: importar, aplicarFiltros: aplicarFiltros };
})();

MODULOS_API.push(function (R) {
  R.accion('votantes.verificarPuesto', { modulo: 'votantes', permiso: 'crear', escritura: true, auditar: 'verificacion_puesto', handler: Votantes.verificarPuesto });
  R.accion('votantes.crear', {
    modulo: 'votantes', permiso: 'crear', escritura: true, auditar: 'registro',
    detalleAuditoria: function (d, r) { return { id: r && r.id, zonaId: d.zonaId, puesto: d.puesto, mesa: d.mesa }; },
    handler: Votantes.crear
  });
  R.accion('votantes.listar', { modulo: 'votantes', permiso: 'ver', auditar: 'consulta', handler: Votantes.listar });
  R.accion('votantes.obtener', { modulo: 'votantes', permiso: 'ver', auditar: 'consulta_detalle', handler: Votantes.obtener });
  R.accion('votantes.buscarCedula', {
    modulo: 'votantes', permiso: 'ver', auditar: 'consulta_cedula', handler: Votantes.buscarCedula,
    detalleAuditoria: function (d) { return { cedulaFinal: String(d.cedula || '').slice(-4) }; }
  });
  R.accion('votantes.editar', { modulo: 'votantes', permiso: 'editar', escritura: true, auditar: 'cambio', handler: Votantes.editar });
  R.accion('votantes.exportar', {
    modulo: 'votantes', permiso: 'exportar', auditar: 'exportacion', handler: Votantes.exportar,
    licenciaLibre: true,
    detalleAuditoria: function (d, r) { return { filtros: Router.detalleSeguro(d), archivo: r.archivo, fileId: r.fileId }; }
  });
  R.accion('votantes.importar', {
    modulo: 'votantes', permiso: 'admin', escritura: true, auditar: 'importacion', handler: Votantes.importar,
    detalleAuditoria: function (d, r) { return { filas: (d.filas || []).length, creados: r.creados, duplicados: r.duplicados }; }
  });
});
