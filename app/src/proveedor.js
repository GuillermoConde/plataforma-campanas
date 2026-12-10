/**
 * Panel web del proveedor (página aparte: proveedor.html).
 * Lee y opera la hoja maestra a través del Web App maestro con la PROVEEDOR_API_KEY.
 * - La API key se guarda solo en sessionStorage (se borra al cerrar la pestaña).
 * - No muestra secretos de instancia: el secreto de una campaña nueva se ve una sola vez.
 * - No contiene datos personales de votantes: solo métricas agregadas por campaña.
 */
import './estilos.css';
import { postJson } from './api.js';
import { MASTER_URL } from './config.js';

const raiz = document.getElementById('panel');
const CLAVE = 'proveedor_api_key';
const URL_CLAVE = 'proveedor_master_url';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-CO');
const ETIQUETAS = { activa: 'Activa', por_vencer: 'Por vencer', gracia: 'En gracia', vencida: 'Vencida', suspendida: 'Suspendida', pendiente: 'Pendiente' };

function aviso(texto, tipo = 'ok') {
  const caja = document.getElementById('avisos');
  const d = document.createElement('div');
  d.className = 'aviso' + (tipo === 'ok' ? ' aviso-ok' : '');
  d.textContent = texto;
  caja.appendChild(d);
  setTimeout(() => d.remove(), 6000);
}

function urlMaestra() { return sessionStorage.getItem(URL_CLAVE) || MASTER_URL; }

export async function llamarProveedor(accion, datos = {}) {
  const apiKey = sessionStorage.getItem(CLAVE);
  return postJson(urlMaestra(), { accion, datos: { ...datos, apiKey } }, { reintentos: 1 });
}

function pantallaAcceso(error) {
  raiz.innerHTML = `
    <form class="formulario tarjeta" id="f_acceso" style="max-width:420px;margin:3rem auto">
      <h1 class="titulo-vista">Panel del proveedor</h1>
      <p>Ingrese la API key del proveedor (propiedad <code>PROVEEDOR_API_KEY</code> del script maestro). Solo se guarda mientras esta pestaña esté abierta.</p>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      <label class="campo">URL del Web App maestro
        <input id="f_url" type="url" required value="${esc(urlMaestra())}" placeholder="https://script.google.com/macros/s/.../exec"></label>
      <label class="campo">API key
        <input id="f_key" type="password" required autocomplete="off"></label>
      <button class="primario grande">Entrar</button>
    </form>`;
  raiz.querySelector('#f_acceso').addEventListener('submit', (ev) => {
    ev.preventDefault();
    sessionStorage.setItem(URL_CLAVE, raiz.querySelector('#f_url').value.trim());
    sessionStorage.setItem(CLAVE, raiz.querySelector('#f_key').value.trim());
    cargar();
  });
}

let datos = null;
let filtro = { texto: '', licencia: '' };

async function cargar() {
  if (!sessionStorage.getItem(CLAVE) || !urlMaestra()) return pantallaAcceso();
  raiz.innerHTML = '<div class="cargando-inicial">Consultando la hoja maestra…</div>';
  try {
    datos = await llamarProveedor('proveedor.panel');
    pintar();
  } catch (e) {
    if (e.codigo === 'CREDENCIALES' || e.codigo === 'BLOQUEADO') sessionStorage.removeItem(CLAVE);
    pantallaAcceso(e.message);
  }
}

function indicador(titulo, valor) {
  return `<div class="tarjeta indicador"><small>${esc(titulo)}</small><strong>${esc(valor)}</strong></div>`;
}

