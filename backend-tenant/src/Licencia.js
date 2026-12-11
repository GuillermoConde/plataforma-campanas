var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Licencia de la campaña y comunicación con la hoja maestra del proveedor.
 *
 * La fecha de vencimiento vive en la hoja maestra del proveedor. La instancia
 * la consulta a diario (activador) y guarda una copia local, de modo que el
 * control funciona aun si el servidor central no responde.
 * Con licencia vencida la instancia queda en SOLO LECTURA: el candidato
 * conserva acceso y exportación de SUS datos (son de su propiedad), pero no
 * puede registrar ni modificar.
 */
var Central = (function () {
  function props() { return PropertiesService.getScriptProperties(); }

  function llamar(accion, datos) {
    var url = props().getProperty('MASTER_URL');
    if (!url) throw new ErrorApp('SIN_CENTRAL', 'MASTER_URL no configurada');
    var cuerpo = {
      accion: accion,
      datos: Object.assign({ tenantId: props().getProperty('TENANT_ID'), secreto: props().getProperty('TENANT_SECRETO') }, datos || {})
    };
    var r = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'text/plain', payload: JSON.stringify(cuerpo),
      muteHttpExceptions: true, followRedirects: true
    });
    var json = JSON.parse(r.getContentText());
    if (!json.ok) throw new ErrorApp(json.codigo || 'CENTRAL', json.mensaje || 'Error del servidor central');
    return json.datos;
  }

  return { llamar: llamar };
})();

var Licencia = (function () {

  function estado() {
    var l = Conf.obtener().licencia || {};
    if (!l.vencimiento) return { estado: 'sin_verificar', dias: null, soloLectura: false, vencimiento: '' };
    var e = Core.estadoLicencia(l.vencimiento, new Date(), Number(l.diasGracia || 15), 30, l.suspendida === true);
    e.vencimiento = l.vencimiento;
    e.revisado = l.revisado;
    return e;
  }

  function soloLectura() { return estado().soloLectura === true; }

  /** Consulta la hoja maestra y actualiza la copia local. */
  function revisar() {
    var datos = Central.llamar('instancia.licencia', {});
    Conf.guardar('licencia', {
      vencimiento: datos.vencimiento, diasGracia: datos.diasGracia, suspendida: datos.suspendida === true,
      plan: datos.plan, revisado: Db.ahora()
    }, null);
    if (datos.pimienta) PropertiesService.getScriptProperties().setProperty('HUELLA_PIMIENTA', datos.pimienta);
    return estado();
  }

  return { estado: estado, soloLectura: soloLectura, revisar: revisar };
})();

/** Activador diario (creado por instalar()). */
function tareaDiaria() {
  Db._reiniciar(); Conf._reiniciar();
  try { asegurarActivadorActivo(); } catch (e0) { console.warn('Activador de velocidad: ' + e0.message); }
  try { Licencia.revisar(); } catch (e) { console.warn('No se pudo revisar la licencia: ' + e.message); }
  try { Analisis.reportarMetricasCentral(); } catch (e2) { console.warn('Métricas: ' + e2.message); }
  try { limpiarIdempotencia(); } catch (e3) { console.warn('Limpieza: ' + e3.message); }
  try { Huellas.enviar(); } catch (e4) { console.warn('Huellas: ' + e4.message); }
  try { Mantenimiento.archivarAuditoria(); } catch (e5) { console.warn('Archivo de auditoría: ' + e5.message); }
  try { Mantenimiento.aplicarRetencion(); } catch (e6) { console.warn('Retención: ' + e6.message); }
}

/**
 * Aviso al proveedor de personas registradas en varias campañas, SIN revelar la cédula:
 * se envía sha256(pimienta|cédula) recortado a 32 caracteres. La pimienta la entrega el
 * servidor central junto con la licencia.
 */
