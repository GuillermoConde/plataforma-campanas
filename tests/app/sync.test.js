/**
 * Pruebas de la cola offline y del cliente de API (IndexedDB simulado).
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { estado } from '../../app/src/estado.js';
import { encolar, sincronizar, armarLotes, esperaReintento, reintentar } from '../../app/src/sync.js';
import { colaListar, kvGet, borrarTodo } from '../../app/src/almacen.js';
import { postJson, llamarConCache, ErrorApi, olvidarLecturas } from '../../app/src/api.js';

function respuesta(json) { return Promise.resolve({ ok: true, json: () => Promise.resolve(json) }); }

beforeEach(async () => {
  await borrarTodo();
  estado.campana = { apiUrl: 'https://script.google.com/macros/s/X/exec' };
  estado.token = 'tok';
  vi.restoreAllMocks();
});

describe('cola offline', () => {
  it('encola con clienteId único y lo conserva sin red', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    const id = await encolar('votantes.crear', { cedula: '123456' }, 'Votante X');
    await sincronizar();
    const items = await colaListar();
    expect(items).toHaveLength(1);
    expect(items[0].clienteId).toBe(id);
    expect(items[0].datos.clienteId).toBe(id);
    expect(items[0].estado).toBe('pendiente');
    expect(items[0].intentos).toBe(1);
    expect(items[0].siguienteIntento).toBeGreaterThan(Date.now());
  });

  it('envía por lotes, elimina lo aceptado y marca errores de negocio sin reintentar', async () => {
    const fetch = vi.fn((url, op) => {
      const cuerpo = JSON.parse(op.body);
      expect(cuerpo.accion).toBe('sync.lote');
      expect(op.headers['Content-Type']).toMatch(/text\/plain/);
      return respuesta({ ok: true, datos: cuerpo.datos.items.map((it, i) => (i === 0
        ? { clienteId: it.clienteId, ok: true, datos: { id: 'vot_1' } }
        : { clienteId: it.clienteId, ok: false, codigo: 'DUPLICADO', mensaje: 'Cédula duplicada', reintentar: false })) });
    });
    vi.stubGlobal('fetch', fetch);
    const a = await encolar('votantes.crear', { cedula: '1' }, 'A');
    await encolar('votantes.crear', { cedula: '2' }, 'B');
    const enviados = await sincronizar();
    expect(enviados).toBe(1);
    const items = await colaListar();
    expect(items).toHaveLength(1);
    expect(items[0].estado).toBe('error');
    expect(items[0].mensaje).toBe('Cédula duplicada');
    expect((await kvGet('resultado:' + a)).datos.id).toBe('vot_1');
    await reintentar(items[0], { cedula: '3' });
    expect((await colaListar())[0].datos).toEqual({ cedula: '3', clienteId: items[0].clienteId });
  });

  it('servidor ocupado: reintenta más tarde con espera exponencial', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respuesta({ ok: false, codigo: 'OCUPADO', mensaje: 'ocupado', reintentar: true })));
    await encolar('diae.checkin', { lat: 1 }, 'Check-in');
    await sincronizar();
    const [it] = await colaListar();
    expect(it.estado).toBe('pendiente');
    expect(it.intentos).toBe(1);
  });

  it('lotes: máximo 10 elementos y nunca dos fotos grandes juntas (límite ~1,5 MB)', () => {
    const peq = Array.from({ length: 23 }, (_, i) => ({ datos: { i } }));
    expect(armarLotes(peq).map((l) => l.length)).toEqual([10, 10, 3]);
    const foto = { datos: { fotoBase64: 'x'.repeat(1400000) } };
    expect(armarLotes([peq[0], foto, foto, peq[1]]).map((l) => l.length)).toEqual([2, 2]);
  });

  it('espera de reintento crece y tiene tope de 30 minutos', () => {
    expect(esperaReintento(0)).toBeLessThan(esperaReintento(4));
    expect(esperaReintento(30)).toBeLessThanOrEqual(30 * 60000 + 2000);
  });
});

describe('cliente de API', () => {
  it('no reintenta errores de negocio y sí los de red', async () => {
    const f = vi.fn(() => respuesta({ ok: false, codigo: 'PERMISO', mensaje: 'No' }));
    vi.stubGlobal('fetch', f);
    await expect(postJson('u', {}, { reintentos: 2, base: 1 })).rejects.toMatchObject({ codigo: 'PERMISO' });
    expect(f).toHaveBeenCalledTimes(1);
    const g = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockImplementation(() => respuesta({ ok: true, datos: 42 }));
    vi.stubGlobal('fetch', g);
    expect(await postJson('u', {}, { reintentos: 2, base: 1 })).toBe(42);
    expect(g).toHaveBeenCalledTimes(2);
  });

  it('llamarConCache devuelve la última respuesta cuando no hay red', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respuesta({ ok: true, datos: { puestos: 3 } })));
    expect((await llamarConCache('territorio.puestos')).desdeCache).toBe(false);
    olvidarLecturas(); // pasó la vigencia de la memoria corta
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    const r = await llamarConCache('territorio.puestos');
    expect(r.desdeCache).toBe(true);
    expect(r.datos).toEqual({ puestos: 3 });
    await expect(llamarConCache('otra.accion')).rejects.toBeInstanceOf(ErrorApi);
  });
});

describe('sincronizar sin red', () => {
  it('no queda bloqueado tras un intento sin conexión', async () => {
    const { sincronizar } = await import('../../app/src/sync.js');
    const original = Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine');
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
    const a = sincronizar();
    expect(await a).toBe(0);
    await new Promise((r) => setTimeout(r, 0));
    Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
    const b = sincronizar();
    expect(b).not.toBe(a); // se inició un envío nuevo, no se reutilizó el bloqueado
    await b.catch(() => {});
    if (original) Object.defineProperty(globalThis.navigator, 'onLine', original);
  });
});