function pintar() {
  const r = datos.resumen;
  const max = Math.max(1, ...datos.ventasPorMes.map((v) => v.valor));
  raiz.innerHTML = `
    <div class="fila" style="justify-content:space-between;align-items:center">
      <h1 class="titulo-vista">Panel del proveedor</h1>
      <div class="acciones">
        <button id="b_recargar">Actualizar</button>
        <button id="b_nueva" class="primario">+ Nueva campaña</button>
        <button id="b_salir" class="secundario">Salir</button>
      </div>
    </div>
    <small>Datos al ${esc(new Date(datos.generado).toLocaleString('es-CO'))}</small>
    <div class="indicadores">
      ${indicador('Campañas', r.campanas)}${indicador('Activas', r.activas)}${indicador('Por vencer', r.porVencer)}
      ${indicador('En gracia', r.enGracia)}${indicador('Vencidas', r.vencidas)}${indicador('Suspendidas', r.suspendidas)}
      ${indicador('Sin instalar', r.sinInstalar)}${indicador('Ingresos', pesos(r.ingresos))}${indicador('Votantes (total)', Number(r.votantes).toLocaleString('es-CO'))}
    </div>
    <section class="tarjeta"><h2>Ventas por mes</h2>
      ${datos.ventasPorMes.length ? `<div class="barras">${datos.ventasPorMes.map((v) => `
        <div class="barra"><span>${esc(v.mes)}</span><div class="barra-pista"><div class="barra-valor" style="width:${(v.valor / max * 100).toFixed(1)}%;background:var(--primario)"></div></div><span>${pesos(v.valor)}</span></div>`).join('')}</div>`
        : '<p class="vacio">Aún no hay ventas registradas.</p>'}
    </section>
    <section class="tarjeta"><h2>Campañas</h2>
      <div class="filtros">
        <input id="f_texto" placeholder="Buscar candidato, municipio, código…" value="${esc(filtro.texto)}">
        <select id="f_lic"><option value="">Todas</option>${Object.keys(ETIQUETAS).map((k) => `<option value="${k}" ${filtro.licencia === k ? 'selected' : ''}>${ETIQUETAS[k]}</option>`).join('')}</select>
      </div>
      <div class="tabla-cont" id="tabla"></div>
    </section>
    <section class="tarjeta"><h2>Versiones publicadas</h2>
      <div class="tabla-cont"><table class="tabla"><thead><tr><th>Plataforma</th><th>Versión</th><th>Mínima</th><th>Obligatoria</th><th>Fecha</th></tr></thead><tbody>
      ${(datos.versiones || []).map((v) => `<tr><td>${esc(v.plataforma)}</td><td>${esc(v.version)}</td><td>${esc(v.minimaSoportada)}</td><td>${v.obligatoria ? 'Sí' : 'No'}</td><td>${esc(String(v.fecha || '').substring(0, 10))}</td></tr>`).join('') || '<tr><td colspan="5" class="vacio">Sin versiones</td></tr>'}
      </tbody></table></div>
    </section>
    <section class="tarjeta"><h2>Últimos eventos</h2>
      <div class="tabla-cont"><table class="tabla"><thead><tr><th>Fecha</th><th>Campaña</th><th>Evento</th><th>Detalle</th></tr></thead><tbody>
      ${(datos.eventos || []).map((e) => `<tr><td>${esc(String(e.fecha || '').replace('T', ' ').substring(0, 16))}</td><td>${esc(e.tenantId)}</td><td>${esc(e.evento)}</td><td><code>${esc(typeof e.detalle === 'string' ? e.detalle : JSON.stringify(e.detalle))}</code></td></tr>`).join('') || '<tr><td colspan="4" class="vacio">Sin eventos</td></tr>'}
      </tbody></table></div>
    </section>`;
  raiz.querySelector('#b_recargar').onclick = cargar;
  raiz.querySelector('#b_salir').onclick = () => { sessionStorage.removeItem(CLAVE); pantallaAcceso(); };
  raiz.querySelector('#b_nueva').onclick = formularioNueva;
  raiz.querySelector('#f_texto').oninput = (ev) => { filtro.texto = ev.target.value; pintarTabla(); };
  raiz.querySelector('#f_lic').onchange = (ev) => { filtro.licencia = ev.target.value; pintarTabla(); };
  pintarTabla();
}

