/**
 * Simulador mínimo de los servicios de Google Apps Script para pruebas en Node.
 * Carga los archivos .js de un backend en un contexto `vm` aislado con
 * SpreadsheetApp, DriveApp, PropertiesService, CacheService, LockService,
 * Utilities, etc. en memoria.
 */
import vm from 'node:vm';
import crypto from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const aFirmados = (buf) => Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
const aBuffer = (x) => (typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x.map((b) => (b < 0 ? b + 256 : b))));

class Rango {
  constructor(hoja, fila, col, nf, nc) { Object.assign(this, { hoja, fila, col, nf, nc }); }
  getRow() { return this.fila; }
  getValues() {
    const r = [];
    for (let i = 0; i < this.nf; i++) {
      const f = this.hoja.datos[this.fila - 1 + i] || [];
      const out = [];
      for (let j = 0; j < this.nc; j++) out.push(f[this.col - 1 + j] ?? '');
      r.push(out);
    }
    return r;
  }
  setValues(v) {
    for (let i = 0; i < v.length; i++) {
      const idx = this.fila - 1 + i;
      while (this.hoja.datos.length <= idx) this.hoja.datos.push([]);
      for (let j = 0; j < v[i].length; j++) {
        let val = v[i][j];
        // Imita Sheets: un apóstrofo inicial fuerza texto y no se guarda.
        if (typeof val === 'string' && val.startsWith("'")) val = val.substring(1);
        this.hoja.datos[idx][this.col - 1 + j] = val;
      }
    }
    return this;
  }
  setNumberFormat() { return this; }
  clearContent() {
    for (let i = 0; i < this.nf; i++) {
      const f = this.hoja.datos[this.fila - 1 + i];
      if (f) for (let j = 0; j < this.nc; j++) f[this.col - 1 + j] = '';
    }
    // Las filas que quedan vacías al final se descartan (como getLastRow en Sheets)
    while (this.hoja.datos.length && !(this.hoja.datos[this.hoja.datos.length - 1] || []).some((v) => v !== '' && v != null)) this.hoja.datos.pop();
    return this;
  }
  getRow() { return this.fila; }
  createTextFinder(texto) {
    const rango = this;
    const api = {
      matchEntireCell() { return api; },
      matchCase() { return api; },
      findAll() {
        const res = [];
        rango.getValues().forEach((fila, i) => fila.forEach((v, j) => {
          if (String(v) === String(texto)) res.push(new Rango(rango.hoja, rango.fila + i, rango.col + j, 1, 1));
        }));
        return res;
      }
    };
    return api;
  }
}

class Hoja {
  constructor(nombre) { this.nombre = nombre; this.datos = []; this.protecciones = []; }
  getName() { return this.nombre; }
  getLastRow() {
    for (let i = this.datos.length - 1; i >= 0; i--) if ((this.datos[i] || []).some((v) => v !== '' && v != null)) return i + 1;
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.datos.map((f) => f.length)); }
  getMaxRows() { return Math.max(1000, this.datos.length); }
  getRange(f, c, nf = 1, nc = 1) { return new Rango(this, f, c, nf, nc); }
  setFrozenRows() {}
  deleteRow(f) { this.datos.splice(f - 1, 1); }
  deleteRows(f, n) { this.datos.splice(f - 1, n); }
  protect() {
    const p = { editores: ['otro@x.com'], setDescription() { return p; }, getEditors() { return p.editores; },
      removeEditors() { p.editores = []; return p; }, canDomainEdit() { return false; }, setDomainEdit() { return p; } };
    this.protecciones.push(p);
    return p;
  }
  getProtections() { return this.protecciones; }
}

class Libro {
  constructor(id) { this.id = id; this.hojas = new Map(); }
  getId() { return this.id; }
  getSheetByName(n) { return this.hojas.get(n) || null; }
  insertSheet(n) { const h = new Hoja(n); this.hojas.set(n, h); return h; }
  getSheets() { return [...this.hojas.values()]; }
  deleteSheet(h) { this.hojas.delete(h.nombre); }
}

