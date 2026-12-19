/**
 * Compilación de la PWA (única para todas las campañas).
 * - base './' para funcionar en GitHub Pages (subruta), Capacitor (Android) y Electron.
 * - Genera asset-manifest.json para que el service worker precargue todo (offline).
 */
import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';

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

/**
 * Lector de la cédula DIGITAL (OCR de la zona MRZ): copia el motor Tesseract y el idioma a app/public/ocr
 * para servirlos desde la misma página (el modelo OCR-B viene de app/ocr-datos) (sin CDN, la política de seguridad no permite scripts de afuera).
 */
function archivosOcr() {
  const origen = (r) => new URL('./node_modules/' + r, import.meta.url);
  const destino = new URL('./app/public/ocr/', import.meta.url);
  const archivos = {
    'worker.min.js': 'tesseract.js/dist/worker.min.js',
    'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-relaxedsimd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
    // Modelo OCR-B (la letra de la zona MRZ), de github.com/Shreeshrii/tessdata_ocrb, licencia Apache-2.0.
    'ocrb_int.traineddata': '../app/ocr-datos/ocrb_int.traineddata'
  };
  const copiar = () => {
    mkdirSync(destino, { recursive: true });
    for (const [nombre, ruta] of Object.entries(archivos)) {
      const o = origen(ruta);
      if (existsSync(o) && !existsSync(new URL(nombre, destino))) copyFileSync(o, new URL(nombre, destino));
    }
  };
  return { name: 'archivos-ocr', config: copiar };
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
  plugins: [archivosOcr(), manifiestoDeRecursos()],
  server: { fs: { allow: ['..'] } },
  test: {
    root: '.',
    include: ['tests/app/**/*.test.js'],
    environment: 'node'
  }
});
