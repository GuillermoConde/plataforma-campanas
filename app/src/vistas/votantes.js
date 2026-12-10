/** Consulta de votantes (según alcance), detalle, edición y exportación auditada. */
import { h, tabla, limpiar, formulario, modal, aviso, errorAviso, fmt, descargar, confirmar } from '../ui.js';
import { llamar } from '../api.js';
import { puede, estado } from '../estado.js';
import { zonas, afiliaciones, opciones, nombreDe } from '../catalogos.js';

export async function render(cont) {
  const zs = await zonas();
  const afis = afiliaciones();
  const filtros = formulario([
    { nombre: 'texto', etiqueta: 'Buscar (cédula, nombre, barrio)' },
    { nombre: 'zonaId', etiqueta: 'Zona', tipo: 'select', opciones: opciones(zs), vacio: 'Todas' },
    { nombre: 'afiliacion', etiqueta: 'Afiliación', tipo: 'select', opciones: opciones(afis, 'codigo'), vacio: 'Todas' },
    { nombre: 'mesa', etiqueta: 'Mesa', tipo: 'number' }
  ]);
  let pagina = 1;
  const resultado = h('div');
  const buscar = async () => {
    limpiar(resultado, h('p', { class: 'cargando' }, 'Consultando…'));
    try {
      const r = await llamar('votantes.listar', Object.assign(filtros.leer(), { pagina, tamano: 50 }));
      const paginas = Math.max(1, Math.ceil(r.total / r.tamano));
      limpiar(resultado,
        h('p', { class: 'nota' }, fmt.numero(r.total) + ' votantes · esta consulta queda registrada en la auditoría'),
        tabla([
          { titulo: 'Cédula', valor: (v) => v.cedula },
          { titulo: 'Nombre', valor: (v) => v.nombres + ' ' + v.apellidos },
          { titulo: 'Mesa', valor: (v) => (v.puesto ? v.puesto + ' / ' : '') + (v.mesa || '') },
          { titulo: 'Zona', valor: (v) => nombreDe(zs, v.zonaId) },
          { titulo: 'Afiliación', valor: (v) => { const a = afis.find((x) => x.codigo === v.afiliacion); return h('span', { class: 'chip', style: { background: a ? a.color : '#999' } }, a ? a.nombre : v.afiliacion); } }
        ], r.items, detalle),
        h('div', { class: 'paginacion' },
          h('button', { disabled: pagina <= 1, onclick: () => { pagina--; buscar(); } }, '‹ Anterior'),
          h('span', null, 'Página ' + pagina + ' de ' + paginas),
          h('button', { disabled: pagina >= paginas, onclick: () => { pagina++; buscar(); } }, 'Siguiente ›')));
    } catch (e) { limpiar(resultado, h('p', { class: 'error' }, e.message)); }
  };

  const acciones = h('div', { class: 'acciones' }, h('button', { class: 'primario', onclick: () => { pagina = 1; buscar(); } }, 'Buscar'));
  if (puede('votantes', 'exportar')) {
    acciones.append(h('button', { onclick: async () => {
      if (!await confirmar('La exportación quedará registrada (quién, cuándo, qué filtros) y se guardará una copia en Drive. ¿Continuar?')) return;
      try { const r = await llamar('votantes.exportar', filtros.leer()); descargar(r.archivo, r.csv); aviso(r.registros + ' registros exportados', 'ok'); } catch (e) { errorAviso(e); }
    } }, '⬇ Exportar CSV'));
  }
  cont.append(h('div', { class: 'filtros' }, filtros.el, acciones), resultado);
  buscar();

  async function detalle(fila) {
    let v;
    try { v = await llamar('votantes.obtener', { id: fila.id }); } catch (e) { return errorAviso(e); }
    const editable = puede('votantes', 'editar');
    const f = formulario([
      { nombre: 'nombres', etiqueta: 'Nombres' }, { nombre: 'apellidos', etiqueta: 'Apellidos' },
      { nombre: 'telefono', etiqueta: 'Celular', tipo: 'tel' }, { nombre: 'email', etiqueta: 'Correo', tipo: 'email' },
      { nombre: 'puesto', etiqueta: 'Puesto' }, { nombre: 'mesa', etiqueta: 'Mesa', tipo: 'number' },
      { nombre: 'zonaId', etiqueta: 'Zona', tipo: 'select', opciones: opciones(zs) },
      { nombre: 'barrio', etiqueta: 'Barrio' }, { nombre: 'direccion', etiqueta: 'Dirección' },
      { nombre: 'afiliacion', etiqueta: 'Afiliación (requiere autorización de dato sensible)', tipo: 'select', opciones: opciones(afis, 'codigo') },
      { nombre: 'etiquetas', etiqueta: 'Etiquetas' }, { nombre: 'notas', etiqueta: 'Notas', tipo: 'textarea' }
    ], v);
    if (!editable) f.el.querySelectorAll('input,select,textarea').forEach((i) => { i.disabled = true; });
    const info = h('p', { class: 'nota' }, 'Cédula ' + v.cedula + ' · registrado ' + fmt.fecha(v.creado) + (v.lat ? ' · GPS ' + v.lat + ', ' + v.lng : '') + ' · consentimiento ' + v.consentimientoId);
    const verif = h('p', { class: v.puestoVerificado ? 'ok' : 'nota' }, v.puestoVerificado ? '✓ Puesto verificado en la Registraduría el ' + fmt.fecha(v.puestoVerificado) : 'Puesto sin verificar.');
    const urlReg = (estado.conf.registraduria && estado.conf.registraduria.urlConsulta) || 'https://www.registraduria.gov.co/';
    const botonesVerif = puede('votantes', 'crear') ? h('div', { class: 'acciones' },
      h('button', { type: 'button', class: 'secundario', onclick: async () => {
        try { await navigator.clipboard.writeText(v.cedula); aviso('Cédula copiada: péguela en "Consulta tu lugar de votación"', 'info', 6000); } catch (e) { /* sin portapapeles */ }
        window.open(urlReg, '_blank', 'noopener');
      } }, '🔎 Consultar en la Registraduría'),
      h('button', { type: 'button', onclick: async () => {
        const d = f.leer();
        try {
          const r2 = await llamar('votantes.verificarPuesto', { id: v.id, puesto: d.puesto, mesa: d.mesa });
          v.version = r2.version;
          limpiar(verif, '✓ Puesto verificado: ' + (r2.puesto || '') + ' mesa ' + (r2.mesa || ''));
          verif.className = 'ok';
        } catch (e) { errorAviso(e); }
      } }, '✓ Marcar puesto y mesa como verificados')) : null;
    const r = await modal('Votante', h('div', null, info, verif, botonesVerif, f.el), editable ? [{ texto: 'Cerrar', valor: null }, { texto: 'Guardar', valor: 'guardar' }] : undefined);
    if (r === 'guardar') {
      try {
        await llamar('votantes.editar', Object.assign(f.leer(), { id: v.id, version: v.version }));
        aviso('Cambios guardados', 'ok'); buscar();
      } catch (e) {
        if (e.codigo === 'CONFLICTO') aviso('Otro usuario cambió este registro. Se recargó la versión actual.', 'error');
        else errorAviso(e);
      }
    }
  }
}
