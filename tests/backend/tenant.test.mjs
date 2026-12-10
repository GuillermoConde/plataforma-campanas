/**
 * Pruebas de integración del backend de campaña (Apps Script simulado).
 * Cubren: instalación, sesión, jerarquía, alcance de datos, consentimiento
 * Ley 1581, auditoría con cadena de hashes, licencia, idempotencia offline,
 * Día E con foto en Drive por puesto/mesa, Habeas Data, marketing y Firebase.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crearEntorno } from './gas-mock.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '../..');
let E, api;
const estado = {};
const FOTO = 'data:image/jpeg;base64,' + Buffer.from('foto-e14-falsa').toString('base64');
const FIRMA = 'data:image/png;base64,' + Buffer.from('firma').toString('base64');

function llamar(accion, datos, token, extra = {}) {
  return E.contexto.Router.manejar(Object.assign({ accion, datos: datos || {}, token, dispositivo: 'prueba' }, extra));
}
// Ida y vuelta JSON: igual que por HTTP (y evita objetos de otro contexto vm).
function ok(r) { assert.equal(r.ok, true, JSON.stringify(r)); return JSON.parse(JSON.stringify(r.datos)); }
function falla(r, codigo) { assert.equal(r.ok, false, 'Se esperaba error ' + codigo); assert.equal(r.codigo, codigo, r.mensaje); return r; }
function filas(nombre) { return E.contexto.Db.todos(nombre); }
function reiniciarMemo() { E.contexto.Db._reiniciar(); E.contexto.Conf._reiniciar(); }

function consentimiento(extra = {}) {
  return Object.assign({ acepta: true, versionPolitica: '1.0', aceptaDatoSensible: true, aceptaComunicaciones: true }, extra);
}

async function iniciarSesion(identificador, clave) {
  const r = ok(llamar('auth.login', { identificador, clave }));
  if (!r.requiereCodigo) return r;
  return ok(llamar('auth.verificarCodigo', { desafio: r.desafio, codigo: ultimoCodigo(identificador) }));
}
function ultimoCodigo(email) {
  const c = E.correos.filter((x) => x.a === email).pop();
  return /(\d{6})/.exec(c.asunto)[1];
}

before(() => {
  E = crearEntorno({
    fetchHandler: (url, op) => {
      const p = JSON.parse(op.payload);
      if (p.accion === 'instancia.licencia') return { ok: true, datos: { vencimiento: '2099-12-31', diasGracia: 7, suspendida: false } };
      if (p.accion === 'instancia.registrarDespliegue') return { ok: true, datos: { codigoAcceso: 'ABC123' } };
      if (p.accion === 'firebase.token') return { ok: true, datos: { token: 'token-central' } };
      return { ok: true, datos: {} };
    }
  }).cargar(join(raiz, 'backend-tenant/src'));
  api = E.contexto;
  const r = api.instalarInstancia({ adminEmail: 'Admin@Campana.co', nombreCampana: 'Campaña Prueba', tenantId: 'prueba-x1', tenantSecreto: 's3cr3t', masterUrl: 'https://central' });
  estado.claveAdmin = r.claveTemporal;
});

test('instalación crea todas las pestañas, semillas y protege auditoría', () => {
  for (const n of Object.keys(api.ESQUEMA)) assert.ok(E.hoja(n), 'falta ' + n);
  assert.equal(filas('Roles').length, 7);
  assert.equal(filas('Afiliaciones').length, 5);
  assert.ok(E.hoja('Auditoria').getProtections().length === 1);
  assert.deepEqual(E.hoja('Auditoria').getProtections()[0].getEditors(), []);
  assert.ok(E.triggers.includes('tareaDiaria'));
  assert.ok(estado.claveAdmin && estado.claveAdmin.length === 8);
  // Reinstalar es idempotente y no cambia la clave del admin
  const r2 = api.instalarInstancia({ adminEmail: 'admin@campana.co' });
  assert.equal(r2.claveTemporal, null);
  assert.equal(filas('Usuarios').length, 1);
});

test('login: credenciales inválidas, bloqueo y cambio obligatorio de clave', async () => {
  falla(llamar('auth.login', { identificador: 'admin@campana.co', clave: 'mala' }), 'CREDENCIALES');
  const s = await iniciarSesion('admin@campana.co', estado.claveAdmin);
  assert.equal(s.debeCambiarClave, true);
  falla(llamar('votantes.listar', {}, s.token), 'DEBE_CAMBIAR_CLAVE');
  falla(llamar('auth.cambiarClave', { claveNueva: 'corta' }, s.token), 'CLAVE_DEBIL');
  const c = ok(llamar('auth.cambiarClave', { claveNueva: 'ClaveSegura2027' }, s.token));
  // El token anterior queda revocado
  falla(llamar('sesion.perfil', {}, s.token), 'SESION');
  estado.admin = c.token;
  const perfil = ok(llamar('sesion.perfil', {}, estado.admin));
  assert.equal(perfil.rol, 'ADMIN');
  assert.equal(perfil.nivel, 1);
});

test('verificación en dos pasos por correo para Coordinador General y Gerencia', () => {
  const r = ok(llamar('auth.login', { identificador: 'admin@campana.co', clave: 'ClaveSegura2027' }));
  assert.equal(r.requiereCodigo, true);
  assert.equal(r.token, undefined, 'sin código no hay sesión');
  assert.equal(r.destino, 'ad***@campana.co');
  falla(llamar('auth.verificarCodigo', { desafio: r.desafio, codigo: '000000' === ultimoCodigo('admin@campana.co') ? '111111' : '000000' }), 'CODIGO_INVALIDO');
  const s = ok(llamar('auth.verificarCodigo', { desafio: r.desafio, codigo: ultimoCodigo('admin@campana.co') }));
  assert.ok(s.token);
  falla(llamar('auth.verificarCodigo', { desafio: r.desafio, codigo: ultimoCodigo('admin@campana.co') }), 'CODIGO_VENCIDO'); // un solo uso
  // 5 intentos fallidos invalidan el desafío
  const r2 = ok(llamar('auth.login', { identificador: 'admin@campana.co', clave: 'ClaveSegura2027' }));
  const malo = ultimoCodigo('admin@campana.co') === '999999' ? '888888' : '999999';
  for (let i = 0; i < 4; i++) falla(llamar('auth.verificarCodigo', { desafio: r2.desafio, codigo: malo }), 'CODIGO_INVALIDO');
  falla(llamar('auth.verificarCodigo', { desafio: r2.desafio, codigo: malo }), 'CODIGO_VENCIDO');
  assert.ok(filas('Auditoria').some((a) => a.accion === 'login' && JSON.parse(a.detalle).dosPasos === true));
  // Gerencia exige correo
  falla(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'Gerente', telefono: '3009990000', rolCodigo: 'GERENCIA' }, estado.admin), 'VALIDACION');
});

test('token manipulado es rechazado', () => {
  const [carga, firma] = estado.admin.split('.');
  const falsa = Buffer.from(JSON.stringify({ u: 'otro', v: 0, e: Date.now() + 1e7 })).toString('base64url');
  falla(llamar('sesion.perfil', {}, falsa + '.' + firma), 'SESION');
  falla(llamar('sesion.perfil', {}, carga + '.xxx'), 'SESION');
});

async function crearUsuario(token, datos) {
  const r = ok(llamar('equipo.crear', { mayorDeEdad: true, ...datos }, token));
  const s = await iniciarSesion(datos.email || datos.telefono, r.claveTemporal);
  const c = ok(llamar('auth.cambiarClave', { claveNueva: 'Segura12345' }, s.token));
  return { id: r.usuario.id, token: c.token, enlace: r.enlaceWhatsApp };
}

test('jerarquía: zonas, coordinador, líderes, voluntarios y testigo', async () => {
  const z1 = ok(llamar('territorio.guardarZona', { nombre: 'Comuna 1', tipo: 'comuna', metaVotantes: 100 }, estado.admin));
  const z2 = ok(llamar('territorio.guardarZona', { nombre: 'Comuna 2', tipo: 'comuna', metaVotantes: 50 }, estado.admin));
  const b1 = ok(llamar('territorio.guardarZona', { nombre: 'Barrio Centro', tipo: 'barrio', padreId: z1.id }, estado.admin));
  estado.z1 = z1.id; estado.z2 = z2.id; estado.b1 = b1.id;
  ok(llamar('territorio.guardarPuesto', { codigo: '01-001', nombre: 'Colegio Central', lat: 4.6097, lng: -74.0817, mesas: 10, zonaId: z1.id }, estado.admin));
  estado.puesto = filas('Puestos')[0].id;

  estado.coord = await crearUsuario(estado.admin, { nombre: 'Coordinadora Z1', email: 'coord@x.co', rolCodigo: 'COORD_ZONA', zonaIds: [z1.id] });
  estado.lider = await crearUsuario(estado.coord.token, { nombre: 'Líder A', telefono: '3001234567', rolCodigo: 'LIDER' });
  estado.lider2 = await crearUsuario(estado.admin, { nombre: 'Líder B', telefono: '3007654321', rolCodigo: 'LIDER', zonaIds: [z2.id] });
  estado.vol = await crearUsuario(estado.lider.token, { nombre: 'Voluntario A1', telefono: '3110000001', rolCodigo: 'VOLUNTARIO' });
  estado.testigo = await crearUsuario(estado.admin, { nombre: 'Testigo 1', telefono: '3120000001', rolCodigo: 'TESTIGO' });
  assert.match(estado.lider.enlace, /^https:\/\/wa\.me\/573001234567\?text=/);

  // Un líder no puede crear coordinadores (nivel superior)
  falla(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'X', telefono: '3001111111', rolCodigo: 'COORD_ZONA' }, estado.lider.token), 'PERMISO');
  // Un voluntario no tiene permiso de crear usuarios
  falla(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'X', telefono: '3001111112', rolCodigo: 'VOLUNTARIO' }, estado.vol.token), 'PERMISO');
  // Correo duplicado
  falla(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'X', email: 'coord@x.co', rolCodigo: 'LIDER' }, estado.admin), 'DUPLICADO');
  // Ciclo en la jerarquía
  falla(llamar('equipo.editar', { id: estado.coord.id, superiorId: estado.vol.id }, estado.admin), 'VALIDACION');
  // Un voluntario o líder pertenece a UNA sola zona; un coordinador sí puede cubrir varias
  falla(llamar('equipo.crear', { nombre: 'Menor?', telefono: '3001111114', rolCodigo: 'VOLUNTARIO' }, estado.admin), 'VALIDACION');
  falla(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'Doble', telefono: '3001111113', rolCodigo: 'VOLUNTARIO', zonaIds: [z1.id, z2.id] }, estado.admin), 'VALIDACION');
  falla(llamar('equipo.editar', { id: estado.lider.id, zonaIds: [z1.id, z2.id] }, estado.admin), 'VALIDACION');
  ok(llamar('equipo.editar', { id: estado.coord.id, zonaIds: [z1.id, z2.id] }, estado.admin));
  ok(llamar('equipo.editar', { id: estado.coord.id, zonaIds: [z1.id] }, estado.admin));
});

test('Ley 1581: no se registra un votante sin autorización ni dato sensible sin autorización explícita', () => {
  const base = { cedula: '1.020.304.050', nombres: 'Ana', direccion: 'Calle 10 # 5-20', apellidos: 'Pérez', telefono: '300 555 1234', mesa: '3', puesto: '01-001', lat: 4.61, lng: -74.08 };
  let r = falla(llamar('votantes.crear', base, estado.vol.token), 'VALIDACION');
  assert.match(r.mensaje, /Ley 1581/);
  r = falla(llamar('votantes.crear', Object.assign({}, base, { afiliacion: 'PROPIA', consentimiento: consentimiento({ aceptaDatoSensible: false }) }), estado.vol.token), 'VALIDACION');
  assert.match(r.mensaje, /sensible/);
  assert.equal(filas('Votantes').length, 0);
  assert.equal(filas('Consentimientos').length, 0);
});

test('registro de votante con consentimiento, firma, GPS, puntos y auditoría', () => {
  const d = ok(llamar('votantes.crear', {
    cedula: '1.020.304.050', nombres: 'Ana', direccion: 'Calle 10 # 5-20', apellidos: 'Pérez', telefono: '300 555 1234', mesa: '3', puesto: '01-001',
    afiliacion: 'PROPIA', lat: 4.61, lng: -74.08, precisionGps: 12, consentimiento: consentimiento({ firma: FIRMA })
  }, estado.vol.token));
  const v = filas('Votantes')[0];
  assert.equal(v.cedula, '1020304050');
  assert.equal(v.telefono, '573005551234');
  assert.equal(v.zonaId, estado.z1, 'zona tomada del puesto');
  assert.equal(v.liderId, estado.lider.id, 'el líder del voluntario queda asignado');
  assert.equal(v.consentimientoId, d.consentimientoId);
  const c = filas('Consentimientos')[0];
  assert.equal(c.aceptaDatoSensible, true);
  assert.ok(c.firmaFileId && E.drive.archivos.get(c.firmaFileId).carpeta.nombre.startsWith('Consentimientos'));
  assert.match(c.hashEvidencia, /^[0-9a-f]{64}$/);
  assert.ok(filas('Puntos').some((p) => p.usuarioId === estado.vol.id && p.evento === 'registro_votante'));
  assert.ok(filas('Auditoria').some((a) => a.accion === 'votantes.crear' && a.usuarioId === estado.vol.id));
});

test('cédula duplicada es rechazada', () => {
  falla(llamar('votantes.crear', { cedula: '1020304050', nombres: 'Otra', direccion: 'Calle 10 # 5-20', apellidos: 'Persona', consentimiento: consentimiento() }, estado.lider2.token), 'DUPLICADO');
});

test('alcance de datos: propio, equipo, zona y todo', () => {
  ok(llamar('votantes.crear', { cedula: '79000111', nombres: 'Luis', direccion: 'Calle 10 # 5-20', apellidos: 'Gómez', telefono: '3009998877', zonaId: estado.z2, consentimiento: consentimiento({ aceptaDatoSensible: false }) }, estado.lider2.token));
  ok(llamar('votantes.crear', { cedula: '52000222', nombres: 'Marta', direccion: 'Calle 10 # 5-20', apellidos: 'Ruiz', zonaId: estado.b1, consentimiento: consentimiento({ aceptaComunicaciones: false }) }, estado.lider.token));
  const total = (t) => ok(llamar('votantes.listar', {}, t)).total;
  assert.equal(total(estado.vol.token), 1, 'voluntario: solo lo propio');
  assert.equal(total(estado.lider.token), 2, 'líder: su equipo');
  assert.equal(total(estado.lider2.token), 1);
  assert.equal(total(estado.coord.token), 2, 'coordinadora: su zona y sub-zonas');
  assert.equal(total(estado.admin), 3, 'admin: todo');
  const otro = filas('Votantes').find((v) => v.cedula === '79000111');
  falla(llamar('votantes.obtener', { id: otro.id }, estado.lider.token), 'NO_EXISTE');
  const b = ok(llamar('votantes.buscarCedula', { cedula: '79000111' }, estado.lider.token));
  assert.deepEqual(b, { existe: true, visible: false });
});

test('toda consulta de datos personales queda auditada', () => {
  const antes = filas('Auditoria').length;
  ok(llamar('votantes.listar', { texto: 'ana' }, estado.lider.token));
  reiniciarMemo();
  const nuevas = filas('Auditoria').slice(antes);
  assert.equal(nuevas.length, 1);
  assert.equal(nuevas[0].accion, 'votantes.listar');
  assert.equal(nuevas[0].registros, '1');
  assert.match(nuevas[0].detalle, /"texto":"ana"/);
});

test('exportación: permiso, archivo en Drive, marca de agua y auditoría', () => {
  falla(llamar('votantes.exportar', {}, estado.vol.token), 'PERMISO');
  const r = ok(llamar('votantes.exportar', {}, estado.admin));
  assert.equal(r.registros, 3);
  assert.match(r.csv, /EXPORTACIÓN AUDITADA/);
  assert.equal(E.drive.archivos.get(r.fileId).carpeta.nombre, 'Exportaciones auditadas');
  reiniciarMemo();
  const a = filas('Auditoria').filter((x) => x.accion === 'votantes.exportar');
  assert.equal(a.length, 1);
  assert.equal(a[0].registros, '3');
});

test('cadena de hashes de auditoría detecta alteraciones', () => {
  reiniciarMemo();
  assert.equal(api.Auditoria.verificar().integra, true);
  const h = E.hoja('Auditoria');
  const original = h.datos[3][5];
  h.datos[3][5] = 'accion_alterada';
  reiniciarMemo();
  const v = api.Auditoria.verificar();
  assert.equal(v.integra, false);
  assert.equal(v.fila, 4);
  h.datos[3][5] = original;
  // Borrar una fila intermedia también se detecta
  const borrada = h.datos.splice(5, 1)[0];
  reiniciarMemo();
  assert.equal(api.Auditoria.verificar().integra, false);
  h.datos.splice(5, 0, borrada);
  reiniciarMemo();
  assert.equal(api.Auditoria.verificar().integra, true);
});

test('inyección de fórmulas se neutraliza al escribir en Sheets', () => {
  ok(llamar('votantes.crear', { cedula: '1001001', nombres: '=IMPORTXML("http://x")', direccion: 'Calle 10 # 5-20', apellidos: '+Malicioso', consentimiento: consentimiento() }, estado.admin));
  const fila = E.hoja('Votantes').datos.find((f) => f[1] === '1001001');
  // En la hoja queda como texto (el apóstrofo inicial lo fuerza); nunca como fórmula ejecutable.
  assert.equal(fila[2], '=IMPORTXML("http://x")');
  assert.equal(api.Core.sanitizarCelda('=1+1'), "'=1+1");
});

test('conflicto de edición concurrente (versión) y edición válida', () => {
  const v = filas('Votantes').find((x) => x.cedula === '52000222');
  const r = ok(llamar('votantes.editar', { id: v.id, barrio: 'Centro', version: 1 }, estado.lider.token));
  assert.equal(r.version, 2);
  falla(llamar('votantes.editar', { id: v.id, barrio: 'Otro', version: 1 }, estado.lider.token), 'CONFLICTO');
});

test('idempotencia offline: el mismo clienteId no duplica', () => {
  const datos = { cedula: '1111222', nombres: 'Offline', direccion: 'Calle 1', apellidos: 'Uno', consentimiento: consentimiento() };
  const r1 = ok(llamar('votantes.crear', datos, estado.vol.token, { clienteId: 'cli-1' }));
  const r2 = ok(llamar('votantes.crear', datos, estado.vol.token, { clienteId: 'cli-1' }));
  assert.deepEqual(r1, r2);
  assert.equal(filas('Votantes').filter((v) => v.cedula === '1111222').length, 1);
});

test('lote de sincronización con errores individuales', () => {
  const r = ok(llamar('sync.lote', { items: [
    { clienteId: 'L1', accion: 'votantes.crear', datos: { cedula: '2222333', nombres: 'Lote', direccion: 'Calle 10 # 5-20', apellidos: 'Uno', consentimiento: consentimiento() } },
    { clienteId: 'L2', accion: 'votantes.crear', datos: { cedula: '12', nombres: 'Malo', direccion: 'Calle 10 # 5-20', apellidos: 'X', consentimiento: consentimiento() } },
    { clienteId: 'L3', accion: 'config.guardarModulos', datos: { modulos: {} } }
  ] }, estado.vol.token));
  assert.equal(r[0].ok, true);
  assert.equal(r[1].ok, false); assert.equal(r[1].codigo, 'VALIDACION'); assert.equal(r[1].reintentar, false);
  assert.equal(r[2].codigo, 'PERMISO');
});

test('módulos deshabilitados por el Coordinador General', () => {
  ok(llamar('config.guardarModulos', { modulos: { donantes: false, auditoria: false } }, estado.admin));
  falla(llamar('donantes.listar', {}, estado.admin), 'MODULO_INACTIVO');
  // Los módulos obligatorios (auditoría, habeas) no se pueden apagar
  ok(llamar('auditoria.listar', {}, estado.admin));
  ok(llamar('config.guardarModulos', { modulos: {} }, estado.admin));
  ok(llamar('donantes.listar', {}, estado.admin));
});

test('territorio: tareas, aprobación con puntos e insignias, avance por zona', () => {
  const t = ok(llamar('tareas.crear', { titulo: 'Puerta a puerta', asignadoA: [estado.vol.id], puntos: 40, zonaId: estado.z1 }, estado.lider.token));
  falla(llamar('tareas.crear', { titulo: 'X', asignadoA: [estado.lider2.id] }, estado.lider.token), 'PERMISO');
  ok(llamar('tareas.reportar', { id: t.ids[0], evidencia: '20 casas' }, estado.vol.token));
  falla(llamar('tareas.revisar', { id: t.ids[0], aprobar: true }, estado.vol.token), 'PERMISO');
  ok(llamar('tareas.revisar', { id: t.ids[0], aprobar: true }, estado.lider.token));
  const pts = filas('Puntos').filter((p) => p.usuarioId === estado.vol.id && p.evento === 'tarea_cumplida');
  assert.equal(Number(pts[0].puntos), 40);
  const av = ok(llamar('territorio.avance', {}, estado.admin));
  const z1 = av.find((z) => z.zonaId === estado.z1);
  assert.equal(z1.meta, 100);
  const resumen = ok(llamar('gamificacion.miResumen', {}, estado.vol.token));
  assert.ok(resumen.metricas.puntos >= 50);
  const rk = ok(llamar('gamificacion.ranking', {}, estado.admin));
  assert.equal(rk[0].posicion, 1);
});

test('marketing: franja horaria activa por defecto (7:00 a 19:00, sin domingos, hora de Colombia)', () => {
  const conf = api.Conf.obtener();
  assert.equal(conf.opciones.horarioMarketing.activo, true);
  const domingo10am = new Date('2026-12-13T15:00:00Z'); // 10:00 en Bogotá
  const lunes8pm = new Date('2026-12-14T01:00:00Z');    // domingo 20:00 en Bogotá
  const lunes9am = new Date('2026-12-14T14:00:00Z');
  assert.equal(api.Marketing.dentroDeHorario(conf, domingo10am), false);
  assert.equal(api.Marketing.dentroDeHorario(conf, lunes8pm), false);
  assert.equal(api.Marketing.dentroDeHorario(conf, lunes9am), true);
  // El resto de pruebas de marketing no dependen de la hora a la que se ejecutan
  const op = conf.opciones; op.horarioMarketing = Object.assign({}, op.horarioMarketing, { activo: false });
  api.Conf.guardar('opciones', op, null);
});

test('marketing: solo destinatarios que autorizaron comunicaciones, enlaces wa.me y sms', () => {
  const r = ok(llamar('marketing.generar', { canal: 'whatsapp', plantilla: 'Hola {primerNombre}, tu mesa es {mesa}', segmento: {} }, estado.admin));
  assert.ok(r.items.every((i) => i.enlace.startsWith('https://wa.me/57')));
  assert.ok(!r.items.some((i) => i.nombre.startsWith('Marta')), 'Marta no autorizó comunicaciones');
  const ana = r.items.find((i) => i.nombre.startsWith('Ana'));
  assert.equal(ana.texto, 'Hola Ana, tu mesa es 3');
  const sms = ok(llamar('marketing.generar', { canal: 'sms', plantilla: 'Hola', segmento: {}, plataforma: 'ios', campanaId: r.campanaId }, estado.admin));
  assert.match(sms.items[0].enlace, /^sms:\+57\d{10}&body=Hola$/);
});

test('Día E: check-in GPS dentro/fuera del radio, acta E-14 con foto por puesto/mesa y consolidado', () => {
  ok(llamar('config.guardarCandidatoTarjeton', { codigo: 'C1', nombre: 'Nuestro candidato', esPropio: true, orden: 1 }, estado.admin));
  ok(llamar('config.guardarCandidatoTarjeton', { codigo: 'C2', nombre: 'Rival', orden: 2 }, estado.admin));
  ok(llamar('diae.asignarTestigo', { usuarioId: estado.testigo.id, puestoId: estado.puesto, mesas: [3, 4] }, estado.admin));
  const lejos = ok(llamar('diae.checkin', { lat: 4.70, lng: -74.08, precision: 10 }, estado.testigo.token));
  assert.equal(lejos.valido, false);
  const cerca = ok(llamar('diae.checkin', { lat: 4.6099, lng: -74.0815, precision: 10 }, estado.testigo.token));
  assert.equal(cerca.valido, true);

  falla(llamar('diae.guardarActa', { puestoId: estado.puesto, mesa: 7, votosUrna: 0 }, estado.testigo.token), 'PERMISO');
  const acta = { puestoId: estado.puesto, mesa: 3, sufragantes: 300, votosUrna: 280, votos: { C1: 150, C2: 100 }, blanco: 10, nulos: 15, noMarcados: 5, fotoBase64: FOTO };
  const r = ok(llamar('diae.guardarActa', acta, estado.testigo.token, { clienteId: 'acta-3' }));
  assert.equal(r.valida, true);
  const a = filas('Actas')[0];
  const archivo = E.drive.archivos.get(a.fotoFileId);
  assert.equal(archivo.carpeta.ruta(), 'Campaña - Archivos/Día E - Formularios E-14/01-001 - Colegio Central/Mesa 3');
  // Acta con suma inconsistente se guarda marcada como inválida (para reclamación)
  const mala = ok(llamar('diae.guardarActa', Object.assign({}, acta, { mesa: 4, votosUrna: 999, fotoBase64: undefined }), estado.testigo.token));
  assert.equal(mala.valida, false);
  const c = ok(llamar('diae.consolidado', {}, estado.admin));
  assert.equal(c.consolidado.mesas, 2);
  assert.equal(c.consolidado.totales.C1, 300);
  assert.equal(c.testigos.conCheckin, 1);
  assert.equal(c.totalMesas, 10);
});

test('Día E: varias corporaciones, testigo de cualquier rol, doble digitación y resolución', () => {
  // Jornada con Alcaldía y Concejo; sin corporación no se puede escoger por defecto
  ok(llamar('diae.configurar', { corporaciones: ['CONCEJO', 'ALCALDIA'], dobleDigitacion: true }, estado.admin));
  ok(llamar('config.guardarCandidatoTarjeton', { codigo: 'A1', nombre: 'Alcalde propio', esPropio: true, orden: 1, corporacion: 'ALCALDIA' }, estado.admin));
  ok(llamar('config.guardarCandidatoTarjeton', { codigo: 'A2', nombre: 'Alcalde rival', orden: 2, corporacion: 'ALCALDIA' }, estado.admin));
  falla(llamar('config.guardarCandidatoTarjeton', { codigo: 'A1', nombre: 'Repetido', corporacion: 'CONCEJO' }, estado.admin), 'DUPLICADO');
  const asig = ok(llamar('diae.misAsignaciones', {}, estado.testigo.token));
  assert.deepEqual(asig.corporaciones.map((c) => [c.codigo, c.candidatos.map((x) => x.codigo)]), [['CONCEJO', ['C1', 'C2']], ['ALCALDIA', ['A1', 'A2']]]);

  // Un VOLUNTARIO (rol sin permisos de Día E) puede ser testigo si tiene puesto asignado
  falla(llamar('diae.misAsignaciones', {}, estado.vol.token), 'PERMISO');
  ok(llamar('diae.asignarTestigo', { usuarioId: estado.vol.id, puestoId: estado.puesto, mesas: [5] }, estado.admin));
  ok(llamar('diae.misAsignaciones', {}, estado.vol.token));
  ok(llamar('diae.asignarTestigo', { usuarioId: estado.testigo.id, puestoId: estado.puesto, mesas: [5] }, estado.admin));

  const acta = { puestoId: estado.puesto, mesa: 5, sufragantes: 200, votosUrna: 200, votos: { A1: 120, A2: 70 }, blanco: 5, nulos: 3, noMarcados: 2 };
  falla(llamar('diae.guardarActa', acta, estado.vol.token), 'VALIDACION'); // falta la corporación
  falla(llamar('diae.guardarActa', Object.assign({ corporacion: 'SENADO' }, acta), estado.vol.token), 'VALIDACION'); // no activa
  const d1 = ok(llamar('diae.guardarActa', Object.assign({ corporacion: 'ALCALDIA', fotoBase64: FOTO }, acta), estado.vol.token));
  assert.equal(d1.digitacion, 1);
  const foto = E.drive.archivos.get(filas('Actas').find((a) => a.id === d1.id).fotoFileId);
  assert.match(foto.nombre, /^E14_ALCALDIA_01-001_mesa5_/);
  // Segunda digitación distinta: la mesa no suma y aparece como discrepancia
  const d2 = ok(llamar('diae.guardarActa', Object.assign({ corporacion: 'ALCALDIA' }, acta, { votos: { A1: 110, A2: 80 } }), estado.testigo.token));
  assert.equal(d2.digitacion, 2);
  assert.equal(d2.coincideConOtraDigitacion, false);
  assert.deepEqual(d2.camposDiferentes, ['A1', 'A2']);
  falla(llamar('diae.guardarActa', Object.assign({ corporacion: 'ALCALDIA' }, acta), estado.lider.token), 'PERMISO');
  let c = ok(llamar('diae.consolidado', {}, estado.admin));
  let alc = c.corporaciones.find((x) => x.codigo === 'ALCALDIA');
  assert.equal(alc.consolidado.mesas, 0);
  assert.equal(alc.discrepancias.length, 1);
  assert.equal(alc.discrepancias[0].puestoNombre, 'Colegio Central');
  assert.equal(c.corporaciones.find((x) => x.codigo === 'CONCEJO').consolidado.mesas, 2, 'el Concejo conserva sus actas (registros anteriores sin corporación)');
  // El coordinador resuelve: vale la primera digitación
  ok(llamar('diae.resolverDiscrepancia', { actaId: d1.id, motivo: 'Se verificó la foto' }, estado.admin));
  c = ok(llamar('diae.consolidado', {}, estado.admin));
  alc = c.corporaciones.find((x) => x.codigo === 'ALCALDIA');
  assert.equal(alc.consolidado.totales.A1, 120);
  assert.equal(alc.discrepancias.length, 0);
  assert.ok(c.testigos.total >= 2, 'el voluntario asignado cuenta como testigo');
});

test('Día E: simulacro separado y borrable, preconteo oficial y E-14 compartido con el abogado', () => {
  ok(llamar('diae.configurar', { simulacro: true, dobleDigitacion: false }, estado.admin));
  const puntosAntes = filas('Puntos').length;
  const sim = ok(llamar('diae.guardarActa', { corporacion: 'CONCEJO', puestoId: estado.puesto, mesa: 6, votosUrna: 10, votos: { C1: 10, C2: 0 }, fotoBase64: FOTO }, estado.admin));
  assert.equal(sim.simulacro, true);
  assert.equal(filas('Puntos').length, puntosAntes, 'el simulacro no da puntos');
  let c = ok(llamar('diae.consolidado', {}, estado.admin));
  assert.equal(c.simulacro, true);
  assert.equal(c.corporaciones.find((x) => x.codigo === 'CONCEJO').consolidado.mesas, 1, 'en simulacro solo se ven datos de práctica');
  falla(llamar('diae.borrarSimulacro', { confirmacion: 'si' }, estado.admin), 'VALIDACION');
  const b = ok(llamar('diae.borrarSimulacro', { confirmacion: 'BORRAR SIMULACRO' }, estado.admin));
  assert.equal(b.actas, 1);
  assert.equal(b.fotos, true);
  assert.ok(!filas('Actas').some((a) => a.simulacro === true));
  ok(llamar('diae.configurar', { simulacro: false }, estado.admin));
  c = ok(llamar('diae.consolidado', {}, estado.admin));
  assert.equal(c.corporaciones.find((x) => x.codigo === 'CONCEJO').consolidado.mesas, 2, 'los datos reales siguen intactos');

  // Preconteo: archivo oficial con nombres/códigos y puesto por código
  const pre = ok(llamar('diae.cargarPreconteo', { corporacion: 'CONCEJO', filas: [
    { puesto: '01-001', mesa: '3', candidato: 'Nuestro candidato', votos: 148 },
    { puesto: '01-001', mesa: '3', candidato: 'C2', votos: 100 },
    { puesto: '01-001', mesa: '3', candidato: 'Votos en blanco', votos: 10 },
    { puesto: '99-999', mesa: '1', candidato: 'C1', votos: 5 },
    { puesto: '01-001', mesa: '3', candidato: 'Desconocido', votos: 1 }
  ] }, estado.admin));
  assert.equal(pre.cargadas, 3);
  assert.equal(pre.sinPuesto, 1);
  assert.deepEqual(pre.candidatosNoReconocidos, ['Desconocido']);
  const cmp = ok(llamar('diae.compararPreconteo', { corporacion: 'CONCEJO' }, estado.admin));
  const m3 = cmp.mesas.find((m) => m.mesa === '3');
  assert.ok(m3.diferencias.some((d) => d.candidato === 'C1' && d.nuestro === 150 && d.oficial === 148));
  assert.equal(m3.puestoNombre, '01-001 - Colegio Central');

  // Compartir la carpeta de E-14 con el abogado (y retirarlo)
  const sh = ok(llamar('diae.configurar', { compartirE14: { activo: true, correos: ['abogado@campana.co', 'malo'] } }, estado.admin));
  assert.deepEqual(sh.compartirE14.correos, ['abogado@campana.co']);
  const carpetaE14 = E.drive.carpetas.get(E.props.get('CARPETA_E14'));
  assert.deepEqual(carpetaE14.lectores, ['abogado@campana.co']);
  ok(llamar('diae.configurar', { compartirE14: { activo: false, correos: ['abogado@campana.co'] } }, estado.admin));
  assert.deepEqual(carpetaE14.lectores, []);
  assert.ok(filas('Auditoria').some((a) => a.accion === 'diae.configurar'));
  ok(llamar('diae.configurar', { corporaciones: ['CONCEJO'] }, estado.admin));
});

test('Habeas Data: radicar, consultar titular y suprimir (anonimiza)', () => {
  const s = ok(llamar('habeas.radicar', { tipo: 'supresion', documento: '1020304050', nombre: 'Ana', contacto: 'ana@x.co' }, estado.admin));
  assert.match(s.fechaLimite, /^\d{4}-\d{2}-\d{2}$/);
  const datos = ok(llamar('habeas.datosTitular', { documento: '1020304050' }, estado.admin));
  assert.equal(datos.votantes.length, 1);
  const r = ok(llamar('habeas.suprimir', { documento: '1020304050', solicitudId: s.id }, estado.admin));
  assert.equal(r.registros, 1);
  reiniciarMemo();
  const v = filas('Votantes').find((x) => x.estado === 'suprimido');
  assert.equal(v.nombres, '');
  assert.match(v.cedula, /^SUPRIMIDO-/);
  assert.equal(filas('Consentimientos').find((c) => c.titularDocumento === '1020304050').revocado, true);
  assert.equal(filas('SolicitudesHabeas')[0].estado, 'resuelta');
  // Página pública con límite por documento
  ok(llamar('habeas.radicarPublica', { tipo: 'consulta', documento: '79000111', contacto: '3009998877' }));
  falla(llamar('habeas.radicarPublica', { tipo: 'consulta', documento: '79000111', contacto: '3009998877' }), 'LIMITE');
});

test('licencia vencida: solo lectura, pero exportar y Habeas siguen disponibles', () => {
  api.Conf.guardar('licencia', { vencimiento: '2020-01-01', diasGracia: 7 }, null);
  falla(llamar('votantes.crear', { cedula: '3334445', nombres: 'A', direccion: 'Calle 10 # 5-20', apellidos: 'B', consentimiento: consentimiento() }, estado.admin), 'LICENCIA');
  ok(llamar('votantes.listar', {}, estado.admin));
  ok(llamar('votantes.exportar', {}, estado.admin));
  ok(llamar('habeas.radicar', { tipo: 'consulta', documento: '52000222', contacto: 'x' }, estado.admin));
  assert.equal(ok(llamar('config.publica')).licencia.estado, 'vencida');
  // La revisión diaria contra la hoja maestra restablece la vigencia
  api.Licencia.revisar();
  ok(llamar('votantes.crear', { cedula: '3334445', nombres: 'A', direccion: 'Calle 10 # 5-20', apellidos: 'B', consentimiento: consentimiento() }, estado.admin));
});

test('mapa: puntos sin identidad, colores por afiliación y marcadores anónimos', () => {
  ok(llamar('mapa.puntoAfinidad', { lat: 4.62, lng: -74.07, afiliacion: 'OTRA' }, estado.lider.token));
  const m = ok(llamar('mapa.puntos', {}, estado.admin));
  assert.ok(m.puntos.every((p) => p.length === 4 && typeof p[0] === 'number'));
  assert.equal(m.anonimos.length, 1);
  assert.ok(!JSON.stringify(m.puntos).includes('Ana'));
});

test('chat: canales por jerarquía, permisos de escritura y mensajes por ubicación', () => {
  const canalesVol = ok(llamar('chat.canales', {}, estado.vol.token));
  assert.ok(canalesVol.find((c) => c.id === 'general' && c.puedeEscribir === false));
  assert.ok(canalesVol.find((c) => c.id === 'equipo_' + estado.lider.id));
  falla(llamar('chat.enviar', { canal: 'general', texto: 'hola' }, estado.vol.token), 'PERMISO');
  ok(llamar('chat.enviar', { canal: 'general', texto: 'Convocatoria sábado 8am' }, estado.admin));
  assert.equal(ok(llamar('chat.listar', { canal: 'general' }, estado.vol.token)).length, 1);
  // Ubicación: solo usuarios que autorizaron compartirla
  ok(llamar('sesion.aceptarPolitica', { version: '1.0', compartirUbicacion: true }, estado.vol.token));
  ok(llamar('sesion.ubicacion', { lat: 4.6100, lng: -74.0820 }, estado.vol.token));
  const r = ok(llamar('chat.enviarGeo', { lat: 4.61, lng: -74.082, radio: 500, texto: 'Apoyo en el puesto' }, estado.coord.token));
  assert.deepEqual(r.destinatarios.map((d) => d.id), [estado.vol.id]);
  assert.equal(ok(llamar('chat.bandeja', {}, estado.vol.token)).length, 1);
  falla(llamar('chat.enviarGeo', { lat: 4.61, lng: -74.08, texto: 'x' }, estado.lider.token), 'PERMISO');
});

test('Firebase modo propio: token RS256 verificable con claims de campaña', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  E.props.set('FIREBASE_SA_EMAIL', 'sa@proyecto.iam.gserviceaccount.com');
  E.props.set('FIREBASE_SA_KEY', privateKey.replace(/\n/g, '\\n'));
  ok(llamar('config.guardarFirebase', { modo: 'propio', config: { projectId: 'p' } }, estado.admin));
  const t = ok(llamar('chat.firebaseToken', {}, estado.lider.token));
  const [h, c, f] = t.token.split('.');
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), publicKey, Buffer.from(f, 'base64url')));
  const carga = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.equal(carga.uid, 'prueba-x1:' + estado.lider.id);
  assert.equal(carga.claims.t, 'prueba-x1');
  assert.equal(carga.claims.n, 4);
  ok(llamar('config.guardarFirebase', { modo: 'central', config: { projectId: 'p' } }, estado.admin));
  assert.equal(ok(llamar('chat.firebaseToken', {}, estado.lider.token)).token, 'token-central');
});

test('donantes y recaudación: segmentación, tope y metas', () => {
  ok(llamar('config.guardarOpciones', { topeAporteIndividual: 2000000 }, estado.admin));
  const d = ok(llamar('donantes.guardar', { tipoPersona: 'natural', documento: '80123456', nombre: 'Donante Uno', consentimiento: consentimiento() }, estado.admin));
  const a1 = ok(llamar('recaudacion.registrarAporte', { donanteId: d.id, tipo: 'dinero', valor: 1500000 }, estado.admin));
  assert.equal(a1.alertaTope, null);
  const a2 = ok(llamar('recaudacion.registrarAporte', { donanteId: d.id, tipo: 'especie', valor: 600000 }, estado.admin));
  assert.match(a2.alertaTope, /tope/);
  ok(llamar('recaudacion.guardarMeta', { nombre: 'Meta total', valorMeta: 10000000 }, estado.admin));
  const r = ok(llamar('recaudacion.resumen', {}, estado.admin));
  assert.equal(r.total, 2100000);
  assert.equal(r.metas[0].porcentaje, 21);
  assert.equal(r.porSegmento.medio, 1);
  falla(llamar('recaudacion.resumen', {}, estado.lider.token), 'PERMISO');
});

test('eventos: convocatoria segmentada y asistencia por cédula', () => {
  const e = ok(llamar('eventos.guardar', { titulo: 'Reunión barrial', fechaInicio: '2027-02-01T18:00', lugar: 'Salón comunal' }, estado.admin));
  const c = ok(llamar('eventos.convocar', { eventoId: e.id, segmento: {} }, estado.admin));
  assert.ok(c.registros >= 1);
  const a = ok(llamar('eventos.asistencia', { eventoId: e.id, documento: '79000111' }, estado.coord.token));
  assert.equal(a.esVotanteRegistrado, true);
  const ev = ok(llamar('eventos.listar', {}, estado.admin)).find((x) => x.id === e.id);
  assert.ok(ev.resumen.asistentes >= 1);
});

test('roles personalizados y lista de acciones protegidas', () => {
  ok(llamar('roles.guardar', { codigo: 'analista', nombre: 'Analista', nivel: 3, alcance: 'todo', permisos: ['analisis.ver', 'mapa.ver', 'x.y', '*'] }, estado.admin));
  const rol = filas('Roles').find((r) => r.codigo === 'ANALISTA');
  assert.deepEqual(rol.permisos, ['analisis.ver', 'mapa.ver'], 'permisos inválidos y comodín total se descartan');
  falla(llamar('roles.guardar', { codigo: 'ADMIN', nombre: 'x', nivel: 2, alcance: 'todo' }, estado.admin), 'VALIDACION');
  // Toda acción no pública declara módulo y permiso; las que devuelven datos personales se auditan
  for (const n of api.Router.lista()) {
    const def = api.Router.definicion(n);
    if (!def.publica) assert.ok(def.modulo && def.permiso, n);
  }
  for (const n of ['votantes.listar', 'votantes.obtener', 'votantes.buscarCedula', 'votantes.exportar', 'contactos.listar', 'donantes.listar', 'mapa.puntos', 'marketing.generar', 'habeas.datosTitular', 'equipo.listar']) {
    assert.ok(api.Router.definicion(n).auditar, n + ' debe auditarse');
  }
});
