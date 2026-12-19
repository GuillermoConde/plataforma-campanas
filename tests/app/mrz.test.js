/** Lectura de la zona MRZ de la cédula digital (datos inventados, no de personas reales). */
import { describe, it, expect } from 'vitest';
import { digitoControl, leerMRZCedula } from '../../app/src/mrz.js';

/** Arma una MRZ TD1 válida (3 líneas de 30) con los dígitos de control correctos. */
function mrz({ nuip, nacimiento, sexo, vence, apellidos, nombres }) {
  const pad = (t, n) => (t + '<'.repeat(n)).slice(0, n);
  const l1 = pad('ICCOL' + '123456789' + digitoControl('123456789'), 30);
  const nuipCampo = pad(nuip, 11);
  const base = nacimiento + digitoControl(nacimiento) + sexo + vence + digitoControl(vence) + 'COL' + nuipCampo;
  const l2 = base + digitoControl(base.replace(/[MF<]COL/, ''));
  const l3 = pad(apellidos.replace(/ /g, '<') + '<<' + nombres.replace(/ /g, '<'), 30);
  return [l1, l2, l3].join('\n');
}

describe('MRZ de la cédula digital', () => {
  it('dígito de control ICAO (pesos 7,3,1)', () => {
    expect(digitoControl('520727')).toBe('3');
    expect(digitoControl('L898902C3')).toBe('6');
  });

  it('lee cédula, nombres, apellidos, sexo y fecha de nacimiento', () => {
    const t = mrz({ nuip: '1234567890', nacimiento: '900115', sexo: 'M', vence: '350115', apellidos: 'PRUEBA GOMEZ', nombres: 'JUAN CARLOS' });
    const r = leerMRZCedula(t);
    expect(r).toMatchObject({ cedula: '1234567890', apellidos: 'PRUEBA GOMEZ', nombres: 'JUAN CARLOS', genero: 'M', fechaNacimiento: '1990-01-15', tipo: 'digital' });
  });

  it('corrige confusiones típicas del OCR en las posiciones numéricas (O→0, I→1, S→5)', () => {
    const t = mrz({ nuip: '1005432', nacimiento: '051130', sexo: 'F', vence: '330101', apellidos: 'EJEMPLO', nombres: 'ANA' });
    const sucio = t.split('\n').map((l, i) => (i === 1 ? l.replace('1005432', 'I0O5432') : l)).join('\n');
    const r = leerMRZCedula('ruido arriba\n' + sucio + '\n');
    expect(r.cedula).toBe('1005432');
    expect(r.fechaNacimiento).toBe('2005-11-30');
  });

  it('devuelve null si no hay MRZ', () => {
    expect(leerMRZCedula('REPUBLICA DE COLOMBIA\nIDENTIFICACION PERSONAL')).toBeNull();
    expect(leerMRZCedula('')).toBeNull();
  });
});
