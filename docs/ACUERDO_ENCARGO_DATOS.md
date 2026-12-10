# Contrato de transmisión (encargo) de datos personales

**Plantilla para revisión del abogado de la campaña.** No es asesoría jurídica: adapte nombres, cifras y
cláusulas a cada caso. Marco: Ley 1581 de 2012, Decreto 1074 de 2015 (Capítulo 25, arts. 2.2.2.25.5.2 y
2.2.2.25.5.3 sobre transmisión de datos) y criterios de la Superintendencia de Industria y Comercio (SIC).

---

Entre **[NOMBRE DEL CANDIDATO O DE LA CAMPAÑA / COMITÉ]**, identificado con [C.C./NIT] [número], con domicilio en
[ciudad], en adelante **EL RESPONSABLE**, y **[NOMBRE DEL PROVEEDOR DEL SOFTWARE]**, identificado con
[C.C./NIT] [número], con domicilio en [ciudad], en adelante **EL ENCARGADO**, se celebra el presente contrato,
que se rige por las siguientes cláusulas.

## 1. Objeto

EL ENCARGADO presta a EL RESPONSABLE el servicio de licenciamiento, instalación y soporte de la plataforma de
gestión de campaña (en adelante, "la Plataforma"). Para ello puede llegar a realizar operaciones de
tratamiento sobre datos personales de los que EL RESPONSABLE es titular de la base de datos, **únicamente**
en la medida necesaria para prestar ese servicio y siguiendo sus instrucciones.

## 2. Dónde están los datos

1. La base de datos de la campaña (votantes, simpatizantes, voluntarios, testigos, donantes, contactos,
   asistencias, actas E-14, fotos, auditoría y respaldos) se almacena en la **cuenta de Google (Drive y
   Sheets) de EL RESPONSABLE**, que es su propietario y administrador.
2. EL ENCARGADO **no tiene acceso** a esa cuenta, salvo que EL RESPONSABLE lo invite expresamente y por
   escrito para una tarea de soporte concreta, con fecha de inicio y fin. Terminada la tarea, EL RESPONSABLE
   retirará el acceso.
3. Los mensajes del chat y los resultados del Día E en tiempo real se transmiten por Google Firebase
   (Firestore). [Indique: *el proyecto Firebase es de EL RESPONSABLE* / *el proyecto Firebase es de EL
   ENCARGADO y aloja datos de varias campañas, separados por reglas de seguridad*.] Los servidores de Google
   pueden estar fuera de Colombia; EL RESPONSABLE lo informa en su política de tratamiento.

## 3. Datos que sí recibe EL ENCARGADO

En su hoja maestra, EL ENCARGADO recibe y conserva solamente:

| Dato | Finalidad |
|---|---|
| Datos de contacto y facturación de la campaña (candidato, cargo, municipio, correo del administrador, teléfono, valor pagado) | Contrato, facturación, soporte y avisos de vencimiento |
| Métricas agregadas: número de votantes y de usuarios, versión instalada, fecha del último contacto | Soporte y planeación de capacidad (autorizado por EL RESPONSABLE) |
| **Códigos seudonimizados de cédula**: resumen criptográfico (SHA-256 con una clave secreta del proveedor, truncado) de cada número de cédula | Avisar al proveedor cuando una misma persona aparece en varias campañas, como pidió EL RESPONSABLE |
| Registro de eventos técnicos (altas, renovaciones, suspensiones, errores) | Operación del servicio |

Los códigos seudonimizados **no permiten** a EL ENCARGADO conocer nombres, teléfonos, direcciones ni el
número de cédula de nadie. El aviso de coincidencias solo dice "la campaña A comparte N personas con la
campaña B". EL ENCARGADO **no informará** a la campaña B de los datos de la campaña A, ni al revés.

## 4. Obligaciones de EL ENCARGADO

