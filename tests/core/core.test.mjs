/** Pruebas unitarias de las reglas de negocio compartidas (frontend + backend). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../shared/core.js';

test('cédula y teléfono colombianos', () => {
  assert.deepEqual(C.validarCedula('1.023.456.789'), { ok: true, valor: '1023456789' });
  assert.equal(C.validarCedula('123').ok, false);
  assert.equal(C.validarCedula('01234567').ok, false);
  assert.equal(C.normalizarTelefono('+57 300 123 4567').valor, '573001234567');
  assert.equal(C.normalizarTelefono('6018765432').ok, true);
  assert.equal(C.normalizarTelefono('2001234567').ok, false);
});

test('validarVotante exige consentimiento, versión y autorización de dato sensible', () => {
  const base = { cedula: '10203040', nombres: 'A', apellidos: 'B', direccion: 'Cra 1 # 2-3' };
  assert.equal(C.validarVotante(base).ok, false);
  const cons = { acepta: true, versionPolitica: '1.0' };
  assert.equal(C.validarVotante({ ...base, consentimiento: cons }).ok, true);
  assert.equal(C.validarVotante({ ...base, afiliacion: 'PROPIA', consentimiento: cons }).ok, false);
  assert.equal(C.validarVotante({ ...base, afiliacion: 'PROPIA', consentimiento: { ...cons, aceptaDatoSensible: true } }).ok, true);
  assert.equal(C.validarVotante({ ...base, consentimiento: cons }, { exigirFirma: true }).ok, false);
  const menor = C.validarVotante({ ...base, fechaNacimiento: '2015-01-01', consentimiento: cons }, { hoy: new Date('2026-12-10') });
  assert.ok(menor.errores.some((e) => /18/.test(e)));
});

test('permisos con comodines y jerarquía', () => {
  assert.ok(C.tienePermiso(['*'], 'votantes', 'exportar'));
  assert.ok(C.tienePermiso(['votantes.*'], 'votantes', 'eliminar'));
  assert.ok(!C.tienePermiso(['votantes.ver'], 'votantes', 'exportar'));
  const u = [{ id: 'a' }, { id: 'b', superiorId: 'a' }, { id: 'c', superiorId: 'b' }, { id: 'd' }];
  assert.deepEqual(C.subordinados(u, 'a').sort(), ['a', 'b', 'c']);
  assert.ok(C.creaCiclo(u, 'a', 'c'));
  assert.ok(!C.creaCiclo(u, 'c', 'd'));
  assert.ok(C.puedeGestionarNivel(3, 4));
  assert.ok(!C.puedeGestionarNivel(4, 4));
});

test('geografía: distancia, círculo, polígono y check-in', () => {
  const d = C.distanciaMetros(4.6097, -74.0817, 4.6197, -74.0817);
  assert.ok(Math.abs(d - 1112) < 5);
  assert.ok(C.puntoEnPoligono(1, 1, [[0, 0], [0, 2], [2, 2], [2, 0]]));
  assert.ok(!C.puntoEnPoligono(3, 1, [[0, 0], [0, 2], [2, 2], [2, 0]]));
  assert.equal(C.evaluarCheckin({ lat: 4.6098, lng: -74.0817 }, { lat: 4.6097, lng: -74.0817 }, 300).valido, true);
  assert.equal(C.evaluarCheckin({ lat: 4.63, lng: -74.0817 }, { lat: 4.6097, lng: -74.0817 }, 300).valido, false);
  assert.equal(C.evaluarCheckin(null, { lat: 4, lng: -74 }).motivo, 'Sin GPS');
  assert.equal(C.coordenadaValida(0, 0), false);
});

test('escrutinio E-14: validación y consolidación (última versión por mesa)', () => {
  const cands = [{ codigo: 'A', nombre: 'A' }, { codigo: 'B', nombre: 'B' }];
  const ok = C.validarEscrutinio({ sufragantes: 100, votosUrna: 90, votos: { A: 50, B: 30 }, blanco: 5, nulos: 3, noMarcados: 2 }, cands);
  assert.equal(ok.ok, true);
  const mal = C.validarEscrutinio({ sufragantes: 80, votosUrna: 90, votos: { A: 50, B: 30 }, blanco: 5, nulos: 3, noMarcados: 2 }, cands);
  assert.equal(mal.ok, true);
  assert.equal(mal.advertencias.length, 1);
  assert.equal(C.validarEscrutinio({ votosUrna: 10, votos: { A: -1 } }, cands).ok, false);
  const cons = C.consolidarEscrutinio([
    { puesto: 'P1', mesa: '1', votos: { A: 10 }, votosUrna: 10, actualizado: '2027-10-25T16:00' },
    { puesto: 'P1', mesa: '01', votos: { A: 12 }, votosUrna: 12, actualizado: '2027-10-25T17:00' },
    { puesto: 'P2', mesa: '1', votos: { B: 7 }, votosUrna: 7, actualizado: '2027-10-25T16:30' }
  ], cands);
  assert.equal(cons.mesas, 2);
  assert.equal(cons.totales.A, 12);
  assert.equal(cons.totales.B, 7);
});

test('marketing: plantillas, enlaces y segmentación que respeta la autorización', () => {
  const p = { nombres: 'Ana María', apellidos: 'Ruiz', mesa: 4, telefono: '3001234567', aceptaComunicaciones: true, zonaId: 'z1', afiliacion: 'PROPIA', etiquetas: 'jovenes, deporte', fechaNacimiento: '2000-05-01' };
  assert.equal(C.construirMensaje('Hola {primerNombre} ({nombre}) mesa {mesa} {otro}', p), 'Hola Ana (Ana María Ruiz) mesa 4 {otro}');
  assert.equal(C.enlaceWhatsApp('3001234567', 'Hola mundo'), 'https://wa.me/573001234567?text=Hola%20mundo');
  assert.equal(C.enlaceSMS('3001234567', 'x', 'android'), 'sms:+573001234567?body=x');
  assert.equal(C.enlaceWhatsApp('123', 'x'), null);
  const sin = { ...p, aceptaComunicaciones: false };
  const hoy = new Date('2026-12-10');
  assert.equal(C.filtrarSegmento([p, sin], {}, hoy).length, 1);
  assert.equal(C.filtrarSegmento([p], { etiquetas: ['deporte'] }, hoy).length, 1);
  assert.equal(C.filtrarSegmento([p], { edadMax: 25 }, hoy).length, 0);
  assert.equal(C.filtrarSegmento([p], { zonas: ['z2'] }, hoy).length, 0);
});

test('licencias, versiones, insignias y utilidades', () => {
  const hoy = new Date('2027-01-10T12:00:00');
  assert.equal(C.estadoLicencia('2027-06-01', hoy).estado, 'activa');
  assert.equal(C.estadoLicencia('2027-01-20', hoy).estado, 'por_vencer');
  assert.equal(C.estadoLicencia('2027-01-05', hoy, 7).estado, 'gracia');
  assert.deepEqual([C.estadoLicencia('2026-12-01', hoy, 7).estado, C.estadoLicencia('2026-12-01', hoy, 7).soloLectura], ['vencida', true]);
  assert.equal(C.estadoLicencia('2099-01-01', hoy, 7, 30, true).estado, 'suspendida');
  assert.equal(C.compararVersiones('v1.10.0', '1.9.9'), 1);
  assert.equal(C.compararVersiones('1.0', '1.0.0'), 0);
  assert.deepEqual(C.insigniasNuevas({ registros: 12 }, [{ codigo: 'A', metrica: 'registros', minimo: 10 }, { codigo: 'B', metrica: 'registros', minimo: 100 }], []), ['A']);
  assert.equal(C.sanitizarCelda('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(C.sanitizarCelda('normal'), 'normal');
  assert.equal(C.paginar([1, 2, 3, 4, 5], 2, 2).items.join(), '3,4');
  assert.equal(C.clavePuestoMesa('01/002', '007'), '01-002#7');
});