class Carpeta {
  constructor(drive, nombre) { this.drive = drive; this.nombre = nombre; this.id = 'fld_' + crypto.randomUUID(); this.hijas = []; this.archivos = []; this.lectores = []; this.papelera = false; drive.carpetas.set(this.id, this); }
  getId() { return this.id; }
  getUrl() { return 'https://drive.google.com/drive/folders/' + this.id; }
  addViewer(c) { if (!this.lectores.includes(c)) this.lectores.push(c); return this; }
  removeViewer(c) { this.lectores = this.lectores.filter((x) => x !== c); return this; }
  getViewers() { return this.lectores.map((c) => ({ getEmail: () => c })); }
  setTrashed(v) { this.papelera = !!v; if (v && this.padre) this.padre.hijas = this.padre.hijas.filter((h) => h !== this); return this; }
  getFiles() { const l = this.archivos.filter((a) => !a.papelera); let i = 0; return { hasNext: () => i < l.length, next: () => envolverArchivo(l[i++]) }; }
  getFilesByName(n) { const l = this.archivos.filter((a) => !a.papelera && a.nombre === n); let i = 0; return { hasNext: () => i < l.length, next: () => envolverArchivo(l[i++]) }; }
  addFile(f) { const a = this.drive.archivos.get(f.getId()); if (a) { a.carpeta = this; this.archivos.push(a); } return this; }
  getName() { return this.nombre; }
  createFolder(n) { const c = new Carpeta(this.drive, n); c.padre = this; this.hijas.push(c); return c; }
  getFoldersByName(n) { const l = this.hijas.filter((h) => h.nombre === n); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; }
  createFile(blobONombre, contenido, mime) {
    const a = typeof blobONombre === 'string'
      ? { nombre: blobONombre, bytes: Buffer.from(contenido), mime }
      : { nombre: blobONombre.nombre, bytes: blobONombre.bytes, mime: blobONombre.mime };
    a.id = 'file_' + crypto.randomUUID();
    a.carpeta = this;
    this.archivos.push(a);
    this.drive.archivos.set(a.id, a);
    a.creado = new Date();
    return envolverArchivo(a);
  }
  ruta() { return (this.padre ? this.padre.ruta() + '/' : '') + this.nombre; }
}

function envolverArchivo(a) {
  return {
    getId: () => a.id, getUrl: () => 'https://drive.google.com/file/d/' + a.id, getName: () => a.nombre,
    getDateCreated: () => a.creado || new Date(), setTrashed: (v) => { a.papelera = !!v; },
    isTrashed: () => !!a.papelera,
    getBlob: () => crearBlob(a.bytes, a.mime, a.nombre),
    setContent: (t) => { a.bytes = Buffer.from(String(t), 'utf8'); },
    moveTo: (c) => { if (a.carpeta) a.carpeta.archivos = a.carpeta.archivos.filter((x) => x !== a); a.carpeta = c; c.archivos.push(a); },
    makeCopy: (nombre, carpeta) => {
      const copia = { nombre, bytes: a.bytes, mime: a.mime, id: 'file_' + crypto.randomUUID(), carpeta, creado: new Date(), copiaDe: a.id };
      carpeta.archivos.push(copia); carpeta.drive.archivos.set(copia.id, copia);
      return envolverArchivo(copia);
    }
  };
}

function crearBlob(datos, mime, nombre) {
  const bytes = typeof datos === 'string' ? Buffer.from(datos, 'utf8') : aBuffer(datos);
  return { bytes, mime, nombre, getDataAsString: () => bytes.toString('utf8'), getBytes: () => aFirmados(bytes), setName(n) { this.nombre = n; return this; } };
}

