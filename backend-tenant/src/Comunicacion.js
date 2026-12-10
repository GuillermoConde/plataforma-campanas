var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : []; // registro diferido (ver Router.js)
/**
 * Comunicación interna (chat por jerarquía, entre pares, por ubicación) y
 * Marketing por WhatsApp/SMS gratuito (enlaces que abren la app del celular).
 *
 * El chat en tiempo real usa Firebase (Firestore, plan gratuito). Este
 * backend emite el token de acceso a Firebase con los "claims" de la campaña
 * y rol, que las reglas de seguridad de Firestore verifican. Si Firebase no
 * está configurado, el chat funciona sobre la hoja "Mensajes" (consulta
 * periódica, sin tiempo real).
 */
var Chat = (function () {

  function canales(ctx) {
    var u = ctx.usuario;
    var lista = [{ id: 'general', nombre: 'Comunicados de la coordinación', puedeEscribir: u.nivel <= 2, tipo: 'jerarquia' }];
    lista.push({ id: 'nivel_' + u.nivel, nombre: 'Pares: ' + u.rolNombre, puedeEscribir: true, tipo: 'pares' });
    if (u.superiorId) lista.push({ id: 'equipo_' + u.superiorId, nombre: 'Mi equipo (con mi superior)', puedeEscribir: true, tipo: 'equipo' });
    var tieneEquipo = Db.todos('Usuarios').some(function (x) { return x.superiorId === u.id && x.activo === true; });
    if (tieneEquipo) lista.push({ id: 'equipo_' + u.id, nombre: 'Equipo que coordino', puedeEscribir: true, tipo: 'equipo' });
    var zonas = {};
    Db.todos('Zonas').forEach(function (z) { zonas[z.id] = z.nombre; });
    var vis = Sesion.zonasVisibles(ctx);
    (vis === null ? Object.keys(zonas) : (u.zonaIds || [])).forEach(function (z) {
      if (zonas[z]) lista.push({ id: 'zona_' + z, nombre: 'Zona: ' + zonas[z], puedeEscribir: true, tipo: 'zona' });
    });
    return lista;
  }

  function puedeAcceder(ctx, canal, escribir) {
    if (/^dm_/.test(canal)) return canal.split('__').indexOf(ctx.usuario.id) >= 0 || canal.replace(/^dm_/, '').split('__').indexOf(ctx.usuario.id) >= 0;
    var c = canales(ctx).filter(function (x) { return x.id === canal; })[0];
    return !!c && (!escribir || c.puedeEscribir);
  }

  function canalDirecto(a, b) { return 'dm_' + [a, b].sort().join('__'); }

  /* ---------- Firebase: token personalizado ---------- */

  function claims(ctx) {
    return {
      t: PropertiesService.getScriptProperties().getProperty('TENANT_ID'),
      n: ctx.usuario.nivel, r: ctx.usuario.rol, l: ctx.usuario.id,
      s: ctx.usuario.superiorId || '', z: (ctx.usuario.zonaIds || []).slice(0, 20),
      d: Core.tienePermiso(ctx.usuario.permisos, 'diae', 'ver') || !!(ctx.registro && ctx.registro.puestoAsignado)
    };
  }

  /** Firma un custom token de Firebase (RS256) con la cuenta de servicio propia de la campaña. */
  function firmarTokenPropio(uid, c) {
    var p = PropertiesService.getScriptProperties();
    var email = p.getProperty('FIREBASE_SA_EMAIL');
    var clave = String(p.getProperty('FIREBASE_SA_KEY') || '').replace(/\\n/g, '\n');
    if (!email || !clave) throw new ErrorApp('SIN_FIREBASE', 'Faltan FIREBASE_SA_EMAIL / FIREBASE_SA_KEY en Propiedades del script');
    var ahora = Math.floor(Date.now() / 1000);
    var cab = Auth.b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    var cuerpo = Auth.b64url(JSON.stringify({
      iss: email, sub: email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: ahora, exp: ahora + 3600, uid: uid, claims: c
    }));
    var firma = Auth.b64url(Utilities.computeRsaSha256Signature(cab + '.' + cuerpo, clave));
    return cab + '.' + cuerpo + '.' + firma;
  }

  function tokenFirebase(ctx) {
    var conf = Conf.obtener().firebase || {};
    if (!conf.config || conf.modo === 'ninguno') return { disponible: false };
    var c = claims(ctx);
    var uid = c.t + ':' + ctx.usuario.id;
    var token = conf.modo === 'propio' ? firmarTokenPropio(uid, c) : Central.llamar('firebase.token', { uid: uid, claims: c }).token;
    return { disponible: true, token: token, uid: uid, tenant: c.t, config: conf.config, canales: canales(ctx) };
  }

  /* ---------- Respaldo sin Firebase (hoja Mensajes) ---------- */

  function enviar(ctx, d) {
    var texto = String(d.texto || '').trim().substring(0, 2000);
    if (!texto) throw new ErrorApp('VALIDACION', 'Mensaje vacío');
    var canal = d.canal || (d.para ? canalDirecto(ctx.usuario.id, d.para) : '');
    if (!puedeAcceder(ctx, canal, true)) throw new ErrorApp('PERMISO', 'No puede escribir en este canal');
    var m = { id: Db.nuevoId('msg'), canal: canal, autorId: ctx.usuario.id, autorNombre: ctx.usuario.nombre, texto: texto, destinatarios: null, creado: Db.ahora() };
    Db.insertar('Mensajes', m);
    return m;
  }

  function listar(ctx, d) {
    var canal = d.canal;
    if (!puedeAcceder(ctx, canal, false)) throw new ErrorApp('PERMISO', 'Sin acceso al canal');
    var desde = d.desde || '';
    return Db.todos('Mensajes').filter(function (m) { return m.canal === canal && m.creado > desde; }).slice(-200)
      .map(function (m) { return Db.publico('Mensajes', m); });
  }

  /** Destinatarios para un mensaje segmentado por ubicación (círculo en el mapa). */
  function destinatariosGeo(ctx, d) {
    if (ctx.usuario.nivel > 3) throw new ErrorApp('PERMISO', 'Solo coordinación puede enviar mensajes por ubicación');
    var radio = Math.min(Number(d.radio || 1000), 50000);
    var candidatos = Equipo.listarConUbicacion(ctx).map(function (u) { return { id: u.id, nombre: u.nombre, lat: Number(u.ubicacionLat), lng: Number(u.ubicacionLng) }; });
    var dentro = Core.dentroDeCirculo(candidatos, Number(d.lat), Number(d.lng), radio);
    return dentro.map(function (u) { return { id: u.id, nombre: u.nombre }; });
  }

  function enviarGeo(ctx, d) {
    var dest = destinatariosGeo(ctx, d);
    var texto = String(d.texto || '').trim().substring(0, 2000);
    if (!texto) throw new ErrorApp('VALIDACION', 'Mensaje vacío');
    var m = {
      id: Db.nuevoId('msg'), canal: 'geo', autorId: ctx.usuario.id, autorNombre: ctx.usuario.nombre, texto: texto,
      destinatarios: dest.map(function (x) { return x.id; }), creado: Db.ahora()
    };
    Db.insertar('Mensajes', m);
    return { id: m.id, registros: dest.length, destinatarios: dest };
  }

  function bandeja(ctx, d) {
    var desde = d && d.desde || '';
    return Db.todos('Mensajes').filter(function (m) {
      return m.canal === 'geo' && m.creado > desde && (m.destinatarios || []).indexOf(ctx.usuario.id) >= 0;
    }).slice(-100).map(function (m) { return Db.publico('Mensajes', m); });
  }

  return {
    canales: canales, tokenFirebase: tokenFirebase, enviar: enviar, listar: listar, destinatariosGeo: destinatariosGeo,
    enviarGeo: enviarGeo, bandeja: bandeja, canalDirecto: canalDirecto, puedeAcceder: puedeAcceder, firmarTokenPropio: firmarTokenPropio
  };
})();

