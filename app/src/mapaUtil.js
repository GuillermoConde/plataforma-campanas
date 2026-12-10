/** Utilidades puras del mapa (probables sin navegador). */

/** Agrega puntos [lat, lng, idxAfiliacion] en celdas de cuadrícula con su afiliación dominante. */
export function agregarPorCuadricula(puntos, tamanoGrados) {
  const celdas = new Map();
  for (const p of puntos) {
    const k = Math.floor(p[0] / tamanoGrados) + ':' + Math.floor(p[1] / tamanoGrados);
    let c = celdas.get(k);
    if (!c) { c = { lat: 0, lng: 0, n: 0, porAfi: {} }; celdas.set(k, c); }
    c.lat += p[0]; c.lng += p[1]; c.n++;
    c.porAfi[p[2]] = (c.porAfi[p[2]] || 0) + 1;
  }
  return [...celdas.values()].map((c) => {
    const dominante = Object.entries(c.porAfi).sort((a, b) => b[1] - a[1])[0][0];
    return { lat: c.lat / c.n, lng: c.lng / c.n, n: c.n, afi: Number(dominante) };
  });
}
