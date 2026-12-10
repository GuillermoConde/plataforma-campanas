/**
 * Módulo Día "E" (jornada electoral).
 *  Testigo: check-in con GPS en su puesto, acta de escrutinio por mesa con
 *           validación de sumas y FOTO del E-14 desde la cámara. Todo funciona
 *           sin señal: se guarda en el celular y se envía al recuperar internet.
 *  Coordinación: tablero en tiempo real (Firebase) + consolidado oficial (Sheets),
 *           avance por puesto, testigos con check-in, asignación de testigos.
 */
import { h, limpiar, tarjeta, indicador, tabla, formulario, aviso, errorAviso, fmt, barras, confirmar, pedirTexto } from '../ui.js';
import { llamar, llamarConCache } from '../api.js';
import { estado, puede, bus } from '../estado.js';
import { encolar, sincronizar } from '../sync.js';
import { obtenerUbicacion } from '../geo.js';
import { comprimirImagen, tamanoDataUrl } from '../imagen.js';
import { publicarActa, escucharEscrutinio } from '../tiempoReal.js';
import { validarEscrutinio, consolidarEscrutinio, evaluarCheckin, CORPORACIONES } from '../../../shared/core.js';
import { puestos as catPuestos, equipo as catEquipo, opciones } from '../catalogos.js';
import { leerArchivoTabla } from '../hojas.js';

export async function render(cont) {
  const banner = h('div');
  const pestanas = h('div', { class: 'pestanas' });
  const cuerpo = h('div');
  cont.append(banner, pestanas, cuerpo);
  llamarConCache('diae.config').then((r) => {
    if (r.datos && r.datos.simulacro) limpiar(banner, h('p', { class: 'alerta simulacro' }, '🧪 MODO SIMULACRO: lo que registre es de práctica y se borrará. No cuenta para resultados ni puntos.'));
  }).catch(() => {});
  const vistas = [];
  const asignado = !!(estado.perfil && estado.perfil.puestoAsignado);
  if (puede('diae', 'crear') || asignado) vistas.push(['Mi mesa (testigo)', vistaTestigo]);
  if (estado.perfil.nivel <= 3) vistas.push(['Tablero en vivo', vistaTablero], ['Diferencias y preconteo', vistaControl]);
  if (puede('diae', 'admin')) vistas.push(['Asignar testigos', vistaAsignacion], ['Configurar jornada', vistaJornada]);
  let limpieza = null;
  const abrir = async (i) => {
    if (limpieza) { limpieza(); limpieza = null; }
    pestanas.querySelectorAll('button').forEach((b, j) => b.classList.toggle('activa', i === j));
    limpiar(cuerpo);
    limpieza = await vistas[i][1](cuerpo);
  };
  vistas.forEach(([t], i) => pestanas.append(h('button', { onclick: () => abrir(i) }, t)));
  if (vistas.length) await abrir(0); else cuerpo.append(h('p', null, 'Sin funciones de Día "E" para su rol.'));
  return () => { if (limpieza) limpieza(); };
}

