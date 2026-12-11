/* Plataforma de campañas v1.1.0 – hoja-maestra – Parte2 de 2. Pegue TODO este texto en un archivo llamado Parte2. */

/* ===== Maestra.js ===== */
/**
 * Servidor CENTRAL del proveedor (hoja maestra en la cuenta de Google del proveedor).
 *
 * Responsabilidades (NO almacena datos personales de votantes):
 *  - Registro de todas las instancias (campañas), su URL de API y marca blanca.
 *  - Licencias de pago único con vencimiento automático y avisos por correo.
 *  - Registro de compilaciones (APK / EXE) y versiones publicadas.
 *  - Resolver "código de campaña" -> URL de la API para la app única multicliente.
 *  - Emitir tokens de Firebase (modo central) con el aislamiento por campaña.
 */

var ESQUEMA = {
  Instancias: {
    desc: 'Una fila por campaña vendida.',
    cols: ['tenantId', 'codigoAcceso', 'nombreCampana', 'candidato', 'cargo', 'municipio', 'departamento', 'adminEmail',
      'telefonoContacto', 'apiUrl', 'secretoHash', 'estado', 'plan', 'fechaVenta', 'valorPagado', 'vencimiento',
      'diasGracia', 'nombreApp', 'colorPrimario', 'colorSecundario', 'logoUrl', 'firebaseModo', 'firebaseConfig',
      'versionApi', 'ultimoContacto', 'votantes', 'usuarios', 'avisosEnviados', 'notas', 'creado'],
    json: ['firebaseConfig', 'avisosEnviados']
  },
  Builds: {
    desc: 'Compilaciones generadas por GitHub Actions (APK / EXE), generales o con marca de un candidato.',
    cols: ['id', 'tenantId', 'plataforma', 'version', 'versionCode', 'url', 'sha256', 'commit', 'fecha', 'notas'],
    json: []
  },
  Versiones: {
    desc: 'Versión vigente por plataforma: la app consulta aquí si hay actualización.',
    cols: ['plataforma', 'version', 'versionCode', 'url', 'minimaSoportada', 'obligatoria', 'notas', 'fecha'],
    json: []
  },
  Eventos: {
    desc: 'Bitácora del proveedor (altas, renovaciones, suspensiones, despliegues).',
    cols: ['id', 'fecha', 'tenantId', 'evento', 'detalle'],
    json: []
  }
};

var MAESTRA = { VERSION: '1.1.0', DIAS_AVISO: [30, 15, 7, 1], CARPETA_HUELLAS: 'Huellas de cédulas (control de duplicados)' };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Proveedor')
    .addItem('Instalar / actualizar hoja maestra', 'instalarMaestra')
    .addSeparator()
    .addItem('Nueva campaña (licencia)', 'nuevaCampanaDesdeMenu')
    .addItem('Renovar / extender licencia', 'renovarDesdeMenu')
    .addItem('Suspender / reactivar campaña', 'suspenderDesdeMenu')
    .addItem('Regenerar secreto de instalación', 'regenerarSecretoDesdeMenu')
    .addSeparator()
    .addItem('Revisar vencimientos ahora', 'revisarVencimientos')
    .addToUi();
}

function instalarMaestra() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());
  if (!props.getProperty('PROVEEDOR_API_KEY')) props.setProperty('PROVEEDOR_API_KEY', Utilities.getUuid().replace(/-/g, ''));
  pimientaHuellas();
  Db._reiniciar();
  Db.crearTablas(ss);
  var existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'revisarVencimientos'; });
  if (!existe) ScriptApp.newTrigger('revisarVencimientos').timeBased().everyDays(1).atHour(7).create();
  try {
    SpreadsheetApp.getUi().alert('Hoja maestra lista.\n\nPROVEEDOR_API_KEY (para GitHub Actions, guárdela como secreto MASTER_API_KEY): ' +
      props.getProperty('PROVEEDOR_API_KEY'));
  } catch (e) { /* ejecución sin interfaz */ }
}

/* ------------------------------------------------------------------ */
/* Altas y licencias                                                   */
/* ------------------------------------------------------------------ */

function slug(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').substring(0, 30);
}

