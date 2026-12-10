# Arquitectura

```
                    ┌──────────────────────────────────────────────┐
                    │  App única (misma base de código)             │
                    │  PWA (navegador, iPhone, Mac)                 │
                    │  APK Android (Capacitor)  EXE Windows (Electron)│
                    │  IndexedDB: caché + cola sin conexión         │
                    │  Leaflet + OpenStreetMap                      │
                    └──────┬───────────────┬──────────────┬─────────┘
          1. código de     │               │ 2. API        │ 3. chat / Día E
          campaña          │               │ (POST text/plain)│ en vivo
                           ▼               ▼              ▼
   ┌────────────────────────────┐  ┌──────────────────────────────┐  ┌─────────────────┐
   │ Servidor CENTRAL (proveedor)│  │ Backend de CADA CAMPAÑA       │  │ Firebase (Spark) │
   │ Apps Script + hoja maestra  │  │ Apps Script + Google Sheet    │  │ Firestore        │
   │ Instancias, licencias,      │◄─┤ en el Drive DEL CANDIDATO     │  │ tenants/{id}/... │
   │ Builds (APK/EXE), métricas  │  │ 28 hojas · Drive: E-14, firmas│  │ reglas por tenant│
   │ Firma tokens Firebase       │  │ Auditoría encadenada (hash)   │  └─────────────────┘
   └────────────────────────────┘  └──────────────────────────────┘
               ▲
               │ registra versiones
   ┌───────────┴────────────┐
   │ GitHub Actions          │  CI (pruebas) · Release (Pages + APK + EXE) · APK con marca
   └────────────────────────┘
```

## Principios

1. **Una app, muchas campañas.** La app pregunta el código de campaña, el servidor central devuelve la URL del backend
   de esa campaña y su marca (logo/colores). Desde ahí habla **solo** con el backend de la campaña.
2. **Los datos son del candidato.** Cada backend es una copia de la plantilla en el Drive del candidato. El proveedor
   no ve votantes; solo licencias y métricas agregadas.
3. **Primero el celular, luego la nube.** Toda escritura de campo (registro, asistencia, check-in, acta E-14 con foto)
   se guarda primero en IndexedDB y se envía en lotes cuando hay señal. Cada operación lleva un `clienteId`: si se
   reenvía, el servidor no la duplica (idempotencia).
4. **Seguridad declarativa.** Cada acción del API se registra con su módulo, permiso y si se audita
   (`R.accion('votantes.listar', { modulo, permiso, auditar, ... })`). El router aplica, **en este orden**:
   licencia → sesión → módulo activo → permiso del rol → alcance (todo/zona/equipo/propio) → auditoría (falla
   cerrada) → acción.
5. **Una sola lógica de reglas.** `shared/core.js` (validaciones, permisos, jerarquía, Ley 1581, GPS, escrutinio,
   gamificación, licencias) se usa en la app **y** se copia a ambos backends (`npm run gas`). Así la regla "sin
   autorización no hay registro" es idéntica en el celular y en el servidor.

## Estructura del proyecto

```
shared/core.js              Reglas de negocio compartidas (navegador + Apps Script)
backend-tenant/src/         Backend de cada campaña (Apps Script ligado a la hoja)
  Config.js                 Esquema de las 28 hojas, roles, insignias, política base
  Db.js                     Acceso a Sheets: bloqueo, formato texto, anti-inyección de fórmulas
  Auth.js                   Claves (HMAC-SHA256 iterado + sal), bloqueo, tokens firmados
  Router.js                 Seguridad declarativa, idempotencia, lotes de sincronización
  Auditoria.js              Bitácora encadenada con SHA-256
  Main.js                   doPost / doGet (formulario público de titulares)
  Votantes.js Territorio.js Equipo.js Contactos.js Finanzas.js Gamificacion.js
  Analisis.js Comunicacion.js DiaE.js Habeas.js ConfigTenant.js Licencia.js Setup.js
backend-master/src/Maestra.js  Servidor central del proveedor
app/                        PWA (Vite + JavaScript sin framework)
  src/api.js sync.js almacen.js   API, cola offline, IndexedDB
  src/geo.js imagen.js firma.js   GPS, compresión de fotos, firma táctil
  src/tiempoReal.js               Firebase (carga diferida)
  src/vistas/*.js                 Una pantalla por módulo
  public/sw.js                    Service worker (app sin conexión + caché de mapas)
firebase/                   Reglas e índices de Firestore
wrappers/android/           Capacitor (APK)
wrappers/desktop/           Electron + electron-updater (EXE)
.github/workflows/          ci.yml, release.yml, apk-marca.yml
tests/                      core, backend (simulador de Apps Script), app (vitest), firebase (emulador), e2e (Chrome)
docs/                       Esta documentación
```

## Módulos y roles

Módulos (el Coordinador General los activa/desactiva): votantes, territorio, equipo, contactos, eventos, donantes,
recaudación, análisis, mapa, marketing, chat, gamificación y Día E. Siempre activos: equipo, Habeas Data, auditoría y
configuración.

