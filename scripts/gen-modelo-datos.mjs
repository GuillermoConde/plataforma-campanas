/**
 * Genera docs/MODELO_DATOS.md a partir del esquema REAL del código
 * (backend-tenant/src/Config.js y backend-master/src/Maestra.js), para que la
 * documentación nunca se desactualice respecto a las hojas que crea el instalador.
 *
 *   npm run docs:modelo
 */
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

function esquemaDe(archivo) {
  const codigo = readFileSync(join(raiz, archivo), 'utf8');
  const inicio = codigo.indexOf('var ESQUEMA = {');
  let nivel = 0, fin = -1;
  for (let i = codigo.indexOf('{', inicio); i < codigo.length; i++) {
    if (codigo[i] === '{') nivel++;
    else if (codigo[i] === '}' && --nivel === 0) { fin = i + 1; break; }
  }
  const ctx = {};
  vm.runInNewContext('ESQUEMA = ' + codigo.slice(codigo.indexOf('{', inicio), fin), ctx);
  return ctx.ESQUEMA;
}

function tabla(nombre, t) {
  const filas = t.cols.map((c, i) => {
    const marcas = [];
    if (i === 0) marcas.push('clave');
    if ((t.json || []).includes(c)) marcas.push('JSON');
    if ((t.privados || []).includes(c)) marcas.push('privado (nunca sale del servidor)');
    return `| \`${c}\` | ${marcas.join(', ')} |`;
  });
  return `### ${nombre}\n\n${t.desc || ''}\n\n| Columna | Notas |\n|---|---|\n${filas.join('\n')}\n`;
}

const tenant = esquemaDe('backend-tenant/src/Config.js');
const maestra = esquemaDe('backend-master/src/Maestra.js');

const md = `# Modelo de datos (hojas de cálculo)

> Generado automáticamente con \`npm run docs:modelo\` a partir del código. No editar a mano.

Convenciones:

- Cada tabla es una **hoja** del libro de Google Sheets; la fila 1 tiene los encabezados (columnas abajo).
- La primera columna es la **clave** (identificador único).
- Las columnas marcadas **JSON** guardan objetos/listas serializados.
- Todas las hojas se crean con formato de texto (\`@\`) para no perder ceros a la izquierda en cédulas y teléfonos,
  y todo valor que empiece por \`= + - @\` se neutraliza para evitar inyección de fórmulas.
- Las hojas **Auditoria**, **Consentimientos** e **Idempotencia** quedan **protegidas**: solo el script (cuenta del
  candidato) puede escribirlas. La auditoría además está encadenada con SHA-256 (cada fila incluye el hash de la anterior).

## A. Base de datos de cada campaña (copia en el Drive del candidato)

${Object.entries(tenant).map(([n, t]) => tabla(n, t)).join('\n')}

## B. Hoja maestra del proveedor (en el Drive del proveedor)

Contiene SOLO el registro de instancias, licencias, compilaciones y métricas agregadas.
**Nunca** contiene datos personales de votantes.

${Object.entries(maestra).map(([n, t]) => tabla(n, t)).join('\n')}
`;

writeFileSync(join(raiz, 'docs/MODELO_DATOS.md'), md);
console.log('docs/MODELO_DATOS.md:', Object.keys(tenant).length, 'tablas de campaña,', Object.keys(maestra).length, 'tablas maestras');
