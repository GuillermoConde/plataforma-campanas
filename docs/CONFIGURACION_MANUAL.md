# Configuración manual (lo que el código no puede hacer por usted)

Hay cuatro grupos de pasos: **A. Proveedor: GitHub**, **B. Proveedor: hoja maestra (Google)**, **C. Proveedor: Firebase**
y **D. Cada campaña (candidato)**. La sección **E** resume lo nuevo de la versión 1.1. A, B y C se hacen **una sola vez**. D se repite por cada campaña vendida
(≈15 minutos).

Ninguna credencial está escrita en el código. Todas viven en **Propiedades del script** (Apps Script) o en
**Secrets/Variables** de GitHub.

Requisitos en su computador: **Node.js 24** (https://nodejs.org), **Git**, y una cuenta de Google del proveedor
(recomendado: una cuenta dedicada, no la personal).

```bash
npm install
npm test          # 57 pruebas de backend + 15 de la app
npm run build     # compila la PWA en dist/
```

---

## A. GitHub (repositorio, Pages y compilaciones)

1. Cree un repositorio **público** (necesario para GitHub Pages gratuito y para que las actualizaciones de APK/EXE se
   descarguen sin token; ver `AMBIGUEDADES.md` §12) y suba esta carpeta:
   ```bash
   git init && git add . && git commit -m "Plataforma de campañas"
   git branch -M main
   git remote add origin https://github.com/<su-usuario>/<su-repositorio>.git
   git push -u origin main
   ```
2. **Pages:** *Settings → Pages → Build and deployment → Source: GitHub Actions*. La URL será
   `https://<su-usuario>.github.io/<su-repositorio>/`.
3. **Permisos de Actions:** *Settings → Actions → General → Workflow permissions → Read and write permissions*.
4. **Llave de firma de Android** (una sola vez, **guárdela con copia de seguridad**: si se pierde, los APK nuevos no
   se podrán instalar encima de los viejos):
   ```bash
   keytool -genkeypair -v -keystore campana.jks -alias campana -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 campana.jks > campana.jks.b64        # en Mac: base64 -i campana.jks -o campana.jks.b64
   ```
5. **Secrets** (*Settings → Secrets and variables → Actions → New repository secret*):

   | Secret | Valor |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | contenido de `campana.jks.b64` |
   | `ANDROID_KEYSTORE_PASSWORD` | clave del almacén que eligió en `keytool` |
   | `ANDROID_KEY_ALIAS` | `campana` (o el alias que usó) |
   | `ANDROID_KEY_PASSWORD` | clave de la llave |
   | `MASTER_API_KEY` | el valor de `PROVEEDOR_API_KEY` de la hoja maestra (paso B.5) |

6. **Variables** (misma pantalla, pestaña *Variables*):

   | Variable | Valor |
   |---|---|
   | `MASTER_URL` | URL `/exec` del servidor central (paso B.4) |
   | `APP_URL` | (opcional) URL de la PWA si no usa la de Pages |

7. **Publicar una versión:** cambie `version` en `package.json` y cree una etiqueta:
   ```bash
   git tag v1.0.0 && git push origin v1.0.0
   ```
   El workflow `release.yml` compila la PWA (Pages), el **APK firmado** y el **instalador .exe**, los publica en
   *Releases* y los registra en la hoja maestra. Las apps instaladas ofrecen la actualización solas, **sin desinstalar**.
8. **APK con marca de un candidato:** *Actions → "APK con marca" → Run workflow* y llene código, tenantId, nombre,
   sufijo y color.

## B. Hoja maestra del proveedor (Google Apps Script)

1. Cree una hoja de cálculo nueva en su Drive llamada, por ejemplo, **"Proveedor - Hoja maestra"**.
2. *Extensiones → Apps Script*. Copie los archivos de `backend-master/src/` (incluido `appsscript.json`; para verlo
   active *Configuración del proyecto → Mostrar el archivo de manifiesto*). Antes ejecute `npm run gas` para generar
   `Core.js` y `Db.js`.
   **Alternativa recomendada (clasp):**
   ```bash
   npm i -g @google/clasp && clasp login
   cp backend-master/.clasp.json.ejemplo backend-master/.clasp.json   # ponga el scriptId (Configuración del proyecto)
   npm run clasp:master
   ```
   (clasp requiere activar la API en https://script.google.com/home/usersettings).
3. Recargue la hoja: aparece el menú **Proveedor**. Ejecute **Instalar / actualizar hoja maestra** y acepte los
   permisos (Google mostrará "app no verificada": *Configuración avanzada → Ir a…*; es su propio script).
4. *Implementar → Nueva implementación → Tipo: App web*. **Ejecutar como: Yo**. **Quién tiene acceso: Cualquier
   persona**. Copie la URL que termina en `/exec`: es la **MASTER_URL**.
5. En *Configuración del proyecto → Propiedades del script* verá `PROVEEDOR_API_KEY` (generada por el instalador):
   cópiela al secret `MASTER_API_KEY` de GitHub.
6. Compile la app apuntando a su servidor: la variable `MASTER_URL` de GitHub ya lo hace en cada versión. Para pruebas
   locales cree `.env` a partir de `.env.ejemplo`.

Cada vez que cambie el código del backend: *Implementar → Gestionar implementaciones → Editar → Versión: nueva*.
**No cree una implementación nueva** (cambiaría la URL).

## C. Firebase (solo chat en vivo y Día E en tiempo real)

Es opcional. Sin Firebase la app funciona completa; solo el chat y el tablero del Día E se refrescan por consulta
en lugar de al instante.

1. https://console.firebase.google.com → *Agregar proyecto* (plan **Spark**, gratis; desactive Analytics).
2. *Compilación → Firestore Database → Crear base de datos* → modo producción → región `southamerica-east1`
   (São Paulo) o `us-east1`.
3. *Configuración del proyecto → General → Tus apps → Web (</>)* → registre la app → copie el objeto `firebaseConfig`
   (ver `firebase/firebase-config-ejemplo.json`). **No es secreto**: lo protege `firestore.rules`.
4. *Authentication → Comenzar*. No hace falta activar proveedores: se usan **tokens personalizados** firmados por
   Apps Script.
5. *Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada* (descarga un JSON). En la hoja
   maestra (*Propiedades del script*) cree:
   - `FIREBASE_SA_EMAIL` = `client_email` del JSON
   - `FIREBASE_SA_KEY` = `private_key` del JSON (pegue el texto completo, con `-----BEGIN PRIVATE KEY-----`)

   **Ese JSON sí es secreto**: no lo suba a GitHub y bórrelo después de copiarlo.
6. Publique las reglas e índices:
   ```bash
   npm i -g firebase-tools && firebase login
   cd firebase && cp .firebaserc.ejemplo .firebaserc   # ponga el id del proyecto
   firebase deploy --only firestore:rules,firestore:indexes
   ```
7. **Campañas grandes (Gobernación) o Día E concurrido:** que la campaña cree **su propio** proyecto Firebase (pasos
   1–6 en la cuenta del candidato), ponga `FIREBASE_SA_EMAIL`/`FIREBASE_SA_KEY` en **su** script y elija modo
   **propio** en *Configuración → Tiempo real*. Así cada campaña tiene su propia cuota gratuita (ver `CUOTAS.md`).

## D. Alta de cada campaña (candidato)

**Proveedor:**

1. En la hoja maestra: *Proveedor → Nueva campaña (licencia)*. Anote el **código de acceso** (6 caracteres), el
   **tenantId** y el **secreto de instalación** (se muestra una sola vez; si se pierde, *Regenerar secreto*).
2. Prepare una **hoja plantilla** (una sola vez): una hoja vacía con el código de `backend-tenant/src/` pegado en
   *Extensiones → Apps Script* (o con `npm run clasp:tenant`). Compártala **en modo lectura** con el candidato.

**Candidato (con SU cuenta de Google; los datos quedan en SU Drive):**

3. Abra la plantilla → *Archivo → Crear una copia*. La copia (y su script) quedan en el Drive del candidato.
4. Recargue: menú **Campaña → 1. Instalar / actualizar estructura**. Escriba el correo del Coordinador General
   (debe ser **único** por campaña), el nombre de la campaña, y los datos del paso 1 y la MASTER_URL. Acepte permisos.
   **Anote la clave temporal** que aparece (se pide cambiarla en el primer ingreso).
5. *Extensiones → Apps Script → Implementar → Nueva implementación → App web* (**Ejecutar como: Yo**, **Acceso:
   Cualquier persona**).
6. Menú **Campaña → 2. Registrar despliegue en el proveedor** (detecta sola la URL `/exec` y se la informa al
   servidor central). Desde ese momento el código de acceso funciona en la app.
7. En la app: ingresar con el correo y la clave temporal → cambiar clave → aceptar la política → *Configuración*:
   datos del **responsable del tratamiento** (nombre, NIT/cédula, domicilio, correo: obligatorios por Ley 1581),
   logo y colores, módulos activos, Firebase (pegar el `firebaseConfig`), y crear el equipo.

**Renovar / vencer:** *Proveedor → Renovar / extender licencia*, o el botón *Renovar* del panel web (sección E.1). La
licencia se puede renovar después de la elección (decisión del cliente). Los días de gracia por defecto son **15 días calendario**. El sistema avisa por correo a 30, 15, 7 y 1 día del
vencimiento; al vencer y pasar los días de gracia, la campaña queda en **solo lectura** (puede consultar y exportar).

## Resumen de credenciales

| Dónde | Nombre | Quién la crea |
|---|---|---|
| Script maestro | `PROVEEDOR_API_KEY` | automática (instalador) |
| Script maestro | `FIREBASE_SA_EMAIL`, `FIREBASE_SA_KEY` | usted (paso C.5) |
| Script de cada campaña | `TENANT_ID`, `TENANT_SECRETO`, `MASTER_URL`, `ADMIN_EMAIL` | instalador (paso D.4) |
| Script de cada campaña | `SECRETO_SESION`, `SPREADSHEET_ID`, `CARPETA_RAIZ`, `AUDITORIA_ULTIMO_HASH`, `AUDITORIA_INICIO_HASH`, `PARTICIONES`, `HUELLA_PIMIENTA`, `HUELLAS_ULTIMO` | automáticas |
| Script maestro | `HUELLA_PIMIENTA`, `CARPETA_HUELLAS`, `HUELLAS_RESUMEN` | automáticas (no las cambie: `HUELLA_PIMIENTA` cambiada invalida los avisos de cédulas repetidas) |
| Script de cada campaña (modo propio) | `FIREBASE_SA_EMAIL`, `FIREBASE_SA_KEY` | el candidato |
| GitHub Secrets | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `MASTER_API_KEY` | usted (paso A.5) |
| GitHub Variables | `MASTER_URL`, `APP_URL` | usted (paso A.6) |

## Instalar la app

- **Android:** descargue el APK de *Releases* (o del enlace de la campaña) y permita "instalar apps de origen
  desconocido". Las actualizaciones se instalan encima.
- **Windows:** ejecute `Campana-Setup-x.y.z.exe`. Se actualiza solo al reiniciar.
- **iPhone/iPad:** abra la URL de Pages en **Safari → Compartir → Agregar a pantalla de inicio**.
- **Mac:** abra la URL en Chrome/Edge → *Instalar* (o Safari → *Archivo → Agregar al Dock*).

---

## E. Novedades de la versión 1.1 (qué hacer)

### E.1 Panel web del proveedor
- Queda publicado junto con la app: `https://<su-usuario>.github.io/<su-repositorio>/proveedor.html`.
- Pide la URL del Web App maestro y la `PROVEEDOR_API_KEY` (paso B.5). La clave se guarda solo mientras la pestaña
  esté abierta. Tras **10 intentos fallidos** se bloquea 15 minutos.
- Muestra ventas por mes, vencimientos, campañas activas/en gracia/vencidas/suspendidas, versiones y eventos
  (incluidos los avisos de **cédulas registradas en varias campañas**). Permite crear campañas, renovar y suspender.
- Como el repositorio es público, la página es pública, pero sin la API key no muestra nada.

### E.2 Actualizar el código en Apps Script
Para pasar una campaña o la hoja maestra de 1.0 a 1.1: copie de nuevo los archivos (o `npm run clasp:tenant` /
`npm run clasp:master`), luego *Implementar → Gestionar implementaciones → Editar → Versión: nueva*, y ejecute el menú
**Campaña → 1. Instalar / actualizar estructura** (o **Proveedor → Instalar / actualizar hoja maestra**). Esto agrega
las columnas y hojas nuevas, las carpetas nuevas y el disparador del **respaldo semanal** (domingos, 3 a. m.).
Google pedirá aceptar permisos nuevos: **compartir archivos de Drive** (para E-14 con abogado/auditor) y
**enviar correo** (para la verificación en dos pasos).

### E.3 Verificación en dos pasos
- El Coordinador General y Gerencia reciben un **código de 6 dígitos por correo** al ingresar (vence en 10 minutos,
  5 intentos). Por eso esos roles **deben tener correo** registrado.
- Los correos salen de la cuenta del candidato (cupo gratuito: 100 correos al día en cuentas Gmail; ver `CUOTAS.md`).
- Se puede apagar en *Configuración → Seguridad* (no recomendado).

### E.4 Día E
En *Día E → Configurar jornada*, antes de cada elección:
1. Active las corporaciones de esa jornada (octubre: Gobernación, Asamblea, Alcaldía, Concejo; marzo: Senado, y
   Cámara si aplica).
2. En *Configuración → Tarjetón*, asigne cada candidato a su corporación.
3. Active o no la **doble digitación** y el **compartir E-14** (escriba los correos del abogado y del auditor:
   reciben acceso de solo lectura a la carpeta de fotos).
4. Una semana antes, active el **simulacro**, haga la práctica con los testigos y luego *Borrar datos del simulacro*
   (pide escribir `BORRAR SIMULACRO`).
5. Para comparar con la Registraduría, en *Diferencias y preconteo* cargue el archivo del preconteo (CSV o Excel con
   columnas corporación, puesto, mesa, candidato, votos).

### E.5 Retención, respaldos y auditoría
- En *Configuración → Mantenimiento* registre la **fecha de la elección** (en *Campaña*). Los votantes, contactos y
  asistencias se **anonimizan 6 meses después** (ajustable de 1 a 120 meses). El Coordinador General recibe aviso
  por correo 30, 7 y 1 día antes. Donaciones y auditoría se conservan.
- Respaldo semanal en la carpeta *Respaldos semanales* del Drive del candidato (se guardan las 8 últimas copias).
- La auditoría de años anteriores se mueve el 1 de enero a un libro protegido por año (*Auditoría archivada*); la
  cadena de verificación continúa.
- Con más de ~100.000 votantes, use *Mantenimiento → Base por municipio* para repartir la base en un libro por
  municipio. La app no cambia.

### E.6 Lector de cédula
El botón *Leer cédula con la cámara* lee el código de barras PDF417 de la **cédula amarilla con hologramas**. La cédula
digital usa un código QR firmado que no se puede leer sin la clave de la Registraduría: en ese caso se escribe a mano.
Pruébelo con algunas cédulas reales antes de la capacitación (no fue posible probarlo con cédulas físicas en esta
entrega).