function codigoAleatorio(n) {
  var abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var u = Utilities.getUuid().replace(/-/g, '');
  var s = '';
  for (var i = 0; i < n; i++) s += abc.charAt(parseInt(u.substr(i * 2, 2), 16) % abc.length);
  return s;
}

function hashSecreto(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

function registrarEvento(tenantId, evento, detalle) {
  Db.insertar('Eventos', { id: Db.nuevoId('evt'), fecha: Db.ahora(), tenantId: tenantId, evento: evento, detalle: JSON.stringify(detalle || {}) });
}

/**
 * Crea una campaña. Devuelve el secreto de instalación (solo se muestra una vez).
 * op: {nombreCampana, candidato, cargo, municipio, departamento, adminEmail, telefonoContacto, meses|vencimiento, valorPagado, plan}
 */
function crearCampana(op) {
  var email = Core.validarEmail(op.adminEmail);
  if (!email.ok) throw new ErrorApp('VALIDACION', 'Correo del administrador inválido');
  if (Db.buscarPor('Instancias', 'adminEmail', email.valor).filter(function (i) { return i.estado !== 'cancelada'; }).length) {
    throw new ErrorApp('DUPLICADO', 'Ese correo ya administra otra campaña: cada instancia requiere un correo diferente');
  }
  var base = slug(op.candidato || op.nombreCampana) || 'campana';
  var tenantId = base + '-' + codigoAleatorio(4).toLowerCase();
  var codigo = codigoAleatorio(6);
  while (Db.buscarPor('Instancias', 'codigoAcceso', codigo).length) codigo = codigoAleatorio(6);
  var secreto = codigoAleatorio(10) + '-' + codigoAleatorio(10);
  var venc = op.vencimiento;
  if (!venc) {
    var d = new Date();
    d.setMonth(d.getMonth() + Number(op.meses || 12));
    venc = d.toISOString().substring(0, 10);
  }
  Db.insertar('Instancias', {
    tenantId: tenantId, codigoAcceso: codigo, nombreCampana: op.nombreCampana || '', candidato: op.candidato || '',
    cargo: op.cargo || '', municipio: op.municipio || '', departamento: op.departamento || '', adminEmail: email.valor,
    telefonoContacto: op.telefonoContacto || '', apiUrl: '', secretoHash: hashSecreto(secreto), estado: 'pendiente',
    plan: op.plan || 'pago_unico', fechaVenta: Db.ahora().substring(0, 10), valorPagado: Number(op.valorPagado || 0),
    vencimiento: venc, diasGracia: Number(op.diasGracia || 15), nombreApp: op.nombreApp || op.nombreCampana || '',
    colorPrimario: op.colorPrimario || '#0D47A1', colorSecundario: op.colorSecundario || '#FFC107', logoUrl: op.logoUrl || '',
    firebaseModo: op.firebaseModo || 'central', firebaseConfig: null, versionApi: '', ultimoContacto: '', votantes: 0,
    usuarios: 0, avisosEnviados: [], notas: op.notas || '', creado: Db.ahora()
  });
  registrarEvento(tenantId, 'alta', { vencimiento: venc, valor: op.valorPagado });
  return { tenantId: tenantId, codigoAcceso: codigo, secreto: secreto, vencimiento: venc };
}

function nuevaCampanaDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var p = function (t) { var r = ui.prompt(t, ui.ButtonSet.OK_CANCEL); if (r.getSelectedButton() !== ui.Button.OK) throw new Error('Cancelado'); return r.getResponseText().trim(); };
  var r = crearCampana({
    nombreCampana: p('Nombre de la campaña'), candidato: p('Nombre del candidato'), cargo: p('Cargo (Concejo, Alcaldía, Asamblea, Gobernación...)'),
    municipio: p('Municipio / departamento'), adminEmail: p('Correo del Coordinador General (único por campaña)'),
    meses: Number(p('Meses de licencia (p.ej. 12)') || 12), valorPagado: Number(p('Valor pagado (COP)') || 0)
  });
  ui.alert('Campaña creada', 'Entregue al candidato (por canal seguro):\n\nCódigo de campaña: ' + r.tenantId +
    '\nSecreto de instalación: ' + r.secreto + '\nURL central: ' + ScriptApp.getService().getUrl() +
    '\n\nCódigo de acceso para la app: ' + r.codigoAcceso + '\nVence: ' + r.vencimiento +
    '\n\nEl secreto NO se vuelve a mostrar.', ui.ButtonSet.OK);
}

