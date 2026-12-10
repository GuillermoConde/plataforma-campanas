/* ARCHIVO GENERADO por scripts/build-gas.mjs desde shared/core.js. NO EDITAR A MANO. */
var Core = (function () {
/**
 * Núcleo compartido (lógica pura, sin dependencias).
 *
 * Este archivo es la ÚNICA fuente de reglas de negocio que deben coincidir
 * entre el frontend (PWA) y el backend (Apps Script). El script
 * `scripts/build-gas.mjs` lo convierte en `Core.js` para Apps Script
 * (quitando los `export`), de modo que ambos lados validan igual.
 *
 * No usar APIs de navegador ni de Apps Script aquí.
 */

var VERSION_CORE = '1.0.0';

/* ------------------------------------------------------------------ */
/* Módulos y roles                                                     */
/* ------------------------------------------------------------------ */

/** Catálogo de módulos. `obligatorio` = no se puede deshabilitar. */
var MODULOS = [
  { codigo: 'votantes', nombre: 'Base de datos de votantes', obligatorio: false },
  { codigo: 'territorio', nombre: 'Gestión territorial y tareas', obligatorio: false },
  { codigo: 'equipo', nombre: 'Equipo, roles y jerarquías', obligatorio: true },
  { codigo: 'contactos', nombre: 'Contactos y voluntariado', obligatorio: false },
  { codigo: 'eventos', nombre: 'Gestión de eventos', obligatorio: false },
  { codigo: 'donantes', nombre: 'Gestión y segmentación de donantes', obligatorio: false },
  { codigo: 'recaudacion', nombre: 'Recaudación de fondos', obligatorio: false },
  { codigo: 'analisis', nombre: 'Análisis de datos', obligatorio: false },
  { codigo: 'mapa', nombre: 'Mapa demográfico por colores', obligatorio: false },
  { codigo: 'marketing', nombre: 'Marketing por WhatsApp y SMS', obligatorio: false },
  { codigo: 'chat', nombre: 'Chat y mensajería interna', obligatorio: false },
  { codigo: 'gamificacion', nombre: 'Puntos, insignias y reconocimientos', obligatorio: false },
  { codigo: 'diae', nombre: 'Día "E" (escrutinio, E-14, testigos)', obligatorio: false },
  { codigo: 'habeas', nombre: 'Habeas Data (Ley 1581)', obligatorio: true },
  { codigo: 'auditoria', nombre: 'Auditoría de consultas y exportaciones', obligatorio: true },
  { codigo: 'config', nombre: 'Configuración y marca blanca', obligatorio: true }
];

var ACCIONES = ['ver', 'crear', 'editar', 'eliminar', 'exportar', 'admin'];

/**
 * Alcance de datos de un rol:
 *  - todo:   toda la campaña
 *  - zona:   su(s) zona(s) asignada(s)
 *  - equipo: él/ella y todos sus subordinados en la jerarquía
 *  - propio: solo lo que él/ella registró
 */
var ALCANCES = ['todo', 'zona', 'equipo', 'propio'];

/** Roles semilla; el Coordinador General puede crear más o editarlos. */
var ROLES_BASE = [
  { codigo: 'ADMIN', nombre: 'Coordinador General', nivel: 1, alcance: 'todo', permisos: ['*'] },
  {
    codigo: 'GERENCIA', nombre: 'Gerencia de campaña', nivel: 2, alcance: 'todo',
    permisos: ['votantes.*', 'territorio.*', 'equipo.ver', 'equipo.crear', 'equipo.editar', 'contactos.*',
      'eventos.*', 'donantes.ver', 'recaudacion.ver', 'analisis.*', 'mapa.*', 'marketing.*', 'chat.*',
      'gamificacion.*', 'diae.*', 'habeas.ver', 'habeas.editar', 'auditoria.ver']
  },
  {
    codigo: 'TESORERO', nombre: 'Tesorería', nivel: 2, alcance: 'todo',
    permisos: ['donantes.*', 'recaudacion.*', 'analisis.ver', 'chat.ver', 'chat.crear']
  },
  {
    codigo: 'COORD_ZONA', nombre: 'Coordinador de zona', nivel: 3, alcance: 'zona',
    permisos: ['votantes.ver', 'votantes.crear', 'votantes.editar', 'territorio.ver', 'territorio.crear',
      'territorio.editar', 'equipo.ver', 'equipo.crear', 'contactos.ver', 'contactos.crear', 'contactos.editar',
      'eventos.ver', 'eventos.crear', 'eventos.editar', 'analisis.ver', 'mapa.ver', 'marketing.ver',
      'marketing.crear', 'chat.ver', 'chat.crear', 'gamificacion.ver', 'gamificacion.crear', 'diae.ver', 'diae.crear']
  },
  {
    codigo: 'LIDER', nombre: 'Líder', nivel: 4, alcance: 'equipo',
    permisos: ['votantes.ver', 'votantes.crear', 'votantes.editar', 'territorio.ver', 'territorio.crear',
      'territorio.editar', 'equipo.ver', 'equipo.crear', 'contactos.ver', 'contactos.crear', 'eventos.ver', 'eventos.editar', 'mapa.ver', 'marketing.ver', 'marketing.crear',
      'chat.ver', 'chat.crear', 'gamificacion.ver', 'diae.ver']
  },
  {
    codigo: 'VOLUNTARIO', nombre: 'Voluntario', nivel: 5, alcance: 'propio',
    permisos: ['votantes.ver', 'votantes.crear', 'territorio.ver', 'eventos.ver', 'chat.ver', 'chat.crear',
      'gamificacion.ver']
  },
  {
    codigo: 'TESTIGO', nombre: 'Testigo electoral', nivel: 5, alcance: 'propio',
    permisos: ['diae.ver', 'diae.crear', 'chat.ver', 'chat.crear', 'gamificacion.ver']
  }
];

/**
 * ¿El conjunto de permisos concede `modulo.accion`?
 * Soporta comodines '*' y 'modulo.*'.
 */
function tienePermiso(permisos, modulo, accion) {
  if (!permisos || !permisos.length) return false;
  const objetivo = modulo + '.' + accion;
  for (let i = 0; i < permisos.length; i++) {
    const p = String(permisos[i]).trim();
    if (p === '*' || p === objetivo || p === modulo + '.*') return true;
  }
  return false;
}

/** Un usuario puede gestionar a otro solo si su nivel es estrictamente superior (número menor). */
function puedeGestionarNivel(nivelActor, nivelObjetivo) {
  return Number(nivelActor) < Number(nivelObjetivo) || Number(nivelActor) === 1;
}

/**
 * Devuelve el conjunto de ids de los subordinados (directos e indirectos)
 * de `raizId` dado un listado [{id, superiorId}]. Incluye la raíz.
 * Protegido contra ciclos.
 */
function subordinados(usuarios, raizId) {
  const hijos = {};
  usuarios.forEach(function (u) {
    const s = u.superiorId || '';
    (hijos[s] = hijos[s] || []).push(u.id);
  });
  const vistos = {};
  const pila = [raizId];
  while (pila.length) {
    const id = pila.pop();
    if (vistos[id]) continue;
    vistos[id] = true;
    (hijos[id] || []).forEach(function (h) { pila.push(h); });
  }
  return Object.keys(vistos);
}

/** Detecta si asignar `nuevoSuperiorId` a `usuarioId` crearía un ciclo. */
function creaCiclo(usuarios, usuarioId, nuevoSuperiorId) {
  if (!nuevoSuperiorId) return false;
  if (usuarioId === nuevoSuperiorId) return true;
  return subordinados(usuarios, usuarioId).indexOf(nuevoSuperiorId) >= 0;
}

/* ------------------------------------------------------------------ */
/* Validación de datos personales                                      */
/* ------------------------------------------------------------------ */

function soloDigitos(v) {
  return String(v == null ? '' : v).replace(/\D+/g, '');
}

/** Cédula de ciudadanía colombiana: 4 a 10 dígitos, sin ceros a la izquierda. */
function validarCedula(v) {
  const d = soloDigitos(v);
  if (d.length < 4 || d.length > 10) return { ok: false, valor: d, error: 'La cédula debe tener entre 4 y 10 dígitos' };
  if (d.charAt(0) === '0') return { ok: false, valor: d, error: 'La cédula no puede empezar por 0' };
  return { ok: true, valor: d };
}

/**
 * Normaliza un teléfono colombiano a formato internacional sin '+': 57XXXXXXXXXX.
 * Acepta móviles (10 dígitos, empiezan por 3) y fijos nacionales (60X + 7 dígitos).
 */
function normalizarTelefono(v) {
  let d = soloDigitos(v);
  if (d.length === 12 && d.indexOf('57') === 0) d = d.substring(2);
  if (d.length !== 10) return { ok: false, valor: '', error: 'Teléfono inválido (10 dígitos)' };
  if (d.charAt(0) !== '3' && d.indexOf('60') !== 0) return { ok: false, valor: '', error: 'Teléfono colombiano inválido' };
  return { ok: true, valor: '57' + d, movil: d.charAt(0) === '3' };
}

function validarEmail(v) {
  const s = String(v || '').trim().toLowerCase();
  return { ok: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s), valor: s };
}

/** Edad cumplida en años a `hoy` (Date) desde 'AAAA-MM-DD'. */
function edadDesde(fechaNacimiento, hoy) {
  if (!fechaNacimiento) return null;
  const p = String(fechaNacimiento).substring(0, 10).split('-').map(Number);
  if (p.length !== 3 || !p[0]) return null;
  const h = hoy || new Date();
  let e = h.getFullYear() - p[0];
  const m = h.getMonth() + 1 - p[1];
  if (m < 0 || (m === 0 && h.getDate() < p[2])) e--;
  return e;
}

/**
 * Evita inyección de fórmulas en Google Sheets / CSV:
 * cualquier texto que empiece por = + - @ (o tab/CR) se antepone con '.
 */
function sanitizarCelda(v) {
  if (typeof v !== 'string') return v;
  if (/^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}

/**
 * Valida el registro de una persona (votante) ANTES de guardarlo.
 * La autorización de tratamiento (Ley 1581) es obligatoria por diseño:
 * sin ella no hay registro.
 */
function validarVotante(v, opciones) {
  const op = opciones || {};
  const errores = [];
  const c = validarCedula(v.cedula);
  if (!c.ok) errores.push(c.error);
  if (!String(v.nombres || '').trim()) errores.push('Nombres obligatorios');
  if (!String(v.apellidos || '').trim()) errores.push('Apellidos obligatorios');
  if (!String(v.direccion || '').trim()) errores.push('Dirección obligatoria');
  if (v.telefono) {
    const t = normalizarTelefono(v.telefono);
    if (!t.ok) errores.push(t.error);
  }
  if (v.email && !validarEmail(v.email).ok) errores.push('Correo inválido');
  if (v.fechaNacimiento) {
    const e = edadDesde(v.fechaNacimiento, op.hoy);
    if (e === null || e < 18) errores.push('Solo se registran ciudadanos mayores de 18 años');
  }
  if (v.mesa !== undefined && v.mesa !== '' && !/^\d{1,4}$/.test(String(v.mesa))) errores.push('Mesa inválida');
  // Ley 1581: autorización previa, expresa e informada.
  const cons = v.consentimiento || {};
  if (cons.acepta !== true) errores.push('Falta la autorización de tratamiento de datos (Ley 1581)');
  if (!cons.versionPolitica) errores.push('Falta la versión de la política de tratamiento aceptada');
  // La afiliación política es dato sensible (art. 5 Ley 1581): requiere autorización explícita adicional.
  if (v.afiliacion && v.afiliacion !== 'SIN_DATO' && cons.aceptaDatoSensible !== true) {
    errores.push('La afiliación política es un dato sensible: requiere autorización explícita');
  }
  if (op.exigirFirma && !cons.firma) errores.push('La firma táctil es obligatoria en esta campaña');
  if (v.lat !== undefined && v.lat !== null && v.lat !== '') {
    if (!coordenadaValida(v.lat, v.lng)) errores.push('Coordenadas inválidas');
  }
  return { ok: errores.length === 0, errores: errores };
}

/* ------------------------------------------------------------------ */
/* Geografía                                                           */
/* ------------------------------------------------------------------ */

function coordenadaValida(lat, lng) {
  const a = Number(lat), b = Number(lng);
  return isFinite(a) && isFinite(b) && a >= -90 && a <= 90 && b >= -180 && b <= 180 && !(a === 0 && b === 0);
}

/** Distancia Haversine en metros. */
function distanciaMetros(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Filtra elementos {lat,lng} dentro de un círculo. */
function dentroDeCirculo(items, centroLat, centroLng, radioM) {
  return items.filter(function (i) {
    return coordenadaValida(i.lat, i.lng) && distanciaMetros(Number(i.lat), Number(i.lng), centroLat, centroLng) <= radioM;
  });
}

/** Punto en polígono (ray casting). poligono: [[lat,lng],...] */
function puntoEnPoligono(lat, lng, poligono) {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const yi = poligono[i][0], xi = poligono[i][1];
    const yj = poligono[j][0], xj = poligono[j][1];
    const corta = ((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi);
    if (corta) dentro = !dentro;
  }
  return dentro;
}

/**
 * Check-in de testigo: válido si está dentro del radio del puesto.
 * Devuelve {valido, distancia, motivo}.
 */
function evaluarCheckin(posicion, puesto, radioM) {
  const radio = radioM || 300;
  if (!posicion || !coordenadaValida(posicion.lat, posicion.lng)) return { valido: false, distancia: null, motivo: 'Sin GPS' };
  if (!puesto || !coordenadaValida(puesto.lat, puesto.lng)) return { valido: true, distancia: null, motivo: 'Puesto sin coordenadas: se acepta y se marca para revisión' };
  const d = Math.round(distanciaMetros(Number(posicion.lat), Number(posicion.lng), Number(puesto.lat), Number(puesto.lng)));
  const precision = Number(posicion.precision || 0);
  if (d <= radio + Math.min(precision, 200)) return { valido: true, distancia: d, motivo: 'Dentro del radio' };
  return { valido: false, distancia: d, motivo: 'Fuera del radio del puesto (' + d + ' m)' };
}

/* ------------------------------------------------------------------ */
/* Día "E": escrutinio                                                 */
/* ------------------------------------------------------------------ */

/**
 * Valida un acta de escrutinio por mesa (formulario E-14).
 * acta = { sufragantes, votosUrna, votosIncinerados, votos: {codigoCandidato: n}, blanco, nulos, noMarcados }
 */
function validarEscrutinio(acta, candidatos) {
  const errores = [];
  const advertencias = [];
  const num = function (x) { return Number(x || 0); };
  const campos = ['sufragantes', 'votosUrna', 'votosIncinerados', 'blanco', 'nulos', 'noMarcados'];
  campos.forEach(function (c) {
    const n = Number(acta[c] || 0);
    if (!isFinite(n) || n < 0 || Math.floor(n) !== n) errores.push('Valor inválido en ' + c);
  });
  let sumaCandidatos = 0;
  (candidatos || []).forEach(function (c) {
    const n = Number((acta.votos || {})[c.codigo] || 0);
    if (!isFinite(n) || n < 0 || Math.floor(n) !== n) errores.push('Valor inválido para ' + c.nombre);
    sumaCandidatos += n;
  });
  const total = sumaCandidatos + num(acta.blanco) + num(acta.nulos) + num(acta.noMarcados);
  if (num(acta.votosUrna) !== total) {
    errores.push('La suma de votos (' + total + ') no coincide con el total de votos en la urna (' + num(acta.votosUrna) + ')');
  }
  if (num(acta.sufragantes) > 0 && num(acta.votosUrna) > num(acta.sufragantes)) {
    advertencias.push('Hay más votos en la urna que sufragantes (E-11): posible causal de reclamación');
  }
  if (num(acta.votosIncinerados) > 0) advertencias.push('Se registraron votos incinerados');
  return { ok: errores.length === 0, errores: errores, advertencias: advertencias, total: total };
}

/** Consolida actas [{puesto, mesa, votos:{}, blanco, nulos, noMarcados, votosUrna}] por candidato. */
function consolidarEscrutinio(actas, candidatos) {
  const totales = {};
  (candidatos || []).forEach(function (c) { totales[c.codigo] = 0; });
  let blanco = 0, nulos = 0, noMarcados = 0, urna = 0;
  const vistas = {};
  actas.forEach(function (a) {
    const k = clavePuestoMesa(a.puesto, a.mesa);
    // Si hay varias versiones de la misma mesa, gana la más reciente.
    if (!vistas[k] || String(a.actualizado || '') > String(vistas[k].actualizado || '')) vistas[k] = a;
  });
  Object.keys(vistas).forEach(function (k) {
    const a = vistas[k];
    Object.keys(totales).forEach(function (c) { totales[c] += Number((a.votos || {})[c] || 0); });
    blanco += Number(a.blanco || 0); nulos += Number(a.nulos || 0);
    noMarcados += Number(a.noMarcados || 0); urna += Number(a.votosUrna || 0);
  });
  return { mesas: Object.keys(vistas).length, totales: totales, blanco: blanco, nulos: nulos, noMarcados: noMarcados, votosUrna: urna };
}

/* ------------------------------------------------------------------ */
/* Día E: varias corporaciones, doble digitación y preconteo            */
/* ------------------------------------------------------------------ */

/** Corporaciones que se pueden escrutar. Cada campaña activa las que apliquen a la jornada. */
var CORPORACIONES = [
  { codigo: 'GOBERNACION', nombre: 'Gobernación' },
  { codigo: 'ASAMBLEA', nombre: 'Asamblea departamental' },
  { codigo: 'SENADO', nombre: 'Senado' },
  { codigo: 'CAMARA', nombre: 'Cámara de Representantes' },
  { codigo: 'ALCALDIA', nombre: 'Alcaldía' },
  { codigo: 'CONCEJO', nombre: 'Concejo municipal' },
  { codigo: 'JAL', nombre: 'Juntas Administradoras Locales' }
];

/** Corporación sugerida a partir del cargo de la campaña ("Concejo", "Gobernación"...). */
function corporacionDeCargo(cargo) {
  const t = normalizarTexto(cargo);
  const c = CORPORACIONES.filter(function (x) { return t && (normalizarTexto(x.codigo) === t || normalizarTexto(x.nombre).indexOf(t) === 0 || t.indexOf(normalizarTexto(x.codigo)) >= 0); })[0];
  return c ? c.codigo : 'ALCALDIA';
}

/** Campos de un acta que deben coincidir entre la 1.ª y la 2.ª digitación. */
function compararDigitaciones(a, b, candidatos) {
  const dif = [];
  ['sufragantes', 'votosUrna', 'votosIncinerados', 'blanco', 'nulos', 'noMarcados'].forEach(function (c) {
    if (Number(a[c] || 0) !== Number(b[c] || 0)) dif.push(c);
  });
  (candidatos || []).forEach(function (c) {
    if (Number((a.votos || {})[c.codigo] || 0) !== Number((b.votos || {})[c.codigo] || 0)) dif.push(c.codigo);
  });
  return dif;
}

/**
 * Elige el acta que cuenta para cada mesa y corporación.
 * actas: [{ id, puesto, mesa, corporacion, digitacion (1|2), elegida, votos, ... , actualizado }]
 * - Si un coordinador eligió una versión (elegida = true), cuenta esa.
 * - Con doble digitación: si las dos coinciden, cuenta; si difieren, NO cuenta y se reporta como discrepancia;
 *   si solo hay una, cuenta pero queda "pendiente de segunda digitación".
 * - Sin doble digitación: cuenta la más reciente.
 */
function actasEfectivas(actas, candidatos, opciones) {
  const op = opciones || {};
  const grupos = {};
  (actas || []).forEach(function (a) {
    const k = (a.corporacion || '') + '|' + clavePuestoMesa(a.puesto, a.mesa);
    (grupos[k] = grupos[k] || []).push(a);
  });
  const efectivas = [], discrepancias = [], pendientesSegunda = [];
  Object.keys(grupos).forEach(function (k) {
    const g = grupos[k].slice().sort(function (x, y) { return String(y.actualizado || '').localeCompare(String(x.actualizado || '')); });
    const elegida = g.filter(function (a) { return a.elegida === true; })[0];
    if (elegida) { efectivas.push(elegida); return; }
    if (!op.dobleDigitacion) { efectivas.push(g[0]); return; }
    const d1 = g.filter(function (a) { return Number(a.digitacion || 1) === 1; })[0];
    const d2 = g.filter(function (a) { return Number(a.digitacion) === 2; })[0];
    if (d1 && d2) {
      const campos = compararDigitaciones(d1, d2, candidatos);
      if (campos.length) discrepancias.push({ puesto: d1.puesto, mesa: d1.mesa, corporacion: d1.corporacion, campos: campos, actas: [d1.id, d2.id] });
      else efectivas.push(d1);
    } else {
      const una = d1 || d2;
      efectivas.push(una);
      pendientesSegunda.push({ puesto: una.puesto, mesa: una.mesa, corporacion: una.corporacion });
    }
  });
  return { efectivas: efectivas, discrepancias: discrepancias, pendientesSegunda: pendientesSegunda };
}

/**
 * Compara las actas propias con el preconteo oficial (archivo cargado por la campaña).
 * preconteo: [{ puesto, mesa, candidato, votos }], donde candidato es el código del tarjetón,
 * o BLANCO / NULOS / NO_MARCADOS.
 */
function compararConPreconteo(efectivas, preconteo, candidatos) {
  const claves = (candidatos || []).map(function (c) { return c.codigo; }).concat(['BLANCO', 'NULOS', 'NO_MARCADOS']);
  const nuestro = {}, oficial = {};
  (efectivas || []).forEach(function (a) {
    const k = clavePuestoMesa(a.puesto, a.mesa);
    const v = {};
    (candidatos || []).forEach(function (c) { v[c.codigo] = Number((a.votos || {})[c.codigo] || 0); });
    v.BLANCO = Number(a.blanco || 0); v.NULOS = Number(a.nulos || 0); v.NO_MARCADOS = Number(a.noMarcados || 0);
    nuestro[k] = v;
  });
  (preconteo || []).forEach(function (p) {
    const k = clavePuestoMesa(p.puesto, p.mesa);
    const cand = String(p.candidato || '').trim().toUpperCase();
    oficial[k] = oficial[k] || {};
    oficial[k][cand] = (oficial[k][cand] || 0) + Number(p.votos || 0);
  });
  const totales = {};
  claves.forEach(function (c) { totales[c] = { nuestro: 0, oficial: 0 }; });
  const mesas = [];
  let sinPreconteo = 0, sinActa = 0;
  Object.keys(nuestro).forEach(function (k) {
    if (!oficial[k]) { sinPreconteo++; return; }
    const difs = [];
    let suma = 0;
    claves.forEach(function (c) {
      const a = nuestro[k][c] || 0, b = oficial[k][c] || 0;
      totales[c].nuestro += a; totales[c].oficial += b;
      if (a !== b) { difs.push({ candidato: c, nuestro: a, oficial: b, diferencia: a - b }); suma += Math.abs(a - b); }
    });
    if (difs.length) {
      const partes = k.split('#');
      mesas.push({ puesto: partes[0], mesa: partes[1], diferencias: difs, totalDiferencia: suma });
    }
  });
  Object.keys(oficial).forEach(function (k) { if (!nuestro[k]) sinActa++; });
  mesas.sort(function (x, y) { return y.totalDiferencia - x.totalDiferencia; });
  return { comparadas: Object.keys(nuestro).length - sinPreconteo, conDiferencias: mesas.length, sinPreconteo: sinPreconteo, sinActa: sinActa, mesas: mesas, totales: totales };
}

/** Clave/nombre de carpeta seguro para Drive: "Puesto <codigo>/Mesa <n>". */
function clavePuestoMesa(puesto, mesa) {
  const p = String(puesto == null ? '' : puesto).trim().replace(/[\\/:*?"<>|]+/g, '-');
  const m = String(mesa == null ? '' : mesa).trim().replace(/\D+/g, '');
  return p + '#' + (m ? String(Number(m)) : '');
}

/* ------------------------------------------------------------------ */
/* Marketing WhatsApp / SMS (gratuito: abre la app del propio celular) */
/* ------------------------------------------------------------------ */

function construirMensaje(plantilla, persona) {
  const p = persona || {};
  const primer = String(p.nombres || '').trim().split(/\s+/)[0] || '';
  const vars = {
    nombre: (String(p.nombres || '') + ' ' + String(p.apellidos || '')).trim(),
    primerNombre: primer,
    mesa: p.mesa || '',
    puesto: p.puestoNombre || p.puesto || '',
    barrio: p.barrio || '',
    lider: p.liderNombre || ''
  };
  return String(plantilla || '').replace(/\{(\w+)\}/g, function (todo, k) {
    return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : todo;
  });
}

function enlaceWhatsApp(telefono, texto) {
  const t = normalizarTelefono(telefono);
  if (!t.ok) return null;
  return 'https://wa.me/' + t.valor + '?text=' + encodeURIComponent(texto || '');
}

/** iOS usa '&body=', Android '?body='. */
function enlaceSMS(telefono, texto, plataforma) {
  const t = normalizarTelefono(telefono);
  if (!t.ok) return null;
  const sep = plataforma === 'ios' ? '&' : '?';
  return 'sms:+' + t.valor + sep + 'body=' + encodeURIComponent(texto || '');
}

/**
 * Filtra personas según un segmento. SIEMPRE excluye a quien no autorizó
 * recibir comunicaciones (finalidad de la autorización, Ley 1581).
 */
function filtrarSegmento(personas, segmento, hoy) {
  const s = segmento || {};
  const en = function (lista, valor) { return !lista || !lista.length || lista.indexOf(valor) >= 0; };
  return personas.filter(function (p) {
    if (String(p.aceptaComunicaciones) !== 'true' && p.aceptaComunicaciones !== true) return false;
    if (p.estado === 'suprimido') return false;
    if (!en(s.zonas, p.zonaId)) return false;
    if (!en(s.afiliaciones, p.afiliacion)) return false;
    if (!en(s.puestos, p.puesto)) return false;
    if (!en(s.mesas, String(p.mesa))) return false;
    if (!en(s.barrios, p.barrio)) return false;
    if (!en(s.lideres, p.liderId)) return false;
    if (s.etiquetas && s.etiquetas.length) {
      const et = String(p.etiquetas || '').split(',').map(function (x) { return x.trim(); });
      if (!s.etiquetas.some(function (e) { return et.indexOf(e) >= 0; })) return false;
    }
    if (s.edadMin || s.edadMax) {
      const e = edadDesde(p.fechaNacimiento, hoy);
      if (e === null) return false;
      if (s.edadMin && e < s.edadMin) return false;
      if (s.edadMax && e > s.edadMax) return false;
    }
    if (s.requiereTelefono !== false && !normalizarTelefono(p.telefono).ok) return false;
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Gamificación                                                        */
/* ------------------------------------------------------------------ */

var PUNTOS_BASE = {
  registro_votante: 10,
  tarea_cumplida: 25,
  asistencia_evento: 5,
  checkin_testigo: 20,
  acta_e14: 30,
  referido_voluntario: 15
};

function puntosPorEvento(evento, reglas) {
  const r = reglas || PUNTOS_BASE;
  return Number(r[evento] || 0);
}

/**
 * Evalúa insignias. reglas: [{codigo, metrica, minimo}], metricas: {registros: 52, tareas: 3, puntos: 700, ...}
 * Devuelve los códigos ganados que aún no tiene.
 */
function insigniasNuevas(metricas, reglas, yaTiene) {
  const tiene = yaTiene || [];
  return (reglas || []).filter(function (r) {
    return tiene.indexOf(r.codigo) < 0 && Number(metricas[r.metrica] || 0) >= Number(r.minimo);
  }).map(function (r) { return r.codigo; });
}

/* ------------------------------------------------------------------ */
/* Licencias y versiones                                               */
/* ------------------------------------------------------------------ */

/**
 * Estado de la licencia según fecha de vencimiento ('AAAA-MM-DD').
 *  activa | por_vencer (<= diasAviso) | gracia (vencida <= diasGracia) | vencida | suspendida
 */
function estadoLicencia(vencimiento, hoy, diasGracia, diasAviso, suspendida) {
  if (suspendida) return { estado: 'suspendida', dias: 0, soloLectura: true };
  const h = hoy || new Date();
  const v = new Date(String(vencimiento).substring(0, 10) + 'T23:59:59');
  if (isNaN(v.getTime())) return { estado: 'vencida', dias: 0, soloLectura: true };
  const dias = Math.ceil((v.getTime() - h.getTime()) / 86400000);
  const gracia = diasGracia == null ? 7 : diasGracia;
  const aviso = diasAviso == null ? 30 : diasAviso;
  if (dias >= 0 && dias <= aviso) return { estado: 'por_vencer', dias: dias, soloLectura: false };
  if (dias >= 0) return { estado: 'activa', dias: dias, soloLectura: false };
  if (-dias <= gracia) return { estado: 'gracia', dias: dias, soloLectura: false };
  return { estado: 'vencida', dias: dias, soloLectura: true };
}

/** Compara versiones semánticas 'x.y.z'. Devuelve -1, 0, 1. */
function compararVersiones(a, b) {
  const pa = String(a || '0').replace(/^v/, '').split('.').map(Number);
  const pb = String(b || '0').replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

/** Paginación simple. */
function paginar(items, pagina, tamano) {
  const t = Math.max(1, Math.min(Number(tamano) || 50, 500));
  const p = Math.max(1, Number(pagina) || 1);
  return { total: items.length, pagina: p, tamano: t, items: items.slice((p - 1) * t, p * t) };
}

/** Color hexadecimal válido (#RGB o #RRGGBB). */
function colorValido(c) {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(c || ''));
}

/* ------------------------------------------------------------------ */
/* Utilidades de texto, equipos y lectura de cédula                    */
/* ------------------------------------------------------------------ */

/** Minúsculas, sin tildes ni espacios extra: para comparar municipios, nombres, encabezados. */
function normalizarTexto(t) {
  return String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Ranking ENTRE equipos: cada persona suma a su líder más cercano hacia arriba (ella misma si es líder).
 * usuarios: [{id, nombre, superiorId}], esLider(u) -> bool, puntos: {usuarioId: n}
 */
function rankingEquipos(usuarios, esLider, puntos) {
  const porId = {};
  (usuarios || []).forEach(function (u) { porId[u.id] = u; });
  const equipos = {};
  (usuarios || []).forEach(function (u) {
    let actual = u, pasos = 0, lider = null;
    while (actual && pasos < 50) {
      if (esLider(actual)) { lider = actual; break; }
      actual = porId[actual.superiorId];
      pasos++;
    }
    if (!lider) return;
    const e = equipos[lider.id] = equipos[lider.id] || { liderId: lider.id, nombre: lider.nombre, integrantes: 0, puntos: 0 };
    e.integrantes++;
    e.puntos += Number((puntos || {})[u.id] || 0);
  });
  const lista = Object.keys(equipos).map(function (k) { return equipos[k]; });
  lista.forEach(function (e) { e.promedio = e.integrantes ? Math.round(e.puntos / e.integrantes) : 0; });
  lista.sort(function (a, b) { return b.puntos - a.puntos || b.promedio - a.promedio; });
  lista.forEach(function (e, i) { e.posicion = i + 1; });
  return lista;
}

/**
 * Lee el código PDF417 del reverso de la cédula de ciudadanía colombiana (cédula amarilla con hologramas).
 * Posiciones documentadas públicamente (relleno con ceros a la izquierda y caracteres nulos a la derecha).
 * La cédula digital (desde 2020) usa otro formato: en ese caso devuelve null y se digita a mano.
 */
function leerCedulaPDF417(texto) {
  const t = String(texto || '');
  if (t.length < 168) return null;
  const campo = function (a, b) { return t.substring(a, b).replace(/[\u0000]/g, ' ').replace(/[^A-Za-zÑñÁÉÍÓÚáéíóú0-9+\- ]/g, ' ').replace(/\s+/g, ' ').trim(); };
  const cedula = soloDigitos(t.substring(48, 58)).replace(/^0+/, '');
  if (!validarCedula(cedula).ok) return null;
  const genero = t.charAt(151).toUpperCase();
  const anio = t.substring(152, 156), mes = t.substring(156, 158), dia = t.substring(158, 160);
  const fecha = /^\d{4}$/.test(anio) && /^\d{2}$/.test(mes) && /^\d{2}$/.test(dia) && Number(mes) >= 1 && Number(mes) <= 12 && Number(dia) >= 1 && Number(dia) <= 31
    ? anio + '-' + mes + '-' + dia : '';
  return {
    cedula: cedula,
    apellidos: (campo(58, 81) + ' ' + campo(81, 104)).trim(),
    nombres: (campo(104, 127) + ' ' + campo(127, 150)).trim(),
    genero: genero === 'M' || genero === 'F' ? genero : '',
    fechaNacimiento: fecha,
    rh: campo(166, 168)
  };
}

  return { VERSION_CORE, MODULOS, ACCIONES, ALCANCES, ROLES_BASE, tienePermiso, puedeGestionarNivel, subordinados, creaCiclo, soloDigitos, validarCedula, normalizarTelefono, validarEmail, edadDesde, sanitizarCelda, validarVotante, coordenadaValida, distanciaMetros, dentroDeCirculo, puntoEnPoligono, evaluarCheckin, validarEscrutinio, consolidarEscrutinio, CORPORACIONES, corporacionDeCargo, compararDigitaciones, actasEfectivas, compararConPreconteo, clavePuestoMesa, construirMensaje, enlaceWhatsApp, enlaceSMS, filtrarSegmento, PUNTOS_BASE, puntosPorEvento, insigniasNuevas, estadoLicencia, compararVersiones, paginar, colorValido, normalizarTexto, rankingEquipos, leerCedulaPDF417 };
})();
