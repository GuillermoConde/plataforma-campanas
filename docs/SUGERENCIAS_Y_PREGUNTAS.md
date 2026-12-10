# Sugerencias y preguntas de definición (sección 10 de la especificación)

## 1. Sugerencias de mejora

Marcadas como **[incluida]** si venía en la versión 1.0, o **[v1.1]** si el cliente la aprobó el 10 de diciembre de 2026
y quedó implementada en la versión 1.1. Todas las propuestas fueron aprobadas.

### Operación y escala
1. **[incluida]** Sincronización en lotes con idempotencia y reintentos exponenciales (evita duplicados y saturar
   Apps Script el Día E).
2. **[incluida]** Modo Firebase "propio" por campaña para Gobernación (cuota gratuita independiente).
3. **[v1.1]** Para campañas > 100.000 registros, dividir la base por municipio en varios libros (Sheets se vuelve
   lento cerca de 2–3 M celdas aunque el límite sea 10 M).
4. **[v1.1]** Plantilla de importación masiva desde Excel con validación previa (ya existe importación CSV;
   falta el asistente con vista previa de errores).
5. **[v1.1]** Archivo automático anual de la hoja Auditoria a un libro de respaldo.

### Día E
6. **[incluida]** Validación aritmética del E-14 (suma de votos = sufragantes; no supera habilitados) y alerta de
   mesas con diferencias.
7. **[incluida]** Check-in del testigo con radio GPS configurable (300 m por defecto) y precisión registrada.
8. **[v1.1]** Doble digitación: dos testigos/digitadores por mesa y alerta si no coinciden.
9. **[v1.1]** Comparación automática con el preconteo publicado por la Registraduría (carga del archivo oficial).
10. **[v1.1]** Simulacro del Día E una semana antes, con datos de prueba borrables.

### Datos y legal
11. **[incluida]** Consentimiento separado para dato sensible (afiliación) y para comunicaciones.
12. **[incluida]** Formulario público para solicitudes de titulares con radicado y plazos.
13. **[v1.1]** Política de retención: borrado/anonimización automática N meses después de la elección
    (recomendado: 6 meses, salvo información financiera que exige la ley).
14. **[v1.1]** Acuerdo de transmisión/encargo de datos entre el proveedor y cada campaña (documento legal).

### Producto
15. **[incluida]** Ranking general y ranking dentro de cada equipo (cada líder ve el de su gente). **[v1.1]**
    Ranking entre equipos (suma por líder), que premia el trabajo colectivo.
16. **[v1.1]** Verificación de puesto de votación contra la consulta pública de la Registraduría (no hay API
    oficial gratuita; hoy se digita).
17. **[v1.1]** Lector de código de barras PDF417 de la cédula con la cámara para llenar el registro (más rápido
    y sin errores de digitación).
18. **[v1.1]** Panel del proveedor (web) sobre la hoja maestra: ventas, vencimientos, campañas activas.
19. **[v1.1]** Respaldo semanal automático de la hoja de cada campaña (copia en el mismo Drive del candidato).
20. **[v1.1]** Autenticación en dos pasos (código por correo) para Coordinador General y Gerencia.

## 2. Preguntas de definición: respuestas del cliente (10-dic-2026) y cómo quedaron

| # | Pregunta | Respuesta | Implementación v1.1 |
|---|---|---|---|
| 1 ★ | ¿Renovar la licencia después de la elección? | Puede renovar | Panel del proveedor → *Renovar* (meses o fecha exacta). La base nunca sale del Drive del candidato. |
| 2 | Días de gracia | 15 días calendario | `diasGracia` = 15 por defecto en la hoja maestra y en la campaña. |
| 3 | ¿Planes distintos? | El plan es con todo | Un solo plan: todos los módulos activos. El campo `plan` queda solo informativo. |
| 4 | ¿El proveedor ve métricas agregadas? | Sí | Se envían número de votantes/usuarios y versión; se ven en el panel del proveedor. Está en el acuerdo de encargo. |
| 5 ★ | ¿Niveles jerárquicos fijos o editables? | Editables | Roles editables (nombre, nivel, alcance, permisos por módulo) en *Equipo → Roles*. |
| 6 | ¿Un voluntario en dos líderes o dos zonas? | No | Un superior por persona (ya era así) y **máximo una zona** para roles de alcance equipo/propio: el servidor rechaza dos. |
| 7 | ¿Testigos del equipo o externos? | Del equipo, sin importar el rol | Cualquier integrante con puesto asignado entra al Día E (aunque su rol no tenga el módulo), y solo a sus mesas. |
| 8 ★ | ¿Menores de 18? | Todos mayores de 18 | Votantes: la autorización incluye la declaración de mayoría de edad y, si hay fecha de nacimiento, se valida. Equipo: confirmación obligatoria "mayor de 18 años" al crear cada integrante. |
| 9 | Campos obligatorios del votante | Cédula, nombres, apellidos, consentimiento, dirección | Dirección pasó a obligatoria en la app, el servidor y el importador. |
| 10 | ¿Misma persona en dos campañas? | Sí, con aviso al proveedor | Cada campaña envía un **código seudonimizado** de la cédula (no la cédula). El servidor maestro detecta coincidencias y envía al proveedor un resumen diario "campaña A comparte N personas con campaña B", sin nombres ni cédulas. |
| 11 | ¿Abogado valida la política? | Sí | La política sigue siendo editable y versionada. Se agrega la plantilla [ACUERDO_ENCARGO_DATOS.md](ACUERDO_ENCARGO_DATOS.md) para que el abogado la revise. |
| 12 ★ | Corporaciones del Día E | Gobernación, Asamblea, Senado, Alcaldía, Concejo; activables según el caso | *Día E → Configurar jornada*: se activan/desactivan corporaciones (también Cámara y JAL). Cada candidato del tarjetón pertenece a una corporación y el testigo digita un E-14 por corporación y mesa. |
| 13 | ¿Compartir fotos E-14 con abogado/auditor? | Sí, con opción de sí y no | Interruptor en *Configurar jornada* + hasta 10 correos con permiso de **lectura** sobre la carpeta E-14. Al apagarlo se retira el acceso. |
| 14 ★ | iPhone y Mac | App instalada desde el navegador (PWA) | Sin cambios: PWA para iPhone/Mac. |
| 15 | Repositorio de GitHub | Público | Documentado en la guía. Ningún secreto vive en el repositorio. |
| 16 | Dominio | Gratis | `usuario.github.io/repositorio`. |

### Nota sobre la pregunta 12
Senado y Cámara se eligen en marzo y Gobernación, Asamblea, Alcaldía y Concejo en octubre, en jornadas distintas.
Por eso la lista es configurable por jornada: en octubre se activan las cuatro territoriales y en marzo Senado (y
Cámara si aplica). Si alguna vez coinciden, se pueden activar todas a la vez.