var Marketing = (function () {

  function dentroDeHorario(conf, ahora) {
    var h = conf.opciones.horarioMarketing || {};
    if (!h.activo) return true;
    var d = ahora || new Date();
    var hora = Number(Utilities.formatDate(d, 'America/Bogota', 'H'));
    var dia = Utilities.formatDate(d, 'America/Bogota', 'u'); // 1=lunes ... 7=domingo
    if (dia === '7' && !h.domingos) return false;
    return hora >= Number(h.inicio) && hora < Number(h.fin);
  }

  function segmentados(ctx, segmento) {
    return Core.filtrarSegmento(Sesion.filtrarAlcance(ctx, Db.todos('Votantes')), segmento || {});
  }

  function previsualizar(ctx, d) {
    return { registros: segmentados(ctx, d.segmento).length };
  }

  /**
   * Genera (paginada) la lista de envío con enlaces wa.me / sms: listos para
   * pulsar "Enviar" desde el celular del líder. Cero costo de mensajería.
   */
  function generar(ctx, d) {
    if (['whatsapp', 'sms'].indexOf(d.canal) < 0) throw new ErrorApp('VALIDACION', 'Canal inválido');
    if (!String(d.plantilla || '').trim()) throw new ErrorApp('VALIDACION', 'Escriba el mensaje');
    var conf = Conf.obtener();
    if (!dentroDeHorario(conf)) throw new ErrorApp('HORARIO', 'Fuera del horario de envío configurado por la campaña');
    var lista = segmentados(ctx, d.segmento);
    var campanaId = d.campanaId;
    if (!campanaId) {
      campanaId = Db.nuevoId('mkt');
      Db.insertar('CampanasMarketing', {
        id: campanaId, nombre: String(d.nombre || 'Difusión ' + Db.ahora().substring(0, 10)).substring(0, 100), canal: d.canal,
        plantilla: String(d.plantilla).substring(0, 1000), segmento: d.segmento || {}, totalDestinatarios: lista.length,
        creadoPor: ctx.usuario.id, creado: Db.ahora()
      });
    }
    var pag = Core.paginar(lista, d.pagina, d.tamano || 50);
    var enviados = {};
    Db.buscarPor('EnviosMarketing', 'campanaId', campanaId).forEach(function (e) { enviados[e.votanteId] = true; });
    pag.campanaId = campanaId;
    pag.items = pag.items.map(function (p) {
      var texto = Core.construirMensaje(d.plantilla, p);
      return {
        votanteId: p.id, nombre: p.nombres + ' ' + p.apellidos, telefono: p.telefono, texto: texto,
        enlace: d.canal === 'whatsapp' ? Core.enlaceWhatsApp(p.telefono, texto) : Core.enlaceSMS(p.telefono, texto, d.plataforma),
        enviado: !!enviados[p.id]
      };
    });
    return pag;
  }

  function registrarEnvio(ctx, d) {
    Db.insertar('EnviosMarketing', { id: Db.nuevoId('env'), campanaId: d.campanaId, votanteId: d.votanteId, canal: d.canal || '', enviadoPor: ctx.usuario.id, fecha: Db.ahora() });
    return { ok: true };
  }

  function campanas(ctx) {
    var envios = {};
    Db.todos('EnviosMarketing').forEach(function (e) { envios[e.campanaId] = (envios[e.campanaId] || 0) + 1; });
    return Db.todos('CampanasMarketing').filter(function (c) { return ctx.usuario.nivel <= 2 || c.creadoPor === ctx.usuario.id; })
      .reverse().map(function (c) { var o = Db.publico('CampanasMarketing', c); o.enviados = envios[c.id] || 0; return o; });
  }

  return { previsualizar: previsualizar, generar: generar, registrarEnvio: registrarEnvio, campanas: campanas, dentroDeHorario: dentroDeHorario };
})();

