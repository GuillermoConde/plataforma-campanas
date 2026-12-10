/**
 * Utilidades de interfaz sin framework (liviano para celulares de gama baja).
 */
export function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.substring(2), v);
      else if (k === 'html') el.innerHTML = v; // solo con contenido propio, nunca con datos de usuario
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  agregar(el, hijos);
  return el;
}

function agregar(el, hijos) {
  for (const c of hijos.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function limpiar(el, ...hijos) { el.replaceChildren(); agregar(el, hijos); return el; }

export function aviso(mensaje, tipo = 'info', ms = 3500) {
  const cont = document.getElementById('avisos');
  if (!cont) return;
  const a = h('div', { class: 'aviso aviso-' + tipo }, mensaje);
  cont.appendChild(a);
  setTimeout(() => a.remove(), ms);
}

export function errorAviso(e) {
  aviso(e && e.message ? e.message : String(e), 'error', 5000);
}

/** Diálogo modal. Devuelve una promesa con el valor de la acción elegida. */
export function modal(titulo, contenido, acciones = [{ texto: 'Cerrar', valor: null }]) {
  return new Promise((resolver) => {
    const fondo = h('div', { class: 'modal-fondo', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo });
    const cerrar = (v) => { fondo.remove(); resolver(v); };
    const caja = h('div', { class: 'modal' },
      h('h3', null, titulo),
      h('div', { class: 'modal-cuerpo' }, contenido),
      h('div', { class: 'modal-acciones' }, acciones.map((a) =>
        h('button', { class: a.clase || (a.valor ? 'primario' : ''), onclick: async () => {
          if (a.antes) { const ok = await a.antes(); if (ok === false) return; }
          cerrar(a.valor);
        } }, a.texto))));
    fondo.appendChild(caja);
    fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrar(null); });
    document.body.appendChild(fondo);
    const primero = caja.querySelector('input,select,textarea,button');
    if (primero) primero.focus();
  });
}

export async function confirmar(mensaje) {
  return (await modal('Confirmar', h('p', null, mensaje), [{ texto: 'Cancelar', valor: false }, { texto: 'Aceptar', valor: true }])) === true;
}

/**
 * Formulario declarativo.
 * campos: [{nombre, etiqueta, tipo, opciones:[{valor,texto}], requerido, ayuda, atributos}]
 */
export function formulario(campos, valores = {}) {
  const entradas = {};
  const el = h('div', { class: 'formulario' }, campos.map((c) => {
    if (c.tipo === 'titulo') return h('h4', { class: 'form-titulo' }, c.etiqueta);
    let input;
    const v = valores[c.nombre] ?? c.defecto ?? '';
    const comunes = Object.assign({ name: c.nombre, id: 'f_' + c.nombre, required: c.requerido }, c.atributos || {});
    if (c.tipo === 'select') {
      input = h('select', comunes, (c.vacio !== false ? [h('option', { value: '' }, c.vacio || '— Seleccione —')] : []),
        (c.opciones || []).map((o) => h('option', { value: o.valor, selected: String(o.valor) === String(v) }, o.texto)));
    } else if (c.tipo === 'multiselect') {
      const sel = Array.isArray(v) ? v.map(String) : [];
      input = h('select', Object.assign({ multiple: true, size: Math.min(6, (c.opciones || []).length || 2) }, comunes),
        (c.opciones || []).map((o) => h('option', { value: o.valor, selected: sel.includes(String(o.valor)) }, o.texto)));
    } else if (c.tipo === 'textarea') {
      input = h('textarea', Object.assign({ rows: 3 }, comunes));
      input.value = v;
    } else if (c.tipo === 'checkbox') {
      input = h('input', Object.assign({ type: 'checkbox', checked: v === true || v === 'true' }, comunes));
      entradas[c.nombre] = input;
      return h('label', { class: 'check' }, input, h('span', null, c.etiqueta), c.ayuda ? h('small', null, c.ayuda) : null);
    } else {
      input = h('input', Object.assign({ type: c.tipo || 'text', value: v }, comunes));
    }
    entradas[c.nombre] = input;
    return h('label', { class: 'campo', for: 'f_' + c.nombre }, h('span', null, c.etiqueta + (c.requerido ? ' *' : '')), input,
      c.ayuda ? h('small', null, c.ayuda) : null);
  }));
  return {
    el,
    entradas,
    leer() {
      const r = {};
      for (const c of campos) {
        const i = entradas[c.nombre];
        if (!i) continue;
        if (c.tipo === 'checkbox') r[c.nombre] = i.checked;
        else if (c.tipo === 'multiselect') r[c.nombre] = [...i.selectedOptions].map((o) => o.value);
        else if (c.tipo === 'number') r[c.nombre] = i.value === '' ? '' : Number(i.value);
        else r[c.nombre] = i.value.trim();
      }
      return r;
    },
    validar() {
      for (const c of campos) {
        const i = entradas[c.nombre];
        if (i && i.checkValidity && !i.checkValidity()) { i.reportValidity(); return false; }
      }
      return true;
    }
  };
}

