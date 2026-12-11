/**
 * Instalación de una instancia de campaña.
 *
 * Flujo (ver docs/CONFIGURACION_MANUAL.md):
 *  1. El proveedor comparte la PLANTILLA (hoja + este script vinculado).
 *  2. El candidato, con SU cuenta de Google, hace "Archivo > Crear una copia":
 *     la base de datos queda en SU Drive (propiedad del candidato).
 *  3. En la copia: menú "Campaña > 1. Instalar" (pide correo del administrador,
 *     código y secreto de la campaña entregados por el proveedor).
 *  4. Extensiones > Apps Script > Implementar > Nueva implementación > App web
 *     (Ejecutar como: Yo; Acceso: Cualquier persona).
 *  5. Menú "Campaña > 2. Registrar despliegue": avisa a la hoja maestra la URL.
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Campaña')
    .addItem('1. Instalar / actualizar estructura', 'instalarDesdeMenu')
    .addItem('2. Registrar despliegue en el proveedor', 'registrarDespliegueDesdeMenu')
    .addSeparator()
    .addItem('Ver estado', 'verEstadoDesdeMenu')
    .addItem('Restablecer clave del Coordinador General', 'restablecerAdminDesdeMenu')
    .addItem('Verificar integridad de la auditoría', 'verificarAuditoriaDesdeMenu')
    .addToUi();
}

function instalarDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getScriptProperties();
  var pedir = function (titulo, actual) {
    var r = ui.prompt(titulo, actual ? 'Actual: ' + actual + ' (deje vacío para conservar)' : '', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) throw new Error('Instalación cancelada');
    return r.getResponseText().trim() || actual || '';
  };
  var opciones = {
    adminEmail: pedir('Correo del Coordinador General (administrador principal)', props.getProperty('ADMIN_EMAIL')),
    nombreCampana: pedir('Nombre de la campaña', ''),
    tenantId: pedir('TENANT_ID entregado por el proveedor (ejemplo: carlos-perez-ab12)', props.getProperty('TENANT_ID')),
    tenantSecreto: pedir('TENANT_SECRETO entregado por el proveedor (se muestra una sola vez al crear la campaña)', props.getProperty('TENANT_SECRETO') ? '••••' : ''),
    masterUrl: pedir('URL del servidor central del proveedor', props.getProperty('MASTER_URL'))
  };
  if (opciones.tenantSecreto === '••••') opciones.tenantSecreto = props.getProperty('TENANT_SECRETO');
  var r = instalarInstancia(opciones);
  ui.alert('Instalación completa',
    'Administrador: ' + r.adminEmail + (r.claveTemporal ? '\nClave temporal: ' + r.claveTemporal + '\n(Se pedirá cambiarla en el primer ingreso. Anótela ahora: no se vuelve a mostrar.)' : '\nEl administrador ya existía; su clave no cambió.') +
    '\n\nSiguiente paso: Extensiones > Apps Script > Implementar > Nueva implementación > App web ' +
    '(Ejecutar como: Yo, Acceso: Cualquier persona). Luego use "Campaña > 2. Registrar despliegue".', ui.ButtonSet.OK);
}

/**
 * Instala o actualiza la estructura. Idempotente: puede ejecutarse varias veces
 * (por ejemplo, después de actualizar el código) sin perder datos.
 */
