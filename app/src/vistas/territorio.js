/** Gestión territorial: avance por zona, zonas, puestos de votación y tareas de los equipos. */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt, barras } from '../ui.js';
import { llamar } from '../api.js';
import { puede, emitir } from '../estado.js';
import { zonas as catZonas, equipo as catEquipo, opciones, nombreDe } from '../catalogos.js';

export async function render(cont) {
  // Todas las consultas salen a la vez (antes iban una tras otra y la pantalla tardaba la suma).
  const pAvance = llamar('territorio.avance', {});
  const pTareas = llamar('tareas.listar', {});
  const pPuestos = puede('territorio', 'admin') ? llamar('territorio.puestos', {}) : null;
  [pAvance, pTareas, pPuestos].forEach((p) => p && p.catch(() => {}));
  const [zs, eq] = await Promise.all([catZonas(), catEquipo()]);
  const avance = h('div', null, h('p', { class: 'cargando' }, 'Cargando…')), tareas = h('div', null, h('p', { class: 'cargando' }, 'Cargando…')), admin = h('div', null, h('p', { class: 'cargando' }, 'Cargando…'));
  cont.append(tarjeta('Avance por territorio', avance), tarjeta('Tareas', tareas));
  if (puede('territorio', 'admin')) cont.append(tarjeta('Zonas y puestos de votación', admin));

  try {
    const a = await pAvance;
    limpiar(avance, barras(a.map((z) => ({ etiqueta: z.nombre + (z.meta ? ' (meta ' + fmt.numero(z.meta) + ')' : ''), valor: z.registrados }))),
      tabla([{ titulo: 'Zona', valor: (z) => z.nombre }, { titulo: 'Registrados', valor: (z) => fmt.numero(z.registrados) },
        { titulo: '% meta', valor: (z) => z.porcentaje === null ? '—' : z.porcentaje + '%' }, { titulo: 'Tareas aprobadas', valor: (z) => z.tareas.aprobadas + ' / ' + z.tareas.total }], a));
  } catch (e) { limpiar(avance, h('p', { class: 'error' }, e.message)); }

  let primeraCarga = true;
  const cargarTareas = async () => {
    try {
      const t = primeraCarga ? await pTareas : await llamar('tareas.listar', {});
      primeraCarga = false;
      limpiar(tareas,
        puede('territorio', 'crear') ? h('button', { class: 'primario', onclick: nuevaTarea }, '+ Asignar tarea') : null,
        tabla([
          { titulo: 'Tarea', valor: (x) => x.titulo },
          { titulo: 'Responsable', valor: (x) => x.asignadoNombre },
          { titulo: 'Estado', valor: (x) => h('span', { class: 'chip estado-' + x.estado }, x.estado) },
          { titulo: 'Puntos', valor: (x) => x.puntos },
          { titulo: '', valor: (x) => x.estado === 'reportada' && puede('territorio', 'editar') ? h('span', null,
            h('button', { onclick: (e) => { e.stopPropagation(); revisar(x, true); } }, 'Aprobar'),
            h('button', { class: 'secundario', onclick: (e) => { e.stopPropagation(); revisar(x, false); } }, 'Rechazar')) : '' }
        ], t, (x) => modal(x.titulo, h('div', null, h('p', null, x.descripcion || ''), x.evidencia ? h('p', null, h('strong', null, 'Evidencia: '), x.evidencia) : null))));
    } catch (e) { limpiar(tareas, h('p', { class: 'error' }, e.message)); }
  };
  const revisar = async (t, aprobar) => {
    try { await llamar('tareas.revisar', { id: t.id, aprobar }); aviso(aprobar ? 'Tarea aprobada: puntos otorgados' : 'Tarea rechazada', 'ok'); cargarTareas(); } catch (e) { errorAviso(e); }
  };
  const nuevaTarea = async () => {
    const f = formulario([
      { nombre: 'titulo', etiqueta: 'Título', requerido: true }, { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
      { nombre: 'asignadoA', etiqueta: 'Responsables', tipo: 'multiselect', requerido: true, opciones: opciones(eq) },
      { nombre: 'zonaId', etiqueta: 'Zona', tipo: 'select', opciones: opciones(zs) },
      { nombre: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'date' }, { nombre: 'puntos', etiqueta: 'Puntos al cumplirla', tipo: 'number', defecto: 25 }
    ]);
    if (await modal('Asignar tarea', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Asignar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
    try { const r = await llamar('tareas.crear', f.leer()); aviso(r.registros + ' tareas asignadas', 'ok'); cargarTareas(); } catch (e) { errorAviso(e); }
  };
  cargarTareas();

  if (puede('territorio', 'admin')) {
    let primerosPuestos = pPuestos;
    const pintarAdmin = async () => {
      const ps = primerosPuestos ? await primerosPuestos : await llamar('territorio.puestos', {});
      primerosPuestos = null;
      limpiar(admin,
        h('div', { class: 'acciones' }, h('button', { onclick: () => editarZona({}) }, '+ Zona'), h('button', { onclick: () => editarPuesto({}) }, '+ Puesto'),
          h('label', { class: 'boton' }, '⬆ Importar puestos (CSV)', h('input', { type: 'file', accept: '.csv', class: 'oculto', onchange: importar }))),
        h('p', { class: 'nota' }, 'CSV de puestos: codigo,nombre,direccion,municipio,lat,lng,mesas'),
        tabla([{ titulo: 'Zona', valor: (z) => z.nombre }, { titulo: 'Tipo', valor: (z) => z.tipo }, { titulo: 'Pertenece a', valor: (z) => nombreDe(zs, z.padreId) }, { titulo: 'Meta', valor: (z) => fmt.numero(z.metaVotantes) }], zs, editarZona),
        tabla([{ titulo: 'Código', valor: (p) => p.codigo }, { titulo: 'Puesto', valor: (p) => p.nombre }, { titulo: 'Mesas', valor: (p) => p.mesas }, { titulo: 'GPS', valor: (p) => (p.lat ? '✓' : '—') }], ps, editarPuesto));
    };
    const editarZona = async (z) => {
      const f = formulario([
        { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
        { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: ['departamento', 'municipio', 'comuna', 'localidad', 'barrio', 'corregimiento', 'vereda'].map((x) => ({ valor: x, texto: x })) },
        { nombre: 'padreId', etiqueta: 'Pertenece a', tipo: 'select', opciones: opciones(zs.filter((x) => x.id !== z.id)) },
        { nombre: 'municipio', etiqueta: 'Municipio' }, { nombre: 'metaVotantes', etiqueta: 'Meta de votantes', tipo: 'number' },
        { nombre: 'poligono', etiqueta: 'Polígono (JSON [[lat,lng],...]) opcional', tipo: 'textarea' }
      ], Object.assign({}, z, { poligono: z.poligono ? JSON.stringify(z.poligono) : '' }));
      if (await modal('Zona', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
      const d = f.leer();
      try { d.poligono = d.poligono ? JSON.parse(d.poligono) : null; } catch (e) { return aviso('Polígono inválido', 'error'); }
      try { await llamar('territorio.guardarZona', Object.assign({ id: z.id, creado: z.creado }, d)); aviso('Zona guardada', 'ok'); emitir('recargar-vista'); } catch (e) { errorAviso(e); }
    };
    const editarPuesto = async (p) => {
      const f = formulario([{ nombre: 'codigo', etiqueta: 'Código Registraduría', requerido: true }, { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
        { nombre: 'direccion', etiqueta: 'Dirección' }, { nombre: 'municipio', etiqueta: 'Municipio' }, { nombre: 'zonaId', etiqueta: 'Zona', tipo: 'select', opciones: opciones(zs) },
        { nombre: 'lat', etiqueta: 'Latitud', tipo: 'number', atributos: { step: 'any' } }, { nombre: 'lng', etiqueta: 'Longitud', tipo: 'number', atributos: { step: 'any' } },
        { nombre: 'mesas', etiqueta: 'Número de mesas', tipo: 'number' }], p);
      if (await modal('Puesto de votación', f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
      try { await llamar('territorio.guardarPuesto', Object.assign({ id: p.id }, f.leer())); aviso('Puesto guardado', 'ok'); pintarAdmin(); } catch (e) { errorAviso(e); }
    };
    const importar = async (ev) => {
      const texto = (await ev.target.files[0].text()).replace(/^\uFEFF/, '');
      const [cab, ...lineas] = texto.split(/\r?\n/).filter((l) => l.trim());
      const sep = (cab.match(/;/g) || []).length > (cab.match(/,/g) || []).length ? ';' : ',';
      const cols = partirCsv(cab, sep).map((c) => c.trim());
      const filas = lineas.map((l) => { const v = partirCsv(l, sep); return Object.fromEntries(cols.map((c, i) => [c, (v[i] || '').trim()])); });
      aviso('Importando ' + filas.length + ' puestos…', 'ok', 4000);
      try {
        const r = await llamar('territorio.importarPuestos', { filas }, { limiteMs: 120000, reintentarTiempo: false });
        aviso(r.registros + ' puestos importados' + (r.zonasCreadas ? ' y ' + r.zonasCreadas + ' zonas creadas' : ''), 'ok'); emitir('recargar-vista');
      } catch (e) { errorAviso(e); }
    };
    pintarAdmin().catch((e) => errorAviso(e));
  }
}

/** Parte una línea CSV respetando comillas ("calle 5, barrio" queda en un solo campo). */
export function partirCsv(linea, sep = ',') {
  const out = [];
  let actual = '', comillas = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (comillas) {
      if (c === '"' && linea[i + 1] === '"') { actual += '"'; i++; } else if (c === '"') comillas = false; else actual += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { out.push(actual); actual = ''; } else actual += c;
  }
  out.push(actual);
  return out;
}
