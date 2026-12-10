/**
 * Servidor local de pruebas de extremo a extremo:
 *  - sirve la PWA compilada (dist/)
 *  - /master  -> backend CENTRAL real (backend-master/src) sobre el simulador de Apps Script
 *  - /tenant  -> backend de CAMPAÑA real (backend-tenant/src) sobre el simulador
 * Todo en el mismo origen, compatible con la política CSP de la app.
 */
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearEntorno } from '../backend/gas-mock.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export function iniciarServidor(puerto) {
  const base = 'http://localhost:' + puerto;
  const maestra = crearEntorno().cargar(join(raiz, 'backend-master/src'));
  maestra.contexto.instalarMaestra();
  const alta = maestra.contexto.crearCampana({ nombreCampana: 'Campaña E2E', candidato: 'Prueba', adminEmail: 'admin@e2e.co', meses: 12 });
  maestra.contexto.Db.actualizar('Instancias', alta.tenantId, { apiUrl: base + '/tenant', estado: 'activa', colorPrimario: '#6A1B9A' });

  const campana = crearEntorno({
    fetchHandler: (url, op) => JSON.parse(JSON.stringify(maestra.contexto.manejarMaestra(JSON.parse(op.payload))))
  }).cargar(join(raiz, 'backend-tenant/src'));
  const inst = campana.contexto.instalarInstancia({ adminEmail: 'admin@e2e.co', nombreCampana: 'Campaña E2E', tenantId: alta.tenantId, tenantSecreto: alta.secreto, masterUrl: base + '/master' });
  campana.contexto.Licencia.revisar();
  // Marca blanca configurada por el administrador de la campaña (la de la instancia manda)
  campana.contexto.Conf.guardar('marca', { colorPrimario: '#6A1B9A', colorSecundario: '#FFC107', logo: '', eslogan: 'Prueba E2E' }, null);

  const servidor = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => { cuerpo += c; });
    req.on('end', () => {
      const url = new URL(req.url, base);
      if (req.method === 'POST' && (url.pathname === '/master' || url.pathname === '/tenant')) {
        const ctx = url.pathname === '/master' ? maestra.contexto : campana.contexto;
        const r = url.pathname === '/master' ? ctx.manejarMaestra(JSON.parse(cuerpo)) : ctx.Router.manejar(JSON.parse(cuerpo));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(r));
      }
      let ruta = join(raiz, 'dist', decodeURIComponent(url.pathname));
      if (!existsSync(ruta) || statSync(ruta).isDirectory()) ruta = join(raiz, 'dist/index.html');
      res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream' });
      res.end(readFileSync(ruta));
    });
  });
  return new Promise((r) => servidor.listen(puerto, () => r({ servidor, base, alta, claveAdmin: inst.claveTemporal, maestra, campana })));
}
