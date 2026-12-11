/** Lecturas reutilizables: volver a una pantalla no repite la consulta; una escritura las invalida. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { estado } from '../../app/src/estado.js';
import { llamar, olvidarLecturas } from '../../app/src/api.js';

const ok = (datos) => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, datos }) });

beforeEach(() => {
  olvidarLecturas();
  estado.campana = { apiUrl: 'https://script.google.com/macros/s/X/exec' };
  estado.token = 'tok';
});

describe('rapidez', () => {
  it('reutiliza una lectura y comparte la consulta en curso', async () => {
    const fetch = vi.fn(() => ok([1]));
    vi.stubGlobal('fetch', fetch);
    await Promise.all([llamar('equipo.listar'), llamar('equipo.listar')]);
    await llamar('equipo.listar');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('una escritura invalida lo guardado; los votantes nunca se reutilizan (auditoría)', async () => {
    const fetch = vi.fn(() => ok({}));
    vi.stubGlobal('fetch', fetch);
    await llamar('equipo.listar');
    await llamar('equipo.crear', { nombre: 'x' });
    await llamar('equipo.listar');
    expect(fetch).toHaveBeenCalledTimes(3);
    await llamar('votantes.listar');
    await llamar('votantes.listar');
    expect(fetch).toHaveBeenCalledTimes(5);
    await llamar('equipo.listar');
    expect(fetch).toHaveBeenCalledTimes(5); // leer votantes no borra lo guardado
  });

  it('un error no queda guardado', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(() => (++n === 1
      ? Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: false, codigo: 'PERMISO', mensaje: 'no' }) })
      : ok([2]))));
    await expect(llamar('roles.listar')).rejects.toThrow('no');
    expect(await llamar('roles.listar')).toEqual([2]);
  });
});

describe('lote de lecturas', () => {
  it('las lecturas simultáneas viajan en una sola petición', async () => {
    const fetch = vi.fn((url, op) => {
      const c = JSON.parse(op.body);
      expect(c.accion).toBe('api.lote');
      return ok(c.datos.items.map((it) => (it.accion === 'roles.listar' ? { ok: false, codigo: 'PERMISO', mensaje: 'sin permiso' } : { ok: true, datos: it.accion })));
    });
    vi.stubGlobal('fetch', fetch);
    const [a, b, c] = await Promise.allSettled([llamar('equipo.listar'), llamar('tareas.listar'), llamar('roles.listar')]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.value).toBe('equipo.listar');
    expect(b.value).toBe('tareas.listar');
    expect(c.status).toBe('rejected');
    expect(c.reason.codigo).toBe('PERMISO');
  });

  it('si el servidor aún no tiene api.lote, envía las consultas sueltas', async () => {
    const fetch = vi.fn((url, op) => {
      const c = JSON.parse(op.body);
      if (c.accion === 'api.lote') return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: false, codigo: 'NO_ACCION', mensaje: 'Acción desconocida: api.lote' }) });
      return ok(c.accion);
    });
    vi.stubGlobal('fetch', fetch);
    const r = await Promise.all([llamar('eventos.listar'), llamar('contactos.listar')]);
    expect(r).toEqual(['eventos.listar', 'contactos.listar']);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('dirección del servidor', () => {
  it('si el servidor no responde, pide la dirección nueva al central y reintenta', async () => {
    estado.campana = { apiUrl: 'https://script.google.com/macros/s/VIEJO1/exec', codigo: 'PYQ8F2' };
    const f = vi.fn((url, op) => {
      const c = JSON.parse(op.body);
      if (c.accion === 'app.resolver') return ok({ apiUrl: 'https://script.google.com/macros/s/NUEVO1/exec', nombre: 'C' });
      if (url.includes('VIEJO1')) return Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('html')) });
      return ok({ token: 't' });
    });
    vi.stubGlobal('fetch', f);
    const r = await llamar('auth.login', { identificador: 'a', clave: 'b' }, { reintentos: 0 });
    expect(r).toEqual({ token: 't' });
    expect(estado.campana.apiUrl).toContain('NUEVO1');
    expect(estado.campana.codigo).toBe('PYQ8F2');
  });

  it('el aviso de error dice el motivo y a qué servidor se llamó', async () => {
    estado.campana = { apiUrl: 'https://script.google.com/macros/s/ABCDEF/exec' };
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(llamar('auth.login', {}, { reintentos: 0 })).rejects.toThrow(/sin red, servidor …ABCDEF/);
  });
});

describe('consultas lentas', () => {
  it('si Google deja colgada una consulta, la repite 2 veces y luego avisa', async () => {
    estado.campana = { apiUrl: 'https://script.google.com/macros/s/LENTO1/exec', codigo: 'X' };
    const f = vi.fn((url, op) => new Promise((_, rej) => op.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))));
    vi.stubGlobal('fetch', f);
    await expect(llamar('auth.login', {}, { reintentos: 0, limiteMs: 20 })).rejects.toThrow(/tardó más de/);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('una escritura repetida lleva el mismo clienteId (el servidor no la duplica)', async () => {
    estado.campana = { apiUrl: 'https://script.google.com/macros/s/LENTO2/exec', codigo: 'X' };
    let n = 0;
    const ids = [];
    vi.stubGlobal('fetch', vi.fn((url, op) => {
      ids.push(JSON.parse(op.body).clienteId);
      if (++n === 1) return new Promise((_, rej) => op.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))));
      return ok({ id: 'z1' });
    }));
    await llamar('territorio.guardarZona', { nombre: 'Norte' }, { limiteMs: 20 });
    expect(ids.length).toBe(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).toBe(ids[1]);
  });
});