async function vistaTestigo(cont) {
  let a;
  try { a = (await llamarConCache('diae.misAsignaciones')).datos; } catch (e) { cont.append(h('p', { class: 'error' }, e.message)); return; }
  const ps = await catPuestos();
  const puesto = a.puesto;
  const estadoCheckin = h('p');
  const ultimo = (a.checkins || []).filter((c) => c.valido === true).pop();
  estadoCheckin.textContent = ultimo ? '✓ Check-in registrado ' + fmt.fecha(ultimo.fecha) : 'Aún no ha hecho check-in.';

  const btnCheckin = h('button', { class: 'primario grande', onclick: async () => {
    btnCheckin.disabled = true;
    const pos = await obtenerUbicacion({ maximumAge: 0, timeout: 20000 });
    if (!pos) { aviso('Active el GPS para hacer check-in', 'error'); btnCheckin.disabled = false; return; }
    const ev = puesto ? evaluarCheckin(pos, puesto, a.radioCheckin) : { valido: true, motivo: '' };
    await encolar('diae.checkin', { lat: pos.lat, lng: pos.lng, precision: pos.precision, fecha: new Date().toISOString(), puestoId: puesto && puesto.id }, 'Check-in testigo');
    estadoCheckin.textContent = (ev.valido ? '✓ ' : '⚠ ') + 'Check-in guardado. ' + (ev.motivo || '') + (navigator.onLine ? '' : ' (se enviará al tener señal)');
    sincronizar().catch(() => {});
    btnCheckin.disabled = false;
  } }, '📍 Hacer check-in en mi puesto');

  cont.append(tarjeta('Mi puesto', puesto
    ? h('div', null, h('p', null, h('strong', null, puesto.codigo + ' - ' + puesto.nombre), h('br'), puesto.direccion || '', h('br'), 'Mesas asignadas: ' + ((a.mesas || []).join(', ') || 'todas')), estadoCheckin, btnCheckin)
    : h('p', { class: 'alerta' }, 'No tiene puesto asignado. Puede reportar mesas de cualquier puesto si su rol lo permite.')));

  // ---------- Acta E-14 (una por corporación) ----------
  const corps = (a.corporaciones || []).filter((c) => c.candidatos.length);
  if (!corps.length) { cont.append(h('p', { class: 'alerta' }, 'La coordinación aún no configuró los candidatos del tarjetón.')); return; }
  const zonaActa = h('div');
  const selCorp = h('select', { 'aria-label': 'Corporación', onchange: () => formularioActa(zonaActa, a, ps, puesto, corps.find((c) => c.codigo === selCorp.value)) },
    corps.map((c) => h('option', { value: c.codigo }, c.nombre)));
  cont.append(corps.length > 1 ? h('div', { class: 'selector-corporacion' }, h('label', null, 'Corporación del acta: ', selCorp)) : null, zonaActa);
  formularioActa(zonaActa, a, ps, puesto, corps[0]);
}

