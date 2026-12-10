var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Auditoría por diseño.
 *
 * El router registra AUTOMÁTICAMENTE toda acción marcada con `auditar` en su
 * definición (consultas de datos personales, exportaciones, cambios). Si el
 * registro de auditoría falla, la operación falla ("fail closed"): nunca se
 * devuelven datos personales sin dejar rastro.
 *
 * Cada fila guarda el hash SHA-256 de la anterior (cadena de hashes), de modo
 * que borrar o alterar una fila es detectable con `auditoria.verificar`.
 * La pestaña se protege en la instalación para que solo el propietario edite.
 */
var Auditoria = (function () {

  function sha256Hex(texto) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8);
    return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
  }

  function contenido(f) {
    return [f.id, f.fecha, f.usuarioId, f.email, f.rol, f.accion, f.modulo, f.detalle, f.registros, f.dispositivo, f.hashPrevio].join('|');
  }

  /**
   * @param usuario {id,email,rol}
   * @param accion  p.ej. 'votantes.listar', 'exportacion', 'login'
   * @param detalle objeto (filtros, ids) — NO incluir datos personales completos
   * @param registros cantidad de registros devueltos/afectados
   */
  function registrar(usuario, accion, modulo, detalle, registros, dispositivo) {
    return Db.conBloqueo(function () {
      var props = PropertiesService.getScriptProperties();
      var previo = props.getProperty('AUDITORIA_ULTIMO_HASH') || 'GENESIS';
      var fila = {
        id: Db.nuevoId('aud'),
        fecha: Db.ahora(),
        usuarioId: usuario && usuario.id || '',
        email: usuario && usuario.email || '',
        rol: usuario && (usuario.rol || usuario.rolCodigo) || '',
        accion: accion,
        modulo: modulo || '',
        detalle: JSON.stringify(detalle || {}).substring(0, 2000),
        registros: String(registros || 0),
        dispositivo: String(dispositivo || '').substring(0, 200),
        hashPrevio: previo
      };
      fila.hash = sha256Hex(contenido(fila));
      Db.insertar('Auditoria', fila);
      props.setProperty('AUDITORIA_ULTIMO_HASH', fila.hash);
      return fila;
    });
  }

  function listar(ctx, datos) {
    var d = datos || {};
    var filas = Db.todos('Auditoria').slice().reverse();
    if (d.usuarioId) filas = filas.filter(function (f) { return f.usuarioId === d.usuarioId; });
    if (d.accion) filas = filas.filter(function (f) { return String(f.accion).indexOf(d.accion) >= 0; });
    if (d.desde) filas = filas.filter(function (f) { return f.fecha >= d.desde; });
    if (d.hasta) filas = filas.filter(function (f) { return f.fecha <= d.hasta + 'T23:59:59'; });
    var p = Core.paginar(filas, d.pagina, d.tamano || 100);
    p.items = p.items.map(function (f) { var o = Db.publico('Auditoria', f); return o; });
    return p;
  }

  /** Recalcula la cadena completa. Devuelve la primera fila alterada, si existe. */
  function verificar() {
    var filas = Db.todos('Auditoria');
    // Si se archivaron años anteriores, la cadena continúa desde el último hash archivado.
    var previo = PropertiesService.getScriptProperties().getProperty('AUDITORIA_INICIO_HASH') || 'GENESIS';
    for (var i = 0; i < filas.length; i++) {
      var f = filas[i];
      if (f.hashPrevio !== previo) return { integra: false, fila: f._fila, motivo: 'Cadena rota (fila eliminada o insertada)' };
      if (sha256Hex(contenido(f)) !== f.hash) return { integra: false, fila: f._fila, motivo: 'Contenido alterado' };
      previo = f.hash;
    }
    var ultimo = PropertiesService.getScriptProperties().getProperty('AUDITORIA_ULTIMO_HASH') || 'GENESIS';
    if (filas.length && ultimo !== previo) return { integra: false, fila: null, motivo: 'Faltan filas al final del registro' };
    return { integra: true, filas: filas.length };
  }

  return { registrar: registrar, listar: listar, verificar: verificar, sha256Hex: sha256Hex };
})();

MODULOS_API.push(function (R) {
  // Consultar la auditoría también queda auditado.
  R.accion('auditoria.listar', { modulo: 'auditoria', permiso: 'ver', auditar: 'consulta_auditoria', handler: Auditoria.listar });
  R.accion('auditoria.verificar', { modulo: 'auditoria', permiso: 'admin', handler: function () { return Auditoria.verificar(); } });
});
