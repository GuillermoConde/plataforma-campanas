/**
 * Prueba de extremo a extremo con un navegador real (Chrome) sobre la PWA
 * compilada y los backends reales (simulados en Node).
 *
 *   npm i --no-save playwright-core
 *   npm run build:e2e && node --test tests/e2e/app.e2e.mjs
 *
 * Recorre: código de campaña -> marca blanca -> ingreso -> código de verificación
 * por correo (dos pasos) -> cambio de clave ->
 * política -> registro de votante SIN CONEXIÓN -> sincronización al volver la
 * señal -> el votante y su consentimiento quedan en la hoja -> auditoría.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { iniciarServidor } from './servidor-prueba.mjs';

const PUERTO = 5199;
let srv, navegador, pagina;

before(async () => {
  srv = await iniciarServidor(PUERTO);
  navegador = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const contexto = await navegador.newContext({ geolocation: { latitude: 4.6097, longitude: -74.0817 }, permissions: ['geolocation'], locale: 'es-CO' });
  pagina = await contexto.newPage();
  pagina.on('console', (m) => { if (process.env.E2E_LOG) console.error('consola:', m.text()); });
  pagina.on('response', (r) => { if (process.env.E2E_LOG && r.request().method() === 'POST') r.text().then((t) => console.error('POST', r.url(), t.slice(0, 300))).catch(() => {}); });
  pagina.on('pageerror', (e) => console.error('Error en la página:', e.message));
});
after(async () => { await navegador?.close(); srv?.servidor.close(); });

const tabla = (nombre) => { srv.campana.contexto.Db._reiniciar(); return srv.campana.contexto.Db.todos(nombre); };

test('flujo completo: acceso, registro offline con consentimiento y sincronización', async () => {
  await pagina.goto(srv.base + '/');
  await pagina.fill('#f_codigo', srv.alta.codigoAcceso);
  await pagina.click('text=Continuar');
  await pagina.waitForSelector('#f_identificador');
  const color = await pagina.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primario').trim());
  assert.equal(color.toUpperCase(), '#6A1B9A', 'marca blanca aplicada');

  await pagina.fill('#f_identificador', 'admin@e2e.co');
  await pagina.fill('#f_clave', srv.claveAdmin);
  await pagina.click('button:has-text("Ingresar")');
  // Verificación en dos pasos (Coordinador General): el código llega al correo.
  await pagina.waitForSelector('button:has-text("Verificar")');
  const correo = srv.campana.correos.filter((c) => c.a === 'admin@e2e.co').pop();
  await pagina.fill('#f_codigo', /(\d{6})/.exec(correo.asunto)[1]);
  await pagina.click('button:has-text("Verificar")');
  await pagina.waitForSelector('#f_claveNueva');
  await pagina.fill('#f_claveNueva', 'ClaveE2E2027');
  await pagina.fill('#f_confirmar', 'ClaveE2E2027');
  await pagina.click('text=Guardar clave');
  await pagina.waitForSelector('#pol_acepta');
  await pagina.check('#pol_acepta');
  await pagina.click('button:has-text("Continuar")');
  await pagina.waitForSelector('.menu-item[data-ruta="registrar"]');

  // Registro SIN CONEXIÓN
  await pagina.goto(srv.base + '/#registrar');
  await pagina.waitForSelector('#f_cedula');
  // Lector de la cédula DIGITAL: foto del reverso con la zona MRZ (datos inventados) -> OCR en el navegador.
  const foto = await pagina.evaluate(() => {
    const lineas = ['ICCOL1234567897<<<<<<<<<<<<<<<', '9001158M3501151COL1098765432<4', 'PRUEBA<GOMEZ<<LAURA<<<<<<<<<<<'];
    const c = document.createElement('canvas'); c.width = 1400; c.height = 900;
    const x = c.getContext('2d'); x.fillStyle = '#eef2f0'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#9ab'; x.fillRect(80, 80, 500, 300);
    x.fillStyle = '#111'; x.font = '44px "Courier New", monospace';
    lineas.forEach((l, i) => x.fillText(l, 140, 600 + i * 70));
    return c.toDataURL('image/png').split(',')[1];
  });
  await pagina.click('button:has-text("Leer cédula")');
  await pagina.setInputFiles('.modal input[type=file]', { name: 'reverso.png', mimeType: 'image/png', buffer: Buffer.from(foto, 'base64') });
  await pagina.waitForFunction(() => document.querySelector('#f_cedula').value === '1098765432', null, { timeout: 90000 });
  assert.equal(await pagina.inputValue('#f_apellidos'), 'PRUEBA GOMEZ');
  assert.equal(await pagina.inputValue('#f_nombres'), 'LAURA');

  await pagina.context().setOffline(true);
  await pagina.fill('#f_cedula', '1.098.765.432');
  await pagina.fill('#f_nombres', 'Laura');
  await pagina.fill('#f_apellidos', 'Gómez');
  await pagina.fill('#f_telefono', '3015556677');
  await pagina.fill('#f_mesa', '7');
  await pagina.fill('#f_direccion', 'Calle 45 # 12-30');
  // Sin autorización no se guarda
  await pagina.click('text=Guardar registro');
  await pagina.waitForSelector('.errores li');
  assert.match(await pagina.textContent('.errores'), /Ley 1581/);
  await pagina.check('.consentimiento .check.obligatorio input');
  // Ubicación: una sola captura al tocar "Capturar en vivo" (sin internet no llena la dirección, pero guarda el punto)
  await pagina.click('button:has-text("Capturar en vivo")');
  await pagina.waitForSelector('.gps.ok');
  assert.match(await pagina.textContent('.ubicacion-registro'), /Coordenadas: 4\.6097/);
  await pagina.click('text=Guardar registro');
  await pagina.waitForFunction(() => document.querySelector('.indicador-sync')?.textContent.includes('⏳'));
  assert.equal(tabla('Votantes').length, 0, 'aún no llega al servidor');

  // Vuelve la señal => se sincroniza solo
  await pagina.context().setOffline(false);
  await pagina.evaluate(() => window.dispatchEvent(new Event('online')));
  try {
    await pagina.waitForFunction(() => document.querySelector('.indicador-sync')?.textContent.trim() === '✓', null, { timeout: 15000 });
  } catch (e) {
    console.error('Indicador:', await pagina.textContent('.indicador-sync'), await pagina.evaluate(() => navigator.onLine));
    console.error('Cola:', await pagina.evaluate(() => new Promise((r) => { const q = indexedDB.open('campana-db'); q.onsuccess = () => { try { const db = q.result; const st = ['cola']; const t = db.transaction(st, 'readonly'); const out = {}; let n = st.length; st.forEach((s) => { const g = t.objectStore(s).getAll(); g.onsuccess = () => { out[s] = g.result.filter((x) => !String(x.clave || '').startsWith('cache')).map((x) => JSON.stringify(Object.assign({}, x, { datos: undefined }))); if (--n === 0) r(out); }; }); } catch (e) { r(String(e)); } }; q.onerror = () => r('err'); })));
    throw e;
  }
  const v = tabla('Votantes');
  assert.equal(v.length, 1);
  assert.equal(v[0].cedula, '1098765432');
  assert.equal(v[0].afiliacion, 'SIN_DATO', 'sin autorización de dato sensible no se guarda afiliación');
  assert.ok(Math.abs(Number(v[0].lat) - 4.6097) < 0.001, 'GPS del registro capturado');
  assert.equal(tabla('Consentimientos')[0].id, v[0].consentimientoId);

  // Consulta (queda auditada)
  await pagina.goto(srv.base + '/#votantes');
  await pagina.waitForSelector('#contenido table >> text=Laura Gómez'); // la fila de la lista, no el aviso de sincronización
  assert.ok(tabla('Auditoria').some((a) => a.accion === 'votantes.listar'));
});