function formularioActa(destino, a, ps, puesto, corp) {
  limpiar(destino);
  const cont = destino;
  const candidatos = corp.candidatos;
  const mesasOpc = (a.mesas && a.mesas.length ? a.mesas : Array.from({ length: Number((puesto && puesto.mesas) || 0) }, (_, i) => String(i + 1)))
    .map((m) => ({ valor: m, texto: 'Mesa ' + m }));
  const campos = [];
  if (!puesto) campos.push({ nombre: 'puestoId', etiqueta: 'Puesto', tipo: 'select', requerido: true, opciones: opciones(ps, 'id', (p) => p.codigo + ' - ' + p.nombre) });
  campos.push(mesasOpc.length ? { nombre: 'mesa', etiqueta: 'Mesa', tipo: 'select', requerido: true, opciones: mesasOpc } : { nombre: 'mesa', etiqueta: 'Mesa', tipo: 'number', requerido: true });
  campos.push({ nombre: 'sufragantes', etiqueta: 'Total sufragantes (E-11)', tipo: 'number', requerido: true, atributos: { min: 0, inputmode: 'numeric' } });
  campos.push({ nombre: 'votosUrna', etiqueta: 'Total votos en la urna', tipo: 'number', requerido: true, atributos: { min: 0, inputmode: 'numeric' } });
  campos.push({ nombre: 'votosIncinerados', etiqueta: 'Votos incinerados', tipo: 'number', defecto: 0, atributos: { min: 0, inputmode: 'numeric' } });
  campos.push({ tipo: 'titulo', etiqueta: 'Votos por candidato / lista' });
  candidatos.forEach((c) => campos.push({ nombre: 'c_' + c.codigo, etiqueta: c.nombre + (c.partido ? ' (' + c.partido + ')' : ''), tipo: 'number', requerido: true, atributos: { min: 0, inputmode: 'numeric' } }));
  campos.push({ nombre: 'blanco', etiqueta: 'Votos en blanco', tipo: 'number', requerido: true, atributos: { min: 0, inputmode: 'numeric' } });
  campos.push({ nombre: 'nulos', etiqueta: 'Votos nulos', tipo: 'number', requerido: true, atributos: { min: 0, inputmode: 'numeric' } });
  campos.push({ nombre: 'noMarcados', etiqueta: 'Tarjetas no marcadas', tipo: 'number', requerido: true, atributos: { min: 0, inputmode: 'numeric' } });
  campos.push({ nombre: 'reclamacion', etiqueta: 'Se presentó reclamación en esta mesa', tipo: 'checkbox' });
  campos.push({ nombre: 'observaciones', etiqueta: 'Observaciones', tipo: 'textarea' });
  const f = formulario(campos);

  const verificacion = h('div', { class: 'verificacion-acta' });
  const leerActa = () => {
    const d = f.leer();
    const votos = {};
    candidatos.forEach((c) => { votos[c.codigo] = Number(d['c_' + c.codigo] || 0); });
    return {
      corporacion: corp.codigo, puestoId: puesto ? puesto.id : d.puestoId, mesa: d.mesa, sufragantes: d.sufragantes, votosUrna: d.votosUrna,
      votosIncinerados: d.votosIncinerados || 0, votos, blanco: d.blanco, nulos: d.nulos, noMarcados: d.noMarcados,
      reclamacion: d.reclamacion, observaciones: d.observaciones
    };
  };
  const revisar = () => {
    const v = validarEscrutinio(leerActa(), candidatos);
    limpiar(verificacion, h('p', null, 'Suma de votos: ', h('strong', null, v.total)),
      v.errores.map((e) => h('p', { class: 'error' }, '✗ ' + e)), v.advertencias.map((e) => h('p', { class: 'alerta' }, '⚠ ' + e)),
      v.ok ? h('p', { class: 'ok' }, '✓ Cuadra con el total de la urna') : null);
    return v;
  };
  f.el.addEventListener('input', revisar);

  let foto = '';
  const vista = h('div', { class: 'vista-foto' });
  const inputFoto = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'oculto', onchange: async () => {
    const archivo = inputFoto.files[0];
    if (!archivo) return;
    limpiar(vista, h('p', null, 'Procesando foto…'));
    try {
      foto = await comprimirImagen(archivo);
      limpiar(vista, h('img', { src: foto, alt: 'Foto del E-14' }), h('small', null, 'Tamaño: ' + Math.round(tamanoDataUrl(foto) / 1024) + ' KB'));
    } catch (e) { limpiar(vista, h('p', { class: 'error' }, 'No se pudo leer la foto')); }
  } });

  const guardar = h('button', { class: 'primario grande', onclick: async () => {
    if (!f.validar()) return;
    const v = revisar();
    if (!foto && !(await confirmar('¿Guardar sin la foto del E-14?'))) return;
    if (!v.ok && !(await confirmar('El acta no cuadra. ¿Guardarla de todos modos (quedará marcada para revisión)?'))) return;
    const acta = Object.assign(leerActa(), { fotoBase64: foto || undefined, fecha: new Date().toISOString(), simulacro: a.simulacro === true });
    guardar.disabled = true;
    try {
      const id = await encolar('diae.guardarActa', acta, 'Acta E-14 ' + corp.nombre + ' mesa ' + acta.mesa);
      if (a.dobleDigitacion) esperarComparacion(id);
      publicarActa(acta).catch(() => {});
      aviso(navigator.onLine ? 'Acta guardada y enviándose' : 'Acta guardada en el celular: se enviará al recuperar la señal', 'ok', 5000);
      foto = ''; limpiar(vista); inputFoto.value = '';
      sincronizar().catch(() => {});
    } catch (e) { errorAviso(e); } finally { guardar.disabled = false; }
  } }, 'Guardar acta');

  cont.append(tarjeta('Escrutinio de mesa (E-14) · ' + corp.nombre, a.dobleDigitacion ? h('p', { class: 'nota' }, 'Doble digitación activa: otra persona digitará esta misma mesa y el sistema comparará ambas.') : null, f.el, verificacion,
    h('div', { class: 'foto-acta' }, h('button', { class: 'grande', onclick: () => inputFoto.click() }, '📷 Tomar foto del E-14'), inputFoto, vista),
    guardar));
  revisar();
}

