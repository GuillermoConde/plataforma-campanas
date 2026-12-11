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
