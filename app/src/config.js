/**
 * Configuración de compilación. MASTER_URL es la URL del Web App central del
 * proveedor (hoja maestra). Se define en .env (VITE_MASTER_URL) o en el
 * workflow de GitHub Actions. Una misma compilación sirve a TODAS las campañas.
 */
/* global __APP_VERSION__ */
import { MASTER_URL_PREDETERMINADA } from './servidor-central.js';
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0-dev';
export const MASTER_URL = (import.meta.env && import.meta.env.VITE_MASTER_URL) || MASTER_URL_PREDETERMINADA;
/** Código de campaña fijo para compilaciones con marca de un candidato (APK personalizada). */
export const CODIGO_FIJO = (import.meta.env && import.meta.env.VITE_CODIGO_CAMPANA) || '';
/** tenantId de la compilación con marca (para buscar SUS actualizaciones, no las de la APK general). */
export const TENANT_FIJO = (import.meta.env && import.meta.env.VITE_TENANT) || '';

export function plataforma() {
  if (typeof window === 'undefined') return 'node';
  if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return 'android';
  if (window.escritorio) return 'escritorio';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  if (/Android/.test(ua)) return 'android-web';
  return 'web';
}
