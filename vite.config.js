/**
 * Compilación de la PWA (única para todas las campañas).
 * - base './' para funcionar en GitHub Pages (subruta), Capacitor (Android) y Electron.
 * - Genera asset-manifest.json para que el service worker precargue todo (offline).
 */
import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

function manifiestoDeRecursos() {
  return {
    name: 'asset-manifest',
    generateBundle(_, bundle) {
      const archivos = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      this.emitFile({
        type: 'asset',
        fileName: 'asset-manifest.json',
        source: JSON.stringify({ version: pkg.version, generado: new Date().toISOString(), archivos }, null, 1)
      });
    },
    // Cada compilación cambia el service worker => los clientes detectan la actualización.
    closeBundle() {
      const sw = new URL('./dist/sw.js', import.meta.url);
      if (existsSync(sw)) {
        const v = (process.env.APP_VERSION || pkg.version) + '-' + Date.now().toString(36);
        writeFileSync(sw, readFileSync(sw, 'utf8').replace(/__VERSION__/g, v));
      }
    }
  };
}

export default defineConfig({
  root: 'app',
  base: './',
  publicDir: 'public',
  define: {
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || pkg.version)
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      // proveedor.html: panel web del proveedor (no lo usa la app de campaña ni el service worker).
      input: { main: new URL('./app/index.html', import.meta.url).pathname, proveedor: new URL('./app/proveedor.html', import.meta.url).pathname }
    }
  },
  plugins: [manifiestoDeRecursos()],
  server: { fs: { allow: ['..'] } },
  test: {
    root: '.',
    include: ['tests/app/**/*.test.js'],
    environment: 'node'
  }
});
