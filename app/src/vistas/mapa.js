/**
 * Mapa demográfico por colores (Leaflet + OpenStreetMap: gratis, sin tarjeta).
 * - Cada punto es un registro coloreado por afiliación (sin nombres ni cédulas).
 * - Con muchos puntos y zoom lejano, se agregan por cuadrícula (rápido en celulares).
 * - Marcadores anónimos de otras candidaturas.
 * - Coordinación: ubicación del equipo y mensajes segmentados por un círculo en el mapa.
 */
import L from 'leaflet';
import { h, limpiar, aviso, errorAviso, formulario, modal } from '../ui.js';
import { llamar } from '../api.js';
import { estado, puede } from '../estado.js';
import { obtenerUbicacion } from '../geo.js';
import { enviarABuzones } from '../tiempoReal.js';
import { agregarPorCuadricula } from '../mapaUtil.js';

const CENTRO_COLOMBIA = [4.5709, -74.2973];

export async function render(cont) {
  const lienzo = h('div', { class: 'mapa', id: 'mapa' });
  const leyenda = h('div', { class: 'leyenda' });
  const barra = h('div', { class: 'acciones' });
  cont.append(barra, lienzo, leyenda);

  const mapa = L.map(lienzo, { preferCanvas: true, zoomControl: true }).setView(CENTRO_COLOMBIA, 6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(mapa);
  const capaPuntos = L.layerGroup().addTo(mapa);
  const capaZonas = L.layerGroup().addTo(mapa);
  const capaPuestos = L.layerGroup();
  const capaEquipo = L.layerGroup();
  const capas = { 'Zonas': capaZonas, 'Puestos de votación': capaPuestos };
  if (estado.perfil.nivel <= 3) capas['Equipo en campo'] = capaEquipo;
  L.control.layers(null, capas).addTo(mapa);

  let datos = null;
  let modoAnonimo = false;
  const renderer = L.canvas({ padding: 0.3 });

  const pintar = () => {
    if (!datos) return;
    capaPuntos.clearLayers();
    const afis = datos.afiliaciones;
    const color = (i) => (afis[i] ? afis[i].color : '#777');
    const todos = datos.puntos.concat(datos.anonimos);
    const z = mapa.getZoom();
    if (todos.length > 4000 && z < 14) {
      const tam = z < 10 ? 0.05 : z < 12 ? 0.01 : 0.004;
      agregarPorCuadricula(todos, tam).forEach((c) => {
        L.circleMarker([c.lat, c.lng], { renderer, radius: Math.min(30, 4 + Math.sqrt(c.n)), color: color(c.afi), fillColor: color(c.afi), fillOpacity: 0.55, weight: 1 })
          .bindTooltip(c.n + ' registros').addTo(capaPuntos);
      });
    } else {
      datos.puntos.forEach((p) => L.circleMarker([p[0], p[1]], { renderer, radius: 5, color: color(p[2]), fillColor: color(p[2]), fillOpacity: 0.8, weight: 1 }).addTo(capaPuntos));
      datos.anonimos.forEach((p) => L.circleMarker([p[0], p[1]], { renderer, radius: 6, color: '#000', fillColor: color(p[2]), fillOpacity: 0.9, weight: 2, dashArray: '2' }).bindTooltip('Marcador anónimo').addTo(capaPuntos));
    }
  };

  const cargar = async () => {
    try {
      datos = await llamar('mapa.puntos', {});
      limpiar(leyenda, datos.afiliaciones.map((a, i) => {
        const n = datos.puntos.filter((p) => p[2] === i).length;
        return h('span', { class: 'leyenda-item' }, h('i', { style: { background: a.color } }), a.nombre + ' (' + n + ')');
      }), h('span', { class: 'nota' }, ' · ' + datos.puntos.length + ' registros con GPS. El mapa no muestra identidades.'));
      capaZonas.clearLayers();
      datos.zonas.forEach((z) => L.polygon(z.poligono, { color: (estado.conf.marca && estado.conf.marca.colorPrimario) || '#0D47A1', weight: 2, fillOpacity: 0.05 }).bindTooltip(z.nombre).addTo(capaZonas));
      capaPuestos.clearLayers();
      datos.puestos.forEach((p) => L.circleMarker([Number(p.lat), Number(p.lng)], { radius: 8, color: '#000', weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindPopup(h('div', null, h('strong', null, p.nombre), h('br'), p.direccion || '', h('br'), (p.mesas || 0) + ' mesas')).addTo(capaPuestos));
      pintar();
      const pts = datos.puntos.map((p) => [p[0], p[1]]).concat(datos.puestos.map((p) => [Number(p.lat), Number(p.lng)]));
      if (pts.length) mapa.fitBounds(L.latLngBounds(pts).pad(0.1), { maxZoom: 15 });
    } catch (e) { errorAviso(e); }
  };

  const cargarEquipo = async () => {
    try {
      const u = await llamar('equipo.ubicaciones', {});
      capaEquipo.clearLayers();
      u.forEach((x) => L.circleMarker([x.lat, x.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#6A1B9A', fillOpacity: 1 })
        .bindTooltip(x.nombre + ' (' + x.rol + ')').addTo(capaEquipo));
    } catch (e) { /* sin permiso o sin datos */ }
  };

  mapa.on('zoomend', pintar);
  mapa.on('overlayadd', (e) => { if (e.layer === capaEquipo) cargarEquipo(); });
  mapa.on('click', async (e) => {
    if (modoAnonimo) {
      modoAnonimo = false; lienzo.classList.remove('modo-marcar');
      const afis = (datos && datos.afiliaciones) || [];
      const f = formulario([
        { nombre: 'afiliacion', etiqueta: 'Afiliación observada', tipo: 'select', requerido: true, opciones: afis.map((a) => ({ valor: a.codigo, texto: a.nombre })) },
        { nombre: 'nota', etiqueta: 'Nota (sin datos personales)' }
      ]);
      if (await modal('Marcador anónimo', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) === 'ok') {
        try { await llamar('mapa.puntoAfinidad', Object.assign(f.leer(), { lat: e.latlng.lat, lng: e.latlng.lng })); aviso('Marcador guardado', 'ok'); cargar(); } catch (err) { errorAviso(err); }
      }
    } else if (lienzo.classList.contains('modo-geo')) {
      lienzo.classList.remove('modo-geo');
      mensajeGeo(e.latlng);
    }
  });

  async function mensajeGeo(centro) {
    const f = formulario([
      { nombre: 'radio', etiqueta: 'Radio (metros)', tipo: 'number', defecto: 1000, requerido: true },
      { nombre: 'texto', etiqueta: 'Mensaje', tipo: 'textarea', requerido: true }
    ]);
    const circulo = L.circle(centro, { radius: 1000, color: '#6A1B9A' }).addTo(mapa);
    f.entradas.radio.addEventListener('input', () => circulo.setRadius(Number(f.entradas.radio.value || 0)));
    const r = await modal('Mensaje a equipos en esta zona', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Enviar', valor: 'ok', antes: () => f.validar() }]);
    circulo.remove();
    if (r !== 'ok') return;
    try {
      const d = f.leer();
      const res = await llamar('chat.enviarGeo', { lat: centro.lat, lng: centro.lng, radio: d.radio, texto: d.texto });
      await enviarABuzones(res.destinatarios.map((x) => x.id), d.texto, estado.perfil.nombre).catch(() => false);
      aviso('Mensaje enviado a ' + res.registros + ' integrantes en la zona', 'ok');
    } catch (e) { errorAviso(e); }
  }

  barra.append(
    h('button', { onclick: cargar }, '↻ Actualizar'),
    h('button', { onclick: async () => { const p = await obtenerUbicacion(); if (p) mapa.setView([p.lat, p.lng], 16); else aviso('No se pudo obtener su ubicación', 'error'); } }, '📍 Mi ubicación'),
    h('button', { onclick: () => { modoAnonimo = true; lienzo.classList.add('modo-marcar'); aviso('Toque el mapa donde observó la presencia', 'info'); } }, '🏳 Marcador anónimo'),
    estado.perfil.nivel <= 3 && puede('chat', 'crear') ? h('button', { onclick: () => { lienzo.classList.add('modo-geo'); aviso('Toque el centro de la zona a la que quiere escribir', 'info'); } }, '📣 Mensaje por ubicación') : null
  );
  setTimeout(() => mapa.invalidateSize(), 50);
  await cargar();
  return () => mapa.remove();
}
