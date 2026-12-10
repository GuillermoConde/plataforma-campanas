/**
 * Tiempo real con Firebase (plan gratuito Spark), SOLO para:
 *   - chat (canales por jerarquía/pares/zona, mensajes directos, buzón por ubicación)
 *   - escrutinio del Día "E" (tablero en vivo)
 * Google Sheets sigue siendo la base de datos oficial.
 *
 * Firestore guarda las escrituras offline en el celular y las envía solo al
 * recuperar la señal (persistentLocalCache).
 *
 * Estructura (aislada por campaña):
 *   tenants/{t}/canales/{canal}/mensajes/{id}
 *   tenants/{t}/buzon/{uid}/mensajes/{id}
 *   tenants/{t}/escrutinio/{puesto#mesa}
 */
import { llamar } from './api.js';

let sdk = null;
let sesion = null; // {db, uid, tenant, canales}

async function cargarSdk() {
  if (sdk) return sdk;
  const [app, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
  sdk = { app, auth, fs };
  return sdk;
}

/** Conecta (si la campaña tiene Firebase configurado). Devuelve null si no está disponible. */
export async function conectar() {
  if (sesion) return sesion;
  let t;
  try { t = await llamar('chat.firebaseToken', {}); } catch (e) { return null; }
  if (!t || !t.disponible) return null;
  const { app, auth, fs } = await cargarSdk();
  const nombre = 'campana-' + t.tenant;
  const existente = app.getApps().find((a) => a.name === nombre);
  const fbApp = existente || app.initializeApp(t.config, nombre);
  let db;
  try {
    db = fs.initializeFirestore(fbApp, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch (e) {
    db = fs.getFirestore(fbApp);
  }
  await auth.signInWithCustomToken(auth.getAuth(fbApp), t.token);
  sesion = { db, uid: t.uid, tenant: t.tenant, canales: t.canales };
  return sesion;
}

export function desconectar() {
  if (sesion && sdk) sdk.auth.signOut(sdk.auth.getAuth(sesion.db.app)).catch(() => {});
  sesion = null;
}

export async function escucharCanal(canal, alRecibir) {
  const s = await conectar();
  if (!s) return null;
  const { fs } = sdk;
  const q = fs.query(fs.collection(s.db, 'tenants', s.tenant, 'canales', canal, 'mensajes'), fs.orderBy('creado', 'desc'), fs.limit(100));
  return fs.onSnapshot(q, (snap) => {
    alRecibir(snap.docs.map((d) => Object.assign({ id: d.id }, d.data(), { creado: d.data().creado ? d.data().creado.toDate().toISOString() : new Date().toISOString() })).reverse());
  });
}

export async function enviarMensaje(canal, texto, autorNombre) {
  const s = await conectar();
  if (!s) throw new Error('Tiempo real no disponible');
  const { fs } = sdk;
  return fs.addDoc(fs.collection(s.db, 'tenants', s.tenant, 'canales', canal, 'mensajes'), {
    autorId: s.uid, autorNombre, texto: String(texto).substring(0, 2000), creado: fs.serverTimestamp()
  });
}

/** Mensaje segmentado por ubicación: se deposita en el buzón de cada destinatario. */
export async function enviarABuzones(idsLocales, texto, autorNombre) {
  const s = await conectar();
  if (!s) return false;
  const { fs } = sdk;
  const lote = fs.writeBatch(s.db);
  idsLocales.slice(0, 450).forEach((id) => {
    lote.set(fs.doc(fs.collection(s.db, 'tenants', s.tenant, 'buzon', s.tenant + ':' + id, 'mensajes')), {
      autorId: s.uid, autorNombre, texto: String(texto).substring(0, 2000), creado: fs.serverTimestamp()
    });
  });
  await lote.commit();
  return true;
}

export async function escucharBuzon(alRecibir) {
  const s = await conectar();
  if (!s) return null;
  const { fs } = sdk;
  const q = fs.query(fs.collection(s.db, 'tenants', s.tenant, 'buzon', s.uid, 'mensajes'), fs.orderBy('creado', 'desc'), fs.limit(50));
  return fs.onSnapshot(q, (snap) => alRecibir(snap.docs.map((d) => Object.assign({ id: d.id }, d.data()))));
}

/** Publica el acta de una mesa para el tablero en vivo (funciona offline). */
export async function publicarActa(acta) {
  const s = await conectar();
  if (!s) return false;
  const { fs } = sdk;
  const corporacion = String(acta.corporacion || 'UNICA');
  const id = corporacion + '#' + String(acta.puestoId) + '#' + Number(acta.mesa);
  await fs.setDoc(fs.doc(s.db, 'tenants', s.tenant, 'escrutinio', id), {
    corporacion, simulacro: acta.simulacro === true,
    puesto: acta.puestoId, mesa: String(Number(acta.mesa)), votos: acta.votos || {}, blanco: Number(acta.blanco || 0),
    nulos: Number(acta.nulos || 0), noMarcados: Number(acta.noMarcados || 0), votosUrna: Number(acta.votosUrna || 0),
    sufragantes: Number(acta.sufragantes || 0), reclamacion: acta.reclamacion === true,
    testigo: s.uid, actualizado: new Date().toISOString()
  });
  return true;
}

export async function escucharEscrutinio(alCambiar) {
  const s = await conectar();
  if (!s) return null;
  const { fs } = sdk;
  return fs.onSnapshot(fs.collection(s.db, 'tenants', s.tenant, 'escrutinio'), (snap) => alCambiar(snap.docs.map((d) => d.data())));
}