function instancia(tenantId) {
  var i = Db.obtener('Instancias', tenantId);
  if (!i) throw new ErrorApp('NO_EXISTE', 'Campaña no registrada');
  return i;
}

function autenticarInstancia(d) {
  var i = instancia(d.tenantId);
  if (!d.secreto || hashSecreto(d.secreto) !== i.secretoHash) throw new ErrorApp('CREDENCIALES', 'Secreto de instancia inválido');
  return i;
}

function estadoLicenciaInstancia(i) {
  return Core.estadoLicencia(i.vencimiento, new Date(), Number(i.diasGracia || 15), 30, i.estado === 'suspendida');
}

function renovarLicencia(tenantId, meses, nuevaFecha) {
  var i = instancia(tenantId);
  var venc = nuevaFecha;
  if (!venc) {
    var base = new Date(Math.max(Date.now(), new Date(i.vencimiento + 'T00:00:00').getTime() || 0));
    base.setMonth(base.getMonth() + Number(meses || 1));
    venc = base.toISOString().substring(0, 10);
  }
  Db.actualizar('Instancias', tenantId, { vencimiento: venc, avisosEnviados: [], estado: i.estado === 'vencida' ? 'activa' : i.estado });
  registrarEvento(tenantId, 'renovacion', { vencimiento: venc });
  return venc;
}

function renovarDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var t = ui.prompt('Código de campaña (tenantId)').getResponseText().trim();
  var m = ui.prompt('Meses a extender (o fecha AAAA-MM-DD)').getResponseText().trim();
  var v = /^\d{4}-\d{2}-\d{2}$/.test(m) ? renovarLicencia(t, 0, m) : renovarLicencia(t, Number(m || 1));
  ui.alert('Nueva fecha de vencimiento: ' + v);
}

function suspenderDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var t = ui.prompt('Código de campaña (tenantId)').getResponseText().trim();
  var i = instancia(t);
  var nuevo = i.estado === 'suspendida' ? 'activa' : 'suspendida';
  Db.actualizar('Instancias', t, { estado: nuevo });
  registrarEvento(t, nuevo === 'suspendida' ? 'suspension' : 'reactivacion', {});
  ui.alert('Estado de ' + t + ': ' + nuevo);
}

function regenerarSecretoDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var t = ui.prompt('Código de campaña (tenantId)').getResponseText().trim();
  instancia(t);
  var s = codigoAleatorio(10) + '-' + codigoAleatorio(10);
  Db.actualizar('Instancias', t, { secretoHash: hashSecreto(s) });
  registrarEvento(t, 'nuevo_secreto', {});
  ui.alert('Nuevo secreto (actualícelo en la instancia con "Campaña > 1. Instalar"): ' + s);
}

/** Activador diario: marca vencidas y envía avisos por correo (cuota gratuita: 100 correos/día). */
function revisarVencimientos() {
  Db._reiniciar();
  var proveedor = Session.getEffectiveUser().getEmail();
  var resumen = [];
  Db.todos('Instancias').forEach(function (i) {
    if (i.estado === 'cancelada' || i.estado === 'suspendida') return;
    var e = estadoLicenciaInstancia(i);
    if (e.estado === 'vencida' && i.estado !== 'vencida') {
      Db.actualizar('Instancias', i.tenantId, { estado: 'vencida' });
      registrarEvento(i.tenantId, 'vencimiento', {});
      resumen.push(i.tenantId + ': VENCIDA');
    }
    var enviados = i.avisosEnviados || [];
    MAESTRA.DIAS_AVISO.forEach(function (dias) {
      if (e.dias !== null && e.dias >= 0 && e.dias <= dias && enviados.indexOf(dias) < 0) {
        try {
          MailApp.sendEmail(i.adminEmail, 'Su licencia de la plataforma de campaña vence en ' + e.dias + ' días',
            'Hola,\n\nLa licencia de "' + i.nombreCampana + '" vence el ' + i.vencimiento + '. Después de ' + (i.diasGracia || 15) +
            ' días de gracia la aplicación quedará en modo solo lectura (sus datos siguen siendo suyos y exportables).\n\nContacte a su proveedor para renovarla.');
        } catch (err) { console.warn(err.message); }
        enviados.push(dias);
        Db.actualizar('Instancias', i.tenantId, { avisosEnviados: enviados });
        resumen.push(i.tenantId + ': aviso ' + dias + ' días');
      }
    });
  });
  resumen = resumen.concat(Huellas.resumenPendiente());
  if (resumen.length) {
    try { MailApp.sendEmail(proveedor, 'Resumen diario de la plataforma', resumen.join('\n')); } catch (e2) { console.warn(e2.message); }
  }
  return resumen;
}

