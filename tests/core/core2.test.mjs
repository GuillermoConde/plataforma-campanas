/** Pruebas de las funciones agregadas en la versión 1.1 (Día E multi-corporación, equipos, cédula). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../shared/core.js';

const cands = [{ codigo: 'A', nombre: 'Ana' }, { codigo: 'B', nombre: 'Beto' }];
const acta = (o) => Object.assign({ puesto: 'p1', mesa: '1', corporacion: 'CONCEJO', votos: { A: 10, B: 5 }, blanco: 1, nulos: 0, noMarcados: 0, votosUrna: 16, sufragantes: 16 }, o);

test('dirección obligatoria en el registro', () => {
  const r = C.validarVotante({ cedula: '1098765432', nombres: 'A', apellidos: 'B', consentimiento: { acepta: true, versionPolitica: '1' } });
  assert.ok(r.errores.includes('Dirección obligatoria'));
});

test('doble digitación: coinciden, difieren, pendiente y elegida por coordinador', () => {
  const sinDoble = C.actasEfectivas([acta({ id: 'x', actualizado: '1' }), acta({ id: 'y', actualizado: '2' })], cands, {});
  assert.deepEqual(sinDoble.efectivas.map((a) => a.id), ['y']);

  const iguales = C.actasEfectivas([acta({ id: '1', digitacion: 1 }), acta({ id: '2', digitacion: 2 })], cands, { dobleDigitacion: true });
  assert.equal(iguales.efectivas.length, 1);
  assert.equal(iguales.discrepancias.length, 0);

  const distintas = C.actasEfectivas([acta({ id: '1', digitacion: 1 }), acta({ id: '2', digitacion: 2, votos: { A: 11, B: 5 } })], cands, { dobleDigitacion: true });
  assert.equal(distintas.efectivas.length, 0, 'una mesa con digitaciones distintas no suma');
  assert.deepEqual(distintas.discrepancias[0].campos, ['A']);

  const resuelta = C.actasEfectivas([acta({ id: '1', digitacion: 1 }), acta({ id: '2', digitacion: 2, votos: { A: 11, B: 5 }, elegida: true })], cands, { dobleDigitacion: true });
  assert.equal(resuelta.efectivas[0].id, '2');

  const una = C.actasEfectivas([acta({ id: '1', digitacion: 1 })], cands, { dobleDigitacion: true });
  assert.equal(una.pendientesSegunda.length, 1);
  assert.equal(una.efectivas.length, 1);

  const corporaciones = C.actasEfectivas([acta({ id: '1' }), acta({ id: '2', corporacion: 'ALCALDIA' })], cands, {});
  assert.equal(corporaciones.efectivas.length, 2, 'cada corporación es independiente');
});

test('comparación con el preconteo oficial', () => {
  const pre = [
    { puesto: 'p1', mesa: '01', candidato: 'a', votos: 9 }, { puesto: 'p1', mesa: '1', candidato: 'B', votos: 5 },
    { puesto: 'p1', mesa: '1', candidato: 'BLANCO', votos: 1 }, { puesto: 'p2', mesa: '3', candidato: 'A', votos: 7 }
  ];
  const r = C.compararConPreconteo([acta({}), acta({ puesto: 'p9' })], pre, cands);
  assert.equal(r.comparadas, 1);
  assert.equal(r.conDiferencias, 1);
  assert.deepEqual(r.mesas[0].diferencias, [{ candidato: 'A', nuestro: 10, oficial: 9, diferencia: 1 }]);
  assert.equal(r.sinPreconteo, 1);
  assert.equal(r.sinActa, 1);
  assert.equal(r.totales.A.oficial, 9);
});

test('corporación sugerida por cargo y normalización de texto', () => {
  assert.equal(C.corporacionDeCargo('Concejo'), 'CONCEJO');
  assert.equal(C.corporacionDeCargo('Gobernación'), 'GOBERNACION');
  assert.equal(C.corporacionDeCargo(''), 'ALCALDIA');
  assert.equal(C.normalizarTexto('  Bogotá, D.C. '), 'bogota d c');
});

test('ranking entre equipos: cada integrante suma a su líder más cercano', () => {
  const u = [
    { id: 'coord', nombre: 'Coord', superiorId: '', rol: 'COORD_ZONA' },
    { id: 'l1', nombre: 'Líder 1', superiorId: 'coord', rol: 'LIDER' },
    { id: 'l2', nombre: 'Líder 2', superiorId: 'coord', rol: 'LIDER' },
    { id: 'v1', superiorId: 'l1', rol: 'VOLUNTARIO' }, { id: 'v2', superiorId: 'l1', rol: 'VOLUNTARIO' },
    { id: 'v3', superiorId: 'l2', rol: 'VOLUNTARIO' }
  ];
  const r = C.rankingEquipos(u, (x) => x.rol === 'LIDER', { l1: 5, v1: 10, v2: 10, l2: 1, v3: 40, coord: 100 });
  assert.deepEqual(r.map((e) => [e.liderId, e.puntos, e.integrantes, e.posicion]), [['l2', 41, 2, 1], ['l1', 25, 3, 2]]);
});

test('lectura del PDF417 de la cédula amarilla', () => {
  const pad = (t, n) => (t + '\u0000'.repeat(n)).substring(0, n);
  let s = 'X'.repeat(48) + '0051907053' + pad('GONZALEZ', 23) + pad('MARIN', 23) + pad('MARIA', 23) + pad('GABRIELA', 23) + '0' + 'F' + '19670128' + '000000' + 'O+' + '\u0000'.repeat(20);
  const r = C.leerCedulaPDF417(s);
  assert.deepEqual(r, { cedula: '51907053', apellidos: 'GONZALEZ MARIN', nombres: 'MARIA GABRIELA', genero: 'F', fechaNacimiento: '1967-01-28', rh: 'O+' });
  assert.equal(C.leerCedulaPDF417('texto corto'), null);
});