| Rol | Nivel | Alcance | Resumen |
|---|---|---|---|
| Coordinador General (ADMIN) | 1 | todo | Todo, configuración, licencia |
| Gerencia de campaña | 2 | todo | Todo menos configuración |
| Tesorería | 2 | todo | Donantes, aportes y metas |
| Coordinador de zona | 3 | zona | Su territorio y su gente |
| Líder | 4 | equipo | Sus voluntarios, tareas y registros |
| Voluntario | 5 | propio | Registrar, sus tareas, chat |
| Testigo electoral | 5 | propio | Día E: check-in y acta de su mesa |

Los roles y permisos son editables (hoja **Roles** o pantalla *Equipo → Roles*). Nadie puede crear o editar a alguien de
su mismo nivel o superior (salvo el Coordinador General).

## Flujo de un registro sin señal

1. Voluntario llena el formulario; la app valida (cédula, celular, mayoría de edad, **autorización Ley 1581**).
2. Toma el GPS del celular y, si aplica, la firma. Guarda en la **cola** (IndexedDB) → indicador "⏳ 1".
3. Al volver la señal (evento `online`, al abrir la app o cada 30 s) envía la cola en lotes a `sync.lote`.
4. El servidor valida de nuevo, crea el consentimiento, el votante, suma puntos y audita. Responde por elemento:
   aceptado (se borra de la cola), error de negocio (queda en *Pendientes* para corregir) o reintentar (espera
   exponencial).

## Firebase

Ruta `tenants/{tenantId}/...`. El token personalizado lleva `t` (campaña), `r` (rol), `n` (nivel), `z` (zonas) y las
reglas impiden leer otra campaña o un canal de zona ajeno. Modos: `central`, `propio`, `ninguno` (ver
`AMBIGUEDADES.md` §6).

## Actualizaciones sin desinstalar

- **PWA:** el service worker detecta la versión nueva y ofrece "Actualizar".
- **Windows:** `electron-updater` descarga el EXE nuevo de GitHub Releases y lo instala al reiniciar.
- **Android:** la app consulta `app.version` al servidor central; si hay un APK con `versionCode` mayor (firmado con
  la **misma llave**), ofrece descargarlo e instalarlo encima. Los APK con marca consultan su propia línea de versiones.

## Novedades de la versión 1.1

| Pieza | Dónde | Qué hace |
|---|---|---|
| Base por municipio | `Db.js` (particiones) + `Mantenimiento.particionar` | La hoja `Votantes` se reparte en un libro por municipio. `Db` une los libros al leer y enruta cada escritura; el resto del código no cambia |
| Respaldo semanal | `Mantenimiento.respaldar` (activador domingo 3 a. m.) | Copia el libro principal y los de municipio a *Respaldos semanales*; conserva 8 |
| Archivo de auditoría | `Mantenimiento.archivarAuditoria` (diario, actúa en enero) | Mueve años anteriores a un libro protegido por año; `AUDITORIA_INICIO_HASH` mantiene la cadena verificable |
| Retención | `Mantenimiento.aplicarRetencion` (diario) | Anonimiza votantes/contactos/asistencias N meses después de la elección; avisa 30/7/1 días antes |
| Cédulas en varias campañas | `Huellas` (campaña y maestra) | Código seudonimizado `SHA-256(pimienta + cédula)`; la maestra guarda en 256 archivos JSON de Drive y resume coincidencias al proveedor |
| Dos pasos | `Auth.login` / `auth.verificarCodigo` | Código de 6 dígitos por correo (CacheService, 10 min, 5 intentos) para `ROLES_DOS_PASOS` |
| Día E multi-corporación | `DiaE.js`, `core.actasEfectivas`, `core.compararConPreconteo` | Acta por corporación + puesto + mesa; doble digitación con detección de diferencias y resolución; simulacro aislado; preconteo |
| Testigos del equipo | `Router` (`permitirSi`) + `rutas.js` | Quien tiene puesto asignado entra al Día E aunque su rol no tenga el módulo, solo para sus mesas |
| Ranking entre equipos | `core.rankingEquipos` | Suma de puntos del líder y su gente, con promedio por integrante |
| Importador Excel | `app/src/hojas.js`, `vistas/importador.js` | Lee .xlsx/.csv en el navegador, propone el mapeo de columnas, muestra errores por fila antes de cargar |
| Lector de cédula | `app/src/escaner.js`, `core.leerCedulaPDF417` | BarcodeDetector nativo o ZXing (cargado solo al usarlo) |
| Panel del proveedor | `app/proveedor.html`, `app/src/proveedor.js`, `proveedor.*` en la maestra | Página aparte con API key: ventas, vencimientos, campañas, eventos; crear, renovar, suspender |

Reglas de organización (decisión del cliente): cada persona tiene **un** superior; los roles de alcance *equipo* y
*propio* (líder, voluntario, testigo) tienen **máximo una zona**.