export function filtrarInstancias(lista, f) {
  const t = String(f.texto || '').toLowerCase().trim();
  return lista.filter((i) => (!f.licencia || i.licencia === f.licencia || (f.licencia === 'pendiente' && !i.instalada)) &&
    (!t || [i.candidato, i.nombreCampana, i.municipio, i.departamento, i.codigoAcceso, i.tenantId, i.adminEmail].some((v) => String(v || '').toLowerCase().includes(t))));
}

function pintarTabla() {
  const lista = filtrarInstancias(datos.instancias, filtro)
    .sort((a, b) => String(a.vencimiento).localeCompare(String(b.vencimiento)));
  raiz.querySelector('#tabla').innerHTML = `<table class="tabla"><thead><tr>
    <th>Candidato / campaña</th><th>Lugar</th><th>Código</th><th>Licencia</th><th>Vence</th><th>Votantes</th><th>Usuarios</th><th>Versión</th><th>Último contacto</th><th>Pagado</th><th></th></tr></thead><tbody>
    ${lista.map((i) => `<tr>
      <td><strong>${esc(i.candidato)}</strong><br><small>${esc(i.nombreCampana)} · ${esc(i.cargo)}</small></td>
      <td>${esc(i.municipio)}<br><small>${esc(i.departamento)}</small></td>
      <td><code>${esc(i.codigoAcceso)}</code>${i.instalada ? '' : '<br><small>sin instalar</small>'}</td>
      <td><span class="chip">${esc(ETIQUETAS[i.licencia] || i.licencia)}</span>${i.dias != null && i.licencia !== 'suspendida' ? `<br><small>${esc(i.dias)} días</small>` : ''}</td>
      <td>${esc(i.vencimiento)}</td><td>${Number(i.votantes).toLocaleString('es-CO')}</td><td>${esc(i.usuarios)}</td>
      <td>${esc(i.versionApi)}</td><td>${esc(String(i.ultimoContacto || '').substring(0, 10))}</td><td>${pesos(i.valorPagado)}</td>
      <td class="acciones">
        <button data-renovar="${esc(i.tenantId)}">Renovar</button>
        <button data-suspender="${esc(i.tenantId)}" data-estado="${esc(i.estado)}" class="${i.estado === 'suspendida' ? '' : 'peligro'}">${i.estado === 'suspendida' ? 'Reactivar' : 'Suspender'}</button>
      </td></tr>`).join('') || '<tr><td colspan="11" class="vacio">No hay campañas con ese filtro</td></tr>'}
    </tbody></table>`;
  raiz.querySelectorAll('[data-renovar]').forEach((b) => { b.onclick = () => renovar(b.dataset.renovar); });
  raiz.querySelectorAll('[data-suspender]').forEach((b) => { b.onclick = () => suspender(b.dataset.suspender, b.dataset.estado !== 'suspendida'); });
}

function modal(html) {
  const fondo = document.createElement('div');
  fondo.className = 'modal-fondo';
  fondo.innerHTML = `<div class="modal">${html}</div>`;
  document.body.appendChild(fondo);
  return { el: fondo, cerrar: () => fondo.remove() };
}

function renovar(tenantId) {
  const m = modal(`<form class="formulario"><h2>Renovar licencia</h2><p>${esc(tenantId)}</p>
    <label class="campo">Meses a sumar<input name="meses" type="number" min="1" max="60" value="12"></label>
    <label class="campo">…o fecha exacta de vencimiento<input name="fecha" type="date"></label>
    <div class="modal-acciones"><button type="button" data-cerrar>Cancelar</button><button class="primario">Renovar</button></div></form>`);
  m.el.querySelector('[data-cerrar]').onclick = m.cerrar;
  m.el.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    try {
      const r = await llamarProveedor('proveedor.renovar', { tenantId, meses: f.get('fecha') ? 0 : Number(f.get('meses')), fecha: f.get('fecha') || '' });
      m.cerrar(); aviso('Licencia renovada hasta ' + r.vencimiento); cargar();
    } catch (e) { aviso(e.message, 'error'); }
  };
}

