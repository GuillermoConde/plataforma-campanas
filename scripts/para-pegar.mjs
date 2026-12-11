#!/usr/bin/env node
/**
 * Prepara el código de Apps Script en UN solo archivo por servidor, para quien no usa clasp:
 *   para-pegar/hoja-maestra/ParteN.gs + appsscript.json
 *   para-pegar/campana/ParteN.gs + Habeas.html + appsscript.json
 * Uso: npm run gas && node scripts/para-pegar.mjs
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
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
  const salida = join(raiz, 'para-pegar', destino);
  rmSync(salida, { recursive: true, force: true });
  mkdirSync(salida, { recursive: true });
  // Partes de ~70 KB: el editor de Apps Script y el portapapeles fallan con textos muy largos.
  const partes = [];
  let actual = '';
  for (const f of lista) {
    const bloque = `/* ===== ${f} ===== */\n` + readFileSync(join(dir, f), 'utf8') + '\n\n';
    if (actual && actual.length + bloque.length > 70000) { partes.push(actual); actual = ''; }
    actual += bloque;
  }
  if (actual) partes.push(actual);
  partes.forEach((texto, i) => {
    const nombre = partes.length === 1 ? 'Codigo' : 'Parte' + (i + 1);
    writeFileSync(join(salida, nombre + '.gs'), `/* Plataforma de campañas v${pkg.version} – ${destino} – ${nombre} de ${partes.length}. Pegue TODO este texto en un archivo llamado ${nombre}. */\n\n` + texto);
  });
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.html') || x === 'appsscript.json')) copyFileSync(join(dir, f), join(salida, f));
  return lista;
}
console.log('hoja-maestra:', unir('backend-master', 'hoja-maestra').join(', '));
console.log('campana:', unir('backend-tenant', 'campana').join(', '));
