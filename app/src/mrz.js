/**
 * Cédula DIGITAL colombiana (desde 2020): el reverso trae una zona de lectura mecánica (MRZ, formato
 * ICAO TD1 de 3 líneas de 30 caracteres). El QR del reverso viene cifrado y no se puede leer.
 *
 *   Línea 1: IC COL <serie del documento 9> <dígito> <datos opcionales 15>
 *   Línea 2: <nacimiento AAMMDD> <dígito> <sexo> <vencimiento AAMMDD> <dígito> COL <NUIP = número de cédula, 11> <dígito compuesto>
 *   Línea 3: APELLIDOS<<NOMBRES (los espacios son '<')
 *
 * El texto viene de un OCR: se corrigen las confusiones típicas (O/0, I/1, S/5, B/8…) según el tipo
 * de cada posición y se validan los dígitos de control, así un error de lectura no pasa como dato.
 */

const PESOS = [7, 3, 1];
function valor(c) {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  return 0; // '<'
}
export function digitoControl(texto) {
  let s = 0;
  for (let i = 0; i < texto.length; i++) s += valor(texto[i]) * PESOS[i % 3];
  return String(s % 10);
}

const A_NUM = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6', A: '4' };
const A_LETRA = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B', 6: 'G', 4: 'A' };
const num = (s) => s.split('').map((c) => (c === '<' ? '<' : (A_NUM[c] || c))).join('');
const letra = (s) => s.split('').map((c) => A_LETRA[c] || c).join('');

/** Limpia una línea leída por OCR: mayúsculas, solo A-Z 0-9 '<', y "«" o "K" de relleno como '<'. */
function limpiarLinea(l) {
  let s = String(l || '').toUpperCase().replace(/«/g, '<<').replace(/[^A-Z0-9<]/g, '');
  s = s.replace(/[KX]{2,}$/g, (m) => '<'.repeat(m.length)); // relleno final mal leído
  return s;
}

function fecha(aammdd, futuraPermitida) {
  if (!/^\d{6}$/.test(aammdd)) return '';
  const aa = Number(aammdd.slice(0, 2)), mm = aammdd.slice(2, 4), dd = aammdd.slice(4, 6);
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return '';
  const actual = new Date().getFullYear() % 100;
  const siglo = futuraPermitida ? 2000 : (aa > actual ? 1900 : 2000);
  return (siglo + aa) + '-' + mm + '-' + dd;
}

/**
 * Línea 2 (la de fechas). Se ancla en "<sexo><vencimiento 6><dígito>COL<NUIP>", que el OCR suele leer
 * entera; la fecha de nacimiento (7 caracteres antes del sexo) se toma solo si su dígito de control cuadra.
 */
function interpretarLinea2(cruda) {
  // El OCR a veces mete una letra de más en "COL" ("C0OL"): se corrige antes de buscar.
  const l = limpiarLinea(cruda).replace(/C[O0Q]{2}L/, 'COL');
  const N = '[0-9OQDUILTZSBGA]';
  const m = new RegExp('([MF<X])(' + N + '{6})(' + N + ')C[O0Q]L([0-9OQDUILTZSBGA<]{6,11})').exec(l);
  if (!m) return null;
  const ven = num(m[2]), ckVen = num(m[3]);
  if (digitoControl(ven) !== ckVen) return null;
  const nuip = num(m[4]).split('<')[0].replace(/^0+/, '');
  if (!/^\d{5,11}$/.test(nuip)) return null;
  const antes = l.slice(0, m.index);
  let fechaNacimiento = '';
  if (antes.length >= 7) {
    const nac = num(antes.slice(-7, -1)), ckNac = num(antes.slice(-1));
    if (digitoControl(nac) === ckNac) fechaNacimiento = fecha(nac, false);
  }
  const sexo = m[1];
  return { cedula: nuip, fechaNacimiento, genero: sexo === 'M' || sexo === 'F' ? sexo : '' };
}

function interpretarNombres(cruda) {
  let l = limpiarLinea(cruda).replace(/^[^A-Z]+/, '');
  if (!/<</.test(l) && !/<{1}/.test(l)) return null;
  l = letra(l).replace(/[<KL]+$/, (m) => (m.includes('<') ? '<'.repeat(m.length) : m));
  if (!l.includes('<<')) l = l.replace(/<L(?=[A-Z])/, '<<'); // el OCR suele leer "<<" como "<L"
  const [ap, ...resto] = l.split('<<');
  const apellidos = ap.split('<').filter(Boolean).join(' ');
  // Los nombres van hasta el relleno '<<'; lo que el OCR lea después del relleno es basura.
  const nombres = (resto[0] || '').split('<').filter(Boolean).join(' ').replace(/[KL]{3,}$/, '');
  if (!/^[A-Z ]{2,}$/.test(apellidos) || !/^[A-Z ]{2,}$/.test(nombres)) return null;
  return { apellidos, nombres };
}

/**
 * Interpreta el texto OCR del reverso de la cédula digital. Devuelve
 * { cedula, apellidos, nombres, genero, fechaNacimiento, tipo: 'digital' } o null.
 */
export function leerMRZCedula(textoOcr) {
  const lineas = String(textoOcr || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (let k = 0; k < lineas.length; k++) {
    const l2 = interpretarLinea2(lineas[k]);
    if (!l2) continue;
    // Los nombres están en la línea siguiente (a veces el OCR parte o une líneas: se prueban las cercanas).
    for (const j of [k + 1, k + 2]) {
      if (j >= lineas.length) break;
      const n = interpretarNombres(lineas[j]);
      if (n) return { cedula: l2.cedula, apellidos: n.apellidos, nombres: n.nombres, genero: l2.genero, fechaNacimiento: l2.fechaNacimiento, tipo: 'digital' };
    }
    return { cedula: l2.cedula, apellidos: '', nombres: '', genero: l2.genero, fechaNacimiento: l2.fechaNacimiento, tipo: 'digital' };
  }
  return null;
}