async function suspender(tenantId, suspenderla) {
  const m = modal(`<h2>${suspenderla ? 'Suspender' : 'Reactivar'} campaña</h2><p>${esc(tenantId)}</p>
    <p>${suspenderla ? 'La campaña quedará en solo lectura hasta que se reactive. Los datos no se borran.' : 'La campaña volverá a operar normalmente.'}</p>
    <div class="modal-acciones"><button data-cerrar>Cancelar</button><button data-ok class="${suspenderla ? 'peligro' : 'primario'}">Confirmar</button></div>`);
  m.el.querySelector('[data-cerrar]').onclick = m.cerrar;
  m.el.querySelector('[data-ok]').onclick = async () => {
    try { await llamarProveedor('proveedor.suspender', { tenantId, suspender: suspenderla }); m.cerrar(); aviso('Listo'); cargar(); } catch (e) { aviso(e.message, 'error'); }
  };
}

function formularioNueva() {
  const campos = [
    ['candidato', 'Candidato', 'text', true], ['nombreCampana', 'Nombre de la campaña', 'text', true], ['cargo', 'Cargo', 'text', true],
    ['municipio', 'Municipio', 'text'], ['departamento', 'Departamento', 'text'], ['adminEmail', 'Correo Google del administrador (cuenta del candidato)', 'email', true],
    ['telefonoContacto', 'Teléfono de contacto', 'tel'], ['valorPagado', 'Valor pagado (COP)', 'number'], ['meses', 'Meses de licencia', 'number'],
    ['nombreApp', 'Nombre de la app (marca blanca)', 'text'], ['colorPrimario', 'Color primario', 'color'], ['colorSecundario', 'Color secundario', 'color'], ['notas', 'Notas', 'text']
  ];
  const m = modal(`<form class="formulario"><h2>Nueva campaña</h2>
    ${campos.map(([k, t, tipo, req]) => `<label class="campo">${t}<input name="${k}" type="${tipo}" ${req ? 'required' : ''} ${k === 'meses' ? 'value="12" min="1"' : ''} ${k === 'colorPrimario' ? 'value="#0D47A1"' : ''} ${k === 'colorSecundario' ? 'value="#FFC107"' : ''}></label>`).join('')}
    <div class="modal-acciones"><button type="button" data-cerrar>Cancelar</button><button class="primario">Crear</button></div></form>`);
  m.el.querySelector('[data-cerrar]').onclick = m.cerrar;
  m.el.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    const campana = Object.fromEntries(new FormData(ev.target));
    campana.valorPagado = Number(campana.valorPagado || 0);
    campana.meses = Number(campana.meses || 12);
    try {
      const r = await llamarProveedor('proveedor.crearCampana', { campana });
      m.cerrar();
      const v = modal(`<h2>Campaña creada</h2>
        <p><strong>Copie estos datos ahora.</strong> El secreto no se vuelve a mostrar (en la hoja solo queda su hash).</p>
        <pre class="json">MASTER_URL     = ${esc(r.masterUrl)}
TENANT_ID      = ${esc(r.tenantId)}
TENANT_SECRETO = ${esc(r.secreto)}
Código de acceso para la app: ${esc(r.codigoAcceso)}
Vence: ${esc(r.vencimiento)}</pre>
        <p>Siga la guía <em>CONFIGURACION_MANUAL.md</em>, sección "D. Alta de cada campaña".</p>
        <div class="modal-acciones"><button data-copiar>Copiar</button><button data-cerrar class="primario">Listo</button></div>`);
      v.el.querySelector('[data-copiar]').onclick = () => navigator.clipboard.writeText(v.el.querySelector('pre').textContent).then(() => aviso('Copiado'));
      v.el.querySelector('[data-cerrar]').onclick = () => { v.cerrar(); cargar(); };
    } catch (e) { aviso(e.message, 'error'); }
  };
}

if (raiz) cargar();