/** Con doble digitación, avisa si la digitación coincide con la de la otra persona cuando llega al servidor. */
function esperarComparacion(clienteId) {
  const oyente = (e) => {
    if (e.detail.item.clienteId !== clienteId) return;
    bus.removeEventListener('sincronizado', oyente);
    const r = e.detail.resultado || {};
    if (r.coincideConOtraDigitacion === true) aviso('✓ Coincide con la otra digitación de esta mesa', 'ok', 6000);
    else if (r.coincideConOtraDigitacion === false) aviso('⚠ No coincide con la otra digitación (' + r.camposDiferentes.join(', ') + '). Revise el E-14; la coordinación decidirá.', 'error', 10000);
  };
  bus.addEventListener('sincronizado', oyente);
}

async function vistaTablero(cont) {
  const vivo = h('div');
  const oficial = h('div');
  const general = h('div');
  cont.append(general, tarjeta('Resultados en tiempo real', vivo), oficial);
  let ultimo = null;
  const pintar = (c, candidatos, destino, extra) => {
    const datos = candidatos.map((k) => ({ etiqueta: k.nombre, valor: c.totales[k.codigo] || 0, color: k.esPropio ? 'var(--primario)' : '#8d8d8d' }))
      .concat([{ etiqueta: 'En blanco', valor: c.blanco, color: '#ddd' }, { etiqueta: 'Nulos', valor: c.nulos, color: '#bbb' }]);
    limpiar(destino, h('div', { class: 'indicadores' }, indicador('Mesas', fmt.numero(c.mesas)), indicador('Votos en urna', fmt.numero(c.votosUrna)), extra || null),
      barras(datos, { formato: fmt.numero }));
  };
  const cargarOficial = async () => {
    try {
      const r = await llamar('diae.consolidado', {});
      ultimo = r;
      limpiar(general, h('div', { class: 'indicadores' },
        indicador('Testigos con check-in', r.testigos.conCheckin + ' / ' + r.testigos.total),
        indicador('Reclamaciones', r.reclamaciones), r.simulacro ? indicador('Modo', 'SIMULACRO') : null));
      limpiar(oficial);
      r.corporaciones.forEach((k) => {
        const zona = h('div');
        pintar(k.consolidado, k.candidatos, zona, indicador('Avance', (k.avance ?? 0) + '%', k.consolidado.mesas + ' de ' + r.totalMesas));
        oficial.append(tarjeta('Consolidado oficial · ' + k.nombre, zona,
          k.discrepancias.length ? h('p', { class: 'alerta' }, '⚠ ' + k.discrepancias.length + ' mesa(s) con digitaciones distintas no suman hasta resolverlas (pestaña "Diferencias y preconteo").') : null,
          r.dobleDigitacion && k.pendientesSegunda ? h('p', { class: 'nota' }, k.pendientesSegunda + ' mesa(s) esperan la segunda digitación.') : null));
      });
      oficial.append(tarjeta('Avance por puesto', tabla([{ titulo: 'Puesto', valor: (p) => p.nombre }, { titulo: 'Actas', valor: (p) => p.reportadas + ' / ' + p.esperadas }], r.porPuesto),
        h('small', null, 'Actualizado ' + fmt.fecha(r.generado))));
    } catch (e) { limpiar(oficial, h('p', { class: 'error' }, e.message)); }
  };
  await cargarOficial();
  const intervalo = setInterval(cargarOficial, 60000);
  let cancelar = null;
  try {
    cancelar = await escucharEscrutinio((actas) => {
      if (!ultimo) return;
      limpiar(vivo);
      ultimo.corporaciones.forEach((k) => {
        const z = h('div');
        const propias = actas.filter((x) => (x.corporacion || ultimo.corporaciones[0].codigo) === k.codigo && (x.simulacro === true) === ultimo.simulacro);
        pintar(consolidarEscrutinio(propias, k.candidatos), k.candidatos, z);
        vivo.append(h('h4', null, k.nombre), z);
      });
    });
  } catch (e) { cancelar = null; }
  if (!cancelar) limpiar(vivo, h('p', { class: 'nota' }, 'Tiempo real no disponible (Firebase no configurado). Se muestra el consolidado oficial, actualizado cada minuto.'));
  return () => { clearInterval(intervalo); if (cancelar) cancelar(); };
}