/* ------------------------------------------------------------------ */
/* API HTTP                                                            */
/* ------------------------------------------------------------------ */

var ACCIONES_MAESTRA = {
  /** La app (una sola para todos) resuelve el código de campaña. */
  'app.resolver': function (d) {
    var codigo = String(d.codigo || '').trim().toUpperCase();
    var cache = CacheService.getScriptCache();
    var k = 'res_' + codigo;
    var c = cache.get(k);
    if (c) return JSON.parse(c);
    var i = Db.buscarPor('Instancias', 'codigoAcceso', codigo)[0];
    if (!i) throw new ErrorApp('NO_EXISTE', 'Código de campaña inválido');
    if (!i.apiUrl) throw new ErrorApp('PENDIENTE', 'La campaña aún no terminó su instalación');
    var e = estadoLicenciaInstancia(i);
    if (i.estado === 'cancelada') throw new ErrorApp('LICENCIA', 'Campaña cancelada');
    var r = {
      tenantId: i.tenantId, nombre: i.nombreCampana, apiUrl: i.apiUrl,
      marca: { nombreApp: i.nombreApp, colorPrimario: i.colorPrimario, colorSecundario: i.colorSecundario, logoUrl: i.logoUrl },
      licencia: { estado: e.estado, soloLectura: e.soloLectura, vencimiento: i.vencimiento }
    };
    cache.put(k, JSON.stringify(r), 300);
    return r;
  },

  /** Consulta de actualización: la app compara con su versión instalada. */
  'app.version': function (d) {
    var v = Db.obtener('Versiones', d.plataforma || 'android');
    // APK con marca de un candidato: su actualización es la última compilación de ESA campaña
    // (otro identificador Android: la APK general no se instalaría encima).
    if (d.tenantId) {
      var propias = Db.todos('Builds').filter(function (b) { return b.tenantId === d.tenantId && b.plataforma === (d.plataforma || 'android'); })
        .sort(function (a, b) { return Core.compararVersiones(b.version, a.version); });
      v = propias.length ? { version: propias[0].version, url: propias[0].url, notas: propias[0].notas, obligatoria: false, minimaSoportada: '' } : null;
    }
    if (!v) return { disponible: false };
    var hay = Core.compararVersiones(v.version, d.versionActual) > 0;
    var obligatoria = v.obligatoria === true || Core.compararVersiones(d.versionActual, v.minimaSoportada) < 0;
    return { disponible: hay, version: v.version, url: v.url, notas: v.notas, obligatoria: hay && obligatoria };
  },

  'instancia.registrarDespliegue': function (d) {
    var i = autenticarInstancia(d);
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(d.apiUrl))) throw new ErrorApp('VALIDACION', 'URL de Web App inválida');
    Db.actualizar('Instancias', i.tenantId, { apiUrl: d.apiUrl, versionApi: d.versionApi || '', estado: i.estado === 'pendiente' ? 'activa' : i.estado, ultimoContacto: Db.ahora() });
    CacheService.getScriptCache().remove('res_' + i.codigoAcceso);
    registrarEvento(i.tenantId, 'despliegue', { apiUrl: d.apiUrl });
    return { codigoAcceso: i.codigoAcceso };
  },

  'instancia.licencia': function (d) {
    var i = autenticarInstancia(d);
    Db.actualizar('Instancias', i.tenantId, { ultimoContacto: Db.ahora() });
    return { vencimiento: i.vencimiento, diasGracia: Number(i.diasGracia || 15), suspendida: i.estado === 'suspendida', plan: i.plan, pimienta: pimientaHuellas() };
  },

  /**
   * Huellas de cédulas para detectar a la MISMA persona registrada en varias campañas.
   * La campaña envía sha256(pimienta|cédula) recortado: el proveedor nunca recibe la cédula.
   */
  'instancia.huellas': function (d) {
    var i = autenticarInstancia(d);
    return Huellas.procesar(i.tenantId, d.agregar || [], d.quitar || []);
  },

  /* ---------- Panel web del proveedor (requiere PROVEEDOR_API_KEY) ---------- */
  'proveedor.panel': function (d) {
    autenticarProveedor(d);
    var hoy = new Date();
    var inst = Db.todos('Instancias').map(function (i) {
      var e = estadoLicenciaInstancia(i);
      return {
        tenantId: i.tenantId, codigoAcceso: i.codigoAcceso, nombreCampana: i.nombreCampana, candidato: i.candidato, cargo: i.cargo,
        municipio: i.municipio, departamento: i.departamento, adminEmail: i.adminEmail, telefonoContacto: i.telefonoContacto,
        estado: i.estado, licencia: e.estado, dias: e.dias, vencimiento: i.vencimiento, fechaVenta: i.fechaVenta,
        valorPagado: Number(i.valorPagado || 0), votantes: Number(i.votantes || 0), usuarios: Number(i.usuarios || 0),
        versionApi: i.versionApi, ultimoContacto: i.ultimoContacto, instalada: !!i.apiUrl
      };
    });
    var ventasPorMes = {};
    inst.forEach(function (i) { var m = String(i.fechaVenta || '').substring(0, 7); if (m) ventasPorMes[m] = (ventasPorMes[m] || 0) + i.valorPagado; });
    var cuenta = function (f) { return inst.filter(f).length; };
    return {
      generado: hoy.toISOString(),
      resumen: {
        campanas: inst.length, activas: cuenta(function (i) { return i.licencia === 'activa'; }),
        porVencer: cuenta(function (i) { return i.licencia === 'por_vencer'; }), enGracia: cuenta(function (i) { return i.licencia === 'gracia'; }),
        vencidas: cuenta(function (i) { return i.licencia === 'vencida'; }), suspendidas: cuenta(function (i) { return i.licencia === 'suspendida'; }),
        sinInstalar: cuenta(function (i) { return !i.instalada; }),
        ingresos: inst.reduce(function (s, i) { return s + i.valorPagado; }, 0),
        votantes: inst.reduce(function (s, i) { return s + i.votantes; }, 0)
      },
      ventasPorMes: Object.keys(ventasPorMes).sort().map(function (m) { return { mes: m, valor: ventasPorMes[m] }; }),
      instancias: inst,
      versiones: Db.todos('Versiones'),
      eventos: Db.todos('Eventos').slice(-100).reverse().map(function (e) { var o = Db.publico('Eventos', e); try { o.detalle = JSON.parse(e.detalle); } catch (x) { /* texto */ } return o; })
    };
  },

  'proveedor.crearCampana': function (d) {
    autenticarProveedor(d);
    var r = crearCampana(d.campana || {});
    r.masterUrl = ScriptApp.getService().getUrl();
    return r;
  },

  'proveedor.renovar': function (d) {
    autenticarProveedor(d);
    return { vencimiento: renovarLicencia(d.tenantId, Number(d.meses || 0), d.fecha || '') };
  },

  'proveedor.suspender': function (d) {
    autenticarProveedor(d);
    var i = instancia(d.tenantId);
    var nuevo = d.suspender === false ? 'activa' : 'suspendida';
    Db.actualizar('Instancias', i.tenantId, { estado: nuevo });
    CacheService.getScriptCache().remove('res_' + i.codigoAcceso);
    registrarEvento(i.tenantId, nuevo === 'suspendida' ? 'suspension' : 'reactivacion', { origen: 'panel' });
    return { estado: nuevo };
  },

  'instancia.metricas': function (d) {
    var i = autenticarInstancia(d);
    Db.actualizar('Instancias', i.tenantId, { votantes: Number(d.votantes || 0), usuarios: Number(d.usuarios || 0), versionApi: d.versionApi || '', ultimoContacto: Db.ahora() });
    return { ok: true };
  },

  /** Token de Firebase (modo central): el uid y el claim `t` quedan atados a la campaña autenticada. */
  'firebase.token': function (d) {
    var i = autenticarInstancia(d);
    var e = estadoLicenciaInstancia(i);
    if (e.soloLectura) throw new ErrorApp('LICENCIA', 'Licencia no vigente');
    if (String(d.uid).indexOf(i.tenantId + ':') !== 0) throw new ErrorApp('VALIDACION', 'uid fuera de la campaña');
    var claims = d.claims || {};
    claims.t = i.tenantId;
    return { token: firmarTokenFirebase(d.uid, claims) };
  },

  /** GitHub Actions registra cada compilación (requiere PROVEEDOR_API_KEY). */
  'proveedor.registrarBuild': function (d) {
    autenticarProveedor(d);
    var b = {
      id: Db.nuevoId('bld'), tenantId: d.tenantId || 'GENERAL', plataforma: d.plataforma, version: d.version,
      versionCode: d.versionCode || '', url: d.url || '', sha256: d.sha256 || '', commit: d.commit || '', fecha: Db.ahora(), notas: d.notas || ''
    };
    Db.insertar('Builds', b);
    if (b.tenantId === 'GENERAL' && d.publicar !== false) {
      Db.guardar('Versiones', {
        plataforma: b.plataforma, version: b.version, versionCode: b.versionCode, url: b.url,
        minimaSoportada: d.minimaSoportada || '', obligatoria: d.obligatoria === true, notas: b.notas, fecha: b.fecha
      });
    }
    return { id: b.id };
  }
};

