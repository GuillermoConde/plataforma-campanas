/**
 * Pruebas del servidor central del proveedor (hoja maestra).
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crearEntorno } from './gas-mock.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '../..');
let E, api, alta;
const llamar = (accion, datos) => JSON.parse(JSON.stringify(api.manejarMaestra({ accion, datos })));

before(() => {
  E = crearEntorno().cargar(join(raiz, 'backend-master/src'));
  api = E.contexto;
  api.instalarMaestra();
  alta = api.crearCampana({ nombreCampana: 'Concejo Neiva', candidato: 'María Pérez', adminEmail: 'maria@x.co', meses: 12, valorPagado: 3000000 });
});

test('alta de campaña: ids, código de acceso, secreto con hash y correo único', () => {
  assert.match(alta.tenantId, /^maria-perez-[a-z0-9]{4}$/);
  assert.match(alta.codigoAcceso, /^[A-Z0-9]{6}$/);
  const fila = api.Db.obtener('Instancias', alta.tenantId);
  assert.notEqual(fila.secretoHash, alta.secreto);
  assert.equal(fila.estado, 'pendiente');
  assert.throws(() => api.crearCampana({ candidato: 'Otro', adminEmail: 'maria@x.co' }), /correo diferente/);
  assert.ok(E.triggers.includes('revisarVencimientos'));
});

test('registrar despliegue exige secreto y URL de Web App válida', () => {
  assert.equal(llamar('instancia.registrarDespliegue', { tenantId: alta.tenantId, secreto: 'malo', apiUrl: 'https://script.google.com/macros/s/X/exec' }).codigo, 'CREDENCIALES');
  assert.equal(llamar('instancia.registrarDespliegue', { tenantId: alta.tenantId, secreto: alta.secreto, apiUrl: 'https://evil.com' }).codigo, 'VALIDACION');
  const r = llamar('instancia.registrarDespliegue', { tenantId: alta.tenantId, secreto: alta.secreto, apiUrl: 'https://script.google.com/macros/s/AKfy-123/exec' });
  assert.equal(r.ok, true);
  assert.equal(r.datos.codigoAcceso, alta.codigoAcceso);
});

test('la app única resuelve el código de campaña a su API y marca blanca', () => {
  const r = llamar('app.resolver', { codigo: alta.codigoAcceso.toLowerCase() });
  assert.equal(r.ok, true);
  assert.equal(r.datos.apiUrl, 'https://script.google.com/macros/s/AKfy-123/exec');
  assert.equal(r.datos.licencia.estado, 'activa');
  assert.equal(llamar('app.resolver', { codigo: 'NOEXISTE' }).codigo, 'NO_EXISTE');
});

test('licencia y avisos automáticos de vencimiento por correo', () => {
  const l = llamar('instancia.licencia', { tenantId: alta.tenantId, secreto: alta.secreto });
  assert.equal(l.datos.suspendida, false);
  const pronto = new Date(Date.now() + 5 * 86400000).toISOString().substring(0, 10);
  api.Db.actualizar('Instancias', alta.tenantId, { vencimiento: pronto });
  const r = api.revisarVencimientos();
  assert.ok(r.some((x) => x.includes('aviso 7')));
  assert.ok(E.correos.some((c) => c.a === 'maria@x.co'));
  const n = E.correos.length;
  api.revisarVencimientos();
  assert.equal(E.correos.length, n, 'no repite avisos ya enviados');
  api.Db.actualizar('Instancias', alta.tenantId, { vencimiento: '2020-01-01' });
  api.revisarVencimientos();
  assert.equal(api.Db.obtener('Instancias', alta.tenantId).estado, 'vencida');
  const v = api.renovarLicencia(alta.tenantId, 6);
  assert.ok(v > new Date().toISOString().substring(0, 10));
  assert.equal(api.Db.obtener('Instancias', alta.tenantId).estado, 'activa');
});

test('token de Firebase central: atado a la campaña autenticada', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  E.props.set('FIREBASE_SA_EMAIL', 'sa@p.iam.gserviceaccount.com');
  E.props.set('FIREBASE_SA_KEY', privateKey);
  assert.equal(llamar('firebase.token', { tenantId: alta.tenantId, secreto: alta.secreto, uid: 'otra-campana:usr_1', claims: {} }).codigo, 'VALIDACION');
  const r = llamar('firebase.token', { tenantId: alta.tenantId, secreto: alta.secreto, uid: alta.tenantId + ':usr_1', claims: { t: 'intento-falsificar', n: 3 } });
  const [h, c, f] = r.datos.token.split('.');
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), publicKey, Buffer.from(f, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).claims.t, alta.tenantId, 'el claim de campaña lo fija el servidor');
});

test('GitHub Actions registra builds y publica la versión vigente', () => {
  assert.equal(llamar('proveedor.registrarBuild', { apiKey: 'mala', plataforma: 'android', version: '1.2.0' }).codigo, 'CREDENCIALES');
  const key = E.props.get('PROVEEDOR_API_KEY');
  assert.equal(llamar('proveedor.registrarBuild', { apiKey: key, plataforma: 'android', version: '1.2.0', versionCode: 10200, url: 'https://github.com/x/releases/app.apk' }).ok, true);
  assert.equal(llamar('proveedor.registrarBuild', { apiKey: key, plataforma: 'android', version: '1.1.0-marca', tenantId: alta.tenantId }).ok, true);
  const v = llamar('app.version', { plataforma: 'android', versionActual: '1.1.0' }).datos;
  assert.equal(v.disponible, true);
  assert.equal(v.version, '1.2.0');
  assert.equal(llamar('app.version', { plataforma: 'android', versionActual: '1.2.0' }).datos.disponible, false);
  assert.equal(api.Db.todos('Builds').length, 2);
  // APK con marca: su actualización es la última compilación de su campaña
  const m = llamar('app.version', { plataforma: 'android', versionActual: '1.0.0', tenantId: alta.tenantId }).datos;
  assert.equal(m.disponible, true);
  assert.equal(m.version, '1.1.0-marca');
});
