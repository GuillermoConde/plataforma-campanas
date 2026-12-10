/**
 * Marca blanca: logo y colores de cada campaña aplicados en tiempo de ejecución.
 */
export function luminancia(hex) {
  const c = String(hex || '#000').replace('#', '');
  const n = c.length === 3 ? c.split('').map((x) => x + x).join('') : c;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(n.substr(i, 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Color de texto legible (blanco o negro) sobre un fondo dado (WCAG). */
export function textoSobre(hex) {
  const L = luminancia(hex);
  return (1.05) / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#111111';
}

export function aplicarTema(marca) {
  const m = marca || {};
  const raiz = document.documentElement.style;
  const p = m.colorPrimario || '#0D47A1';
  const s = m.colorSecundario || '#FFC107';
  raiz.setProperty('--primario', p);
  raiz.setProperty('--secundario', s);
  raiz.setProperty('--sobre-primario', textoSobre(p));
  raiz.setProperty('--sobre-secundario', textoSobre(s));
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', p);
}