function instalarInstancia(op) {
  var props = PropertiesService.getScriptProperties();
  var email = Core.validarEmail(op.adminEmail);
  if (!email.ok) throw new Error('Correo del administrador inválido');

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var existente = props.getProperty('SPREADSHEET_ID');
    ss = existente ? SpreadsheetApp.openById(existente) : SpreadsheetApp.create('Campaña - Base de datos');
  }
  props.setProperty('SPREADSHEET_ID', ss.getId());
  props.setProperty('ADMIN_EMAIL', email.valor);
  if (op.tenantId) props.setProperty('TENANT_ID', op.tenantId);
  if (op.tenantSecreto) props.setProperty('TENANT_SECRETO', op.tenantSecreto);
  if (op.masterUrl) props.setProperty('MASTER_URL', op.masterUrl);
  if (!props.getProperty('SECRETO_SESION')) props.setProperty('SECRETO_SESION', Utilities.getUuid() + Utilities.getUuid());
  Db._reiniciar();

  Db.crearTablas(ss);
  protegerHojasSensibles(ss);
  crearCarpetas(props);

  // Semillas (solo si están vacías)
  if (!Db.todos('Roles').length) {
    Db.insertarVarios('Roles', Core.ROLES_BASE.map(function (r) {
      return { codigo: r.codigo, nombre: r.nombre, nivel: r.nivel, alcance: r.alcance, permisos: r.permisos, activo: true };
    }));
  }
  if (!Db.todos('Afiliaciones').length) Db.insertarVarios('Afiliaciones', AFILIACIONES_BASE);
  if (!Db.todos('Insignias').length) Db.insertarVarios('Insignias', INSIGNIAS_BASE);
  if (!Db.obtener('Config', 'campana') && op.nombreCampana) {
    var c = configPorDefecto().campana;
    c.nombre = op.nombreCampana;
    Conf.guardar('campana', c, null);
  }

  var resultado = { adminEmail: email.valor, claveTemporal: null };
  var admin = Db.buscarPor('Usuarios', 'email', email.valor)[0];
  if (!admin) {
    var cred = Auth.credencialesTemporales();
    Db.insertar('Usuarios', {
      id: Db.nuevoId('usr'), email: email.valor, telefono: '', nombre: 'Coordinador General', rolCodigo: 'ADMIN',
      superiorId: '', zonaIds: [], mesasAsignadas: [], passHash: cred.passHash, passSalt: cred.passSalt,
      debeCambiarClave: true, tokenVersion: 0, activo: true, intentosFallidos: 0, creadoPor: 'instalacion',
      creado: Db.ahora(), actualizado: Db.ahora()
    });
    resultado.claveTemporal = cred.clave;
  }

  // Activador diario (licencia, métricas, limpieza)
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'tareaDiaria'; });
  if (!existe) ScriptApp.newTrigger('tareaDiaria').timeBased().everyDays(1).atHour(6).create();
  var existeRespaldo = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'respaldoSemanal'; });
  if (!existeRespaldo) ScriptApp.newTrigger('respaldoSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
  asegurarActivadorActivo();

  Auditoria.registrar({ id: 'sistema', email: Session.getEffectiveUser().getEmail(), rol: 'PROPIETARIO' }, 'instalacion', 'config', { tenantId: op.tenantId }, 0, 'Apps Script');
  return resultado;
}