/** API key del proveedor, con bloqueo temporal ante intentos fallidos repetidos. */
function autenticarProveedor(d) {
  var cache = CacheService.getScriptCache();
  var fallos = Number(cache.get('prov_fallos') || 0);
  if (fallos >= 10) throw new ErrorApp('BLOQUEADO', 'Demasiados intentos fallidos. Espere 15 minutos.');
  var key = PropertiesService.getScriptProperties().getProperty('PROVEEDOR_API_KEY');
  if (!key || String(d.apiKey || '') !== key) {
    cache.put('prov_fallos', String(fallos + 1), 900);
    throw new ErrorApp('CREDENCIALES', 'API key inválida');
  }
}

/** "Pimienta" común a todas las campañas para las huellas de cédula (no se publica). */
function pimientaHuellas() {
  var p = PropertiesService.getScriptProperties();
  var v = p.getProperty('HUELLA_PIMIENTA');
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('HUELLA_PIMIENTA', v); }
  return v;
}

/**
 * Control de personas registradas en varias campañas.
 * Las huellas se guardan en archivos JSON en Drive repartidos por prefijo (256 archivos),
 * para no llenar la hoja maestra (200 campañas × 60.000 cédulas no caben cómodas en Sheets).
 * Al proveedor solo le llega: "la campaña X comparte N personas con la campaña Y".
 */
