/** Equipo: integrantes según jerarquía, alta con clave temporal enviada por WhatsApp, roles y permisos. */
import { h, limpiar, tarjeta, tabla, formulario, modal, aviso, errorAviso, fmt } from '../ui.js';
import { llamar } from '../api.js';
import { estado, puede, emitir } from '../estado.js';
import { zonas as catZonas, opciones } from '../catalogos.js';
import { MODULOS, ACCIONES, ALCANCES } from '../../../shared/core.js';

export async function render(cont) {
  const [zs, roles] = await Promise.all([catZonas(), llamar('roles.listar', {})]);
  const asignables = roles.filter((r) => r.activo !== false && (estado.perfil.nivel === 1 || Number(r.nivel) > estado.perfil.nivel));
  const lista = h('div');
  const cargar = async () => {
    try {
      const u = await llamar('equipo.listar', {});
      limpiar(lista,
        puede('equipo', 'crear') ? h('button', { class: 'primario', onclick: () => editar(null, u) }, '+ Agregar integrante') : null,
        h('p', { class: 'nota' }, u.length + ' integrantes visibles para su nivel'),
        tabla([
          { titulo: 'Nombre', valor: (x) => x.nombre }, { titulo: 'Rol', valor: (x) => (roles.find((r) => r.codigo === x.rolCodigo) || {}).nombre || x.rolCodigo },
          { titulo: 'Superior', valor: (x) => x.superiorNombre }, { titulo: 'Contacto', valor: (x) => x.email || x.telefono },
          { titulo: 'Último acceso', valor: (x) => fmt.fecha(x.ultimoAcceso) }, { titulo: 'Estado', valor: (x) => (x.activo === false ? 'Inactivo' : 'Activo') }
        ], u, puede('equipo', 'editar') ? (x) => editar(x, u) : null));
    } catch (e) { limpiar(lista, h('p', { class: 'error' }, e.message)); }
  };
  cont.append(tarjeta(null, lista));

  async function editar(u, todos) {
    const nuevo = !u;
    const f = formulario([
      { nombre: 'nombre', etiqueta: 'Nombre completo', requerido: true },
      { nombre: 'email', etiqueta: 'Correo', tipo: 'email', atributos: nuevo ? {} : { disabled: true } },
      { nombre: 'telefono', etiqueta: 'Celular', tipo: 'tel', atributos: nuevo ? {} : { disabled: true } },
      { nombre: 'rolCodigo', etiqueta: 'Rol', tipo: 'select', requerido: true, opciones: opciones(asignables, 'codigo', (r) => r.nombre + ' (nivel ' + r.nivel + ')') },
      { nombre: 'superiorId', etiqueta: 'Superior directo', tipo: 'select', opciones: opciones(todos.filter((x) => !u || x.id !== u.id)), vacio: 'Yo' },
      { nombre: 'zonaIds', etiqueta: 'Zonas', tipo: 'multiselect', opciones: opciones(zs) },
      nuevo ? { nombre: 'mayorDeEdad', etiqueta: 'Confirmo que la persona es mayor de 18 años', tipo: 'checkbox', requerido: true } : null,
      nuevo ? null : { nombre: 'activo', etiqueta: 'Activo', tipo: 'checkbox' }
    ].filter(Boolean), u ? Object.assign({}, u, { superiorId: u.superiorId === estado.perfil.id ? '' : u.superiorId }) : {});
    const acciones = [{ texto: 'Cancelar', valor: null }];
    if (!nuevo) acciones.push({ texto: 'Restablecer clave', valor: 'clave', clase: 'secundario' });
    acciones.push({ texto: 'Guardar', valor: 'ok', antes: () => f.validar() });
    const r = await modal(nuevo ? 'Nuevo integrante' : u.nombre, f.el, acciones);
    if (!r) return;
    try {
      if (r === 'clave') return mostrarCredenciales(await llamar('equipo.restablecerClave', { id: u.id }));
      const d = f.leer();
      d.superiorId = d.superiorId || estado.perfil.id;
      if (nuevo) mostrarCredenciales(await llamar('equipo.crear', d));
      else { await llamar('equipo.editar', Object.assign({ id: u.id }, d)); aviso('Integrante actualizado', 'ok'); }
      cargar();
    } catch (e) { errorAviso(e); }
  }

  function mostrarCredenciales(r) {
    modal('Credenciales temporales', h('div', null,
      h('p', null, 'Clave temporal: ', h('code', null, r.claveTemporal)),
      h('p', { class: 'nota' }, 'Se mostrará solo esta vez. La persona deberá cambiarla al ingresar.'),
      r.enlaceWhatsApp ? h('a', { class: 'boton primario', href: r.enlaceWhatsApp, target: '_blank', rel: 'noopener' }, 'Enviar por WhatsApp') : null));
  }

  if (puede('equipo', 'admin')) {
    const cuerpo = h('div');
    const pintarRoles = () => limpiar(cuerpo, h('button', { onclick: () => editarRol({ permisos: [] }) }, '+ Rol personalizado'),
      tabla([{ titulo: 'Código', valor: (r) => r.codigo }, { titulo: 'Rol', valor: (r) => r.nombre }, { titulo: 'Nivel', valor: (r) => r.nivel }, { titulo: 'Alcance', valor: (r) => r.alcance },
        { titulo: 'Permisos', valor: (r) => (r.permisos || []).join(', ') }], roles, (r) => (r.codigo === 'ADMIN' ? null : editarRol(r))));
    const editarRol = async (rol) => {
      const f = formulario([
        { nombre: 'codigo', etiqueta: 'Código', requerido: true, atributos: rol.codigo ? { readonly: true } : {} },
        { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
        { nombre: 'nivel', etiqueta: 'Nivel (2 = alto … 9 = bajo)', tipo: 'number', requerido: true, atributos: { min: 2, max: 9 } },
        { nombre: 'alcance', etiqueta: 'Alcance de datos', tipo: 'select', requerido: true, opciones: ALCANCES.map((a) => ({ valor: a, texto: a })) }
      ], rol);
      const sel = new Set(rol.permisos || []);
      const matriz = h('table', { class: 'tabla matriz' }, h('tr', null, h('th', null, 'Módulo'), ACCIONES.map((a) => h('th', null, a))),
        MODULOS.map((m) => h('tr', null, h('td', null, m.nombre), ACCIONES.map((a) => {
          const k = m.codigo + '.' + a;
          const c = h('input', { type: 'checkbox', checked: sel.has(k) || sel.has(m.codigo + '.*'), onchange: () => { if (c.checked) sel.add(k); else { sel.delete(k); sel.delete(m.codigo + '.*'); } } });
          return h('td', null, c);
        }))));
      if (await modal('Rol', h('div', null, f.el, h('div', { class: 'tabla-cont' }, matriz)), [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', valor: 'ok', antes: () => f.validar() }]) !== 'ok') return;
      try { await llamar('roles.guardar', Object.assign(f.leer(), { permisos: [...sel] })); aviso('Rol guardado', 'ok'); emitir('recargar-vista'); } catch (e) { errorAviso(e); }
    };
    pintarRoles();
    cont.append(tarjeta('Roles, niveles y permisos', cuerpo));
  }
  cargar();
}
