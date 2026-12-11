/* ARCHIVO COPIADO por scripts/build-gas.mjs desde backend-tenant/src/Db.js. NO EDITAR A MANO. */
/**
 * Capa de acceso a datos sobre Google Sheets.
 *
 * - Toda la hoja usa formato de texto plano ('@') para que cédulas, teléfonos
 *   y mesas no se conviertan en números ni fechas.
 * - Toda escritura se sanea contra inyección de fórmulas.
 * - Las inserciones se serializan con LockService para evitar que dos
 *   ejecuciones concurrentes escriban sobre la misma fila.
 * - Las lecturas completas se memorizan durante una misma ejecución.
 */
var Db = (function () {
  var _ss = null;
  var _memo = {};
  var _profundidadBloqueo = 0;
  /** Tiempos de la ejecución actual (ms), para el registro de diagnóstico. */
  var _t = { abrir: 0, leer: 0, bloqueo: 0, escribir: 0 };
  function medir(clave, fn) { var t0 = Date.now(); try { return fn(); } finally { _t[clave] += Date.now() - t0; } }

  function libro() {
    if (_ss) return _ss;
    var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    _ss = medir('abrir', function () { return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet(); });
    if (!_ss) throw new ErrorApp('NO_INSTALADO', 'La instancia no está instalada. Ejecute instalar().');
    return _ss;
  }

  function esquema(nombre) {
    var e = ESQUEMA[nombre];
    if (!e) throw new Error('Tabla desconocida: ' + nombre);
    return e;
  }

  /* ---------- Libros: principal + particiones por municipio (campañas muy grandes) ---------- */
  var _libros = {};

  /** { municipioNormalizado: spreadsheetId } de una tabla particionable, o null. */
  function particiones(nombre) {
    if (!esquema(nombre).particionable) return null;
    var raw = PropertiesService.getScriptProperties().getProperty('PARTICIONES');
    if (!raw) return null;
    try { return JSON.parse(raw)[nombre] || null; } catch (e) { return null; }
  }

  function librosDe(nombre) {
    var p = particiones(nombre);
    return [''].concat(p ? Object.keys(p).map(function (k) { return p[k]; }) : []);
  }

  function abrirLibro(id) {
    if (!id) return libro();
    if (!_libros[id]) _libros[id] = medir('abrir', function () { return SpreadsheetApp.openById(id); });
    return _libros[id];
  }

  /** Libro en el que debe vivir una fila (según su municipio). '' = libro principal. */
  function destino(nombre, obj) {
    var p = particiones(nombre);
    if (!p) return '';
    return p[Core.normalizarTexto(obj[esquema(nombre).particionable])] || '';
  }

  function hoja(nombre, libroId) {
    var h = abrirLibro(libroId || '').getSheetByName(nombre);
    if (!h) throw new ErrorApp('NO_INSTALADO', 'Falta la pestaña ' + nombre + '. Ejecute instalar().');
    return h;
  }

  function aTexto(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return Core.sanitizarCelda(String(v));
  }

  function aFila(nombre, obj) {
    var e = esquema(nombre);
    return e.cols.map(function (c) {
      var v = obj[c];
      if (e.json.indexOf(c) >= 0) return v === undefined || v === null || v === '' ? '' : JSON.stringify(v);
      return aTexto(v);
    });
  }

  function aObjeto(nombre, fila) {
    var e = esquema(nombre);
    var o = {};
    e.cols.forEach(function (c, i) {
      var v = fila[i];
      if (v instanceof Date) v = v.toISOString();
      if (e.json.indexOf(c) >= 0) {
        try { v = v === '' || v === null || v === undefined ? null : JSON.parse(v); } catch (err) { v = null; }
      } else if (v === 'true') v = true;
      else if (v === 'false') v = false;
      else if (v === null || v === undefined) v = '';
      else if (typeof v === 'string' && v.charAt(0) === "'") v = v.substring(1);
      o[c] = v;
    });
    return o;
  }

  /** Ejecuta fn con el bloqueo de script (reentrante dentro de la misma ejecución). */
  function conBloqueo(fn) {
    if (_profundidadBloqueo > 0) {
      _profundidadBloqueo++;
      try { return fn(); } finally { _profundidadBloqueo--; }
    }
    var lock = LockService.getScriptLock();
    var obtuvo = medir('bloqueo', function () { return lock.tryLock(25000); });
    if (!obtuvo) throw new ErrorApp('OCUPADO', 'El servidor está ocupado, se reintentará automáticamente.');
    _profundidadBloqueo = 1;
    try {
      var r = medir('escribir', fn);
      medir('escribir', function () { SpreadsheetApp.flush(); });
      return r;
    } finally {
      _profundidadBloqueo = 0;
      lock.releaseLock();
    }
  }

  function todos(nombre) {
    if (_memo[nombre]) return _memo[nombre];
    var cols = esquema(nombre).cols.length;
    var lista = [];
    librosDe(nombre).forEach(function (libroId) {
      var h = hoja(nombre, libroId);
      var n = h.getLastRow();
      if (n < 2) return;
      var vals = medir('leer', function () { return h.getRange(2, 1, n - 1, cols).getValues(); });
      for (var i = 0; i < vals.length; i++) {
        if (vals[i][0] === '' || vals[i][0] === null) continue;
        var o = aObjeto(nombre, vals[i]);
        o._fila = i + 2;
        o._libro = libroId;
        lista.push(o);
      }
    });
    _memo[nombre] = lista;
    return lista;
  }

  function invalidar(nombre) { delete _memo[nombre]; }

  function insertar(nombre, obj) {
    var fila = aFila(nombre, obj);
    conBloqueo(function () {
      var h = hoja(nombre, destino(nombre, obj));
      var r = h.getLastRow() + 1;
      h.getRange(r, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
    });
    invalidar(nombre);
    return obj;
  }

  function insertarVarios(nombre, objs) {
    if (!objs.length) return objs;
    var grupos = {};
    objs.forEach(function (o) { var d = destino(nombre, o); (grupos[d] = grupos[d] || []).push(aFila(nombre, o)); });
    conBloqueo(function () {
      Object.keys(grupos).forEach(function (d) {
        var filas = grupos[d];
        var h = hoja(nombre, d);
        var r = h.getLastRow() + 1;
        h.getRange(r, 1, filas.length, filas[0].length).setNumberFormat('@').setValues(filas);
      });
    });
    invalidar(nombre);
    return objs;
  }

  /**
   * Reescribe TODAS las filas de una tabla (libro principal) con `objs`.
   * Para borrados masivos (simulacro, archivo de auditoría, preconteo) sin borrar fila por fila.
   */
  function reemplazarTodo(nombre, objs) {
    if (particiones(nombre)) throw new Error('reemplazarTodo no admite tablas particionadas');
    conBloqueo(function () {
      var h = hoja(nombre);
      var cols = esquema(nombre).cols.length;
      var n = h.getLastRow();
      if (n >= 2) h.getRange(2, 1, n - 1, cols).clearContent();
      if (objs.length) h.getRange(2, 1, objs.length, cols).setNumberFormat('@').setValues(objs.map(function (o) { return aFila(nombre, o); }));
    });
    invalidar(nombre);
  }

  /** Escribe objetos al final de la pestaña `nombre` de otro libro (archivos, respaldos). */
  function escribirEn(ss, nombre, objs) {
    if (!objs.length) return;
    var h = ss.getSheetByName(nombre);
    var r = h.getLastRow() + 1;
    h.getRange(r, 1, objs.length, esquema(nombre).cols.length).setNumberFormat('@').setValues(objs.map(function (o) { return aFila(nombre, o); }));
  }

  /**
   * Aplica `fn(obj) -> obj|null` a TODAS las filas (en todos los libros) reescribiendo cada libro de una vez.
   * null = sin cambios. Pensado para operaciones masivas (retención) que fila por fila tardarían horas.
   */
  function transformarTodo(nombre, fn) {
    var cambiadas = 0;
    var cols = esquema(nombre).cols.length;
    conBloqueo(function () {
      librosDe(nombre).forEach(function (libroId) {
        var h = hoja(nombre, libroId);
        var n = h.getLastRow();
        if (n < 2) return;
        var vals = medir('leer', function () { return h.getRange(2, 1, n - 1, cols).getValues(); });
        var hubo = false;
        var nuevas = vals.map(function (fila) {
          if (fila[0] === '' || fila[0] === null) return fila;
          var r = fn(aObjeto(nombre, fila));
          if (!r) return fila;
          hubo = true; cambiadas++;
          return aFila(nombre, r);
        });
        if (hubo) h.getRange(2, 1, nuevas.length, cols).setNumberFormat('@').setValues(nuevas);
      });
    });
    invalidar(nombre);
    return cambiadas;
  }

  /** Ubicaciones {libro, fila} cuyo valor en `col` es exactamente `valor` (TextFinder: rápido aun con 60.000 filas). */
  function filasPor(nombre, col, valor) {
    var idx = esquema(nombre).cols.indexOf(col);
    if (idx < 0) throw new Error('Columna desconocida ' + nombre + '.' + col);
    if (valor === '' || valor === null || valor === undefined) return [];
    var res = [];
    librosDe(nombre).forEach(function (libroId) {
      var h = hoja(nombre, libroId);
      var n = h.getLastRow();
      if (n < 2) return;
      h.getRange(2, idx + 1, n - 1, 1).createTextFinder(String(valor)).matchEntireCell(true).matchCase(true).findAll()
        .forEach(function (r) { res.push({ libro: libroId, fila: r.getRow() }); });
    });
    return res;
  }

  function leerFila(nombre, ref) {
    var vals = hoja(nombre, ref.libro).getRange(ref.fila, 1, 1, esquema(nombre).cols.length).getValues()[0];
    var o = aObjeto(nombre, vals);
    o._fila = ref.fila;
    o._libro = ref.libro;
    return o;
  }

  function buscarPor(nombre, col, valor) {
    return filasPor(nombre, col, valor).map(function (f) { return leerFila(nombre, f); });
  }

  function obtener(nombre, id) {
    var clave = esquema(nombre).cols[0];
    var f = filasPor(nombre, clave, id);
    return f.length ? leerFila(nombre, f[0]) : null;
  }

  /** Actualiza campos de la fila con clave `id` (primera columna). Devuelve el objeto actualizado. */
  function actualizar(nombre, id, cambios) {
    var resultado = null;
    conBloqueo(function () {
      var actual = obtener(nombre, id);
      if (!actual) throw new ErrorApp('NO_EXISTE', 'Registro no encontrado');
      var nuevo = {};
      esquema(nombre).cols.forEach(function (c) {
        nuevo[c] = Object.prototype.hasOwnProperty.call(cambios, c) ? cambios[c] : actual[c];
      });
      var fila = aFila(nombre, nuevo);
      var dest = destino(nombre, nuevo);
      if (dest !== actual._libro) {
        // Cambió de municipio a uno con libro propio (o viceversa): se mueve la fila.
        hoja(nombre, actual._libro).deleteRow(actual._fila);
        var h = hoja(nombre, dest);
        var r = h.getLastRow() + 1;
        h.getRange(r, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
        nuevo._fila = r;
      } else {
        hoja(nombre, actual._libro).getRange(actual._fila, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
        nuevo._fila = actual._fila;
      }
      nuevo._libro = dest;
      resultado = nuevo;
    });
    invalidar(nombre);
    return resultado;
  }

  /** Inserta o actualiza por clave primaria (primera columna). */
  function guardar(nombre, obj) {
    var clave = esquema(nombre).cols[0];
    return conBloqueo(function () {
      if (obj[clave] && obtener(nombre, obj[clave])) return actualizar(nombre, obj[clave], obj);
      return insertar(nombre, obj);
    });
  }

  function eliminarFila(nombre, id) {
    conBloqueo(function () {
      var o = obtener(nombre, id);
      if (o) hoja(nombre, o._libro).deleteRow(o._fila);
    });
    invalidar(nombre);
  }

  function nuevoId(prefijo) {
    return (prefijo || 'id') + '_' + Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  }

  function ahora() { return new Date().toISOString(); }

  /** Quita columnas privadas (hashes de clave, etc.) antes de enviar al cliente. */
  function publico(nombre, obj) {
    if (!obj) return obj;
    var priv = esquema(nombre).privados || [];
    var o = {};
    Object.keys(obj).forEach(function (k) {
      if (k !== '_fila' && k !== '_libro' && priv.indexOf(k) < 0) o[k] = obj[k];
    });
    return o;
  }

  /**
   * Divide una tabla particionable: mueve las filas cuyo municipio es `valor` a `ss` (libro nuevo ya creado)
   * y registra el libro en la propiedad PARTICIONES. Devuelve el número de filas movidas.
   */
  function crearParticion(nombre, valor, ss) {
    var e = esquema(nombre);
    if (!e.particionable) throw new Error(nombre + ' no es particionable');
    var clave = Core.normalizarTexto(valor);
    if (!clave) throw new ErrorApp('VALIDACION', 'Municipio inválido');
    var movidas = 0;
    conBloqueo(function () {
      var props = PropertiesService.getScriptProperties();
      var todas = JSON.parse(props.getProperty('PARTICIONES') || '{}');
      var mapa = todas[nombre] || {};
      if (mapa[clave]) throw new ErrorApp('DUPLICADO', 'Ese municipio ya tiene su propio libro');
      crearTablas(ss, [nombre]);
      var principal = todos(nombre).filter(function (o) { return o._libro === ''; });
      var mover = principal.filter(function (o) { return Core.normalizarTexto(o[e.particionable]) === clave; });
      var quedan = principal.filter(function (o) { return Core.normalizarTexto(o[e.particionable]) !== clave; });
      if (mover.length) ss.getSheetByName(nombre).getRange(2, 1, mover.length, e.cols.length).setNumberFormat('@').setValues(mover.map(function (o) { return aFila(nombre, o); }));
      var h = hoja(nombre);
      var n = h.getLastRow();
      if (n >= 2) h.getRange(2, 1, n - 1, e.cols.length).clearContent();
      if (quedan.length) h.getRange(2, 1, quedan.length, e.cols.length).setNumberFormat('@').setValues(quedan.map(function (o) { return aFila(nombre, o); }));
      mapa[clave] = ss.getId();
      todas[nombre] = mapa;
      props.setProperty('PARTICIONES', JSON.stringify(todas));
      _libros[ss.getId()] = ss;
      movidas = mover.length;
    });
    invalidar(nombre);
    return movidas;
  }

  /** Crea las pestañas que falten con sus encabezados (instalación y migraciones). */
  function crearTablas(ss, soloTablas) {
    (soloTablas || Object.keys(ESQUEMA)).forEach(function (nombre) {
      var e = ESQUEMA[nombre];
      var h = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
      var actuales = h.getLastColumn() > 0 ? h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0] : [];
      if (actuales.join('|') !== e.cols.join('|')) {
        // Migración aditiva: solo agrega columnas nuevas al final si las existentes coinciden.
        var coinciden = actuales.every(function (c, i) { return c === '' || c === e.cols[i]; });
        if (!coinciden) throw new Error('Encabezados inesperados en ' + nombre + '. Revise la hoja manualmente.');
        h.getRange(1, 1, 1, e.cols.length).setValues([e.cols]);
      }
      h.getRange(1, 1, h.getMaxRows(), e.cols.length).setNumberFormat('@');
      h.setFrozenRows(1);
    });
    var hoja1 = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
    if (hoja1 && ss.getSheets().length > 1) ss.deleteSheet(hoja1);
  }

  function _reiniciar() { _ss = null; _memo = {}; _profundidadBloqueo = 0; _libros = {}; _t = { abrir: 0, leer: 0, bloqueo: 0, escribir: 0 }; }
  function _tiempos() { return _t; }

  return {
    libro: libro, hoja: hoja, todos: todos, insertar: insertar, insertarVarios: insertarVarios,
    buscarPor: buscarPor, obtener: obtener, actualizar: actualizar, guardar: guardar,
    eliminarFila: eliminarFila, nuevoId: nuevoId, ahora: ahora, publico: publico, crearTablas: crearTablas,
    conBloqueo: conBloqueo, invalidar: invalidar, reemplazarTodo: reemplazarTodo, crearParticion: crearParticion,
    particiones: particiones, librosDe: librosDe, escribirEn: escribirEn, transformarTodo: transformarTodo, _reiniciar: _reiniciar, _tiempos: _tiempos
  };
})();

/** Error de negocio con código, que el router devuelve al cliente sin traza. */
function ErrorApp(codigo, mensaje, extra) {
  this.name = 'ErrorApp';
  this.codigo = codigo;
  this.message = mensaje;
  this.extra = extra || null;
}
ErrorApp.prototype = Object.create(Error.prototype);
ErrorApp.prototype.constructor = ErrorApp;
