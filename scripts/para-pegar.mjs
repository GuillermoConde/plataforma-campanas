#!/usr/bin/env node
/**
 * Prepara el código de Apps Script en UN solo archivo por servidor, para quien no usa clasp:
 *   salida/para-pegar/hoja-maestra/Codigo.gs + appsscript.json
 *   salida/para-pegar/campana/Codigo.gs + Habeas.html + appsscript.json
 * Uso: npm run gas && node scripts/para-pegar.mjs
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'));
// Mismo orden que usan las pruebas (tests/backend/*.test.mjs).
const ORDEN = ['Core.js', 'Db.js', 'Config.js', 'Router.js'];

function unir(origen, destino) {
  const dir = join(raiz, origen, 'src');
  const archivos = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const lista = [...ORDEN.filter((f) => archivos.includes(f)), ...archivos.filter((f) => !ORDEN.includes(f)).sort()];
  const salida = join(raiz, 'salida/para-pegar', destino);
  mkdirSync(salida, { recursive: true });
  const cuerpo = lista.map((f) => `/* ===== ${f} ===== */\n` + readFileSync(join(dir, f), 'utf8')).join('\n\n');
  writeFileSync(join(salida, 'Codigo.gs'), `/* Plataforma de campañas v${pkg.version} – ${destino}. Pegue TODO este texto en Código.gs. */\n\n` + cuerpo);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.html') || x === 'appsscript.json')) copyFileSync(join(dir, f), join(salida, f));
  return lista;
}
console.log('hoja-maestra:', unir('backend-master', 'hoja-maestra').join(', '));
console.log('campana:', unir('backend-tenant', 'campana').join(', '));