/** Tabla simple con columnas [{titulo, valor:(fila)=>texto|Node}] */
export function tabla(columnas, filas, alClic) {
  if (!filas || !filas.length) return h('p', { class: 'vacio' }, 'Sin registros');
  return h('div', { class: 'tabla-cont' }, h('table', { class: 'tabla' },
    h('thead', null, h('tr', null, columnas.map((c) => h('th', null, c.titulo)))),
    h('tbody', null, filas.map((f) => h('tr', { class: alClic ? 'clic' : null, onclick: alClic ? () => alClic(f) : null },
      columnas.map((c) => h('td', { 'data-titulo': c.titulo }, c.valor(f))))))));
}

export function tarjeta(titulo, ...contenido) {
  return h('section', { class: 'tarjeta' }, titulo ? h('h3', null, titulo) : null, ...contenido);
}

export function indicador(etiqueta, valor, detalle) {
  return h('div', { class: 'indicador' }, h('strong', null, valor), h('span', null, etiqueta), detalle ? h('small', null, detalle) : null);
}

/** Barra horizontal (gráfica sin librerías). */
export function barras(datos, opciones = {}) {
  const max = Math.max(1, ...datos.map((d) => d.valor));
  return h('div', { class: 'barras' }, datos.map((d) => h('div', { class: 'barra' },
    h('span', { class: 'barra-etq' }, d.etiqueta),
    h('span', { class: 'barra-pista' }, h('span', { class: 'barra-valor', style: { width: (100 * d.valor / max) + '%', background: d.color || 'var(--primario)' } })),
    h('span', { class: 'barra-num' }, opciones.formato ? opciones.formato(d.valor) : d.valor))));
}

export async function conCarga(contenedor, promesa) {
  limpiar(contenedor, h('p', { class: 'cargando' }, 'Cargando…'));
  try { return await promesa; } catch (e) { limpiar(contenedor, h('p', { class: 'error' }, e.message || String(e))); throw e; }
}

export const fmt = {
  moneda: (n) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(n || 0)),
  numero: (n) => new Intl.NumberFormat('es-CO').format(Number(n || 0)),
  fecha: (s) => (s ? new Date(s).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : ''),
  dia: (s) => (s ? String(s).substring(0, 10) : '')
};

export function descargar(nombre, contenido, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['﻿' + contenido], { type: tipo }));
  const a = h('a', { href: url, download: nombre });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}

/** Reemplazo de window.prompt (no disponible en Electron). */
export async function pedirTexto(titulo, etiqueta, valor = '') {
  const f = formulario([{ nombre: 'v', etiqueta, tipo: 'textarea' }], { v: valor });
  const r = await modal(titulo, f.el, [{ texto: 'Cancelar', valor: null }, { texto: 'Aceptar', valor: 'ok' }]);
  return r === 'ok' ? f.leer().v : null;
}