1. Tratar los datos solo para el objeto de este contrato y según las instrucciones de EL RESPONSABLE.
2. No usar, vender, ceder ni cruzar los datos con fines propios ni de terceros, incluyendo otras campañas.
3. Guardar confidencialidad, también después de terminado el contrato.
4. Mantener las medidas de seguridad de la Plataforma: cifrado en tránsito (HTTPS), contraseñas con
   resumen iterado y sal, verificación en dos pasos para Coordinador General y Gerencia, permisos por rol,
   registro de auditoría encadenado, respaldo semanal en el Drive de EL RESPONSABLE.
5. Informar a EL RESPONSABLE, dentro de las **[24] horas** siguientes a conocerlo, cualquier incidente de
   seguridad que afecte los datos, para que EL RESPONSABLE lo reporte a la SIC (Registro Nacional de Bases de
   Datos) dentro de los 15 días hábiles que exige la norma.
6. Apoyar a EL RESPONSABLE en la atención de consultas y reclamos de los titulares (la Plataforma permite
   consultar, corregir, exportar y suprimir los datos de una persona).
7. No subcontratar el tratamiento con terceros distintos de Google (Workspace/Drive, Apps Script, Firebase)
   y GitHub (publicación de la app, que no recibe datos personales) sin autorización previa de EL RESPONSABLE.
8. Permitir que EL RESPONSABLE o su auditor verifiquen el cumplimiento de este contrato.

## 5. Obligaciones de EL RESPONSABLE

1. Obtener la **autorización previa, expresa e informada** de cada titular antes de registrarlo (la
   Plataforma no deja guardar un votante sin consentimiento y guarda la versión de la política aceptada).
2. Publicar y mantener su Política de Tratamiento de Información, revisada por su abogado.
3. Registrar ante la SIC las bases de datos cuando la norma lo exija.
4. Registrar solo a personas **mayores de 18 años** (la Plataforma lo valida con la fecha de nacimiento).
5. Administrar los usuarios y roles de su equipo, retirar el acceso a quien salga de la campaña y custodiar
   las credenciales de su cuenta de Google.
6. Decidir con quién comparte las fotos de actas E-14 (abogado y auditor), función que puede activar o
   desactivar en la Plataforma.

## 6. Conservación y supresión

1. Los datos de votantes, contactos y asistencias se **anonimizan automáticamente [6] meses después de la
   fecha de elección** configurada (plazo ajustable por EL RESPONSABLE). Se conservan los registros
   contables y de donaciones que exige el Consejo Nacional Electoral, y la auditoría.
2. Los respaldos semanales se conservan [8] semanas en el Drive de EL RESPONSABLE; los más antiguos se
   envían a la papelera de Drive.
3. Al aplicarse la anonimización o al terminar el contrato, EL ENCARGADO elimina los códigos seudonimizados
   de esa campaña de su sistema de coincidencias.
4. Al terminar el contrato, EL ENCARGADO no conserva copia de la base de datos (nunca la tuvo, ver cláusula
   2), y conserva los datos de contacto y facturación solo por el tiempo que exige la ley tributaria.

## 7. Vigencia

Este contrato rige desde su firma y mientras esté vigente la licencia de la Plataforma, incluidas sus
renovaciones y el periodo de gracia de **15 días calendario**. Las obligaciones de confidencialidad y de
supresión continúan después de su terminación.

## 8. Responsabilidad

Cada parte responde por sus propios incumplimientos frente a los titulares y a la autoridad. EL ENCARGADO no
responde por tratamientos que EL RESPONSABLE o sus usuarios hagan por fuera de la Plataforma (por ejemplo,
archivos exportados o copiados).

## 9. Ley aplicable

Ley colombiana. Las diferencias se intentarán resolver de forma directa durante [30] días; si no, ante
[jueces de / centro de conciliación de] [ciudad].

---

Firmado en [ciudad], el [fecha].

| EL RESPONSABLE | EL ENCARGADO |
|---|---|
| Nombre: | Nombre: |
| C.C./NIT: | C.C./NIT: |
| Firma: | Firma: |
