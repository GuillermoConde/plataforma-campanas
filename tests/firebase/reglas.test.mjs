/**
 * Pruebas de las reglas de Firestore (requieren el emulador):
 *   npm i -D @firebase/rules-unit-testing firebase-tools
 *   npx firebase emulators:exec --only firestore --project demo-campana "node --test tests/firebase/reglas.test.mjs"
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, serverTimestamp, collection, addDoc } from 'firebase/firestore';

let env;
const usuario = (t, l, extra = {}) => env.authenticatedContext(t + ':' + l, Object.assign({ t, l, n: 5, r: 'VOLUNTARIO', s: 'jefe', z: ['zon_1'], d: false }, extra)).firestore();
const msj = (uid, texto = 'hola') => ({ autorId: uid, autorNombre: 'X', texto, creado: serverTimestamp() });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-campana', firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8') } });
});
after(async () => { if (env) await env.cleanup(); });

test('aislamiento entre campañas', async () => {
  const a = usuario('campA', 'u1');
  await assertFails(getDoc(doc(a, 'tenants/campB/canales/general/mensajes/x')));
  await assertFails(addDoc(collection(a, 'tenants/campB/canales/nivel_5/mensajes'), msj('campA:u1')));
});

test('comunicados generales solo desde coordinación; pares y zona sí', async () => {
  const vol = usuario('campA', 'u1');
  await assertFails(addDoc(collection(vol, 'tenants/campA/canales/general/mensajes'), msj('campA:u1')));
  await assertSucceeds(addDoc(collection(vol, 'tenants/campA/canales/nivel_5/mensajes'), msj('campA:u1')));
  await assertSucceeds(addDoc(collection(vol, 'tenants/campA/canales/zona_zon_1/mensajes'), msj('campA:u1')));
  await assertFails(addDoc(collection(vol, 'tenants/campA/canales/zona_zon_2/mensajes'), msj('campA:u1')));
  await assertFails(addDoc(collection(vol, 'tenants/campA/canales/nivel_5/mensajes'), msj('campA:otro')));
  const ger = usuario('campA', 'g1', { n: 2 });
  await assertSucceeds(addDoc(collection(ger, 'tenants/campA/canales/general/mensajes'), msj('campA:g1')));
});

test('mensajes directos solo entre los dos participantes', async () => {
  const u1 = usuario('campA', 'usr_a');
  await assertSucceeds(addDoc(collection(u1, 'tenants/campA/canales/dm_usr_a__usr_b/mensajes'), msj('campA:usr_a')));
  const u3 = usuario('campA', 'usr_c');
  await assertFails(getDoc(doc(u3, 'tenants/campA/canales/dm_usr_a__usr_b/mensajes/x')));
});

test('escrutinio: solo testigos escriben, con datos válidos', async () => {
  const testigo = usuario('campA', 't1', { d: true });
  const acta = { corporacion: 'CONCEJO', simulacro: false, puesto: 'pue_1', mesa: '3', votos: { C1: 10 }, votosUrna: 10, testigo: 'campA:t1', blanco: 0, nulos: 0, noMarcados: 0, sufragantes: 12, reclamacion: false, actualizado: 'x' };
  await assertSucceeds(setDoc(doc(testigo, 'tenants/campA/escrutinio/CONCEJO#pue_1#3'), acta));
  // Otra corporación de la misma mesa es otro documento
  await assertSucceeds(setDoc(doc(testigo, 'tenants/campA/escrutinio/ALCALDIA#pue_1#3'), Object.assign({}, acta, { corporacion: 'ALCALDIA' })));
  await assertFails(setDoc(doc(testigo, 'tenants/campA/escrutinio/CONCEJO#pue_1#4'), acta));
  await assertFails(setDoc(doc(testigo, 'tenants/campA/escrutinio/pue_1#3'), acta), 'el id debe incluir la corporación');
  await assertFails(setDoc(doc(testigo, 'tenants/campA/escrutinio/CONCEJO#pue_1#3'), Object.assign({}, acta, { simulacro: 'no' })));
  await assertFails(setDoc(doc(usuario('campA', 'u1'), 'tenants/campA/escrutinio/CONCEJO#pue_1#3'), Object.assign({}, acta, { testigo: 'campA:u1' })));
});
