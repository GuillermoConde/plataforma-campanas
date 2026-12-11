/**
 * Cada servicio de Google que usa el código debe tener su permiso en appsscript.json.
 * (El simulador no revisa permisos: sin esta prueba el error solo aparecería en Google.)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const PERMISOS = {
  DriveApp: 'https://www.googleapis.com/auth/drive',
  MailApp: 'https://www.googleapis.com/auth/script.send_mail',
  UrlFetchApp: 'https://www.googleapis.com/auth/script.external_request',
  SpreadsheetApp: 'https://www.googleapis.com/auth/spreadsheets',
  ScriptApp: 'https://www.googleapis.com/auth/script.scriptapp'
};

for (const backend of ['backend-master', 'backend-tenant']) {
  test(`${backend}: el manifiesto declara los permisos de los servicios usados`, () => {
    const dir = new URL(`../../${backend}/src/`, import.meta.url);
    const codigo = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
    const scopes = JSON.parse(readFileSync(new URL('appsscript.json', dir), 'utf8')).oauthScopes;
    for (const [servicio, scope] of Object.entries(PERMISOS)) {
      if (new RegExp('\\b' + servicio + '\\.').test(codigo)) assert.ok(scopes.includes(scope), `${backend} usa ${servicio} y falta ${scope}`);
    }
  });
}
