# Plataforma de campañas políticas (multi-campaña, gratuita)

Una sola app (Android, Windows, iPhone, Mac y navegador) para 100–200 campañas independientes. Cada campaña tiene
**su propia base de datos en el Google Drive del candidato**, su administrador, sus módulos, su logo y sus colores.
El proveedor controla licencias y versiones desde una **hoja maestra**. Todo usa cuotas gratuitas de Google, GitHub y
Firebase.

## Qué incluye

| Módulo | Qué hace |
|---|---|
| Votantes | Registro con cédula, mesa, puesto, **GPS del momento**, autorización Ley 1581 (firma táctil opcional), funciona **sin señal** |
| Territorio y tareas | Zonas jerárquicas con polígonos, puestos de votación, metas y tareas con avance |
| Equipo y roles | Jerarquía Coordinador General → Gerencia/Tesorería → Coord. de zona → Líder → Voluntario/Testigo; cada uno ve solo su alcance |
| Contactos y eventos | Voluntarios/aliados, eventos con confirmación y asistencia |
| Donantes y recaudación | Segmentación, aportes con soporte en Drive, topes, metas |
| Análisis y mapa | Tablero, avance por zona/líder, **mapa por colores** (propios vs. otra candidatura) con Leaflet + OpenStreetMap |
| Marketing WhatsApp/SMS | Listas segmentadas y botones que abren el WhatsApp/SMS del celular con el mensaje listo (gratis) |
| Chat | Por jerarquía, entre pares y por zona (Firebase) |
| Gamificación | Puntos, insignias, ranking, reconocimientos |
| Día "E" | Check-in GPS de testigos, escrutinio **por corporación** (activables), **doble digitación**, simulacro, comparación con el **preconteo**, foto del E-14 a Drive (compartible con abogado/auditor), consolidado en vivo |
| Habeas Data | Consentimientos versionados, solicitudes de titulares con plazos, supresión, **auditoría encadenada** de consultas y exportaciones, **retención automática** (anonimiza 6 meses después de la elección) |
| Seguridad y mantenimiento | Verificación en dos pasos por correo (Coordinador General y Gerencia), respaldo semanal, archivo anual de la auditoría, base repartida por municipio |
| Importación | Excel (.xlsx) o CSV con mapeo de columnas y vista previa de errores; lector del código de barras de la cédula con la cámara |
| Proveedor | Panel web (`proveedor.html`): ventas, vencimientos, campañas, avisos de cédulas en varias campañas |

## Documentación (léala en este orden)

1. [docs/AMBIGUEDADES.md](docs/AMBIGUEDADES.md): ambigüedades y contradicciones del documento y la interpretación adoptada.
2. [docs/CONFIGURACION_MANUAL.md](docs/CONFIGURACION_MANUAL.md): **lo que usted debe configurar** (Google, GitHub, Firebase), paso a paso.
3. [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md): diseño, estructura, roles, flujo sin conexión, actualizaciones.
4. [docs/MODELO_DATOS.md](docs/MODELO_DATOS.md): las 29 hojas de cada campaña y las 4 de la hoja maestra (generado del código).
5. [docs/LEY_1581.md](docs/LEY_1581.md): cómo se cumple la protección de datos desde el diseño.
6. [docs/CUOTAS.md](docs/CUOTAS.md): límites gratuitos y cómo se respetan.
7. [docs/SUGERENCIAS_Y_PREGUNTAS.md](docs/SUGERENCIAS_Y_PREGUNTAS.md): sugerencias aprobadas y respuestas del cliente (v1.1).
8. [docs/ACUERDO_ENCARGO_DATOS.md](docs/ACUERDO_ENCARGO_DATOS.md): plantilla del acuerdo de encargo de datos proveedor ↔ campaña (para revisión del abogado).

## Inicio rápido (desarrollador)

Requiere **Node.js 24**.

```bash
npm install
npm test                 # pruebas: núcleo, backends (simulador de Apps Script) y app
npm run dev              # app en http://localhost:5173 (necesita VITE_MASTER_URL en .env)
npm run build            # PWA en dist/
npm run gas              # genera Core.js/Db.js para pegar o subir con clasp a Apps Script
npm run docs:modelo      # regenera docs/MODELO_DATOS.md
```

Prueba de extremo a extremo con Chrome real (código → marca blanca → ingreso → registro **sin conexión** →
sincronización → auditoría):

```bash
npm i --no-save playwright-core
npm run build:e2e && CHROME=/ruta/a/chrome npm run test:e2e
```

Reglas de Firestore contra el emulador: ver `tests/firebase/reglas.test.mjs`.

## Estado de verificación de esta entrega (versión 1.1)

| Verificación | Resultado |
|---|---|
| Núcleo + backend de campaña + servidor central (Node, simulador de Apps Script) | 57 pruebas pasan |
| App: cola sin conexión, API, lector Excel/CSV, importador (Vitest) | 15 pruebas pasan |
| Reglas de Firestore en el emulador oficial | 4 pruebas pasan |
| Extremo a extremo en Chrome real (incluye código de verificación por correo) | pasa |
| Panel del proveedor en Chrome real (crear, suspender campaña) | revisado |
| Lector PDF417 con cédulas físicas | **no probado** (sin cédulas reales aquí) |
| Compilación PWA (Vite) | correcta |
| Proyecto Android (Capacitor `add android` + preparación de versión/permisos) | generado correctamente |
| APK firmado y EXE | **no compilados aquí** (requieren Android SDK y Windows): los compila GitHub Actions al etiquetar una versión |
| Ejecución en Apps Script real | **no probada aquí** (requiere su cuenta de Google): ver `CONFIGURACION_MANUAL.md` |

## Licencia del código

Propiedad del proveedor. Las campañas reciben una licencia de uso renovable (también después de la elección).
