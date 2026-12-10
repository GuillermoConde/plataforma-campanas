/**
 * Firma táctil en pantalla (opcional u obligatoria según configuración).
 * Devuelve PNG en base64 que el servidor guarda en Drive como evidencia.
 */
import { h } from './ui.js';

export function crearPanelFirma() {
  const lienzo = h('canvas', { class: 'firma', width: 600, height: 200, 'aria-label': 'Área de firma' });
  const ctx = lienzo.getContext('2d');
  let dibujando = false, vacio = true;
  const pos = (e) => {
    const r = lienzo.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (lienzo.width / r.width), y: (e.clientY - r.top) * (lienzo.height / r.height) };
  };
  const limpiarLienzo = () => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.strokeStyle = '#ccc'; ctx.beginPath(); ctx.moveTo(20, 160); ctx.lineTo(580, 160); ctx.stroke();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; vacio = true;
  };
  limpiarLienzo();
  lienzo.addEventListener('pointerdown', (e) => { dibujando = true; vacio = false; lienzo.setPointerCapture(e.pointerId); const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
  lienzo.addEventListener('pointermove', (e) => { if (!dibujando) return; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); });
  lienzo.addEventListener('pointerup', () => { dibujando = false; });
  lienzo.style.touchAction = 'none';
  const el = h('div', { class: 'panel-firma' }, lienzo, h('button', { type: 'button', class: 'secundario', onclick: limpiarLienzo }, 'Borrar firma'));
  return { el, estaVacia: () => vacio, valor: () => (vacio ? '' : lienzo.toDataURL('image/png')), limpiar: limpiarLienzo };
}
