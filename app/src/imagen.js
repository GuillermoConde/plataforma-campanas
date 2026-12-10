/**
 * Compresión de fotos en el celular antes de guardarlas/enviarlas.
 * Un E-14 legible queda en ~200-400 KB (en vez de 3-8 MB).
 */
export async function comprimirImagen(archivo, maxLado = 1800, calidad = 0.72, tipo = 'image/jpeg') {
  const bitmap = await cargarBitmap(archivo);
  const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * escala), hgt = Math.round(bitmap.height * escala);
  const lienzo = document.createElement('canvas');
  lienzo.width = w; lienzo.height = hgt;
  const ctx = lienzo.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, hgt);
  ctx.drawImage(bitmap, 0, 0, w, hgt);
  return lienzo.toDataURL(tipo, calidad);
}

function cargarBitmap(archivo) {
  if (window.createImageBitmap) return createImageBitmap(archivo, { imageOrientation: 'from-image' }).catch(() => cargarImg(archivo));
  return cargarImg(archivo);
}

function cargarImg(archivo) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolver(img); };
    img.onerror = rechazar;
    img.src = url;
  });
}

/** Logo de marca blanca reducido (cabe en la hoja de configuración). */
export async function reducirLogo(archivo) {
  let lado = 256, q = 0.85, r = '';
  do {
    r = await comprimirImagen(archivo, lado, q, 'image/webp');
    if (!r.startsWith('data:image/webp')) r = await comprimirImagen(archivo, lado, q, 'image/png');
    lado = Math.round(lado * 0.8); q -= 0.1;
  } while (r.length > 40000 && lado > 64);
  return r;
}

export function tamanoDataUrl(d) { return Math.round((String(d).length - String(d).indexOf(',') - 1) * 3 / 4); }
