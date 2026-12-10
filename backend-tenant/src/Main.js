/**
 * Puntos de entrada HTTP del Web App de la campaña.
 *
 * El frontend envía POST con Content-Type "text/plain" (evita el preflight
 * CORS, que Apps Script no soporta) y cuerpo JSON:
 *   { accion, token, datos, clienteId, dispositivo }
 */
function doPost(e) {
  var peticion;
  try {
    peticion = JSON.parse(e && e.postData && e.postData.contents || '{}');
  } catch (err) {
    return respuestaJson({ ok: false, codigo: 'JSON', mensaje: 'Cuerpo JSON inválido' });
  }
  return respuestaJson(Router.manejar(peticion));
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.accion === 'salud') {
    return respuestaJson({ ok: true, version: APP.VERSION_API, instalada: !!PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') });
  }
  if (p.habeas === '1') {
    var t = HtmlService.createTemplateFromFile('Habeas');
    t.conf = Conf.publica();
    return t.evaluate().setTitle('Derechos del titular de datos').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  return HtmlService.createHtmlOutput(
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<h2>API de campaña activa</h2><p>Use la aplicación para ingresar. ' +
    '<a href="?habeas=1">Ejercer mis derechos sobre datos personales (Ley 1581)</a></p>');
}

function respuestaJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Usado por la página pública de Habeas Data (google.script.run). */
function radicarSolicitudPublica(datos) {
  return Router.manejar({ accion: 'habeas.radicarPublica', datos: datos });
}
