/**
 * Dirección del servidor central (Web App de la hoja maestra del proveedor).
 * No es secreta: solo atiende pedidos con código de campaña o con la API key del proveedor.
 * Si la variable VITE_MASTER_URL existe al compilar (GitHub → Variables → MASTER_URL), esa tiene prioridad.
 */
export const MASTER_URL_PREDETERMINADA = 'https://script.google.com/macros/s/AKfycbwtgUOg7_ZxD-4sfjtgvO3A_8iemhhkmdLiCTDhql0e8Dvjt-YpgOPwHwmmve6pyR1otA/exec';
