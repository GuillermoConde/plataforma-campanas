/** Pruebas de utilidades puras del frontend. */
import { describe, it, expect } from 'vitest';
import { textoSobre } from '../../app/src/tema.js';
import { agregarPorCuadricula } from '../../app/src/mapaUtil.js';
import { estado } from '../../app/src/estado.js';
import { RUTAS, rutaPermitida } from '../../app/src/rutas.js';

describe('marca blanca', () => {
  it('elige texto legible sobre el color de la campaña', () => {
    expect(textoSobre('#0D47A1')).toBe('#ffffff');
    expect(textoSobre('#FFC107')).toBe('#111111');
    expect(textoSobre('#fff')).toBe('#111111');
  });
});

describe('mapa', () => {
  it('agrega por cuadrícula con la afiliación dominante', () => {
    const pts = [[4.6001, -74.0801, 0], [4.6002, -74.0802, 0], [4.6003, -74.0803, 1], [5.1, -75.1, 2]];
    const c = agregarPorCuadricula(pts, 0.01).sort((a, b) => b.n - a.n);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ n: 3, afi: 0 });
  });
});

describe('menú por rol y módulos', () => {
  it('muestra solo rutas permitidas y módulos habilitados', () => {
    estado.perfil = { permisos: ['votantes.ver', 'votantes.crear', 'chat.ver'] };
    estado.conf = { modulos: { chat: false } };
    const visibles = RUTAS.filter((r) => rutaPermitida(r)).map((r) => r.ruta);
    expect(visibles).toContain('registrar');
    expect(visibles).toContain('votantes');
    expect(visibles).not.toContain('chat');
    expect(visibles).not.toContain('config');
    expect(visibles).toContain('perfil');
    estado.perfil = { permisos: ['*'] };
    estado.conf = { modulos: {} };
    expect(RUTAS.every((r) => rutaPermitida(r))).toBe(true);
  });
});