/** Discrepancias de doble digitación + comparación con el preconteo oficial. */
async function vistaControl(cont) {
  const disc = h('div');
  const pre = h('div');
  cont.append(tarjeta('Mesas con digitaciones distintas', disc), tarjeta('Comparación con el preconteo oficial', pre));
  let r;
  try { r = await llamar('diae.consolidado', {}); } catch (e) { cont.append(h('p', { class: 'error' }, e.message)); return; }
  const todas = r.corporaciones.flatMap((k) => k.discrepancias.map((d) => Object.assign({ corpNombre: k.nombre }, d)));
  const resolver = async (d) => {
    const actas = await llamar('diae.actas', { puestoId: d.puesto, corporacion: d.corporacion });
    const dos = actas.filter((x) => d.actas.includes(x.id));
    const motivo = await pedirTexto('Elija la digitación correcta', 'Motivo (p. ej. "se verificó contra la foto del E-14")', '');
    if (motivo === null) return;
    const elegir = await new Promise((res) => {
      const m = h('div', { class: 'acciones' }, dos.map((x) => h('button', { onclick: () => { m.remove(); res(x.id); } },
        'Digitación ' + x.digitacion + (x.fotoUrl ? ' (con foto)' : ''))));
      disc.prepend(h('p', null, 'Puesto ' + d.puestoNombre + ', mesa ' + d.mesa + ' (' + d.corpNombre + '). Campos distintos: ' + d.campos.join(', ')), m);
      dos.forEach((x) => { if (x.fotoUrl) disc.prepend(h('a', { href: x.fotoUrl, target: '_blank', rel: 'noopener' }, 'Ver foto digitación ' + x.digitacion)); });
    });
    try { await llamar('diae.resolverDiscrepancia', { actaId: elegir, motivo }); aviso('Mesa resuelta', 'ok'); limpiar(cont); vistaControl(cont); } catch (e) { errorAviso(e); }
  };
  limpiar(disc, todas.length
    ? tabla([{ titulo: 'Corporación', valor: (d) => d.corpNombre }, { titulo: 'Puesto', valor: (d) => d.puestoNombre }, { titulo: 'Mesa', valor: (d) => d.mesa },
      { titulo: 'Campos distintos', valor: (d) => d.campos.join(', ') }, { titulo: '', valor: (d) => puede('diae', 'editar') ? h('button', { onclick: (e) => { e.stopPropagation(); resolver(d); } }, 'Resolver') : '' }], todas)
    : h('p', { class: 'ok' }, r.dobleDigitacion ? '✓ No hay diferencias entre digitaciones.' : 'La doble digitación está desactivada (Configurar jornada).'));

  // Preconteo
  const selCorp = h('select', { 'aria-label': 'Corporación' }, r.corporaciones.map((k) => h('option', { value: k.codigo }, k.nombre)));
  const resultado = h('div');
  const comparar = async () => {
    try {
      const c = await llamar('diae.compararPreconteo', { corporacion: selCorp.value });
      if (!c.filasPreconteo) return limpiar(resultado, h('p', { class: 'nota' }, 'Aún no se ha cargado el preconteo de esta corporación.'));
      limpiar(resultado, h('div', { class: 'indicadores' }, indicador('Mesas comparadas', c.comparadas), indicador('Con diferencias', c.conDiferencias),
        indicador('Sin preconteo', c.sinPreconteo), indicador('Sin acta propia', c.sinActa)),
        tabla([{ titulo: 'Opción', valor: (k) => k.nombre }, { titulo: 'Nuestro conteo', valor: (k) => fmt.numero((c.totales[k.codigo] || {}).nuestro || 0) },
          { titulo: 'Preconteo', valor: (k) => fmt.numero((c.totales[k.codigo] || {}).oficial || 0) }], c.candidatos.concat([{ codigo: 'BLANCO', nombre: 'En blanco' }, { codigo: 'NULOS', nombre: 'Nulos' }])),
        h('h4', null, 'Mesas con diferencias (mayor diferencia primero)'),
        tabla([{ titulo: 'Puesto', valor: (m) => m.puestoNombre }, { titulo: 'Mesa', valor: (m) => m.mesa },
          { titulo: 'Diferencias', valor: (m) => m.diferencias.map((d) => d.candidato + ': ' + d.nuestro + ' vs ' + d.oficial).join(' · ') }], c.mesas.slice(0, 200)));
    } catch (e) { errorAviso(e); }
  };
  selCorp.addEventListener('change', comparar);
  const archivo = h('input', { type: 'file', accept: '.xlsx,.csv' });
  const cargar = h('div');
  archivo.addEventListener('change', async () => {
    if (!archivo.files[0]) return;
    try {
      const t = await leerArchivoTabla(archivo.files[0]);
      const sel = (etiqueta, pistas) => {
        const s = h('select', { 'aria-label': etiqueta }, t.encabezados.map((e) => h('option', { value: e, selected: pistas.some((p) => e.toLowerCase().includes(p)) }, e)));
        return [h('label', null, etiqueta + ' '), s];
      };
      const [l1, sPuesto] = sel('Columna del código de puesto:', ['puesto']);
      const [l2, sMesa] = sel('Columna de la mesa:', ['mesa']);
      const [l3, sCand] = sel('Columna del candidato / opción:', ['candidato', 'opcion', 'lista', 'nombre']);
      const [l4, sVotos] = sel('Columna de votos:', ['voto']);
      limpiar(cargar, h('p', null, t.filas.length + ' filas.'), l1, sPuesto, h('br'), l2, sMesa, h('br'), l3, sCand, h('br'), l4, sVotos, h('br'),
        h('button', { class: 'primario', onclick: async () => {
          const filas = t.filas.map((f) => ({ puesto: f[sPuesto.value], mesa: f[sMesa.value], candidato: f[sCand.value], votos: Number(String(f[sVotos.value]).replace(/\D/g, '') || 0) }));
          try {
            const r2 = await llamar('diae.cargarPreconteo', { corporacion: selCorp.value, filas });
            aviso(r2.cargadas + ' filas cargadas' + (r2.sinPuesto ? ', ' + r2.sinPuesto + ' con puesto desconocido' : '') + (r2.candidatosNoReconocidos.length ? '. Opciones no reconocidas: ' + r2.candidatosNoReconocidos.join(', ') : ''), 'ok', 10000);
            comparar();
          } catch (e) { errorAviso(e); }
        } }, 'Cargar preconteo'));
    } catch (e) { errorAviso(e); }
  });
  limpiar(pre, h('p', { class: 'nota' }, 'Cargue el archivo de resultados por mesa (Excel o CSV) que publique la Registraduría. Las opciones se reconocen por código o nombre del tarjetón; "votos en blanco", "nulos" y "no marcados" también.'),
    h('label', null, 'Corporación: ', selCorp), puede('diae', 'admin') ? h('div', null, archivo, cargar) : null, resultado);
  comparar();
}

