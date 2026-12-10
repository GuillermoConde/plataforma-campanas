/**
 * Almacenamiento local en IndexedDB (funciona sin conexión).
 *  - kv:   datos en caché (configuración, perfil, catálogos, últimas consultas)
 *  - cola: operaciones pendientes de sincronizar (registros, actas, fotos)
 */
const NOMBRE = 'campana-db';
const VERSION = 1;
let _db = null;

function abrir() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolver, rechazar) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('cola')) {
        const s = db.createObjectStore('cola', { keyPath: 'clienteId' });
        s.createIndex('estado', 'estado');
      }
    };
    req.onsuccess = () => { _db = req.result; resolver(_db); };
    req.onerror = () => rechazar(req.error);
  });
}

function tx(store, modo, fn) {
  return abrir().then((db) => new Promise((resolver, rechazar) => {
    const t = db.transaction(store, modo);
    fn(t.objectStore(store));
    t.oncomplete = () => resolver();
    t.onerror = () => rechazar(t.error);
    t.onabort = () => rechazar(t.error);
  }));
}

function peticion(req) {
  return new Promise((resolver, rechazar) => { req.onsuccess = () => resolver(req.result); req.onerror = () => rechazar(req.error); });
}

export async function kvGet(clave) {
  const db = await abrir();
  return peticion(db.transaction('kv').objectStore('kv').get(clave));
}
export function kvSet(clave, valor) { return tx('kv', 'readwrite', (s) => { s.put(valor, clave); }); }
export function kvDel(clave) { return tx('kv', 'readwrite', (s) => { s.delete(clave); }); }

export async function colaListar(estado) {
  const db = await abrir();
  const s = db.transaction('cola').objectStore('cola');
  const items = await peticion(estado ? s.index('estado').getAll(estado) : s.getAll());
  return items.sort((a, b) => (a.creado < b.creado ? -1 : 1));
}
export function colaGuardar(item) { return tx('cola', 'readwrite', (s) => { s.put(item); }); }
export function colaEliminar(clienteId) { return tx('cola', 'readwrite', (s) => { s.delete(clienteId); }); }
export async function colaContar() {
  const items = await colaListar();
  return { pendientes: items.filter((i) => i.estado === 'pendiente').length, errores: items.filter((i) => i.estado === 'error').length };
}

/** Borra todo (cerrar sesión en un dispositivo compartido). */
export async function borrarTodo() {
  await tx('kv', 'readwrite', (s) => { s.clear(); });
  await tx('cola', 'readwrite', (s) => { s.clear(); });
}

export function _cerrar() { if (_db) { _db.close(); _db = null; } }
