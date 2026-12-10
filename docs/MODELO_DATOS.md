# Modelo de datos (hojas de cálculo)

> Generado automáticamente con `npm run docs:modelo` a partir del código. No editar a mano.

Convenciones:

- Cada tabla es una **hoja** del libro de Google Sheets; la fila 1 tiene los encabezados (columnas abajo).
- La primera columna es la **clave** (identificador único).
- Las columnas marcadas **JSON** guardan objetos/listas serializados.
- Todas las hojas se crean con formato de texto (`@`) para no perder ceros a la izquierda en cédulas y teléfonos,
  y todo valor que empiece por `= + - @` se neutraliza para evitar inyección de fórmulas.
- Las hojas **Auditoria**, **Consentimientos** e **Idempotencia** quedan **protegidas**: solo el script (cuenta del
  candidato) puede escribirlas. La auditoría además está encadenada con SHA-256 (cada fila incluye el hash de la anterior).

## A. Base de datos de cada campaña (copia en el Drive del candidato)

### Config

Parámetros de la campaña (clave/valor JSON). Incluye módulos activos, marca blanca y política de datos.

| Columna | Notas |
|---|---|
| `clave` | clave |
| `valor` | JSON |
| `actualizado` |  |
| `actualizadoPor` |  |

### Roles

Roles y jerarquías. nivel 1 = Coordinador General. alcance: todo|zona|equipo|propio.

| Columna | Notas |
|---|---|
| `codigo` | clave |
| `nombre` |  |
| `nivel` |  |
| `alcance` |  |
| `permisos` | JSON |
| `activo` |  |

### Usuarios

Integrantes del equipo con acceso a la app. superiorId define la jerarquía.

| Columna | Notas |
|---|---|
| `id` | clave |
| `email` |  |
| `telefono` |  |
| `nombre` |  |
| `rolCodigo` |  |
| `superiorId` |  |
| `zonaIds` | JSON |
| `puestoAsignado` |  |
| `mesasAsignadas` | JSON |
| `passHash` | privado (nunca sale del servidor) |
| `passSalt` | privado (nunca sale del servidor) |
| `debeCambiarClave` |  |
| `tokenVersion` | privado (nunca sale del servidor) |
| `activo` |  |
| `intentosFallidos` | privado (nunca sale del servidor) |
| `bloqueadoHasta` | privado (nunca sale del servidor) |
| `ultimoAcceso` |  |
| `consentimientoVersion` |  |
| `consentimientoFecha` |  |
| `compartirUbicacion` |  |
| `ubicacionLat` |  |
| `ubicacionLng` |  |
| `ubicacionFecha` |  |
| `creadoPor` |  |
| `creado` |  |
| `actualizado` |  |
| `mayorDeEdad` |  |

### Zonas

Territorio: municipio, comuna, barrio, vereda... padreId permite jerarquía territorial.

| Columna | Notas |
|---|---|
| `id` | clave |
| `nombre` |  |
| `tipo` |  |
| `padreId` |  |
| `municipio` |  |
| `poligono` | JSON |
| `coordinadorId` |  |
| `metaVotantes` |  |
| `activo` |  |
| `creado` |  |

### Puestos

Puestos de votación (Registraduría) con coordenadas para check-in de testigos.

| Columna | Notas |
|---|---|
| `id` | clave |
| `codigo` |  |
| `nombre` |  |
| `direccion` |  |
| `municipio` |  |
| `zonaId` |  |
| `lat` |  |
| `lng` |  |
| `mesas` |  |
| `activo` |  |

### Afiliaciones

Colores del mapa demográfico: campaña propia, otras candidaturas, indecisos.

| Columna | Notas |
|---|---|
| `codigo` | clave |
| `nombre` |  |
| `color` |  |
| `esPropia` |  |
| `orden` |  |

### Votantes

Base de datos de votantes. consentimientoId es obligatorio (Ley 1581).