/** Corporaciones activas, doble digitación, simulacro y E-14 compartido con el abogado. */
async function vistaJornada(cont) {
  let c;
  try { c = await llamar('diae.config', {}); } catch (e) { cont.append(h('p', { class: 'error' }, e.message)); return; }
  const checks = {};
  const fOp = formulario([
    { nombre: 'dobleDigitacion', etiqueta: 'Doble digitación: dos personas digitan cada mesa y se comparan', tipo: 'checkbox' },
    { nombre: 'simulacro', etiqueta: 'Modo simulacro (práctica antes del Día E)', tipo: 'checkbox' },
    { tipo: 'titulo', etiqueta: 'Fotos del E-14' },
    { nombre: 'compartir', etiqueta: 'Compartir automáticamente la carpeta de fotos E-14 (solo lectura)', tipo: 'checkbox' },
    { nombre: 'correos', etiqueta: 'Correos del abogado / auditor (separados por coma)' }
  ], { dobleDigitacion: c.dobleDigitacion, simulacro: c.simulacro, compartir: c.compartirE14.activo, correos: (c.compartirE14.correos || []).join(', ') });
  cont.append(tarjeta('Corporaciones de esta jornada', h('div', { class: 'modulos' }, CORPORACIONES.map((k) => {
    const x = h('input', { type: 'checkbox', checked: c.corporaciones.includes(k.codigo) });
    checks[k.codigo] = x;
    return h('label', { class: 'check' }, x, h('span', null, k.nombre));
  })), h('p', { class: 'nota' }, 'Active solo las que se votan en esta jornada. Agregue los candidatos de cada una en Configuración → Tarjetón.')),
  tarjeta('Opciones de la jornada', fOp.el, h('button', { class: 'primario', onclick: async () => {
    const d = fOp.leer();
    const corps = Object.keys(checks).filter((k) => checks[k].checked);
    if (d.simulacro !== c.simulacro && !(await confirmar(d.simulacro ? 'Activar el simulacro: lo que se registre será de práctica.' : 'Terminar el simulacro: los testigos volverán a registrar datos reales.'))) return;
    try {
      const r = await llamar('diae.configurar', { corporaciones: corps, dobleDigitacion: d.dobleDigitacion, simulacro: d.simulacro,
        compartirE14: { activo: d.compartir, correos: String(d.correos || '').split(',').map((x) => x.trim()).filter(Boolean) } });
      aviso('Jornada configurada' + (r.compartirE14.activo ? '. Carpeta compartida con ' + r.compartirE14.correos.join(', ') : ''), 'ok', 6000);
      c = r;
    } catch (e) { errorAviso(e); }
  } }, 'Guardar')),
  tarjeta('Borrar datos del simulacro', h('p', null, 'Elimina las actas, check-ins y fotos registradas en modo simulacro. Los datos reales no se tocan.'),
    h('button', { class: 'peligro', onclick: async () => {
      const t = await pedirTexto('Borrar simulacro', 'Escriba BORRAR SIMULACRO para confirmar', '');
      if (!t) return;
      try { const r = await llamar('diae.borrarSimulacro', { confirmacion: t }); aviso(r.actas + ' actas y ' + r.checkins + ' check-ins de práctica borrados', 'ok', 6000); } catch (e) { errorAviso(e); }
    } }, 'Borrar simulacro')));
}

