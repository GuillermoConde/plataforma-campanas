# Ambigüedades y contradicciones de la especificación

Cada punto indica **qué dice el documento**, **el problema**, **la interpretación adoptada** y **por qué**.
Todas estas decisiones ya están implementadas; si alguna no coincide con lo que usted esperaba, se puede cambiar
(ver también `SUGERENCIAS_Y_PREGUNTAS.md`).

---

## 1. "Una sola aplicación" vs. "un APK por candidato"

- **Dice:** una sola app para 100–200 candidaturas; a la vez pide que la hoja maestra registre "los APK" de cada
  instancia y marca blanca (logo y colores) por candidato.
- **Problema:** si hay una sola app, no hay APK por candidato; si hay un APK por candidato, no es una sola app.
- **Interpretación:** **una app general** (PWA + APK + EXE) en la que cada persona escribe el **código de su campaña**
  (6 caracteres) y la app se "viste" con el logo y los colores de esa campaña en tiempo de ejecución. **Opcionalmente**
  el proveedor genera un **APK con marca** de un candidato (workflow `apk-marca.yml`) que trae el código ya fijo y su
  propio nombre/ícono; ese APK queda registrado en la hoja maestra (tabla `Builds`) y recibe actualizaciones de *su*
  línea de compilación.
- **Por qué:** cumple las dos frases sin multiplicar el trabajo de mantenimiento: el código es uno solo y la marca es
  configuración.

## 2. "Base de datos general" del proveedor

- **Dice:** existe una "base general" con todas las instancias.
- **Problema:** si se entendiera como una copia de los votantes de todos los candidatos, el proveedor tendría datos
  personales (y sensibles: afiliación política) de campañas rivales, lo que choca con la Ley 1581 (finalidad,
  circulación restringida) y con la exigencia de que cada base sea independiente.
- **Interpretación:** la hoja maestra guarda **solo**: instancias, licencias, URL del backend, marca, compilaciones y
  **métricas agregadas** (número de votantes/usuarios). **Ningún dato personal de votantes sale del Drive del candidato.**
- **Por qué:** minimización de datos y aislamiento entre campañas competidoras.

## 3. "Geolocalización" de los registros

- **Problema:** no dice si es la ubicación del **dispositivo** al registrar, la dirección **geocodificada** del votante, o
  seguimiento continuo del equipo.
- **Interpretación:** (a) se guarda el **GPS del celular al momento del registro** (con precisión), (b) la dirección es
  texto libre (no se geocodifica: los servicios gratuitos de geocodificación no admiten volumen ni uso masivo), y (c) la
  ubicación en vivo del equipo es **opcional y con permiso explícito** de cada integrante (`compartirUbicacion`).
- **Por qué:** es lo único gratuito y fiable; el seguimiento permanente sin consentimiento sería ilegal.

## 4. iPhone y Mac "gratis"

- **Dice:** app para iPhone y Mac, todo gratis.
- **Contradicción:** publicar en App Store exige cuenta de desarrollador de Apple (99 USD/año) y un Mac para compilar.
- **Interpretación:** en iPhone, iPad y Mac la app se instala como **PWA** ("Agregar a pantalla de inicio" en Safari /
  "Instalar" en Chrome/Edge en Mac). Funciona sin conexión, con cámara y GPS. Android tiene APK y Windows tiene
  instalador `.exe`; ambos también pueden usar la PWA.
- **Limitación conocida en iPhone:** iOS no permite sincronizar en segundo plano; los pendientes se envían al abrir la
  app (o con el botón "Enviar ahora").

## 5. Envoltorios "ligeros"

- **Problema:** Electron (Windows) pesa ~80 MB; no es "ligero" en tamaño.
- **Interpretación:** "ligero" = **sin lógica propia**: el EXE y el APK solo cargan la misma app web y añaden
  instalación, ícono y actualizaciones automáticas. Se eligió Electron + `electron-updater` porque es la única opción
  gratuita madura que actualiza **sin desinstalar** a partir de Releases de GitHub. Capacitor se usa en Android.

## 6. "Tiempo real" y cuotas gratuitas de Firebase

- **Dice:** Firebase gratis solo para chat y Día E.
- **Problema:** el plan Spark tiene **50.000 lecturas y 20.000 escrituras diarias por proyecto**. Un solo proyecto
  compartido por 200 campañas el día de elecciones se agota.
- **Interpretación:** tres modos por campaña: `central` (proyecto del proveedor, para campañas pequeñas), `propio`
  (cada campaña crea su proyecto gratuito, **recomendado para Gobernación y Día E**) y `ninguno` (sin chat en vivo; el
  Día E funciona igual por Apps Script, solo sin actualización instantánea). Las actas E-14 y los conteos **siempre**
  se guardan en la hoja (fuente de verdad); Firebase es solo el canal de aviso en vivo.

## 7. Escala (>60.000 votantes) y límites de Apps Script

- **Problema:** Apps Script tiene ~30 ejecuciones simultáneas por usuario, 6 min por ejecución y cuota diaria de
  llamadas externas; Sheets admite 10 millones de celdas.
- **Interpretación:** 60.000 votantes × ~35 columnas ≈ 2,1 M celdas (cabe). Para no saturar: los registros se envían
  **en lotes** (`sync.lote`, hasta 25), con **reintentos exponenciales** y **idempotencia** (un registro reenviado no se
  duplica), las listas se **paginan** y el mapa recibe puntos **compactos y agregados**. Ver `CUOTAS.md`.