| Columna | Notas |
|---|---|
| `id` | clave |
| `cedula` |  |
| `nombres` |  |
| `apellidos` |  |
| `telefono` |  |
| `email` |  |
| `fechaNacimiento` |  |
| `genero` |  |
| `direccion` |  |
| `barrio` |  |
| `municipio` |  |
| `zonaId` |  |
| `puesto` |  |
| `mesa` |  |
| `afiliacion` |  |
| `etiquetas` |  |
| `liderId` |  |
| `registradoPor` |  |
| `lat` |  |
| `lng` |  |
| `precisionGps` |  |
| `origenUbicacion` |  |
| `consentimientoId` |  |
| `aceptaComunicaciones` |  |
| `estado` |  |
| `notas` |  |
| `creado` |  |
| `actualizado` |  |
| `version` |  |
| `clienteId` |  |
| `puestoVerificado` |  |
| `verificadoPor` |  |

### Consentimientos

Evidencia de la autorización de tratamiento de datos (Ley 1581 art. 9). Inmutable salvo revocatoria.

| Columna | Notas |
|---|---|
| `id` | clave |
| `titularTipo` |  |
| `titularDocumento` |  |
| `titularNombre` |  |
| `versionPolitica` |  |
| `aceptaTratamiento` |  |
| `aceptaDatoSensible` |  |
| `aceptaComunicaciones` |  |
| `firmaFileId` |  |
| `fecha` |  |
| `capturadoPor` |  |
| `lat` |  |
| `lng` |  |
| `dispositivo` |  |
| `hashEvidencia` |  |
| `revocado` |  |
| `fechaRevocacion` |  |

### PuntosAfinidad

Marcadores ANÓNIMOS de presencia de otras candidaturas (sin datos personales).

| Columna | Notas |
|---|---|
| `id` | clave |
| `afiliacion` |  |
| `lat` |  |
| `lng` |  |
| `zonaId` |  |
| `nota` |  |
| `registradoPor` |  |
| `creado` |  |

### Tareas

Tareas asignadas a integrantes; al aprobarse otorgan puntos.

| Columna | Notas |
|---|---|
| `id` | clave |
| `titulo` |  |
| `descripcion` |  |
| `asignadoA` |  |
| `asignadoPor` |  |
| `zonaId` |  |
| `fechaLimite` |  |
| `estado` |  |
| `puntos` |  |
| `evidencia` |  |
| `reportadoEn` |  |
| `aprobadoPor` |  |
| `creado` |  |
| `actualizado` |  |

### Contactos

Directorio de contactos y red de voluntarios.

| Columna | Notas |
|---|---|
| `id` | clave |
| `tipo` |  |
| `nombres` |  |
| `apellidos` |  |
| `documento` |  |
| `telefono` |  |
| `email` |  |
| `organizacion` |  |
| `zonaId` |  |
| `habilidades` |  |
| `disponibilidad` |  |
| `usuarioId` |  |
| `consentimientoId` |  |
| `notas` |  |
| `registradoPor` |  |
| `estado` |  |
| `creado` |  |
| `actualizado` |  |

### Eventos

Eventos de campaña (planificación, convocatoria y asistencia).

| Columna | Notas |
|---|---|
| `id` | clave |
| `titulo` |  |
| `descripcion` |  |
| `tipo` |  |
| `fechaInicio` |  |
| `fechaFin` |  |
| `lugar` |  |
| `lat` |  |
| `lng` |  |
| `zonaId` |  |
| `responsableId` |  |
| `aforo` |  |
| `estado` |  |
| `creadoPor` |  |
| `creado` |  |

### Asistencias

Convocados y asistentes a eventos.

| Columna | Notas |
|---|---|
| `id` | clave |
| `eventoId` |  |
| `personaTipo` |  |
| `personaId` |  |
| `documento` |  |
| `nombre` |  |
| `telefono` |  |
| `confirmado` |  |
| `asistio` |  |
| `checkinFecha` |  |
| `lat` |  |
| `lng` |  |
| `registradoPor` |  |
| `clienteId` |  |

### Donantes

Donantes / aportantes y su segmentación.

