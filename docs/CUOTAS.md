# Cuotas gratuitas y cómo las respeta el sistema

Valores de las cuentas gratuitas de Google (no Workspace), Firebase Spark y GitHub Free a la fecha de redacción.
Google y Firebase pueden cambiarlos: verifique en https://developers.google.com/apps-script/guides/services/quotas y
https://firebase.google.com/pricing.

| Servicio | Límite gratuito relevante | Cómo se respeta |
|---|---|---|
| Apps Script | ~30 ejecuciones simultáneas por usuario | Lotes de hasta 25 operaciones por llamada; reintento exponencial con azar ante "servidor ocupado"; caché de lecturas (CacheService) |
| Apps Script | 6 min por ejecución | Listas paginadas; exportaciones por bloques; búsquedas con TextFinder (no recorre filas en JS) |
| Apps Script | 20.000 llamadas UrlFetch/día | Solo se usa para licencia (1/día), métricas (1/día) y tokens de Firebase (1 por sesión de chat) |
| Apps Script | 90 min/día de activadores | Un activador diario (licencia, limpieza, códigos de cédula, archivo de auditoría, retención) y uno semanal (respaldo) por campaña |
| Gmail (MailApp) | 100 correos/día por cuenta | Proveedor: avisos de vencimiento y **un** resumen diario. Campaña: códigos de verificación en dos pasos (solo Coordinador General y Gerencia, ~1 por ingreso; la sesión dura días) y avisos de retención (3 en total). Una campaña con 10 gerentes que ingresan 2 veces al día usa ~20 |
| Google Sheets | 10 millones de celdas por libro | 60.000 votantes × ~37 columnas ≈ 2,2 M celdas. Con más de ~100.000 votantes, la base se reparte en un libro por municipio (cada uno con su propio límite). La auditoría de años anteriores se archiva automáticamente cada 1 de enero en un libro aparte |
| Google Drive | 15 GB por cuenta (del candidato) | Fotos E-14 comprimidas en el celular (~200–400 KB); firmas PNG pequeñas. Respaldos semanales: se guardan solo las 8 últimas copias (una base de 60.000 votantes pesa ~10–20 MB por copia) |
| Drive del proveedor | 15 GB | Códigos de cédula de todas las campañas en 256 archivos JSON: 200 campañas × 60.000 cédulas ≈ 12 M códigos de 32 caracteres ≈ 500 MB |
| Firestore (Spark) | 50.000 lecturas, 20.000 escrituras y 20.000 borrados por día; 1 GiB | Solo chat y Día E; escuchas limitadas a los últimos 100 mensajes por canal; caché local persistente (no relee lo ya descargado). Campañas grandes: proyecto propio (cuota propia) |
| Firebase Auth | Tokens personalizados sin costo | Firmados en Apps Script (RS256) |
| OpenStreetMap | Política de uso de teselas: sin descargas masivas, con atribución | Atribución visible; caché local del service worker solo de lo ya visto; sin pre-descarga de zonas. Para uso muy intensivo se recomienda un proveedor de teselas con plan gratuito (cambiar la URL de teselas en `app/src/vistas/mapa.js`) |
| GitHub Actions | Ilimitado en repositorios públicos | Compilaciones solo al etiquetar versiones |
| GitHub Pages | 1 GB por sitio, ~100 GB/mes de tráfico | La PWA pesa < 2 MB; el service worker evita descargas repetidas |
| GitHub Releases | 2 GB por archivo | APK ~10 MB, EXE ~80 MB |

## Estimación del Día E (Gobernación)

2.000 testigos × (1 check-in + 1 acta + 3 consultas al tablero) ≈ 10.000 operaciones en Apps Script repartidas en
varias horas: cabe. En Firestore, cada actualización de una mesa la leen los coordinadores conectados: 2.000 mesas ×
50 lectores = 100.000 lecturas, **por encima** del plan gratuito de un proyecto compartido. Por eso, para Gobernación,
la campaña debe usar **su propio proyecto Firebase** (o modo "ninguno": el tablero se refresca por consulta).
