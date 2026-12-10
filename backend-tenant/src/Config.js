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