| Columna | Notas |
|---|---|
| `id` | clave |
| `tipoPersona` |  |
| `documento` |  |
| `nombre` |  |
| `telefono` |  |
| `email` |  |
| `municipio` |  |
| `segmento` |  |
| `consentimientoId` |  |
| `notas` |  |
| `estado` |  |
| `registradoPor` |  |
| `creado` |  |
| `actualizado` |  |

### Aportes

Contribuciones (dinero, especie, crédito). Base para reportes de Cuentas Claras.

| Columna | Notas |
|---|---|
| `id` | clave |
| `donanteId` |  |
| `fecha` |  |
| `tipo` |  |
| `valor` |  |
| `medio` |  |
| `descripcion` |  |
| `soporteFileId` |  |
| `validado` |  |
| `registradoPor` |  |
| `creado` |  |

### MetasRecaudacion

Metas de recaudación por periodo.

| Columna | Notas |
|---|---|
| `id` | clave |
| `nombre` |  |
| `valorMeta` |  |
| `fechaInicio` |  |
| `fechaFin` |  |

### Mensajes

Chat de respaldo (sin Firebase) y registro de comunicados por jerarquía/ubicación.

| Columna | Notas |
|---|---|
| `id` | clave |
| `canal` |  |
| `autorId` |  |
| `autorNombre` |  |
| `texto` |  |
| `destinatarios` | JSON |
| `creado` |  |

### CampanasMarketing

Difusiones por WhatsApp/SMS (listas segmentadas).

| Columna | Notas |
|---|---|
| `id` | clave |
| `nombre` |  |
| `canal` |  |
| `plantilla` |  |
| `segmento` | JSON |
| `totalDestinatarios` |  |
| `creadoPor` |  |
| `creado` |  |

### EnviosMarketing

Registro de envíos abiertos desde el celular del líder.

| Columna | Notas |
|---|---|
| `id` | clave |
| `campanaId` |  |
| `votanteId` |  |
| `canal` |  |
| `enviadoPor` |  |
| `fecha` |  |

### Puntos

Libro de puntos de gamificación (cada fila es un movimiento).

| Columna | Notas |
|---|---|
| `id` | clave |
| `usuarioId` |  |
| `evento` |  |
| `puntos` |  |
| `referencia` |  |
| `motivo` |  |
| `otorgadoPor` |  |
| `fecha` |  |

### Insignias

Catálogo de insignias y la métrica que las otorga.

| Columna | Notas |
|---|---|
| `codigo` | clave |
| `nombre` |  |
| `descripcion` |  |
| `metrica` |  |
| `minimo` |  |
| `icono` |  |

### InsigniasUsuarios

Insignias ganadas.

| Columna | Notas |
|---|---|
| `usuarioId` | clave |
| `insigniaCodigo` |  |
| `fecha` |  |

### CandidatosTarjeton

Opciones del tarjetón para el escrutinio del Día E.

| Columna | Notas |
|---|---|
| `codigo` | clave |
| `nombre` |  |
| `partido` |  |
| `esPropio` |  |
| `orden` |  |
| `corporacion` |  |

### Checkins

Asistencia GPS de testigos electorales.

| Columna | Notas |
|---|---|
| `id` | clave |
| `usuarioId` |  |
| `puestoId` |  |
| `lat` |  |
| `lng` |  |
| `precision` |  |
| `distancia` |  |
| `valido` |  |
| `motivo` |  |
| `fecha` |  |
| `clienteId` |  |
| `simulacro` |  |

### Actas

Escrutinio por mesa (E-14) con foto en Drive organizada por puesto y mesa.

| Columna | Notas |
|---|---|
| `id` | clave |
| `puestoId` |  |
| `mesa` |  |
| `sufragantes` |  |
| `votosUrna` |  |
| `votosIncinerados` |  |
| `votos` | JSON |
| `blanco` |  |
| `nulos` |  |
| `noMarcados` |  |
| `fotoFileId` |  |
| `fotoUrl` |  |
| `testigoId` |  |
| `reclamacion` |  |
| `observaciones` |  |
| `valida` |  |
| `errores` | JSON |
| `creado` |  |
| `actualizado` |  |
| `clienteId` |  |
| `corporacion` |  |
| `digitacion` |  |
| `elegida` |  |
| `simulacro` |  |