## 8. Mapas "de la otra candidatura"

- **Problema:** pide pintar zonas con votantes propios vs. de "otra candidatura"; registrar a quién apoya cada ciudadano
  es **dato sensible** (opinión política, art. 5 Ley 1581).
- **Interpretación:** la **afiliación** solo se guarda con una **autorización adicional y expresa** para datos sensibles;
  sin ella se guarda `SIN_DATO`. Además existen **marcadores anónimos de afinidad** (`PuntosAfinidad`: punto + color,
  sin persona asociada) para "pintar el territorio" sin datos personales.

## 9. Licencia "de único pago" con vencimiento automático

- **Problema:** el script de cada campaña vive en el Drive **del candidato**, que técnicamente podría modificarlo.
- **Interpretación:** el control es **central y en capas**: (1) la app solo se conecta tras resolver el código en el
  servidor del proveedor, que niega campañas vencidas/suspendidas; (2) los tokens de Firebase los firma el proveedor;
  (3) el backend de la campaña consulta su licencia a diario y pasa a **solo lectura** al vencer (tras días de gracia).
  En solo lectura **se permite exportar y atender solicitudes de titulares** (Ley 1581): nunca se secuestran los datos.
- **Por qué:** es lo más fuerte posible sin servidores pagos, y no deja al candidato sin acceso a SUS datos.

## 10. Días hábiles para solicitudes de titulares

- **Ley:** consultas en 10 días hábiles y reclamos en 15.
- **Interpretación:** se cuentan lunes a viernes; **no se descuentan festivos** (no hay calendario oficial gratuito
  confiable vía API). Es conservador: el plazo calculado nunca es mayor que el legal.

## 11. Mensajería masiva por WhatsApp/SMS "gratis"

- **Problema:** el envío masivo automático por WhatsApp requiere la API de WhatsApp Business (de pago) y los SMS
  masivos tienen costo; además la **Ley 2300 de 2023** limita horarios y canales de contacto comercial.
- **Interpretación:** la app arma **listas segmentadas** y abre **el WhatsApp/SMS del propio teléfono con el mensaje
  listo** (enlaces `wa.me` / `sms:`); la persona pulsa enviar. Solo se incluye a quien autorizó comunicaciones y se
  aplica una **franja horaria activa por defecto** (7:00 a 19:00 hora de Colombia, sin domingos; configurable
  por el Coordinador General). La aplicabilidad exacta de la Ley 2300 a propaganda política no es pacífica: se aplicó la opción prudente.

## 12. Repositorio privado y actualizaciones

- **Problema:** las actualizaciones automáticas del EXE/APK descargan desde GitHub Releases, que en un repositorio
  **privado** exige token.
- **Interpretación:** el repositorio de **publicación** debe ser **público** (puede contener solo los binarios), o bien
  usar un repositorio público separado para Releases. GitHub Pages en plan gratuito también exige repositorio público.

## 13. Firma del APK

- **Riesgo no mencionado:** si se pierde el *keystore* de Android, los APK nuevos **no** se pueden instalar encima de los
  viejos (habría que desinstalar). La guía de configuración explica cómo crearlo y guardarlo (con copia de seguridad).

## 14. Firma táctil

- **Dice:** opcional. **Interpretación:** si la campaña la activa como obligatoria, el registro no se guarda sin ella;
  la imagen se guarda en Drive y en el consentimiento queda su enlace y un **hash** de la evidencia.

## 15. Decisiones del cliente (10 de diciembre de 2026)

Las preguntas de definición se respondieron; la tabla completa está en
[SUGERENCIAS_Y_PREGUNTAS.md](SUGERENCIAS_Y_PREGUNTAS.md). Tres respuestas necesitaron interpretación:

- **"Gobernación + Asamblea + Senado + Alcaldía + Concejo":** Senado (marzo) y las territoriales (octubre) no se
  votan el mismo día. Interpretación: lista de corporaciones **activables por jornada**; se pueden activar todas si
  algún día coinciden.
- **"Todos mayores de 18":** la app no exige fecha de nacimiento (no está entre los campos obligatorios que se
  indicaron). Interpretación: declaración de mayoría de edad dentro de la autorización del votante, validación
  estricta cuando hay fecha, y confirmación obligatoria para cada integrante del equipo.
- **"Misma persona en dos campañas, con aviso al proveedor":** avisar sin entregar la base de una campaña a otra ni
  al proveedor. Interpretación: códigos seudonimizados de cédula y aviso **agregado** (cuántas personas comparten dos
  campañas), nunca la lista.

## 16. Verificación del puesto de votación
La Registraduría **no ofrece una API gratuita** de consulta de puesto. Interpretación: el botón abre la consulta
oficial con la cédula ya copiada; la persona que registra confirma y marca "puesto y mesa verificados" (queda quién
y cuándo). No se automatiza la consulta (sería extracción no autorizada de un sitio con captcha).

## 17. Lector de cédula PDF417
Solo la cédula amarilla con hologramas tiene PDF417 legible; la cédula digital usa un QR firmado. Las posiciones de
los campos se tomaron de un lector de código abierto ampliamente usado; **no se probó con cédulas físicas**.