var Huellas = (function () {
  function carpetaHuellas() {
    var p = PropertiesService.getScriptProperties();
    var id = p.getProperty('CARPETA_HUELLAS');
    if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recrear */ } }
    var c = DriveApp.createFolder(MAESTRA.CARPETA_HUELLAS);
    p.setProperty('CARPETA_HUELLAS', c.getId());
    return c;
  }

  function archivo(carpeta, prefijo) {
    var it = carpeta.getFilesByName('h_' + prefijo + '.json');
    return it.hasNext() ? it.next() : carpeta.createFile('h_' + prefijo + '.json', '{}', 'application/json');
  }

  function procesar(tenantId, agregar, quitar) {
    var valida = function (h) { return /^[0-9a-f]{32}$/.test(String(h)); };
    agregar = agregar.filter(valida).slice(0, 20000);
    quitar = quitar.filter(valida).slice(0, 20000);
    var grupos = {};
    agregar.forEach(function (h) { (grupos[h.substring(0, 2)] = grupos[h.substring(0, 2)] || { a: [], q: [] }).a.push(h); });
    quitar.forEach(function (h) { (grupos[h.substring(0, 2)] = grupos[h.substring(0, 2)] || { a: [], q: [] }).q.push(h); });
    var otras = {};
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var carpeta = carpetaHuellas();
      Object.keys(grupos).forEach(function (pref) {
        var f = archivo(carpeta, pref);
        var mapa = JSON.parse(f.getBlob().getDataAsString() || '{}');
        grupos[pref].q.forEach(function (h) {
          if (!mapa[h]) return;
          mapa[h] = mapa[h].filter(function (t) { return t !== tenantId; });
          if (!mapa[h].length) delete mapa[h];
        });
        grupos[pref].a.forEach(function (h) {
          var l = mapa[h] || [];
          if (l.indexOf(tenantId) < 0) {
            l.forEach(function (t) { otras[t] = (otras[t] || 0) + 1; });
            l.push(tenantId);
          }
          mapa[h] = l;
        });
        f.setContent(JSON.stringify(mapa));
      });
    } finally { lock.releaseLock(); }
    var total = Object.keys(otras).reduce(function (s, t) { return s + otras[t]; }, 0);
    if (total) {
      registrarEvento(tenantId, 'cedulas_en_varias_campanas', { otras: otras, total: total });
      var p = PropertiesService.getScriptProperties();
      var pend = JSON.parse(p.getProperty('HUELLAS_RESUMEN') || '[]');
      pend.push({ tenantId: tenantId, otras: otras, fecha: Db.ahora() });
      p.setProperty('HUELLAS_RESUMEN', JSON.stringify(pend.slice(-200)));
    }
    return { recibidas: agregar.length, retiradas: quitar.length };
  }

  /** Líneas para el correo diario del proveedor (y vacía la cola). */
  function resumenPendiente() {
    var p = PropertiesService.getScriptProperties();
    var pend = JSON.parse(p.getProperty('HUELLAS_RESUMEN') || '[]');
    if (!pend.length) return [];
    p.deleteProperty('HUELLAS_RESUMEN');
    return ['', 'Personas registradas en más de una campaña (aviso, sin datos personales):'].concat(pend.map(function (x) {
      return '- ' + x.tenantId + ' comparte ' + Object.keys(x.otras).map(function (t) { return x.otras[t] + ' con ' + t; }).join(', ');
    }));
  }

  return { procesar: procesar, resumenPendiente: resumenPendiente };
})();

