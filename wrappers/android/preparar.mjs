#!/usr/bin/env node
/**
 * Ajusta el proyecto Android generado por `npx cap add android`:
 *  - versionCode/versionName (versionCode SIEMPRE creciente: permite instalar la
 *    nueva APK encima de la anterior sin desinstalar).
 *  - applicationId y nombre (compilaciones con marca de un candidato).
 *  - Permisos: ubicación (registro y check-in GPS) y cámara (foto del E-14).
 *  - Ícono.
 *
 * Variables: APP_VERSION (1.2.3), APP_ID, APP_NOMBRE, ICONO (ruta png)
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const version = (process.env.APP_VERSION || '1.0.0').replace(/^v/, '');
const [ma, mi, pa] = version.split(/[.-]/).map((x) => Number(x) || 0);
const versionCode = ma * 1000000 + mi * 1000 + pa;
const appId = process.env.APP_ID || 'co.campana.app';
const nombre = process.env.APP_NOMBRE || 'Campaña';
const icono = process.env.ICONO || '../../app/public/iconos/icono-512.png';

const gradle = 'android/app/build.gradle';
let g = readFileSync(gradle, 'utf8');
g = g.replace(/versionCode \d+/, 'versionCode ' + versionCode)
  .replace(/versionName "[^"]*"/, 'versionName "' + version + '"')
  .replace(/applicationId "[^"]*"/, 'applicationId "' + appId + '"');
writeFileSync(gradle, g);

const manifiesto = 'android/app/src/main/AndroidManifest.xml';
let m = readFileSync(manifiesto, 'utf8');
const permisos = ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'CAMERA'];
for (const p of permisos) {
  if (!m.includes('android.permission.' + p)) {
    m = m.replace('</manifest>', '    <uses-permission android:name="android.permission.' + p + '" />\n</manifest>');
  }
}
if (!m.includes('android.hardware.camera')) {
  m = m.replace('</manifest>', '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n</manifest>');
}
writeFileSync(manifiesto, m);

const strings = 'android/app/src/main/res/values/strings.xml';
let s = readFileSync(strings, 'utf8');
const esc = nombre.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, "\\'");
s = s.replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">' + esc + '</string>')
  .replace(/<string name="title_activity_main">[^<]*<\/string>/, '<string name="title_activity_main">' + esc + '</string>');
writeFileSync(strings, s);

const res = 'android/app/src/main/res';
if (existsSync(icono)) {
  for (const d of readdirSync(res)) {
    if (d.startsWith('mipmap-anydpi')) rmSync(join(res, d), { recursive: true, force: true });
    if (d.startsWith('mipmap-') && !d.startsWith('mipmap-anydpi')) {
      for (const f of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
        if (existsSync(join(res, d, f))) copyFileSync(icono, join(res, d, f));
      }
    }
  }
}
console.log('Android preparado:', { version, versionCode, appId, nombre });