async function vistaAsignacion(cont) {
  const [ps, usuarios] = await Promise.all([catPuestos(), catEquipo()]);
  const lista = h('div');
  const f = formulario([
    { nombre: 'usuarioId', etiqueta: 'Testigo (cualquier integrante del equipo)', tipo: 'select', requerido: true, opciones: opciones(usuarios.filter((u) => u.activo !== false), 'id', (u) => u.nombre + ' (' + u.rolCodigo + ')') },
    { nombre: 'puestoId', etiqueta: 'Puesto', tipo: 'select', requerido: true, opciones: opciones(ps, 'id', (p) => p.codigo + ' - ' + p.nombre) },
    { nombre: 'mesas', etiqueta: 'Mesas (separadas por coma, vacío = todas)' }
  ]);
  const cargar = async () => {
    try {
      const t = await llamar('diae.testigos', {});
      limpiar(lista, tabla([
        { titulo: 'Testigo', valor: (x) => x.nombre }, { titulo: 'Rol', valor: (x) => x.rolCodigo },
        { titulo: 'Puesto', valor: (x) => (ps.find((p) => p.id === x.puestoAsignado) || {}).nombre || '—' },
        { titulo: 'Mesas', valor: (x) => (x.mesas || []).join(', ') },
        { titulo: 'Check-in', valor: (x) => x.checkin ? (x.checkin.valido ? '✓ ' : '⚠ ') + fmt.fecha(x.checkin.fecha) : '—' }
      ], t));
    } catch (e) { errorAviso(e); }
  };
  cont.append(tarjeta('Asignar testigo', f.el, h('button', { class: 'primario', onclick: async () => {
    if (!f.validar()) return;
    const d = f.leer();
    try {
      await llamar('diae.asignarTestigo', { usuarioId: d.usuarioId, puestoId: d.puestoId, mesas: d.mesas ? d.mesas.split(',').map((m) => m.trim()).filter(Boolean) : [] });
      aviso('Asignación guardada', 'ok'); cargar();
    } catch (e) { errorAviso(e); }
  } }, 'Asignar')), tarjeta('Testigos', lista));
  cargar();
}