/** Solo el propietario de la hoja puede editar Auditoría y Consentimientos. */
function protegerHojasSensibles(ss) {
  ['Auditoria', 'Consentimientos', 'Idempotencia'].forEach(function (nombre) {
    var h = ss.getSheetByName(nombre);
    var existentes = h.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    var p = existentes.length ? existentes[0] : h.protect();
    p.setDescription('Protegida por diseño (Ley 1581 / auditoría). Solo el propietario.');
    p.removeEditors(p.getEditors());
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
}

function crearCarpetas(props) {
  var raizId = props.getProperty('CARPETA_RAIZ');
  var raiz;
  try { raiz = raizId ? DriveApp.getFolderById(raizId) : null; } catch (e) { raiz = null; }
  if (!raiz) {
    raiz = DriveApp.createFolder(APP.CARPETAS.RAIZ);
    props.setProperty('CARPETA_RAIZ', raiz.getId());
  }
  Object.keys(APP.CARPETAS).filter(function (k) { return k !== 'RAIZ'; }).forEach(function (k) {
    var clave = 'CARPETA_' + k;
    var id = props.getProperty(clave);
    var ok = false;
    try { ok = !!(id && DriveApp.getFolderById(id)); } catch (e) { ok = false; }
    if (!ok) props.setProperty(clave, raiz.createFolder(APP.CARPETAS[k]).getId());
  });
}

/** Subcarpeta (creándola si no existe) dentro de una carpeta. */
function subcarpeta(padre, nombre) {
  var it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

/** Carpeta de trabajo; si falta (instancia instalada con una versión anterior) se crea. */
function carpeta(clave) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CARPETA_' + clave);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* borrada: se recrea */ } }
  crearCarpetas(props);
  return DriveApp.getFolderById(props.getProperty('CARPETA_' + clave));
}

function registrarDespliegueDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  // ScriptApp.getService().getUrl() a veces devuelve la URL de prueba (no sirve a usuarios anónimos):
  // se pide la URL que muestra "Implementar > Gestionar implementaciones".
  var r0 = ui.prompt('Dirección de la App web',
    'Copie la URL de "Implementar > Gestionar implementaciones > Aplicación web" (termina en /exec) y péguela aquí:', ui.ButtonSet.OK_CANCEL);
  if (r0.getSelectedButton() !== ui.Button.OK) return;
  var r = registrarDespliegue(r0.getResponseText());
  ui.alert('Despliegue registrado', 'URL: ' + r.url + '\nCódigo de campaña para la app: ' + r.codigo, ui.ButtonSet.OK);
}

function registrarDespliegue(urlManual) {
  var url = String(urlManual || '').trim() || ScriptApp.getService().getUrl();
  if (!url) throw new Error('Primero implemente como App web (Implementar > Nueva implementación).');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    throw new Error('La dirección debe empezar por https://script.google.com/macros/s/ y terminar en /exec');
  }
  PropertiesService.getScriptProperties().setProperty('WEBAPP_URL', url);
  var r = Central.llamar('instancia.registrarDespliegue', { apiUrl: url, versionApi: APP.VERSION_API });
  try { Licencia.revisar(); } catch (e) { console.warn(e.message); }
  return { url: url, codigo: r.codigoAcceso };
}

function verEstadoDesdeMenu() {
  var props = PropertiesService.getScriptProperties();
  var l = Licencia.estado();
  SpreadsheetApp.getUi().alert('Estado',
    'Campaña: ' + props.getProperty('TENANT_ID') + '\nWeb App: ' + (ScriptApp.getService().getUrl() || 'sin implementar') +
    '\nLicencia: ' + l.estado + ' (vence ' + (l.vencimiento || '?') + ')\nVotantes: ' + Db.todos('Votantes').length +
    '\nUsuarios: ' + Db.todos('Usuarios').length, SpreadsheetApp.getUi().ButtonSet.OK);
}

function restablecerAdminDesdeMenu() {
  var email = PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL');
  if (!email) throw new Error('La campaña todavía no está instalada. Use primero "Campaña > 1. Instalar / actualizar estructura".');
  var u = Db.buscarPor('Usuarios', 'email', email)[0];
  if (!u) throw new Error('No existe el administrador ' + email);
  var cred = Auth.credencialesTemporales();
  Db.actualizar('Usuarios', u.id, {
    passHash: cred.passHash, passSalt: cred.passSalt, debeCambiarClave: true, activo: true,
    intentosFallidos: 0, bloqueadoHasta: '', tokenVersion: Number(u.tokenVersion || 0) + 1
  });
  Auditoria.registrar({ id: 'sistema', email: Session.getEffectiveUser().getEmail(), rol: 'PROPIETARIO' }, 'restablecer_admin', 'equipo', { usuarioId: u.id }, 1, 'Apps Script');
  SpreadsheetApp.getUi().alert('Nueva clave temporal de ' + email + ': ' + cred.clave);
}

function verificarAuditoriaDesdeMenu() {
  var r = Auditoria.verificar();
  SpreadsheetApp.getUi().alert(r.integra ? 'Auditoría íntegra (' + r.filas + ' registros)' : 'ALERTA: ' + r.motivo + (r.fila ? ' en fila ' + r.fila : ''));
}