MODULOS_API.push(function (R) {
  R.accion('chat.canales', { modulo: 'chat', permiso: 'ver', handler: Chat.canales });
  R.accion('chat.firebaseToken', { modulo: 'chat', permiso: 'ver', handler: Chat.tokenFirebase });
  R.accion('chat.enviar', { modulo: 'chat', permiso: 'crear', escritura: true, handler: Chat.enviar });
  R.accion('chat.listar', { modulo: 'chat', permiso: 'ver', handler: Chat.listar });
  R.accion('chat.destinatariosGeo', { modulo: 'chat', permiso: 'crear', auditar: 'consulta_ubicacion', handler: Chat.destinatariosGeo });
  R.accion('chat.enviarGeo', { modulo: 'chat', permiso: 'crear', escritura: true, auditar: 'comunicado', handler: Chat.enviarGeo });
  R.accion('chat.bandeja', { modulo: 'chat', permiso: 'ver', handler: Chat.bandeja });

  R.accion('marketing.previsualizar', { modulo: 'marketing', permiso: 'ver', handler: Marketing.previsualizar });
  R.accion('marketing.generar', {
    modulo: 'marketing', permiso: 'crear', auditar: 'consulta_telefonos', handler: Marketing.generar,
    detalleAuditoria: function (d, r) { return { campanaId: r.campanaId, canal: d.canal, segmento: d.segmento, pagina: r.pagina, total: r.total }; }
  });
  R.accion('marketing.registrarEnvio', { modulo: 'marketing', permiso: 'crear', escritura: true, handler: Marketing.registrarEnvio });
  R.accion('marketing.campanas', { modulo: 'marketing', permiso: 'ver', handler: Marketing.campanas });
});
