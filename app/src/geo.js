/** Geolocalización del dispositivo (navegador, Android WebView, iOS PWA, Electron). */
export function obtenerUbicacion(opciones = {}) {
  return new Promise((resolver) => {
    if (!('geolocation' in navigator)) return resolver(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolver({ lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.round(p.coords.accuracy), fecha: new Date(p.timestamp).toISOString() }),
      () => resolver(null),
      { enableHighAccuracy: true, timeout: opciones.timeout || 15000, maximumAge: opciones.maximumAge ?? 30000 }
    );
  });
}
