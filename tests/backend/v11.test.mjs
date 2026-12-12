/**
 * Pruebas de integración de la versión 1.1: dos campañas reales contra el servidor central real.
 *  - Aviso al proveedor de personas registradas en varias campañas (sin revelar la cédula)
 *  - Respaldo semanal, archivo anual de la auditoría y política de retención
 *  - Base dividida por municipio
 *  - Ranking entre equipos, verificación de puesto
 *  - Panel web del proveedor
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crearEntorno } from './gas-mock.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '../..');
const jr = (x) => JSON.parse(JSON.stringify(x));
let M, A, B;

function nuevaCampana(nombre, email) {
  const alta = M.contexto.crearCampana({ nombreCampana: nombre, candidato: nombre, adminEmail: email, meses: 12, valorPagado: 2500000 });
  const E = crearEntorno({ fetchHandler: (url, op) => jr(M.contexto.manejarMaestra(JSON.parse(op.payload))) }).cargar(join(raiz, 'backend-tenant/src'));
  const inst = E.contexto.instalarInstancia({ adminEmail: email, nombreCampana: nombre, tenantId: alta.tenantId, tenantSecreto: alta.secreto, masterUrl: 'https://central' });
  E.contexto.Licencia.revisar();
  const llamar = (accion, datos, token) => jr(E.contexto.Router.manejar({ accion, datos: datos || {}, token, dispositivo: 'prueba' }));
  const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.datos; };
  // Ingreso con verificación en dos pasos
  let r = ok(llamar('auth.login', { identificador: email, clave: inst.claveTemporal }));
  const codigo = /(\d{6})/.exec(E.correos.filter((c) => c.a === email).pop().asunto)[1];
  r = ok(llamar('auth.verificarCodigo', { desafio: r.desafio, codigo }));
  const token = ok(llamar('auth.cambiarClave', { claveNueva: 'ClaveSegura2027' }, r.token)).token;
  return { E, alta, llamar, ok, token, filas: (t) => E.contexto.Db.todos(t) };
}

const cons = { acepta: true, versionPolitica: '1.0', aceptaDatoSensible: false, aceptaComunicaciones: true };
const votante = (cedula, extra = {}) => Object.assign({ cedula, nombres: 'Persona', apellidos: cedula, direccion: 'Calle 1', consentimiento: cons }, extra);

before(() => {
  M = crearEntorno().cargar(join(raiz, 'backend-master/src'));
  M.contexto.instalarMaestra();
  A = nuevaCampana('Campaña Alfa', 'alfa@x.co');
  B = nuevaCampana('Campaña Beta', 'beta@x.co');
});

test('personas en varias campañas: el proveedor recibe solo huellas y un aviso agregado', () => {
  for (const c of ['1010101010', '2020202020', '3030303030']) A.ok(A.llamar('votantes.crear', votante(c), A.token));
  for (const c of ['2020202020', '3030303030', '4040404040']) B.ok(B.llamar('votantes.crear', votante(c), B.token));
  assert.ok(A.E.props.get('HUELLA_PIMIENTA'), 'la pimienta llega con la licencia');
  assert.deepEqual(jr(A.E.contexto.Huellas.enviar()), { enviadas: 3, retiradas: 0 });
  assert.deepEqual(jr(B.E.contexto.Huellas.enviar()), { enviadas: 3, retiradas: 0 });
  assert.equal(B.E.contexto.Huellas.enviar().enviadas, 0, 'no reenvía lo ya enviado');

  // Lo que guarda el proveedor: ninguna cédula, solo huellas de 32 caracteres
  const archivos = [...M.drive.archivos.values()].filter((a) => /^h_[0-9a-f]{2}\.json$/.test(a.nombre));
  const contenido = archivos.map((a) => a.bytes.toString('utf8')).join('');
  assert.ok(!/1010101010|2020202020|3030303030|4040404040/.test(contenido), 'el proveedor nunca recibe cédulas');
  const evento = M.contexto.Db.todos('Eventos').find((e) => e.evento === 'cedulas_en_varias_campanas');
  assert.deepEqual(JSON.parse(evento.detalle), { otras: { [A.alta.tenantId]: 2 }, total: 2 });
  // El correo diario del proveedor incluye el aviso
  M.contexto.revisarVencimientos();
  const correo = M.correos.find((c) => c.asunto === 'Resumen diario de la plataforma');
  assert.match(correo.cuerpo, new RegExp(B.alta.tenantId + ' comparte 2 con ' + A.alta.tenantId));

  // Supresión (Habeas Data) retira la huella en el siguiente envío
  B.ok(B.llamar('habeas.suprimir', { documento: '2020202020' }, B.token));
  assert.deepEqual(jr(B.E.contexto.Huellas.enviar()), { enviadas: 0, retiradas: 1 });
});

test('respaldo semanal: copia en el Drive del candidato y conserva las últimas 8', () => {
  const { E } = A;
  assert.ok(E.triggers.includes('respaldoSemanal'));
  for (let i = 0; i < 10; i++) E.contexto.Mantenimiento.respaldar();
  const carpeta = E.drive.carpetas.get(E.props.get('CARPETA_RESPALDOS'));
  assert.equal(carpeta.ruta(), 'Campaña - Archivos/Respaldos semanales');
  assert.equal(carpeta.archivos.filter((a) => !a.papelera).length, 8);
  assert.equal(carpeta.archivos.filter((a) => a.papelera).length, 2);
});

test('archivo anual de la auditoría: libro protegido por año y la cadena sigue íntegra', () => {
  const { E, ok, llamar, token } = A;
  const Db = E.contexto.Db;
  // Simula filas del año anterior reescribiendo la fecha y recalculando la cadena completa
  const filas = Db.todos('Auditoria').map((f) => Object.assign({}, f));
  let previo = 'GENESIS';
  filas.forEach((f, i) => {
    if (i < 5) f.fecha = '2025-12-0' + (i + 1) + 'T10:00:00.000Z';
    f.hashPrevio = previo;
    f.hash = E.contexto.Auditoria.sha256Hex([f.id, f.fecha, f.usuarioId, f.email, f.rol, f.accion, f.modulo, f.detalle, f.registros, f.dispositivo, f.hashPrevio].join('|'));
    previo = f.hash;
  });
  Db.reemplazarTodo('Auditoria', filas);
  E.props.set('AUDITORIA_ULTIMO_HASH', previo);
  assert.equal(ok(llamar('auditoria.verificar', {}, token)).integra, true);

  const r = jr(E.contexto.Mantenimiento.archivarAuditoria(new Date('2026-12-10T12:00:00Z')));
  assert.equal(r.archivadas, 5);
  assert.deepEqual(r.anios, ['2025']);
  const libro = [...E.libros.values()].find((l) => l.getSheetByName('Auditoria') && l !== E.libroActivo);
  assert.equal(libro.getSheetByName('Auditoria').getLastRow(), 6);
  assert.deepEqual(libro.getSheetByName('Auditoria').getProtections()[0].getEditors(), []);
  assert.ok(!Db.todos('Auditoria').some((f) => f.fecha.startsWith('2025')));
  assert.equal(ok(llamar('auditoria.verificar', {}, token)).integra, true, 'la cadena continúa desde el último hash archivado');
  assert.equal(E.contexto.Mantenimiento.archivarAuditoria(new Date('2026-12-10T12:00:00Z')).archivadas, 0);
});

test('política de retención: avisos 30/7/1 días y anonimización masiva al vencer', () => {
  const { E, ok, llamar, token, filas } = A;
  ok(llamar('config.guardarCampana', { campana: { nombre: 'Campaña Alfa', eleccion: '2026-10-25' } }, token));
  ok(llamar('contactos.guardar', { nombres: 'Vecino', apellidos: 'Aliado', documento: '5050505050', telefono: '3001112233', tipo: 'voluntario', consentimiento: cons }, token));
  const M = E.contexto.Mantenimiento;
  // 6 meses después del 25-oct-2026 = 25-abr-2027
  assert.equal(M.estadoRetencion(new Date('2027-01-01T00:00:00Z')).fechaLimite, '2027-04-25');
  M.aplicarRetencion(new Date('2027-03-30T00:00:00Z')); // faltan 26 días: aviso de 30
  M.aplicarRetencion(new Date('2027-03-31T00:00:00Z')); // no repite
  assert.equal(E.correos.filter((c) => /se anonimizarán/.test(c.asunto)).length, 1);
  assert.equal(filas('Votantes').filter((v) => v.estado !== 'suprimido').length, 3, 'antes de la fecha no se toca nada');

  const r = jr(M.aplicarRetencion(new Date('2027-04-26T00:00:00Z')));
  assert.equal(r.estado, 'aplicada');
  assert.equal(r.votantes, 3);
  assert.ok(filas('Votantes').every((v) => v.estado === 'suprimido' && v.nombres === '' && v.cedula.startsWith('SUPRIMIDO-')));
  assert.ok(filas('Contactos').every((c) => c.nombres === ''));
  assert.ok(filas('Auditoria').some((a) => a.accion === 'retencion.aplicada'));
  assert.equal(M.aplicarRetencion(new Date('2027-05-01T00:00:00Z')).estado, 'aplicada', 'se aplica una sola vez');
});

test('base por municipio: los votantes de un municipio pasan a su propio libro sin cambiar nada para la app', () => {
  const { E, ok, llamar, token, filas } = B;
  for (const [c, m] of [['5000000001', 'Neiva'], ['5000000002', 'Neiva'], ['5000000003', 'Pitalito'], ['5000000004', 'neiva ']]) {
    ok(llamar('votantes.crear', votante(c, { municipio: m }), token));
  }
  const total = filas('Votantes').length;
  const r = ok(llamar('mantenimiento.particionar', { municipio: 'Neiva' }, token));
  assert.equal(r.movidos, 3, 'normaliza mayúsculas y espacios');
  const libro = E.libros.get(r.spreadsheetId);
  assert.equal(libro.getSheetByName('Votantes').getLastRow(), 4);
  assert.equal(filas('Votantes').length, total, 'la lectura une todos los libros');
  // Alta nueva de Neiva va directo a su libro; búsqueda por cédula funciona en cualquier libro
  ok(llamar('votantes.crear', votante('5000000005', { municipio: 'NEIVA' }), token));
  assert.equal(libro.getSheetByName('Votantes').getLastRow(), 5);
  assert.equal(ok(llamar('votantes.buscarCedula', { cedula: '5000000005' }, token)).existe, true);
  // Editar y cambiar de municipio mueve la fila de libro
  const v = filas('Votantes').find((x) => x.cedula === '5000000001');
  ok(llamar('votantes.editar', { id: v.id, municipio: 'Pitalito', version: v.version }, token));
  assert.equal(libro.getSheetByName('Votantes').getLastRow(), 4);
  assert.equal(filas('Votantes').find((x) => x.cedula === '5000000001')._libro, '');
  const est = ok(llamar('mantenimiento.estado', {}, token));
  assert.equal(est.particiones.municipios[0].votantes, 3);
  assert.equal(llamar('mantenimiento.particionar', { municipio: 'NEIVA' }, token).codigo, 'DUPLICADO');
  // El respaldo copia también los libros por municipio
  const res = jr(E.contexto.Mantenimiento.respaldar());
  assert.equal(res.copias, 2);
});

test('ranking entre equipos y verificación de puesto', () => {
  const { ok, llamar, token, filas } = B;
  const lider = ok(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'Líder Norte', telefono: '3011110000', rolCodigo: 'LIDER' }, token)).usuario;
  const vol = ok(llamar('equipo.crear', { mayorDeEdad: true, nombre: 'Vol Norte', telefono: '3011110001', rolCodigo: 'VOLUNTARIO', superiorId: lider.id }, token)).usuario;
  B.E.contexto.Gamificacion.otorgar(vol.id, 'registro_votante', 'ref-1', 'Registro', 'sistema');
  const rk = ok(llamar('gamificacion.ranking', { ambito: 'equipos' }, token));
  assert.equal(rk[0].liderId, lider.id);
  assert.equal(rk[0].integrantes, 2);
  assert.ok(rk[0].puntos > 0, 'los puntos del voluntario suman a su equipo');

  const v = filas('Votantes').find((x) => x.cedula === '5000000003');
  const r = ok(llamar('votantes.verificarPuesto', { id: v.id, puesto: 'IE Normal Superior', mesa: '12' }, token));
  assert.equal(r.mesa, '12');
  assert.ok(r.puestoVerificado);
  assert.equal(llamar('votantes.verificarPuesto', { id: v.id, mesa: 'x' }, token).codigo, 'VALIDACION');
});

test('panel del proveedor: requiere API key, resume ventas, vencimientos y crea campañas', () => {
  const ll = (accion, datos) => jr(M.contexto.manejarMaestra({ accion, datos }));
  assert.equal(ll('proveedor.panel', { apiKey: 'mala' }).codigo, 'CREDENCIALES');
  const key = M.props.get('PROVEEDOR_API_KEY');
  const p = ll('proveedor.panel', { apiKey: key }).datos;
  assert.equal(p.resumen.campanas, 2);
  assert.equal(p.resumen.ingresos, 5000000);
  assert.equal(p.instancias[0].secretoHash, undefined, 'nunca expone secretos');
  assert.ok(p.eventos.some((e) => e.evento === 'cedulas_en_varias_campanas'));
  const nueva = ll('proveedor.crearCampana', { apiKey: key, campana: { nombreCampana: 'Gamma', candidato: 'Gamma', adminEmail: 'gamma@x.co', meses: 6 } }).datos;
  assert.ok(nueva.secreto && nueva.codigoAcceso);
  assert.equal(ll('proveedor.suspender', { apiKey: key, tenantId: nueva.tenantId }).datos.estado, 'suspendida');
  assert.match(ll('proveedor.renovar', { apiKey: key, tenantId: nueva.tenantId, fecha: '2028-01-31' }).datos.vencimiento, /^2028-01-31$/);
  // Bloqueo tras intentos fallidos
  for (let i = 0; i < 10; i++) ll('proveedor.panel', { apiKey: 'x' + i });
  assert.equal(ll('proveedor.panel', { apiKey: key }).codigo, 'BLOQUEADO');
});

test('velocidad: la instalación crea el activador que deja lista la configuración', () => {
  assert.ok(A.E.triggers.includes('mantenerActivo'));
  assert.equal(A.E.triggers.filter((t) => t === 'mantenerActivo').length, 1);
  A.E.contexto.tareaDiaria(); // no duplica el activador
  assert.equal(A.E.triggers.filter((t) => t === 'mantenerActivo').length, 1);
  A.E.contexto.mantenerActivo(); // fuera o dentro de horario, no falla
});

test('api.lote: varias lecturas en una ejecución, con permisos y auditoría por cada una; no admite escrituras', () => {
  const antes = A.filas('Auditoria').length;
  const r = A.ok(A.llamar('api.lote', { items: [
    { accion: 'equipo.listar', datos: {} }, { accion: 'roles.listar', datos: {} },
    { accion: 'votantes.listar', datos: {} }, { accion: 'equipo.crear', datos: { nombre: 'x' } }, { accion: 'no.existe', datos: {} }
  ] }, A.token));
  assert.equal(r.length, 5);
  assert.ok(r[0].ok && Array.isArray(r[0].datos));
  assert.ok(r[1].ok);
  assert.ok(r[2].ok);
  assert.equal(r[3].ok, false);
  assert.equal(r[4].codigo, 'NO_ACCION');
  assert.ok(A.filas('Auditoria').length > antes, 'la consulta de votantes dentro del lote queda auditada');
  assert.equal(A.llamar('api.lote', { items: [] }, 'token-falso').codigo, 'SESION');
});

test('importar puestos: una sola escritura, crea zonas por nombre y no duplica al repetir', () => {
  const filas = [
    { codigo: '44-001-01-01', nombre: 'IE La Salle', direccion: 'Cll 14, centro', municipio: 'Florencia', lat: '1.61', lng: '-75.61', mesas: '22', zona: 'Florencia', zonaPadre: 'Caquetá' },
    { codigo: '44-002-00-00', nombre: 'Cabecera', municipio: 'Albania', lat: '1.32', lng: '-75.87', mesas: '12', zona: 'Albania', zonaPadre: 'Caquetá' }
  ];
  const r = A.ok(A.llamar('territorio.importarPuestos', { filas }, A.token));
  assert.equal(r.nuevos, 2);
  assert.equal(r.zonasCreadas, 3);
  const r2 = A.ok(A.llamar('territorio.importarPuestos', { filas }, A.token));
  assert.equal(r2.actualizados, 2);
  assert.equal(r2.zonasCreadas, 0);
  const p = A.filas('Puestos').filter((x) => x.codigo === '44-001-01-01');
  assert.equal(p.length, 1);
  const flo = A.filas('Zonas').find((z) => z.nombre === 'Florencia');
  assert.equal(p[0].zonaId, flo.id);
  assert.equal(A.filas('Zonas').find((z) => z.id === flo.padreId).nombre, 'Caquetá');
  assert.equal(A.llamar('territorio.importarPuestos', { filas: [{ codigo: '', nombre: 'x' }] }, A.token).codigo, 'VALIDACION');
});