### Preconteo

Preconteo oficial (archivo de la Registraduría cargado por la campaña) para comparar con las actas propias.

| Columna | Notas |
|---|---|
| `id` | clave |
| `corporacion` |  |
| `puesto` |  |
| `mesa` |  |
| `candidato` |  |
| `votos` |  |
| `cargado` |  |
| `cargadoPor` |  |

### SolicitudesHabeas

Consultas y reclamos de titulares (Ley 1581 arts. 14 y 15).

| Columna | Notas |
|---|---|
| `id` | clave |
| `tipo` |  |
| `documento` |  |
| `nombre` |  |
| `contacto` |  |
| `descripcion` |  |
| `estado` |  |
| `respuesta` |  |
| `fechaRadicado` |  |
| `fechaLimite` |  |
| `atendidoPor` |  |
| `fechaRespuesta` |  |

### Auditoria

Registro inalterable (cadena de hashes) de consultas, exportaciones y cambios.

| Columna | Notas |
|---|---|
| `id` | clave |
| `fecha` |  |
| `usuarioId` |  |
| `email` |  |
| `rol` |  |
| `accion` |  |
| `modulo` |  |
| `detalle` |  |
| `registros` |  |
| `dispositivo` |  |
| `hashPrevio` |  |
| `hash` |  |

### Idempotencia

Resultados de operaciones offline ya aplicadas (evita duplicados al re-sincronizar).

| Columna | Notas |
|---|---|
| `clienteId` | clave |
| `accion` |  |
| `resultado` | JSON |
| `fecha` |  |


## B. Hoja maestra del proveedor (en el Drive del proveedor)

Contiene SOLO el registro de instancias, licencias, compilaciones y métricas agregadas.
**Nunca** contiene datos personales de votantes.

### Instancias

Una fila por campaña vendida.

| Columna | Notas |
|---|---|
| `tenantId` | clave |
| `codigoAcceso` |  |
| `nombreCampana` |  |
| `candidato` |  |
| `cargo` |  |
| `municipio` |  |
| `departamento` |  |
| `adminEmail` |  |
| `telefonoContacto` |  |
| `apiUrl` |  |
| `secretoHash` |  |
| `estado` |  |
| `plan` |  |
| `fechaVenta` |  |
| `valorPagado` |  |
| `vencimiento` |  |
| `diasGracia` |  |
| `nombreApp` |  |
| `colorPrimario` |  |
| `colorSecundario` |  |
| `logoUrl` |  |
| `firebaseModo` |  |
| `firebaseConfig` | JSON |
| `versionApi` |  |
| `ultimoContacto` |  |
| `votantes` |  |
| `usuarios` |  |
| `avisosEnviados` | JSON |
| `notas` |  |
| `creado` |  |

### Builds

Compilaciones generadas por GitHub Actions (APK / EXE), generales o con marca de un candidato.

| Columna | Notas |
|---|---|
| `id` | clave |
| `tenantId` |  |
| `plataforma` |  |
| `version` |  |
| `versionCode` |  |
| `url` |  |
| `sha256` |  |
| `commit` |  |
| `fecha` |  |
| `notas` |  |

### Versiones

Versión vigente por plataforma: la app consulta aquí si hay actualización.

| Columna | Notas |
|---|---|
| `plataforma` | clave |
| `version` |  |
| `versionCode` |  |
| `url` |  |
| `minimaSoportada` |  |
| `obligatoria` |  |
| `notas` |  |
| `fecha` |  |

### Eventos

Bitácora del proveedor (altas, renovaciones, suspensiones, despliegues).

| Columna | Notas |
|---|---|
| `id` | clave |
| `fecha` |  |
| `tenantId` |  |
| `evento` |  |
| `detalle` |  |

