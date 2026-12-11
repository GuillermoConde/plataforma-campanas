/* Plataforma de campañas v1.1.0 – campana – Parte1 de 4. Pegue TODO este texto en un archivo llamado Parte1. */

/* ===== Core.js ===== */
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


/* ===== Db.js ===== */
/**
 * Capa de acceso a datos sobre Google Sheets.
 *
 * - Toda la hoja usa formato de texto plano ('@') para que cédulas, teléfonos
 *   y mesas no se conviertan en números ni fechas.
 * - Toda escritura se sanea contra inyección de fórmulas.
 * - Las inserciones se serializan con LockService para evitar que dos
 *   ejecuciones concurrentes escriban sobre la misma fila.
 * - Las lecturas completas se memorizan durante una misma ejecución.
 */
var Db = (function () {
  var _ss = null;
  var _memo = {};
  var _profundidadBloqueo = 0;

  function libro() {
    if (_ss) return _ss;
    var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    _ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
    if (!_ss) throw new ErrorApp('NO_INSTALADO', 'La instancia no está instalada. Ejecute instalar().');
    return _ss;
  }

  function esquema(nombre) {
    var e = ESQUEMA[nombre];
    if (!e) throw new Error('Tabla desconocida: ' + nombre);
    return e;
  }

  /* ---------- Libros: principal + particiones por municipio (campañas muy grandes) ---------- */
  var _libros = {};

  /** { municipioNormalizado: spreadsheetId } de una tabla particionable, o null. */
  function particiones(nombre) {
    if (!esquema(nombre).particionable) return null;
    var raw = PropertiesService.getScriptProperties().getProperty('PARTICIONES');
    if (!raw) return null;
    try { return JSON.parse(raw)[nombre] || null; } catch (e) { return null; }
  }

  function librosDe(nombre) {
    var p = particiones(nombre);
    return [''].concat(p ? Object.keys(p).map(function (k) { return p[k]; }) : []);
  }

  function abrirLibro(id) {
    if (!id) return libro();
    if (!_libros[id]) _libros[id] = SpreadsheetApp.openById(id);
    return _libros[id];
  }

  /** Libro en el que debe vivir una fila (según su municipio). '' = libro principal. */
  function destino(nombre, obj) {
    var p = particiones(nombre);
    if (!p) return '';
    return p[Core.normalizarTexto(obj[esquema(nombre).particionable])] || '';
  }

  function hoja(nombre, libroId) {
    var h = abrirLibro(libroId || '').getSheetByName(nombre);
    if (!h) throw new ErrorApp('NO_INSTALADO', 'Falta la pestaña ' + nombre + '. Ejecute instalar().');
    return h;
  }

  function aTexto(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return Core.sanitizarCelda(String(v));
  }

  function aFila(nombre, obj) {
    var e = esquema(nombre);
    return e.cols.map(function (c) {
      var v = obj[c];
      if (e.json.indexOf(c) >= 0) return v === undefined || v === null || v === '' ? '' : JSON.stringify(v);
      return aTexto(v);
    });
  }

  function aObjeto(nombre, fila) {
    var e = esquema(nombre);
    var o = {};
    e.cols.forEach(function (c, i) {
      var v = fila[i];
      if (v instanceof Date) v = v.toISOString();
      if (e.json.indexOf(c) >= 0) {
        try { v = v === '' || v === null || v === undefined ? null : JSON.parse(v); } catch (err) { v = null; }
      } else if (v === 'true') v = true;
      else if (v === 'false') v = false;
      else if (v === null || v === undefined) v = '';
      else if (typeof v === 'string' && v.charAt(0) === "'") v = v.substring(1);
      o[c] = v;
    });
    return o;
  }

  /** Ejecuta fn con el bloqueo de script (reentrante dentro de la misma ejecución). */
  function conBloqueo(fn) {
    if (_profundidadBloqueo > 0) {
      _profundidadBloqueo++;
      try { return fn(); } finally { _profundidadBloqueo--; }
    }
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) throw new ErrorApp('OCUPADO', 'El servidor está ocupado, se reintentará automáticamente.');
    _profundidadBloqueo = 1;
    try {
      var r = fn();
      SpreadsheetApp.flush();
      return r;
    } finally {
      _profundidadBloqueo = 0;
      lock.releaseLock();
    }
  }

  function todos(nombre) {
    if (_memo[nombre]) return _memo[nombre];
    var cols = esquema(nombre).cols.length;
    var lista = [];
    librosDe(nombre).forEach(function (libroId) {
      var h = hoja(nombre, libroId);
      var n = h.getLastRow();
      if (n < 2) return;
      var vals = h.getRange(2, 1, n - 1, cols).getValues();
      for (var i = 0; i < vals.length; i++) {
        if (vals[i][0] === '' || vals[i][0] === null) continue;
        var o = aObjeto(nombre, vals[i]);
        o._fila = i + 2;
        o._libro = libroId;
        lista.push(o);
      }
    });
    _memo[nombre] = lista;
    return lista;
  }

  function invalidar(nombre) { delete _memo[nombre]; }

  function insertar(nombre, obj) {
    var fila = aFila(nombre, obj);
    conBloqueo(function () {
      var h = hoja(nombre, destino(nombre, obj));
      var r = h.getLastRow() + 1;
      h.getRange(r, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
    });
    invalidar(nombre);
    return obj;
  }

  function insertarVarios(nombre, objs) {
    if (!objs.length) return objs;
    var grupos = {};
    objs.forEach(function (o) { var d = destino(nombre, o); (grupos[d] = grupos[d] || []).push(aFila(nombre, o)); });
    conBloqueo(function () {
      Object.keys(grupos).forEach(function (d) {
        var filas = grupos[d];
        var h = hoja(nombre, d);
        var r = h.getLastRow() + 1;
        h.getRange(r, 1, filas.length, filas[0].length).setNumberFormat('@').setValues(filas);
      });
    });
    invalidar(nombre);
    return objs;
  }

  /**
   * Reescribe TODAS las filas de una tabla (libro principal) con `objs`.
   * Para borrados masivos (simulacro, archivo de auditoría, preconteo) sin borrar fila por fila.
   */
  function reemplazarTodo(nombre, objs) {
    if (particiones(nombre)) throw new Error('reemplazarTodo no admite tablas particionadas');
    conBloqueo(function () {
      var h = hoja(nombre);
      var cols = esquema(nombre).cols.length;
      var n = h.getLastRow();
      if (n >= 2) h.getRange(2, 1, n - 1, cols).clearContent();
      if (objs.length) h.getRange(2, 1, objs.length, cols).setNumberFormat('@').setValues(objs.map(function (o) { return aFila(nombre, o); }));
    });
    invalidar(nombre);
  }

  /** Escribe objetos al final de la pestaña `nombre` de otro libro (archivos, respaldos). */
  function escribirEn(ss, nombre, objs) {
    if (!objs.length) return;
    var h = ss.getSheetByName(nombre);
    var r = h.getLastRow() + 1;
    h.getRange(r, 1, objs.length, esquema(nombre).cols.length).setNumberFormat('@').setValues(objs.map(function (o) { return aFila(nombre, o); }));
  }

  /**
   * Aplica `fn(obj) -> obj|null` a TODAS las filas (en todos los libros) reescribiendo cada libro de una vez.
   * null = sin cambios. Pensado para operaciones masivas (retención) que fila por fila tardarían horas.
   */
  function transformarTodo(nombre, fn) {
    var cambiadas = 0;
    var cols = esquema(nombre).cols.length;
    conBloqueo(function () {
      librosDe(nombre).forEach(function (libroId) {
        var h = hoja(nombre, libroId);
        var n = h.getLastRow();
        if (n < 2) return;
        var vals = h.getRange(2, 1, n - 1, cols).getValues();
        var hubo = false;
        var nuevas = vals.map(function (fila) {
          if (fila[0] === '' || fila[0] === null) return fila;
          var r = fn(aObjeto(nombre, fila));
          if (!r) return fila;
          hubo = true; cambiadas++;
          return aFila(nombre, r);
        });
        if (hubo) h.getRange(2, 1, nuevas.length, cols).setNumberFormat('@').setValues(nuevas);
      });
    });
    invalidar(nombre);
    return cambiadas;
  }

  /** Ubicaciones {libro, fila} cuyo valor en `col` es exactamente `valor` (TextFinder: rápido aun con 60.000 filas). */
  function filasPor(nombre, col, valor) {
    var idx = esquema(nombre).cols.indexOf(col);
    if (idx < 0) throw new Error('Columna desconocida ' + nombre + '.' + col);
    if (valor === '' || valor === null || valor === undefined) return [];
    var res = [];
    librosDe(nombre).forEach(function (libroId) {
      var h = hoja(nombre, libroId);
      var n = h.getLastRow();
      if (n < 2) return;
      h.getRange(2, idx + 1, n - 1, 1).createTextFinder(String(valor)).matchEntireCell(true).matchCase(true).findAll()
        .forEach(function (r) { res.push({ libro: libroId, fila: r.getRow() }); });
    });
    return res;
  }

  function leerFila(nombre, ref) {
    var vals = hoja(nombre, ref.libro).getRange(ref.fila, 1, 1, esquema(nombre).cols.length).getValues()[0];
    var o = aObjeto(nombre, vals);
    o._fila = ref.fila;
    o._libro = ref.libro;
    return o;
  }

  function buscarPor(nombre, col, valor) {
    return filasPor(nombre, col, valor).map(function (f) { return leerFila(nombre, f); });
  }

  function obtener(nombre, id) {
    var clave = esquema(nombre).cols[0];
    var f = filasPor(nombre, clave, id);
    return f.length ? leerFila(nombre, f[0]) : null;
  }

  /** Actualiza campos de la fila con clave `id` (primera columna). Devuelve el objeto actualizado. */
  function actualizar(nombre, id, cambios) {
    var resultado = null;
    conBloqueo(function () {
      var actual = obtener(nombre, id);
      if (!actual) throw new ErrorApp('NO_EXISTE', 'Registro no encontrado');
      var nuevo = {};
      esquema(nombre).cols.forEach(function (c) {
        nuevo[c] = Object.prototype.hasOwnProperty.call(cambios, c) ? cambios[c] : actual[c];
      });
      var fila = aFila(nombre, nuevo);
      var dest = destino(nombre, nuevo);
      if (dest !== actual._libro) {
        // Cambió de municipio a uno con libro propio (o viceversa): se mueve la fila.
        hoja(nombre, actual._libro).deleteRow(actual._fila);
        var h = hoja(nombre, dest);
        var r = h.getLastRow() + 1;
        h.getRange(r, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
        nuevo._fila = r;
      } else {
        hoja(nombre, actual._libro).getRange(actual._fila, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
        nuevo._fila = actual._fila;
      }
      nuevo._libro = dest;
      resultado = nuevo;
    });
    invalidar(nombre);
    return resultado;
  }

  /** Inserta o actualiza por clave primaria (primera columna). */
  function guardar(nombre, obj) {
    var clave = esquema(nombre).cols[0];
    return conBloqueo(function () {
      if (obj[clave] && obtener(nombre, obj[clave])) return actualizar(nombre, obj[clave], obj);
      return insertar(nombre, obj);
    });
  }

  function eliminarFila(nombre, id) {
    conBloqueo(function () {
      var o = obtener(nombre, id);
      if (o) hoja(nombre, o._libro).deleteRow(o._fila);
    });
    invalidar(nombre);
  }

  function nuevoId(prefijo) {
    return (prefijo || 'id') + '_' + Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  }

  function ahora() { return new Date().toISOString(); }

  /** Quita columnas privadas (hashes de clave, etc.) antes de enviar al cliente. */
  function publico(nombre, obj) {
    if (!obj) return obj;
    var priv = esquema(nombre).privados || [];
    var o = {};
    Object.keys(obj).forEach(function (k) {
      if (k !== '_fila' && k !== '_libro' && priv.indexOf(k) < 0) o[k] = obj[k];
    });
    return o;
  }

  /**
   * Divide una tabla particionable: mueve las filas cuyo municipio es `valor` a `ss` (libro nuevo ya creado)
   * y registra el libro en la propiedad PARTICIONES. Devuelve el número de filas movidas.
   */
  function crearParticion(nombre, valor, ss) {
    var e = esquema(nombre);
    if (!e.particionable) throw new Error(nombre + ' no es particionable');
    var clave = Core.normalizarTexto(valor);
    if (!clave) throw new ErrorApp('VALIDACION', 'Municipio inválido');
    var movidas = 0;
    conBloqueo(function () {
      var props = PropertiesService.getScriptProperties();
      var todas = JSON.parse(props.getProperty('PARTICIONES') || '{}');
      var mapa = todas[nombre] || {};
      if (mapa[clave]) throw new ErrorApp('DUPLICADO', 'Ese municipio ya tiene su propio libro');
      crearTablas(ss, [nombre]);
      var principal = todos(nombre).filter(function (o) { return o._libro === ''; });
      var mover = principal.filter(function (o) { return Core.normalizarTexto(o[e.particionable]) === clave; });
      var quedan = principal.filter(function (o) { return Core.normalizarTexto(o[e.particionable]) !== clave; });
      if (mover.length) ss.getSheetByName(nombre).getRange(2, 1, mover.length, e.cols.length).setNumberFormat('@').setValues(mover.map(function (o) { return aFila(nombre, o); }));
      var h = hoja(nombre);
      var n = h.getLastRow();
      if (n >= 2) h.getRange(2, 1, n - 1, e.cols.length).clearContent();
      if (quedan.length) h.getRange(2, 1, quedan.length, e.cols.length).setNumberFormat('@').setValues(quedan.map(function (o) { return aFila(nombre, o); }));
      mapa[clave] = ss.getId();
      todas[nombre] = mapa;
      props.setProperty('PARTICIONES', JSON.stringify(todas));
      _libros[ss.getId()] = ss;
      movidas = mover.length;
    });
    invalidar(nombre);
    return movidas;
  }

  /** Crea las pestañas que falten con sus encabezados (instalación y migraciones). */
  function crearTablas(ss, soloTablas) {
    (soloTablas || Object.keys(ESQUEMA)).forEach(function (nombre) {
      var e = ESQUEMA[nombre];
      var h = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
      var actuales = h.getLastColumn() > 0 ? h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0] : [];
      if (actuales.join('|') !== e.cols.join('|')) {
        // Migración aditiva: solo agrega columnas nuevas al final si las existentes coinciden.
        var coinciden = actuales.every(function (c, i) { return c === '' || c === e.cols[i]; });
        if (!coinciden) throw new Error('Encabezados inesperados en ' + nombre + '. Revise la hoja manualmente.');
        h.getRange(1, 1, 1, e.cols.length).setValues([e.cols]);
      }
      h.getRange(1, 1, h.getMaxRows(), e.cols.length).setNumberFormat('@');
      h.setFrozenRows(1);
    });
    var hoja1 = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
    if (hoja1 && ss.getSheets().length > 1) ss.deleteSheet(hoja1);
  }

  function _reiniciar() { _ss = null; _memo = {}; _profundidadBloqueo = 0; _libros = {}; }

  return {
    libro: libro, hoja: hoja, todos: todos, insertar: insertar, insertarVarios: insertarVarios,
    buscarPor: buscarPor, obtener: obtener, actualizar: actualizar, guardar: guardar,
    eliminarFila: eliminarFila, nuevoId: nuevoId, ahora: ahora, publico: publico, crearTablas: crearTablas,
    conBloqueo: conBloqueo, invalidar: invalidar, reemplazarTodo: reemplazarTodo, crearParticion: crearParticion,
    particiones: particiones, librosDe: librosDe, escribirEn: escribirEn, transformarTodo: transformarTodo, _reiniciar: _reiniciar
  };
})();

/** Error de negocio con código, que el router devuelve al cliente sin traza. */
function ErrorApp(codigo, mensaje, extra) {
  this.name = 'ErrorApp';
  this.codigo = codigo;
  this.message = mensaje;
  this.extra = extra || null;
}
ErrorApp.prototype = Object.create(Error.prototype);
ErrorApp.prototype.constructor = ErrorApp;


/* ===== Config.js ===== */
/**
 * Backend de CAMPAÑA (instancia por candidato).
 * Configuración global y modelo de datos de la hoja de cálculo.
 *
 * Cada pestaña de la hoja es una "tabla". La primera fila son los
 * encabezados y DEBE coincidir con `cols`. Los campos en `json` se guardan
 * serializados como JSON. `docs/MODELO_DATOS.md` se genera desde aquí.
 */

var APP = {
  VERSION_API: '1.1.0',
  SESION_HORAS: 12,
  MAX_INTENTOS_LOGIN: 5,
  BLOQUEO_MINUTOS: 15,
  ITERACIONES_HASH: 500,
  MAX_LOTE_SYNC: 25,
  MAX_EXPORT_SIN_GERENCIA: 500,
  CARPETAS: {
    RAIZ: 'Campaña - Archivos',
    E14: 'Día E - Formularios E-14',
    CONSENTIMIENTOS: 'Consentimientos (Ley 1581)',
    EXPORTACIONES: 'Exportaciones auditadas',
    SOPORTES: 'Soportes de aportes',
    RESPALDOS: 'Respaldos semanales',
    AUDITORIA_ARCHIVO: 'Auditoría archivada (por año)',
    PARTICIONES: 'Base de votantes por municipio'
  },
  RESPALDOS_A_CONSERVAR: 8,
  ROLES_DOS_PASOS: ['ADMIN', 'GERENCIA']
};

/** Esquema de tablas. Orden de columnas = orden en la hoja. */
var ESQUEMA = {
  Config: {
    desc: 'Parámetros de la campaña (clave/valor JSON). Incluye módulos activos, marca blanca y política de datos.',
    cols: ['clave', 'valor', 'actualizado', 'actualizadoPor'],
    json: ['valor']
  },
  Roles: {
    desc: 'Roles y jerarquías. nivel 1 = Coordinador General. alcance: todo|zona|equipo|propio.',
    cols: ['codigo', 'nombre', 'nivel', 'alcance', 'permisos', 'activo'],
    json: ['permisos']
  },
  Usuarios: {
    desc: 'Integrantes del equipo con acceso a la app. superiorId define la jerarquía.',
    cols: ['id', 'email', 'telefono', 'nombre', 'rolCodigo', 'superiorId', 'zonaIds', 'puestoAsignado',
      'mesasAsignadas', 'passHash', 'passSalt', 'debeCambiarClave', 'tokenVersion', 'activo', 'intentosFallidos',
      'bloqueadoHasta', 'ultimoAcceso', 'consentimientoVersion', 'consentimientoFecha', 'compartirUbicacion',
      'ubicacionLat', 'ubicacionLng', 'ubicacionFecha', 'creadoPor', 'creado', 'actualizado', 'mayorDeEdad'],
    json: ['zonaIds', 'mesasAsignadas'],
    privados: ['passHash', 'passSalt', 'tokenVersion', 'intentosFallidos', 'bloqueadoHasta']
  },
  Zonas: {
    desc: 'Territorio: municipio, comuna, barrio, vereda... padreId permite jerarquía territorial.',
    cols: ['id', 'nombre', 'tipo', 'padreId', 'municipio', 'poligono', 'coordinadorId', 'metaVotantes', 'activo', 'creado'],
    json: ['poligono']
  },
  Puestos: {
    desc: 'Puestos de votación (Registraduría) con coordenadas para check-in de testigos.',
    cols: ['id', 'codigo', 'nombre', 'direccion', 'municipio', 'zonaId', 'lat', 'lng', 'mesas', 'activo'],
    json: []
  },
  Afiliaciones: {
    desc: 'Colores del mapa demográfico: campaña propia, otras candidaturas, indecisos.',
    cols: ['codigo', 'nombre', 'color', 'esPropia', 'orden'],
    json: []
  },
  Votantes: {
    desc: 'Base de datos de votantes. consentimientoId es obligatorio (Ley 1581).',
    cols: ['id', 'cedula', 'nombres', 'apellidos', 'telefono', 'email', 'fechaNacimiento', 'genero', 'direccion',
      'barrio', 'municipio', 'zonaId', 'puesto', 'mesa', 'afiliacion', 'etiquetas', 'liderId', 'registradoPor',
      'lat', 'lng', 'precisionGps', 'origenUbicacion', 'consentimientoId', 'aceptaComunicaciones', 'estado',
      'notas', 'creado', 'actualizado', 'version', 'clienteId', 'puestoVerificado', 'verificadoPor'],
    json: [],
    // Con "Base por municipio" activa, las filas de cada municipio dividido viven en su propio libro.
    particionable: 'municipio'
  },
  Consentimientos: {
    desc: 'Evidencia de la autorización de tratamiento de datos (Ley 1581 art. 9). Inmutable salvo revocatoria.',
    cols: ['id', 'titularTipo', 'titularDocumento', 'titularNombre', 'versionPolitica', 'aceptaTratamiento',
      'aceptaDatoSensible', 'aceptaComunicaciones', 'firmaFileId', 'fecha', 'capturadoPor', 'lat', 'lng',
      'dispositivo', 'hashEvidencia', 'revocado', 'fechaRevocacion'],
    json: []
  },
  PuntosAfinidad: {
    desc: 'Marcadores ANÓNIMOS de presencia de otras candidaturas (sin datos personales).',
    cols: ['id', 'afiliacion', 'lat', 'lng', 'zonaId', 'nota', 'registradoPor', 'creado'],
    json: []
  },
  Tareas: {
    desc: 'Tareas asignadas a integrantes; al aprobarse otorgan puntos.',
    cols: ['id', 'titulo', 'descripcion', 'asignadoA', 'asignadoPor', 'zonaId', 'fechaLimite', 'estado', 'puntos',
      'evidencia', 'reportadoEn', 'aprobadoPor', 'creado', 'actualizado'],
    json: []
  },
  Contactos: {
    desc: 'Directorio de contactos y red de voluntarios.',
    cols: ['id', 'tipo', 'nombres', 'apellidos', 'documento', 'telefono', 'email', 'organizacion', 'zonaId',
      'habilidades', 'disponibilidad', 'usuarioId', 'consentimientoId', 'notas', 'registradoPor', 'estado',
      'creado', 'actualizado'],
    json: []
  },
  Eventos: {
    desc: 'Eventos de campaña (planificación, convocatoria y asistencia).',
    cols: ['id', 'titulo', 'descripcion', 'tipo', 'fechaInicio', 'fechaFin', 'lugar', 'lat', 'lng', 'zonaId',
      'responsableId', 'aforo', 'estado', 'creadoPor', 'creado'],
    json: []
  },
  Asistencias: {
    desc: 'Convocados y asistentes a eventos.',
    cols: ['id', 'eventoId', 'personaTipo', 'personaId', 'documento', 'nombre', 'telefono', 'confirmado', 'asistio',
      'checkinFecha', 'lat', 'lng', 'registradoPor', 'clienteId'],
    json: []
  },
  Donantes: {
    desc: 'Donantes / aportantes y su segmentación.',
    cols: ['id', 'tipoPersona', 'documento', 'nombre', 'telefono', 'email', 'municipio', 'segmento',
      'consentimientoId', 'notas', 'estado', 'registradoPor', 'creado', 'actualizado'],
    json: []
  },
  Aportes: {
    desc: 'Contribuciones (dinero, especie, crédito). Base para reportes de Cuentas Claras.',
    cols: ['id', 'donanteId', 'fecha', 'tipo', 'valor', 'medio', 'descripcion', 'soporteFileId', 'validado',
      'registradoPor', 'creado'],
    json: []
  },
  MetasRecaudacion: {
    desc: 'Metas de recaudación por periodo.',
    cols: ['id', 'nombre', 'valorMeta', 'fechaInicio', 'fechaFin'],
    json: []
  },
  Mensajes: {
    desc: 'Chat de respaldo (sin Firebase) y registro de comunicados por jerarquía/ubicación.',
    cols: ['id', 'canal', 'autorId', 'autorNombre', 'texto', 'destinatarios', 'creado'],
    json: ['destinatarios']
  },
  CampanasMarketing: {
    desc: 'Difusiones por WhatsApp/SMS (listas segmentadas).',
    cols: ['id', 'nombre', 'canal', 'plantilla', 'segmento', 'totalDestinatarios', 'creadoPor', 'creado'],
    json: ['segmento']
  },
  EnviosMarketing: {
    desc: 'Registro de envíos abiertos desde el celular del líder.',
    cols: ['id', 'campanaId', 'votanteId', 'canal', 'enviadoPor', 'fecha'],
    json: []
  },
  Puntos: {
    desc: 'Libro de puntos de gamificación (cada fila es un movimiento).',
    cols: ['id', 'usuarioId', 'evento', 'puntos', 'referencia', 'motivo', 'otorgadoPor', 'fecha'],
    json: []
  },
  Insignias: {
    desc: 'Catálogo de insignias y la métrica que las otorga.',
    cols: ['codigo', 'nombre', 'descripcion', 'metrica', 'minimo', 'icono'],
    json: []
  },
  InsigniasUsuarios: {
    desc: 'Insignias ganadas.',
    cols: ['usuarioId', 'insigniaCodigo', 'fecha'],
    json: []
  },
  CandidatosTarjeton: {
    desc: 'Opciones del tarjetón para el escrutinio del Día E.',
    cols: ['codigo', 'nombre', 'partido', 'esPropio', 'orden', 'corporacion'],
    json: []
  },
  Checkins: {
    desc: 'Asistencia GPS de testigos electorales.',
    cols: ['id', 'usuarioId', 'puestoId', 'lat', 'lng', 'precision', 'distancia', 'valido', 'motivo', 'fecha', 'clienteId', 'simulacro'],
    json: []
  },
  Actas: {
    desc: 'Escrutinio por mesa (E-14) con foto en Drive organizada por puesto y mesa.',
    cols: ['id', 'puestoId', 'mesa', 'sufragantes', 'votosUrna', 'votosIncinerados', 'votos', 'blanco', 'nulos',
      'noMarcados', 'fotoFileId', 'fotoUrl', 'testigoId', 'reclamacion', 'observaciones', 'valida', 'errores',
      'creado', 'actualizado', 'clienteId', 'corporacion', 'digitacion', 'elegida', 'simulacro'],
    json: ['votos', 'errores']
  },
  Preconteo: {
    desc: 'Preconteo oficial (archivo de la Registraduría cargado por la campaña) para comparar con las actas propias.',
    cols: ['id', 'corporacion', 'puesto', 'mesa', 'candidato', 'votos', 'cargado', 'cargadoPor'],
    json: []
  },
  SolicitudesHabeas: {
    desc: 'Consultas y reclamos de titulares (Ley 1581 arts. 14 y 15).',
    cols: ['id', 'tipo', 'documento', 'nombre', 'contacto', 'descripcion', 'estado', 'respuesta', 'fechaRadicado',
      'fechaLimite', 'atendidoPor', 'fechaRespuesta'],
    json: []
  },
  Auditoria: {
    desc: 'Registro inalterable (cadena de hashes) de consultas, exportaciones y cambios.',
    cols: ['id', 'fecha', 'usuarioId', 'email', 'rol', 'accion', 'modulo', 'detalle', 'registros', 'dispositivo',
      'hashPrevio', 'hash'],
    json: []
  },
  Idempotencia: {
    desc: 'Resultados de operaciones offline ya aplicadas (evita duplicados al re-sincronizar).',
    cols: ['clienteId', 'accion', 'resultado', 'fecha'],
    json: ['resultado']
  }
};

/** Afiliaciones semilla del mapa por colores. */
var AFILIACIONES_BASE = [
  { codigo: 'PROPIA', nombre: 'Nuestra campaña', color: '#1E88E5', esPropia: true, orden: 1 },
  { codigo: 'SIMPATIZANTE', nombre: 'Simpatizante', color: '#43A047', esPropia: true, orden: 2 },
  { codigo: 'INDECISO', nombre: 'Indeciso', color: '#FDD835', esPropia: false, orden: 3 },
  { codigo: 'OTRA', nombre: 'Otra candidatura', color: '#E53935', esPropia: false, orden: 4 },
  { codigo: 'SIN_DATO', nombre: 'Sin dato (no informó)', color: '#9E9E9E', esPropia: false, orden: 5 }
];

var INSIGNIAS_BASE = [
  { codigo: 'PRIMEROS_10', nombre: 'Arranque', descripcion: '10 votantes registrados', metrica: 'registros', minimo: 10, icono: '🚀' },
  { codigo: 'CENTENARIO', nombre: 'Centenario', descripcion: '100 votantes registrados', metrica: 'registros', minimo: 100, icono: '💯' },
  { codigo: 'CUMPLIDOR', nombre: 'Cumplidor', descripcion: '10 tareas aprobadas', metrica: 'tareas', minimo: 10, icono: '✅' },
  { codigo: 'ESTRELLA', nombre: 'Estrella', descripcion: '1.000 puntos', metrica: 'puntos', minimo: 1000, icono: '⭐' },
  { codigo: 'TESTIGO_FIEL', nombre: 'Testigo fiel', descripcion: 'Acta E-14 reportada', metrica: 'actas', minimo: 1, icono: '🗳️' }
];

var POLITICA_BASE = {
  version: '1.0',
  texto: 'Autorizo de manera previa, expresa e informada a {responsable} (Responsable del Tratamiento), ' +
    'identificado(a) con {documentoResponsable}, con domicilio en {domicilio} y correo {correoResponsable}, ' +
    'para recolectar, almacenar, usar y suprimir mis datos personales (nombre, cédula, teléfono, mesa y puesto ' +
    'de votación, ubicación del registro) con la finalidad de: organizar actividades de la campaña, convocarme ' +
    'a eventos, informarme sobre la jornada electoral y realizar análisis estadísticos internos. ' +
    'Conozco que mis datos sobre preferencia política son SENSIBLES y que no estoy obligado(a) a suministrarlos. ' +
    'Como titular tengo derecho a conocer, actualizar, rectificar y suprimir mis datos y a revocar esta ' +
    'autorización, escribiendo a {correoResponsable}. Mis datos no serán vendidos ni cedidos a terceros. ' +
    'Para controlar registros duplicados, el proveedor tecnológico de la campaña (encargado del tratamiento) recibe ' +
    'únicamente un código cifrado e irreversible derivado de mi cédula, nunca mi nombre ni mis demás datos. ' +
    'Política completa: {urlPolitica}.',
  textoSensible: 'Autorizo expresamente el tratamiento de mi preferencia/afiliación política (dato sensible, art. 5 ' +
    'Ley 1581 de 2012), sabiendo que es facultativo responder.',
  textoComunicaciones: 'Acepto recibir mensajes de la campaña por WhatsApp, SMS o llamada.'
};

/** Configuración por defecto de la instancia. */
function configPorDefecto() {
  var modulos = {};
  Core.MODULOS.forEach(function (m) { modulos[m.codigo] = true; });
  return {
    campana: { nombre: 'Mi campaña', candidato: '', cargo: 'Concejo', municipio: '', departamento: '', eleccion: '' },
    modulos: modulos,
    marca: { colorPrimario: '#0D47A1', colorSecundario: '#FFC107', logo: '', eslogan: '' },
    responsable: { nombre: '', documento: '', domicilio: '', correo: '', urlPolitica: '' },
    politica: POLITICA_BASE,
    opciones: {
      exigirFirma: false,
      radioCheckinMetros: 300,
      topeAporteIndividual: 0,
      segmentosDonantes: { mayor: 5000000, medio: 1000000 },
      horarioMarketing: { activo: true, inicio: 7, fin: 19, domingos: false },
      reglasPuntos: Core.PUNTOS_BASE
    },
    firebase: { modo: 'central', config: null },
    diae: {
      corporaciones: [],            // vacío = la que corresponde al cargo de la campaña
      dobleDigitacion: false,
      simulacro: false,
      compartirE14: { activo: false, correos: [] }
    },
    retencion: { activo: true, meses: 6, avisos: {} },   // meses después de la fecha de elección (campana.eleccion)
    seguridad: { dosPasos: true },                        // código por correo para Coordinador General y Gerencia
    respaldo: { activo: true },
    registraduria: { urlConsulta: 'https://www.registraduria.gov.co/' },
    licencia: { estado: 'activa', vencimiento: '', revisado: '' }
  };
}


/* ===== Router.js ===== */
/**
 * Enrutador de la API. Cada acción se declara con sus requisitos de
 * seguridad, de modo que el control de acceso, la licencia, la idempotencia
 * offline y la AUDITORÍA se aplican siempre, en un único punto.
 *
 * Definición:
 *   Router.accion('votantes.listar', {
 *     modulo: 'votantes',        // módulo que debe estar habilitado
 *     permiso: 'ver',            // ver|crear|editar|eliminar|exportar|admin|sesion
 *     permitirSi: fn(ctx),       // excepción puntual al permiso del rol (p. ej. testigo asignado)
 *     auditar: 'consulta',       // si existe, se registra en Auditoria antes de responder
 *     escritura: false,          // true = bloqueada en licencia vencida e idempotente offline
 *     publica: false,            // true = no requiere sesión
 *     handler: function (ctx, datos) { ... }
 *   });
 */
/* Registro diferido: cada archivo de módulo agrega su función a MODULOS_API.
 * Así el orden de carga de archivos en Apps Script no importa. */
var MODULOS_API = (typeof MODULOS_API !== 'undefined') ? MODULOS_API : [];

var Router = (function () {
  var acciones = {};
  var _iniciado = false;
  function iniciar() {
    if (_iniciado) return;
    _iniciado = true;
    MODULOS_API.forEach(function (registrar) { registrar(api); });
  }
  var CAMPOS_PESADOS = ['foto', 'fotoBase64', 'firma', 'firmaBase64', 'logo', 'clave', 'claveActual', 'claveNueva', 'archivo', 'csv'];
  var PERMITIDAS_CAMBIO_CLAVE = ['auth.cambiarClave', 'sesion.perfil', 'config.publica', 'sesion.aceptarPolitica', 'api.lote'];

  function accion(nombre, def) {
    if (acciones[nombre]) throw new Error('Acción duplicada: ' + nombre);
    if (!def.publica && (!def.modulo || !def.permiso)) throw new Error('Acción sin modulo/permiso: ' + nombre);
    acciones[nombre] = def;
  }

  function lista() { iniciar(); return Object.keys(acciones).sort(); }
  function definicion(nombre) { iniciar(); return acciones[nombre]; }

  function detalleSeguro(datos) {
    var d = {};
    Object.keys(datos || {}).forEach(function (k) {
      if (CAMPOS_PESADOS.indexOf(k) >= 0) d[k] = '[omitido]';
      else if (k === 'consentimiento') d[k] = '[evidencia]';
      else d[k] = datos[k];
    });
    return d;
  }

  function contarRegistros(r) {
    if (r === null || r === undefined) return 0;
    if (Array.isArray(r)) return r.length;
    if (Array.isArray(r.items)) return r.items.length;
    if (typeof r.registros === 'number') return r.registros;
    return 1;
  }

  function moduloHabilitado(modulo) {
    var m = Core.MODULOS.filter(function (x) { return x.codigo === modulo; })[0];
    if (!m || m.obligatorio) return true;
    var conf = Conf.obtener();
    return !conf.modulos || conf.modulos[modulo] !== false;
  }

  /**
   * Ejecuta una acción. `ctxExterno` se usa en lotes de sincronización
   * para reutilizar la sesión ya validada.
   */
  function ejecutar(peticion, ctxExterno) {
    iniciar();
    var nombre = peticion.accion;
    var def = acciones[nombre];
    if (!def) throw new ErrorApp('NO_ACCION', 'Acción desconocida: ' + nombre);
    var datos = peticion.datos || {};
    var ctx;
    if (def.publica) {
      ctx = { usuario: null, dispositivo: peticion.dispositivo || '' };
    } else {
      ctx = ctxExterno || Sesion.desdeToken(peticion.token);
      ctx.dispositivo = peticion.dispositivo || ctx.dispositivo || '';
      if (ctx.registro && ctx.registro.debeCambiarClave === true && PERMITIDAS_CAMBIO_CLAVE.indexOf(nombre) < 0) {
        throw new ErrorApp('DEBE_CAMBIAR_CLAVE', 'Debe cambiar su clave temporal antes de continuar');
      }
      if (!moduloHabilitado(def.modulo)) throw new ErrorApp('MODULO_INACTIVO', 'El módulo ' + def.modulo + ' está deshabilitado');
      if (def.permiso !== 'sesion' && !Core.tienePermiso(ctx.usuario.permisos, def.modulo, def.permiso) &&
          !(def.permitirSi && def.permitirSi(ctx))) {
        throw new ErrorApp('PERMISO', 'No tiene permiso para ' + def.modulo + '.' + def.permiso);
      }
    }
    if (def.escritura && !def.licenciaLibre && Licencia.soloLectura()) {
      throw new ErrorApp('LICENCIA', 'La licencia de la campaña no está vigente: modo solo lectura. Contacte a su proveedor.');
    }

    var clienteId = peticion.clienteId || datos.clienteId || '';
    if (def.escritura && clienteId) {
      var previo = Idempotencia.buscar(clienteId);
      if (previo) return previo;
    }

    var resultado = def.handler(ctx, datos);

    if (def.auditar && ctx.usuario) {
      var detalle = def.detalleAuditoria ? def.detalleAuditoria(datos, resultado) : detalleSeguro(datos);
      Auditoria.registrar(ctx.usuario, nombre, def.modulo, detalle, contarRegistros(resultado), ctx.dispositivo);
    }
    if (def.escritura && clienteId) Idempotencia.guardar(clienteId, nombre, resultado);
    return resultado;
  }

  /** Punto de entrada HTTP: nunca lanza, siempre devuelve {ok, ...}. */
  function manejar(peticion) {
    try {
      Db._reiniciar();
      Conf._reiniciar();
      return { ok: true, datos: ejecutar(peticion), servidor: { version: APP.VERSION_API, hora: Db.ahora() } };
    } catch (e) {
      if (e && e.name === 'ErrorApp') return { ok: false, codigo: e.codigo, mensaje: e.message, extra: e.extra };
      console.error(e && e.stack || e);
      var msj = String(e && e.message || e);
      if (/Too many simultaneous|Service invoked too many times|Lock timeout|ocupado/i.test(msj)) {
        return { ok: false, codigo: 'OCUPADO', mensaje: 'Servidor ocupado, reintentando', reintentar: true };
      }
      return { ok: false, codigo: 'INTERNO', mensaje: 'Error interno del servidor', reintentar: true };
    }
  }

  var api = { accion: accion };
  return { accion: accion, ejecutar: ejecutar, manejar: manejar, lista: lista, definicion: definicion, detalleSeguro: detalleSeguro };
})();

/** Resultados de operaciones offline ya aplicadas. */
var Idempotencia = (function () {
  function buscar(clienteId) {
    var c = CacheService.getScriptCache().get('idem_' + clienteId);
    if (c) return JSON.parse(c);
    var f = Db.obtener('Idempotencia', clienteId);
    return f ? f.resultado : null;
  }
  function guardar(clienteId, accion, resultado) {
    var r = resultado === undefined ? null : resultado;
    Db.insertar('Idempotencia', { clienteId: clienteId, accion: accion, resultado: r, fecha: Db.ahora() });
    try { CacheService.getScriptCache().put('idem_' + clienteId, JSON.stringify(r), 21600); } catch (e) { /* >100KB */ }
  }
  return { buscar: buscar, guardar: guardar };
})();

/* Lote de LECTURAS: la app junta las consultas que salen al mismo tiempo (inicio de una pantalla)
 * en una sola ejecución. Una ejecución de Apps Script cuesta 2–4 s aunque haga poco: 10 consultas
 * sueltas compiten entre sí; juntas comparten la sesión, la configuración y las hojas ya leídas. */
MODULOS_API.push(function (R) {
R.accion('api.lote', {
  modulo: 'equipo', permiso: 'sesion',
  handler: function (ctx, datos) {
    var items = (datos.items || []).slice(0, 20);
    return items.map(function (it) {
      try {
        var def = Router.definicion(it.accion);
        if (!def) throw new ErrorApp('NO_ACCION', 'Acción desconocida: ' + it.accion);
        if (def.escritura || it.accion === 'api.lote' || it.accion === 'sync.lote') throw new ErrorApp('NO_ACCION', 'Solo lecturas en un lote');
        return { ok: true, datos: Router.ejecutar({ accion: it.accion, datos: it.datos, dispositivo: ctx.dispositivo }, ctx) };
      } catch (e) {
        var negocio = e && e.name === 'ErrorApp';
        return { ok: false, codigo: negocio ? e.codigo : 'INTERNO', mensaje: negocio ? e.message : 'Error interno', extra: negocio ? e.extra : null, reintentar: !negocio || e.codigo === 'OCUPADO' };
      }
    });
  }
});
});

/* Lote de sincronización offline: varias operaciones en una sola petición
 * (reduce la concurrencia sobre Apps Script, que admite ~30 ejecuciones simultáneas). */
MODULOS_API.push(function (R) {
R.accion('sync.lote', {
  modulo: 'equipo', permiso: 'sesion',
  handler: function (ctx, datos) {
    var items = (datos.items || []).slice(0, APP.MAX_LOTE_SYNC);
    return items.map(function (it) {
      try {
        if (it.accion === 'sync.lote') throw new ErrorApp('NO_ACCION', 'Lote anidado');
        var r = Router.ejecutar({ accion: it.accion, datos: it.datos, clienteId: it.clienteId, dispositivo: ctx.dispositivo }, ctx);
        return { clienteId: it.clienteId, ok: true, datos: r };
      } catch (e) {
        var negocio = e && e.name === 'ErrorApp';
        return {
          clienteId: it.clienteId, ok: false,
          codigo: negocio ? e.codigo : 'INTERNO', mensaje: negocio ? e.message : 'Error interno',
          reintentar: !negocio || e.codigo === 'OCUPADO'
        };
      }
    });
  }
});
});


