/** Lectura de CSV y Excel (.xlsx) en el navegador para importaciones y preconteo. */
import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { parsearCSV, aTabla, leerXlsx, normalizarFecha, normalizarSiNo, leerArchivoTabla } from '../../app/src/hojas.js';

/** ZIP mínimo (deflate) para fabricar un .xlsx de prueba. */
function zip(archivos) {
  const partes = [], central = [];
  let offset = 0;
  for (const [nombre, texto] of Object.entries(archivos)) {
    const datos = Buffer.from(texto, 'utf8');
    const comp = deflateRawSync(datos);
    const n = Buffer.from(nombre, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(n.length, 26);
    partes.push(local, n, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(datos.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, n);
    offset += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(Object.keys(archivos).length, 8); fin.writeUInt16LE(Object.keys(archivos).length, 10);
  fin.writeUInt32LE(cd.length, 12); fin.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...partes, cd, fin]));
}

describe('hojas', () => {
  it('CSV con punto y coma, comillas, saltos dentro de comillas y BOM', () => {
    const m = parsearCSV('﻿cedula;nombres;notas\n123;"Ana; María";"línea 1\nlínea 2"\n\n456;Luis;"dice ""hola"""\n');
    const t = aTabla(m);
    expect(t.encabezados).toEqual(['cedula', 'nombres', 'notas']);
    expect(t.filas).toEqual([
      { cedula: '123', nombres: 'Ana; María', notas: 'línea 1\nlínea 2' },
      { cedula: '456', nombres: 'Luis', notas: 'dice "hola"' }
    ]);
  });

  it('Excel .xlsx: textos compartidos, en línea, números, celdas vacías y hoja que no es sheet1', async () => {
    const buf = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Datos" sheetId="1" r:id="rId7"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Type="ws" Target="worksheets/hoja_datos.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Cédula</t></si><si><t>Nombres</t></si><si><r><t>Ana </t></r><r><t>&amp; Co</t></r></si><si><t>Fecha</t></si></sst>',
      'xl/worksheets/hoja_datos.xml': '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>3</v></c></row>' +
        '<row r="3"><c r="A3"><v>1098765432</v></c><c r="B3" t="s"><v>2</v></c><c r="D3"><v>36526</v></c></row>' +
        '<row r="4"><c r="A4" t="inlineStr"><is><t>79000111</t></is></c><c r="C4" t="b"><v>1</v></c></row>' +
        '</sheetData></worksheet>'
    });
    const t = aTabla(await leerXlsx(buf));
    expect(t.encabezados).toEqual(['Cédula', 'Nombres', 'Columna 3', 'Fecha']);
    expect(t.filas[0]).toEqual({ 'Cédula': '1098765432', Nombres: 'Ana & Co', 'Columna 3': '', Fecha: '36526' });
    expect(t.filas[1]['Cédula']).toBe('79000111');
    expect(t.filas[1]['Columna 3']).toBe('true');
    expect(normalizarFecha(t.filas[0].Fecha)).toBe('2000-01-01');
    const archivo = { name: 'base.xlsx', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    expect((await leerArchivoTabla(archivo)).filas.length).toBe(2);
  });

  it('normaliza fechas y sí/no', () => {
    expect(normalizarFecha('5/3/1990')).toBe('1990-03-05');
    expect(normalizarFecha('1990-03-05T00:00')).toBe('1990-03-05');
    expect(normalizarSiNo('Sí')).toBe('true');
    expect(normalizarSiNo('X')).toBe('true');
    expect(normalizarSiNo('no')).toBe('false');
    expect(normalizarSiNo('')).toBe('false');
  });
});

describe('asistente de importación', async () => {
  const { proponerMapa, prepararFilas } = await import('../../app/src/vistas/importador.js');
  it('propone columnas por sinónimos y valida como el servidor', () => {
    const m = proponerMapa(['Número de documento', 'Nombre', 'Apellidos', 'Dirección de residencia', 'Celular', 'Acepta mensajes', 'Otra']);
    expect(m).toEqual({ cedula: 'Número de documento', nombres: 'Nombre', apellidos: 'Apellidos', direccion: 'Dirección de residencia', telefono: 'Celular', aceptaComunicaciones: 'Acepta mensajes' });
    const r = prepararFilas([
      { 'Número de documento': '1.098.765.432', Nombre: 'Ana', Apellidos: 'Ruiz', 'Dirección de residencia': 'Cra 1', Celular: '3001234567', 'Acepta mensajes': 'Sí' },
      { 'Número de documento': '1098765432', Nombre: 'Ana', Apellidos: 'Ruiz', 'Dirección de residencia': 'Cra 1' },
      { 'Número de documento': '12', Nombre: '', Apellidos: 'X', 'Dirección de residencia': '' }
    ], m, '1.0');
    expect(r[0].errores).toEqual([]);
    expect(r[0].datos.aceptaComunicaciones).toBe('true');
    expect(r[1].errores).toEqual(['Cédula repetida en el archivo (fila 2)']);
    expect(r[2].errores).toEqual(expect.arrayContaining(['Nombres obligatorios', 'Dirección obligatoria']));
  });
});
