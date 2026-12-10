#!/usr/bin/env node
/**
 * Genera `Core.js` (Apps Script) a partir de `shared/core.js` (ESM).
 * Apps Script no soporta `import/export`, así que envolvemos el módulo en
 * un espacio de nombres global `Core` con los mismos nombres exportados.
 *
 * Uso: node scripts/build-gas.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fuente = readFileSync(join(raiz, 'shared/core.js'), 'utf8');

const nombres = [];
const cuerpo = fuente.replace(/^export\s+(const|function)\s+([A-Za-z0-9_]+)/gm, (_, tipo, nombre) => {
  nombres.push(nombre);
  return (tipo === 'const' ? 'var' : 'function') + ' ' + nombre;
});
if (/^\s*(import|export)\s/m.test(cuerpo)) {
  throw new Error('shared/core.js contiene import/export no soportados por el generador');
}

const salida = `/* ARCHIVO GENERADO por scripts/build-gas.mjs desde shared/core.js. NO EDITAR A MANO. */
var Core = (function () {
${cuerpo}
  return { ${nombres.join(', ')} };
})();
`;

for (const destino of ['backend-tenant/src/Core.js', 'backend-master/src/Core.js']) {
  writeFileSync(join(raiz, destino), salida);
  console.log('Generado', destino, '(' + nombres.length + ' exportaciones)');
}

// La capa de datos (Db.js) es la misma en ambos backends: se copia a la maestra.
const db = readFileSync(join(raiz, 'backend-tenant/src/Db.js'), 'utf8');
writeFileSync(join(raiz, 'backend-master/src/Db.js'),
  '/* ARCHIVO COPIADO por scripts/build-gas.mjs desde backend-tenant/src/Db.js. NO EDITAR A MANO. */\n' + db);
console.log('Copiado backend-master/src/Db.js');