export function crearEntorno(opciones = {}) {
  const libros = new Map();
  const libroActivo = opciones.sinLibroActivo ? null : new Libro('ss_activa');
  if (libroActivo) libros.set(libroActivo.id, libroActivo);
  const props = new Map(Object.entries(opciones.propiedades || {}));
  const cache = new Map();
  const drive = { carpetas: new Map(), archivos: new Map() };
  const correos = [];
  const triggers = [];
  const entorno = {
    fetchHandler: opciones.fetchHandler || (() => { throw new Error('UrlFetch no simulado'); }),
    urlServicio: opciones.urlServicio || 'https://script.google.com/macros/s/ABC123/exec'
  };

  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    getUuid: () => crypto.randomUUID(),
    base64EncodeWebSafe: (x) => aBuffer(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64Encode: (x) => aBuffer(x).toString('base64'),
    base64DecodeWebSafe: (s) => aFirmados(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    base64Decode: (s) => aFirmados(Buffer.from(s, 'base64')),
    newBlob: crearBlob,
    computeHmacSha256Signature: (valor, clave) => aFirmados(crypto.createHmac('sha256', aBuffer(clave)).update(aBuffer(valor)).digest()),
    computeDigest: (alg, valor) => aFirmados(crypto.createHash(alg).update(aBuffer(valor)).digest()),
    computeRsaSha256Signature: (valor, clave) => aFirmados(crypto.sign('sha256', aBuffer(valor), clave)),
    formatDate: (d, tz, fmt) => {
      const partes = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(d);
      if (fmt === 'H') return String(Number(partes.find((p) => p.type === 'hour').value));
      if (fmt === 'u') return String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(partes.find((p) => p.type === 'weekday').value) + 1);
      return d.toISOString();
    }
  };

  const contexto = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Date, JSON, Math, Object, Array, String, Number, Boolean, RegExp, Error, isFinite, isNaN, parseInt, parseFloat, encodeURIComponent, Intl,
    SpreadsheetApp: {
      ProtectionType: { SHEET: 'SHEET' },
      openById: (id) => { const l = libros.get(id); if (!l) throw new Error('No existe ' + id); return l; },
      getActiveSpreadsheet: () => libroActivo,
      create: (n) => { const l = new Libro('ss_' + crypto.randomUUID()); l.insertSheet('Hoja 1'); libros.set(l.id, l); return l; },
      flush: () => {},
      getUi: () => { throw new Error('Sin interfaz en pruebas'); }
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (props.has(k) ? props.get(k) : null),
      setProperty: (k, v) => { props.set(k, String(v)); },
      deleteProperty: (k) => props.delete(k)
    }) },
    CacheService: { getScriptCache: () => ({
      get: (k) => (cache.has(k) ? cache.get(k) : null),
      put: (k, v) => { if (String(v).length > 100000) throw new Error('Valor demasiado grande'); cache.set(k, v); },
      remove: (k) => cache.delete(k)
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {}, hasLock: () => true }) },
    Utilities,
    DriveApp: {
      createFolder: (n) => new Carpeta(drive, n),
      getFolderById: (id) => { const c = drive.carpetas.get(id); if (!c || c.papelera) throw new Error('No existe carpeta'); return c; },
      getFileById: (id) => {
        const a = drive.archivos.get(id);
        if (a) return envolverArchivo(a);
        if (libros.has(id)) { // un libro de cálculo también es un archivo de Drive
          const reg = { id, nombre: 'libro', bytes: Buffer.from(''), mime: 'application/vnd.google-apps.spreadsheet', creado: new Date() };
          drive.archivos.set(id, reg);
          return envolverArchivo(reg);
        }
        throw new Error('No existe archivo ' + id);
      }
    },
    ScriptApp: {
      WeekDay: { SUNDAY: 'SUNDAY', MONDAY: 'MONDAY' },
      getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t })),
      newTrigger: (fn) => { const b = { timeBased: () => b, everyDays: () => b, everyWeeks: () => b, everyMinutes: () => b, onWeekDay: () => b, atHour: () => b, create: () => { triggers.push(fn); } }; return b; },
      getService: () => ({ getUrl: () => entorno.urlServicio })
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'propietario@gmail.com' }), getActiveUser: () => ({ getEmail: () => '' }) },
    UrlFetchApp: { fetch: (url, op) => {
      const r = entorno.fetchHandler(url, op);
      return { getContentText: () => (typeof r === 'string' ? r : JSON.stringify(r)), getResponseCode: () => 200 };
    } },
    MailApp: { sendEmail: (a, asunto, cuerpo) => correos.push({ a, asunto, cuerpo }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ contenido: t, setMimeType() { return this; } }) },
    HtmlService: { createHtmlOutput: (h) => ({ html: h }), createTemplateFromFile: () => ({ evaluate: () => ({ setTitle() { return this; }, addMetaTag() { return this; } }) }) }
  };
  vm.createContext(contexto);

  return {
    contexto, libroActivo, libros, props, cache, drive, correos, triggers, entorno,
    cargar(dir, orden = []) {
      const archivos = readdirSync(dir).filter((f) => f.endsWith('.js'));
      const ordenados = [...orden.filter((f) => archivos.includes(f)), ...archivos.filter((f) => !orden.includes(f)).sort()];
      for (const f of ordenados) vm.runInContext(readFileSync(join(dir, f), 'utf8'), contexto, { filename: f });
      return this;
    },
    eval(codigo) { return vm.runInContext(codigo, contexto); },
    hoja(nombre) { return libroActivo.getSheetByName(nombre); }
  };
}