function firmarTokenFirebase(uid, claims) {
  var p = PropertiesService.getScriptProperties();
  var email = p.getProperty('FIREBASE_SA_EMAIL');
  var clave = String(p.getProperty('FIREBASE_SA_KEY') || '').replace(/\\n/g, '\n');
  if (!email || !clave) throw new ErrorApp('SIN_FIREBASE', 'El proveedor no configuró Firebase (FIREBASE_SA_EMAIL / FIREBASE_SA_KEY)');
  var b64 = function (x) { return Utilities.base64EncodeWebSafe(x).replace(/=+$/, ''); };
  var ahora = Math.floor(Date.now() / 1000);
  var cab = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  var cuerpo = b64(JSON.stringify({
    iss: email, sub: email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: ahora, exp: ahora + 3600, uid: uid, claims: claims
  }));
  return cab + '.' + cuerpo + '.' + b64(Utilities.computeRsaSha256Signature(cab + '.' + cuerpo, clave));
}

function manejarMaestra(peticion) {
  try {
    Db._reiniciar();
    var f = ACCIONES_MAESTRA[peticion.accion];
    if (!f) throw new ErrorApp('NO_ACCION', 'Acción desconocida');
    return { ok: true, datos: f(peticion.datos || {}) };
  } catch (e) {
    if (e && e.name === 'ErrorApp') return { ok: false, codigo: e.codigo, mensaje: e.message };
    console.error(e && e.stack || e);
    return { ok: false, codigo: 'INTERNO', mensaje: 'Error interno', reintentar: true };
  }
}

function doPost(e) {
  var p;
  try { p = JSON.parse(e.postData.contents); } catch (err) { p = {}; }
  return ContentService.createTextOutput(JSON.stringify(manejarMaestra(p))).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  // Por GET solo se exponen consultas públicas (los secretos nunca deben viajar en la URL).
  var publicas = ['app.resolver', 'app.version'];
  var r = p.accion && publicas.indexOf(p.accion) >= 0 ? manejarMaestra({ accion: p.accion, datos: p })
    : { ok: true, servicio: 'central', version: MAESTRA.VERSION };
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}