var Huellas = (function () {
  function props() { return PropertiesService.getScriptProperties(); }

  function huella(cedula) {
    var pim = props().getProperty('HUELLA_PIMIENTA');
    if (!pim) return null;
    return Auditoria.sha256Hex(pim + '|' + String(cedula)).substring(0, 32);
  }

  /** Envía las huellas de los votantes nuevos desde el último envío (y las retiradas por supresión). */
  function enviar() {
    if (!props().getProperty('HUELLA_PIMIENTA') || !props().getProperty('MASTER_URL')) return { enviadas: 0 };
    var desde = props().getProperty('HUELLAS_ULTIMO') || '';
    var hasta = Db.ahora();
    var nuevas = Db.todos('Votantes').filter(function (v) { return v.estado !== 'suprimido' && String(v.actualizado || v.creado) > desde && Core.validarCedula(v.cedula).ok; })
      .map(function (v) { return huella(v.cedula); });
    var quitar = JSON.parse(props().getProperty('HUELLAS_QUITAR') || '[]');
    for (var i = 0; i < Math.max(nuevas.length, 1); i += 5000) {
      Central.llamar('instancia.huellas', { agregar: nuevas.slice(i, i + 5000), quitar: i === 0 ? quitar : [] });
    }
    props().setProperty('HUELLAS_ULTIMO', hasta);
    props().deleteProperty('HUELLAS_QUITAR');
    return { enviadas: nuevas.length, retiradas: quitar.length };
  }

  /** Tras una supresión, la huella se retira en el siguiente envío (o de inmediato si la cola se llena). */
  function marcarRetiro(cedula) {
    var h = huella(cedula);
    if (!h) return;
    var l = JSON.parse(props().getProperty('HUELLAS_QUITAR') || '[]');
    if (l.indexOf(h) < 0) l.push(h);
    if (l.length >= 200) { // una propiedad de script admite ~9 KB
      try { Central.llamar('instancia.huellas', { agregar: [], quitar: l }); l = []; } catch (e) { l = l.slice(-200); }
    }
    props().setProperty('HUELLAS_QUITAR', JSON.stringify(l));
  }

  /** Retiro masivo (política de retención): se envía directamente en bloques. */
  function retirarVarias(hashes) {
    for (var i = 0; i < hashes.length; i += 5000) Central.llamar('instancia.huellas', { agregar: [], quitar: hashes.slice(i, i + 5000) });
  }

  return { enviar: enviar, huella: huella, marcarRetiro: marcarRetiro, retirarVarias: retirarVarias };
})();

function limpiarIdempotencia() {
  var limite = new Date(Date.now() - 30 * 86400000).toISOString();
  var filas = Db.todos('Idempotencia');
  var quedan = filas.filter(function (f) { return f.fecha >= limite; });
  if (quedan.length < filas.length) Db.reemplazarTodo('Idempotencia', quedan);
}

MODULOS_API.push(function (R) {
  R.accion('config.revisarLicencia', {
    modulo: 'config', permiso: 'admin', licenciaLibre: true,
    handler: function () { return Licencia.revisar(); }
  });
});


/**
 * Velocidad: cada 10 minutos, de 6 a. m. a 10 p. m., deja lista en caché la configuración
 * (la consulta más frecuente) y mantiene "despierto" el script. Usa ~100 ejecuciones cortas al día,
 * muy por debajo del límite gratuito de 90 minutos diarios de activadores.
 */
function mantenerActivo() {
  var hora = Number(Utilities.formatDate(new Date(), 'America/Bogota', 'H'));
  if (hora < 6 || hora >= 22) return;
  var t0 = Date.now();
  Db._reiniciar();
  Conf._reiniciar();
  CacheService.getScriptCache().remove('config');
  Conf.obtener();
  var t = Db._tiempos();
  console.log('TIEMPO mantenerActivo total=' + (Date.now() - t0) + 'ms abrirHoja=' + t.abrir + 'ms leer=' + t.leer + 'ms');
}

function asegurarActivadorActivo() {
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'mantenerActivo'; });
  if (!existe) ScriptApp.newTrigger('mantenerActivo').timeBased().everyMinutes(10).create();
}
