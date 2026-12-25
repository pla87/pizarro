# Historia de decisiones (anexo del traspaso)

Anexo de `docs/HANDOFF.md` §6: decisiones de cada ronda ya aplicadas (de la más reciente a la más antigua), lo hecho de la
paquetización, ideas pospuestas, límites conocidos y menores sin numerar. Se consulta antes de proponer algo que pudo
decidirse ya y cuando el propietario pregunte por una decisión pasada. Al cerrar una ronda, sus decisiones se añaden
arriba de «Decisiones por ronda».

## Índice

1. [Decisiones por ronda](#decisiones-por-ronda)
2. [Paquetización: lo hecho](#paquetización-lo-hecho)
3. [Ideas pospuestas](#ideas-pospuestas)
4. [Límites conocidos y menores sin numerar](#límites-conocidos-y-menores-sin-numerar)

## Decisiones por ronda

**Ronda 94 (aplicada, sin publicar; sesión en la nube):** las 11 mejoras del registro que quedaban (26, 27, 29, 43 a 47 y 58 a 60). El
propietario las pidió todas al enterarse de que existían: hasta entonces solo se le habían citado por su número. Decisiones de diseño:
el salto del reloj se mide contra el tiempo encendido del equipo (que no depende de la hora), con 10 minutos de margen y una semana en
Docker Desktop y WSL, donde suspender el ordenador lo parece; el aviso va en *Administración* y no por email, porque un reloj mal puesto
es justo lo que hace fallar o repetir los envíos; en el calendario, Ctrl+Z recorre los 10 últimos cambios hechos allí, y lo que no se
puede deshacer se salta; y en la imagen ampliada con dos dedos, un dedo vuelve a ser del navegador. Sin migraciones. Después pidió las 21
notas menores (67 a 87) antes de publicar. Decisiones de diseño: cada pulsación de Ctrl+Z deshace una sola cosa aunque se mantenga; un
servidor de correo local puede llevar su propio certificado, uno de fuera no; un registro con líneas sangradas pegado en el editor con
barra entra en un bloque de código; y si no se puede leer el resumen de la copia remota (otra `BACKUP_KEY`), se compara el tamaño.

**Ronda 93 (ya aplicada, v1.87.0; sesión en la nube):** 35 mejoras del registro (`docs/BUGS-300.md`, 11 a 16, 30 a 42, 48 a 57 y
61 a 66), elegidas una a una por el propietario. Decisiones suyas: el aviso de una asignación (y su email) sale **20 segundos después**,
para no avisar de lo que se corrige enseguida (52); 58 a 60 (deslizar entre imágenes, enlaces a la documentación al importar y
deshacer varios pasos en el calendario), más adelante; y **no** avisar nunca de que existe una instalación, ni con una casilla
voluntaria (`docs/FUTURO.md`, «Descartado»). Dos migraciones que solo añaden (`PendingAssignedNotice` y `Notification.emailRetryAt`).

**Ronda 92 (ya aplicada, v1.86.1; sesión en la nube):** 615 comprobaciones sobre la v1.86.0 (`docs/BUGS-300.md`, 1296 a 1910; el
propietario pidió 500), con 139 filas de fallo que venían de unas 80 causas, todas arregladas. Lo más grave fue el editor visual, donde
Ctrl+Intro borraba lo seleccionado, y un fallo de seguridad crítico, contado al propietario en privado junto a los demás. El
propietario dijo que no conoce ninguna instalación ajena, así que no hubo versión de urgencia: va todo junto. Lo que más se repetía:
deshacer con lo que otra persona había cambiado a la vez, el teclado en pantalla del móvil, el foco que se perdía y variables de
entorno mal escritas que se ignoraban sin decirlo. Desde ahora esas variables se arreglan o se señalan al arrancar. Quedan
apuntadas las mejoras 48 a 61. Al publicar, la Release se paró dos veces antes de etiquetar por dos pruebas que dependían del azar:
una destapó un fallo (la prueba mensual de restauración borraba la base temporal de otra instalación del mismo PostgreSQL) y la otra
era de la propia prueba. Las dos, arregladas en un segundo PR.

**Ronda 91 (ya aplicada, v1.86.0; sesión en la nube):** se leyeron una por una las 4000 funciones de la aplicación
(`docs/handoff/REVISION-FUNCIONES.md`) y se aplicaron sus propuestas. El propietario: «haz todos los arreglos, no solo los 20
primeros». Decisiones suyas: en un proyecto no puede haber dos etiquetas que solo cambien en mayúsculas, por ninguna vía (los proyectos que
ya las tenían las conservan: no se juntan solas); el calendario suscrito no dice el responsable, porque lo vería quien tenga el
enlace; y al importar de Trello una fecha marcada como cumplida se avisa, pero no se quita. Un fallo de seguridad, contado al
propietario en privado.

**Ronda 90 (ya aplicada, v1.86.0; sesión en la nube):** las nueve mejoras con «Sí» del registro (17 a 25), más la 28, y otra caza de
345 comprobaciones (`docs/BUGS-300.md`, 951 a 1295): 162 filas con fallo, todas arregladas menos una vista de dos formas (el
reintento de un email que no sobrevive a un reinicio, mejora 42). El propietario: «Siguen saliendo muchos bugs». Se buscó donde casi
no se había mirado: dos personas a la vez con el cruce forzado en la base, servicios que fallan a medias, la respuesta que se pierde
tras guardar y datos raros al importar. Lo que más se repetía: comprobar al empezar y guardar después sin volver a mirar; altas que
se duplican al reintentar; y marcas de «ya hecho» puestas antes de hacerlo. Hay fallos de permisos: contados al propietario en
privado. Quedan apuntadas las mejoras 30 a 47.

**Ronda 89 (ya aplicada, v1.86.0; sesión en la nube):** caza de fallos, 261 comprobaciones más (`docs/BUGS-300.md`, 690 a 950): 63 filas con
fallo, todas arregladas, y 13 mejoras apuntadas (17 a 29). El patrón más repetido: un formulario abierto hace rato pisaba lo que
otra persona había cambiado; ahora se manda y se guarda solo lo tocado. Las cuentas llevaban fallos de seguridad: contados al
propietario en privado.

**Ronda 88 (ya aplicada, v1.86.0; sesión en la nube):** la última columna usada, también en las tareas creadas desde Documentación (el
propietario: «Sí, también ahí»). El Calendario no crea tareas: queda por decidir si se le añade.

**Ronda 87 (ya aplicada, v1.85.0; «R76» del propietario, sesión en la nube):** al compartir con Pizarro se propone el último proyecto usado
en cualquier dispositivo y la columna de la última tarea de esa persona en él (antes, el último abierto en ese teléfono y siempre la
primera columna); una columna de «Compartir fuera» no se propone sola, porque publicaría la tarea. Adjuntos: «Archivo» y «Cámara»
con el mismo orden y nombre en todas partes, y «Archivo» directo a los archivos en Chrome de Android. Contacto de venta elegido:
hello@getpizarro.com, pendiente de crear.

**Ronda 86 (ya aplicada, v1.85.0; sesión en la nube):** respuestas del propietario a la ronda 84 («Del 1 al 8 sí, 9 no») y las 10
mejoras primeras de la ronda 85. De la 84: 5 cambios de email al día por persona; Alt+↑/↓ entre las tarjetas que se ven; en
Archivadas, las menciones se buscan como se leen y por el nombre actual (sin cambiar el índice: el que había también las
encuentra); un enlace no permitido sale como texto; índice trigram en Logs (con 200.000 registros realistas, de 150 ms a 2 ms por
consulta; a cambio, 0,07 ms más por registro y 61 MB por cada 105 de tabla); aviso al pasar de 10 tableros en vivo, por el propio
canal y no con un 429 y `Retry-After`, que el navegador no deja leer; `summarizeTemplate` retirada; una release demasiado larga
pregunta antes de abrir el editor en vez de no abrirlo, para que se pueda recortar. De la 85: aviso al quitar, desactivar o borrar
a alguien del que dependen columnas o informes; un borrador por tarea; un reintento de los emails con fallo pasajero; copias que
necesitan la clave anterior, marcadas; destinatario del informe al importar; Mayús+clic; S3 que no contesta sin frenar la copia
local; reintento de la captura pegada sin red; y asistente en el idioma del navegador. El enlace de pago y la dirección de
contacto (`BUY_URL` y `SALES_EMAIL`, `src/lib/product.ts`) esperan los datos del propietario.

**Ronda 85 (ya aplicada, v1.85.0; sesión en la nube):** caza de fallos con 689 comprobaciones ejecutadas,
cada una con su resultado en `docs/BUGS-300.md` (riesgos ordenados por daño, tabla y estado). Un arreglo por commit, con su
prueba. Lo que podía costar datos o servicio: el migrador se recupera de un corte o un disco lleno a mitad de una migración;
actualizar conserva los ficheros añadidos en `deploy/` y estrena el Caddyfile nuevo (el propio queda en `.anterior`); el
instalador no crea claves nuevas sobre una base que ya existe; restaurar sigue con los demás ficheros si uno está dañado y deja
las tareas exactamente como estaban; la copia no promete ficheros que ya no están y busca otro igual; importar un CSV con unas
comillas sin cerrar da error en vez de tragarse el resto. Lo que perdía trabajo: borradores que se borraban al entrar por un
enlace o sin conexión, HTML escrito como texto en el editor con barra, deshacer sobre columnas o repetidas que tocó otra
persona, soltar por debajo de la última tarjeta. Venta: «Comprar» abría un correo al propio cliente; ahora va al precio de
getpizarro.com. Servicios caídos (Google, Telegram, correo): se dice qué pasa y qué revisar. Método: agentes por bloque sobre
la aplicación en marcha y un revisor independiente que intentó desmentir los arreglos graves: encontró huecos en tres.

**Ronda 84 (ya aplicada, v1.84.0; sesión en la nube; la «R75» del propietario):** (M1) la línea de soltar del editor
con barra ya no sale con archivos que solo se adjuntan (`AttachAwareDropcursor`); (M2) clic en el margen derecho del
editor → final de esa línea (`clickPastLineEnd`); (M3) el anillo de foco del panel de fijas rodea toda la fila
(`has-[…]`); (M4) Mayús+↑/↓ amplía la selección como una lista de escritorio (`rangeSelect.ts`, con el foco al momento
para la tecla mantenida); (M5) en la release la descripción va antes que «Adjuntos:». Caza de fallos en tres vueltas
(8 revisores de solo lectura sobre la app en marcha, por áreas y luego sobre el diff, y 7 arregladores en worktrees): sin
fallos de seguridad; arreglados los reintentos tras un corte con la respuesta perdida (plan, programa e importar, con
`ProjectDocument.clientRequestId`), títulos con Markdown/HTML escapados en release y plan, bloques de código sin cerrar
dentro de listas, aviso de release o plan de más de 200.000 caracteres, líneas invisibles en *Varias tareas*, «Mover a…»
la misma columna, Alt+D con la misma fecha, Atrás repetido en el editor de tipos, plantillas de proyecto (cambios sin
guardar, nombre que falta, plazo no válido), `?doc=` en Documentación, aviso falso de la descarga del ZIP, tablas de
*Compartir fuera* y más acciones que dejaban «OK» en Logs. Pendiente de decidir (informe final de la ronda): tope diario
de «Cambiar mi email», Alt+↑/↓ con filtro, búsqueda de Archivadas con menciones, enlaces `javascript:` en la
descripción, índice trigram en Logs, aviso de la pestaña 11.ª sin tiempo real, retirar `summarizeTemplate`.

**Ronda 83 (ya aplicada, v1.83.2; sesión en la nube):** todo pasado en Linux antes de tocar nada (unitarias, con base,
build de producción con su PDF de prueba y las 43 suites e2e con `install-e2e`): sin fallos propios de Linux. (1) El salto
de *Ajustes del proyecto → Tipos de tarea* (ronda 82) se reprodujo con Playwright: solo al abrir la pestaña con otro nombre
(`?tab=board`, `?tab=tipos`). `CanonicalTabParam` corregía la dirección con `history.replaceState(null…)`; Next adoptaba
la búsqueda nueva pero la página seguía guardada con la vieja, y el siguiente `router.refresh()` volvía a montarla arriba
del todo (con un modal que retira su entrada del historial, recarga completa). Ahora usa `router.replace(…, { scroll:
false })`; comprobación nueva en `interfaz-auditoria` (escenario tabs). (2) Respuestas del propietario: sí a publicar, sí a
describir en Logs las acciones que dejaban «OK» (tipos, plantillas propias y del proyecto, calendario suscrito, avisos
leídos, segundo paso, contraseña y email, borrar proyecto, copias, Telegram y WhatsApp de prueba, reintentos de crear
tarea y comentario; `templates.templateFromProject` pasa a `READ_ACTIONS`) y sí a poner al día las cifras de
`e2e/README.md` (tablero-e2e 379, subtotales de Documentación y de Interfaz, total 3734).

**Ronda 80 (ya aplicada, v1.82.0):** lo aprobado tras la ronda 79. (1) `random_page_cost=1.1` en el `Pool` de
`src/lib/db.ts` (`DB_SESSION_OPTIONS` en `db-pool.ts`; no en `pg-connect.ts`: volcado, restauración y bloqueo de tareas de
fondo no lo notan); un `options` en `DATABASE_URL` manda sobre el nuestro. (2) Búsqueda en Archivadas en dos pasos
(`archivedMatchIds`): primero las 500 más recientes una a una y, si no llenan la página, `UNION` de títulos y releases con el
índice trigram parcial `Task_title_fold_idx` (migración `20261213100000`), con las letras como literales en la consulta (con
parámetros el índice no coincide). Solo con el índice, un término frecuente pasaba de 2 a 394 ms (el planificador no sabe
cuántas coinciden); con los dos pasos, término raro 236 → ~15 ms y frecuente ~8 ms (20.000 archivadas). (3) Pedir acceso:
3/h; rechazar conserva la fila con `rejectedAt` (migración `20261213110000`, solo añade) y pedir otra vez antes de 24 h del
rechazo no avisa. (4) Copias sin `AppLog` ni `UndoEntry` (`NOT_BACKED_UP` en `backup-db.ts`); al restaurar se vacían siempre
y las de una copia antigua se ignoran (medido con datos sintéticos: 6,5 MB → 71 KB). (5) `cleanName`/`cleanTitle` en
`name-spaces.ts` (bidi fuera, al menos un carácter visible; invisibles: `\p{Z}\p{Cc}\p{Cf}`, U+2800 y los rellenos hangul
U+115F, U+1160, U+3164, U+FFA0); los usan `v.name`, `v.title`, `v.taskTitle`, los lectores de otros Kanban y el importador de
proyectos («Sin nombre» si queda vacío). Los nombres ya guardados no se migran.

**Decisiones tras la ronda 79 (para la siguiente):** el propietario contestó SÍ a todo: publicar la v1.81.1 (hecho);
`random_page_cost=1.1` en las conexiones de la app; búsqueda en Archivadas con `UNION` e índice trigram; tope de pedir
acceso a 3/h y sin repetir avisos tras un rechazo en 24 h; copias sin `AppLog` ni `UndoEntry`; títulos y nombres con algún
carácter visible y sin controles bidi. Además: la prueba de copias que se quedaba esperando colgó también la Release de la v1.81.1; resuelto antes de
publicarla (lectura cuadrática de líneas largas al restaurar, ver `HANDOFF.md` §6, punto 7). El email para quien prueba en iPhone y Safari quedó en `docs/PRUEBAS.md` §29. Detalle
de cada punto: `HANDOFF.md` §6, «Siguiente ronda».

**Ronda 79 (ya aplicada, v1.81.1; con dos vueltas más mientras el propietario dormía):** publicada la v1.81.0 (la primera Release falló por una prueba de copias que medía
el espacio libre real del disco y dependía del orden; arreglada fijando `statfs`, PR aparte) y 3 vueltas de caza de bugs y
mejoras operativas con agentes de modelo más sencillo revisados por la sesión principal: ficheros, operativa y coste,
simulación en el navegador con 306 tareas (limpia), barrido de atacante de todas las acciones y rutas, rendimiento medido con
3.000 activas y 20.000 archivadas (bien), y el diff. Hecho: subidas cortadas sin error en Logs (`clientGone`/`BodyCutError`),
resumen rechazado para siempre sin reintento horario, tareas con `everyMs` cortadas por un despliegue, `checkPixels` en
adjuntos, foco a la tarjeta al cerrar, pedir acceso a un privado oculto en Logs y sin presencia ni refresco
(`noteOutsider`). Vueltas 4 y 5: concurrencia con 3 personas (sin interbloqueos en el caos aleatorio; arreglados «Cerrar sin guardar» que pisaba campos de otros, subtareas reordenadas a la vez, interbloqueo al renumerar y aviso en vivo tras un fallo), datos raros (clase 22 de PostgreSQL con mensaje claro, Africa/Asmera, zonas «+01:00», CSV de una columna con título, rango de fechas), móvil/red mala/inglés en el navegador (limpio salvo «Failed to fetch» al subir sin red). La prueba de copias que se quedaba esperando en paralelo (y colgó la Release de la v1.81.1) era la lectura cuadrática de líneas largas al restaurar: resuelto (`splitLines`). Pendiente de decidir (opcional): `#task=` cambiado a mano en la misma página; comillas «» en las cadenas inglesas; títulos solo de caracteres invisibles y controles bidi; `random_page_cost=1.1` en las conexiones de la app; índice trigram y
`UNION` en la búsqueda de archivadas; `rebalanceColumn` sin las archivadas; no repetir avisos tras rechazar una petición
(marca de rechazo o tope 3/h); oráculo de nombres de tipos de privados en `assertUniqueName`; copias sin `AppLog` ni
`UndoEntry`; retención local de copias con destino externo.

**Decisiones de la ronda 78 (ya aplicadas, v1.81.0):** respuestas a la v1.80.0: 1 la tarea en la dirección, SÍ (con el
fragmento `#task=`, que no hace a Next volver a montar el tablero); 2 aprobar cualquier miembro también en equipo (SÍ, se
queda); 3 avisar a quienes aprueban (SÍ: campana, email importante al momento y push; no Telegram/WhatsApp; máx. 20; sin
repetir antes de 24 h; los admins solo si tienen el proyecto elegido); 4 avisar a quien pidió al aprobar (SÍ: campana y push,
`ACCESS_REQUEST` con `excerpt` «approved»); 5 duplicados en «Varias tareas»/importar/pegar (NO). Publicada la v1.80.0 desde la
sesión. Contraer: CLI de Prisma fuera de la imagen (598 → 454 MB), columna `noteMentionEmail` borrada.

**Decisiones de la ronda 77 (ya aplicadas, v1.80.0; el propietario la llamó «R73»):** respuestas a la v1.79.1: 1 micrófono
para el dictado (SÍ, se queda); 2 duplicados al reintentar (ARREGLAR: clave `clientRequestId` única en `Task` y `TaskComment`,
`src/lib/retry-key.ts`; «Varias tareas», importar y pegar no la llevan); 3 vista a la tarea nueva en escritorio (SÍ); 4
plantillas de release en la carga del tablero (se deja); 5 tope de avisos de mención (se deja por ahora); 6 candidatos de
«Añadir miembro» (se deja); 7 quitar `User.noteMentionEmail` (SÍ, en dos pasos: fuera del esquema en la v1.80, la columna se
borra en la v1.81, porque la v1.79 aún la lee al volver atrás). R73F1: publicada la v1.79.1 desde la sesión; **una URL por
tarea** («Copiar enlace», Ctrl+clic/clic central; poner `?task=` en la dirección al abrirla se probó y se retiró: Next volvía a montar el tablero en cada refresco) y **pedir acceso** (pantalla sin
datos del proyecto, `ProjectAccessRequest`, aprueban los miembros y en equipo los admins —decisión explícita del propietario:
aprobar deja a un miembro añadir a quien pidió aunque en equipo añadir a mano sea de admins—, bocadillo ámbar junto a
«Avisos» y sección destacada en Avisos; sin email ni push a los miembros en esta versión: `NotificationType.ACCESS_REQUEST` se
añade ahora y se escribe en la v1.81); **migrador propio** sin la CLI de Prisma (`applyNative` en `scripts/migrate.mjs`, misma
tabla y bloqueo 72707369, `PIZARRO_MIGRATOR=prisma` como reserva; la etapa `migrator` del Dockerfile, `migrator-deps.mjs` y su
prueba se quitan en la v1.81). R73M1: «Deshacer todo» pasa a «Cerrar sin guardar» (corto: «No guardar»). R73M2/M3: 3
vueltas con agentes de modelo más sencillo revisados por la sesión principal (otras áreas; servidor del diff; navegador con
Playwright; diff completo). Pendiente de decidir (opcional): ver informe de la ronda y `HANDOFF.md` §6.

**Decisiones de la ronda 76 (ya aplicadas, v1.79.1; el propietario la llamó «R72»):** respuestas a las opcionales de la v1.79.0:
1 = SÍ, las tareas nuevas y terminadas siguen saliendo siempre en el resumen diario (sin cambios); 2 = SÍ, exportar «Sin adjuntos»
avisa de que no van las imágenes de descripciones, comentarios, releases y notas; 3 = SÍ, todo borrado de tareas toma
`lockTaskRowsForDelete` (borrar una y varias, deshacer, recurrentes al restaurar, `purgeProject`); 4 = SÍ, `Permissions-Policy`
con `camera=()`, **pero el micrófono se queda en `(self)`**: el dictado por voz (`DictationButton`, `SpeechRecognition`) lo usa
(pendiente de que el propietario lo confirme); 5 = no tocar los botones flotantes; 6 = SÍ, `testPush` exige la huella del
dispositivo. R72C1: Mi perfil → Avisos con una sola lista de temas (`settings/notice-labels.ts`: mismos textos y orden en email,
dispositivo y Telegram/WhatsApp, que dice «Menciones en tareas» porque las de notas no salen por ahí) y el mismo botón «Guardar».
R72M1: borde derecho en el menú lateral del móvil y velo más oscuro en modo oscuro. R72M2/M3: 3 vueltas de revisión y caza de
bugs con agentes de modelo más sencillo revisados por la sesión principal (seguridad, tablero, rendimiento; importar/exportar,
administración; calendario, compartir, móvil y el diff de la ronda). Nada de gravedad media o alta. Lo evidente aplicado (ver
changelog v1.79.1). Pendiente de decidir (opcional): idempotencia al crear tarea o comentar con la respuesta perdida; llevar la
vista a la tarjeta nueva también en escritorio; mandar las plantillas de release sin su contenido en cada carga del tablero; tope
de avisos de mención por persona que menciona; candidatos de «Añadir miembro» para quien no es admin (hoy ve a todas las
personas de la instalación). knip estaba bloqueado por el clasificador de permisos de la sesión en esta ronda: no se pasó.

**Decisiones de la ronda 75 (ya aplicadas, v1.79.0):** el propietario probó los push: Android bien (instalada y web en
incógnito); en Chrome de Windows «Probar» sonó en el móvil porque el PC no estaba suscrito (casilla sin marcar) y
«Probar» enviaba a todos. Hecho: «Probar» solo a este dispositivo y errores claros al activar (R71C1), textos cortos
(R71M1), icono de silueta para la barra de Android y vibración (R71M2; la ventana emergente la decide Android por sitio o
app), renovación automática de la suscripción (aprobado), «Avisos por email» simplificado (R71M3: casilla principal,
administración/importantes siempre al momento, cuatro casillas de proyectos con frecuencia al momento/resumen; la casilla
de importantes se muestra también a quien no es admin, porque recibe avisos de ese tipo). 3 vueltas de revisión y caza de
bugs (R71M4/M5) con agentes de modelo más sencillo revisados por la sesión principal: lo evidente aplicado (ver changelog
v1.79.0). knip ya funciona en la nube (el propietario subió `.claude/settings.json`). Pendiente de decidir (opcional): las
tareas nuevas y terminadas siempre en el resumen diario; exportar «Sin adjuntos» sin las imágenes que citan las notas;
borrado de tareas sin `lockTaskRowsForDelete`; `Permissions-Policy` de cámara y micrófono; ocultar los botones flotantes
solo con el teclado realmente abierto; retirar la rama «Probar a todos» de `testPush`.

**Ronda 74, v1.78.0 (ya aplicada):** avisos push como canal opcional, aprobado por el propietario. Decisiones: tabla
propia (no un valor de enum en `MessagingChannel`), preferencias por persona con los grupos de Telegram (comentarios
apagados por defecto), 30/h y 10 dispositivos por persona, menciones en notas también por push (gratis), suscripción atada a
la sesión (cerrarla corta los avisos), cambio de cuenta en el mismo navegador solo con las mismas claves, clave VAPID
rehecha = se quitan todas las suscripciones. Sin hacer (opcional): `pushsubscriptionchange` en el service worker.

**Decisiones de la ronda 74 (ya aplicadas, v1.77.0):** 1: SÍ a avisar de las menciones en notas: en la app siempre y
por email según elija cada persona (al momento, en el resumen diario o no); no salen por Telegram ni WhatsApp (coste y
guardado automático). 2: SÍ al título automático desde la primera línea. 3: NO al refresco en vivo de la lista de
Documentación por ahora. 4 y 5: SÍ (renombrar `bh48a.test.ts` a `name-spaces.test.ts` y retirar `CHROME-R69.md`, con sus
pendientes en PRUEBAS-CHROME). 6: la regla de knip la añade el propietario a mano (la sesión no puede editar sus permisos).
SÍ a las notificaciones push como canal opcional en una ronda propia.

**Ronda 73, segunda parte (ya aplicada, v1.76.0):** respuestas a las preguntas de la v1.75.0: 1 = A (notas en
Documentación, hechas como se propuso; las menciones no avisan y la lista no se refresca en vivo), 3, 4 y 5 = SÍ (hechas),
6 y 7 = NO. Una revisión independiente de las notas encontró 11 puntos; arreglados los evidentes (nota recién creada que
no se iba, guardado que reintentaba en bucle con la papelera o la cuota, conflicto falso tras perder la respuesta, notas
también en «Sin adjuntos», imágenes de Documentación en descripciones, espera de guardado según el tamaño, borrador local
con retardo, accesibilidad del aviso, tope al importar). Sin hacer (opcionales): avisar de lo escrito tras mandar la nota a
la papelera desde otra cuenta, y adjuntar a una tarea lo último sin guardar de una nota.

**Decisiones de la ronda 73 (ya aplicadas, v1.75.1):** el propietario cerró la v1.75.0 desde la nube (Release lanzada por
la sesión) y pidió las 3 vueltas de revisión y caza de bugs. SÍ a: prueba del pie a 430 px sin exigir el texto (depende de
la fuente), «(1 tarea)» en Logs, y a las decisiones 1-8 de la revisión (cerrar sesiones al restaurar; tope diario de
WhatsApp configurable, 200 por defecto; ping con posición y recarga de seguridad de 1 h; archivar una repetida ya terminada
no crea otra siguiente; 2 PDF a la vez por persona; apagado del contenedor que deja terminar la migración; `npm start` se
para si faltan migraciones; búsqueda de releases de 1-2 letras solo en el título). NO a: «Persona: yo» del calendario con
todos los proyectos visibles de un admin (9) y ayuda de atajos en una sola columna (10). Sin contestar: renombrar
`bh48a.test.ts` y borrar `CHROME-R69.md` (los dos, SÍ en la ronda 74). Lo evidente de las vueltas (deshacer con series y roles únicos, cabeceras
internas, tokens en Logs, rol de la base también para funciones, ejemplo que no reaparece, plantillas de serie con plazo o
WIP, >500 tarjetas en bloque con aviso claro, avisos en vivo al ocultar la pestaña…) está en el changelog de la v1.75.1.
Con opción y sin aplicar (NO del propietario o de poco valor): compartir con tope de cuota (`api/share`), ICS con SEQUENCE
en series que avanzan, «Cancelar» del detalle sin línea de movimiento en el historial.

**Respuestas del propietario a las preguntas de la v1.75.0 (para la ronda 73, sin aplicar):** 1: R69F1 notas
generales con la opción A («Nueva nota» dentro de Documentación, mismo editor que las descripciones, autoguardado, fijar
arriba, buscar, papelera, exportar y copias). 2: probar en real la guía de Railway para la IA, con el propietario delante
(crea un proyecto de pago). 3: SÍ («¿Descartar el texto?» al importar un texto que no se puede leer). 4: SÍ (decir en el
diálogo de pasar a privado que quien lo creó conserva el acceso). 5: SÍ (PDF del plan por persona: subtareas con tope en
SQL). 6: NO (el aviso de revocado se sigue creando antes de responder). 7: NO (imagen dentro de un enlace en la web de
fuera). Además, rondas propias ya aprobadas: una URL por tarea y el migrador sin Prisma. La Release de la v1.75.0 la lanzó
la sesión con su permiso.

**Decisiones de la ronda 72 (ya aplicadas, v1.75.0):** el propietario aceptó todas las recomendaciones de la v1.74.0
(«Compartir fuera» a-f: NO a todas; 7 y 8: NO) y lanzó la Release de la v1.74.0 desde la sesión. Hecho: aviso
`SHARE_REVOKED` a quien generó la web cuando otra persona revoca a mano (campana y, con la preferencia de menciones, email,
Telegram y WhatsApp, como los demás avisos de proyecto); `DROP COLUMN generatedByName`; las imágenes de la descripción de
la web de fuera se abren (`?inline=open`); «Casa y familia» sin «Persona 1/2» (sin migración: la plantilla sin modificar
se actualiza al arrancar por su huella); R69M1 («Varias tareas» con copia encima del fondo, como «Nueva tarea»); R69M2
(«Historial de versiones» fuera del menú, desde el número de versión del pie). Revisión y caza de bugs (R69M3/M4) en 3
vueltas: seguridad y coste (take anidados de Prisma sin LIMIT en el detalle y en la web de fuera, HTML sin escapar en el
email del aviso nuevo antes de escribirlo, consultas de «Releases» del layout, cupo de descargas que se gastaba en 404/429),
usuario/admin (release y plan que generaban antes de tener sus datos, menú «Releases» que no se ponía al día, precarga del
diálogo de release) y el diff de la ronda (sin hallazgos medios). Pendientes del propietario: R69F1 (notas generales:
propuesta en HANDOFF §6), la prueba real de la guía de Railway (cuesta un proyecto) y las rondas propias de la URL por
tarea y del migrador sin Prisma.

**Decisiones de la ronda 71 (ya aplicadas, v1.74.0):** respuestas del propietario a las preguntas 1-27 de la v1.73.1.
1: quien crea un proyecto es miembro (opción B, también en uno de equipo y al importar; los de antes no cambian). 2: pidió
las opciones (a-f) y sigue sin decidir (no se hace ninguna). Para el resto, «sigue tu recomendación»: SÍ a 3 (Organizar por
personas en la bienvenida de «Casa y familia»), 4 (Releases y «Release con selección» solo con columna «Siguiente salto» o
alguna release), 7a-d (retirados `parseProfileTab`, `listProjectDocuments`/`listTrashedDocuments`, el `export` de
`htmlTableToMarkdown` y de `runBoot` y la limpieza de `globalThis.prisma`; 7e NO, `/x/` sigue en robots), 10 (valor
`SHARE_REVOKED`, primer paso; la v1.75 lo escribe), 11 (`generatedByName` fuera del esquema; el DROP COLUMN pasa a la v1.75
porque la v1.73 aún la vacía al borrar cuentas y la lee en consultas sin `select`), 13 (2 GB por enlace y hora), 15 (CI con
`fsync=off` y 4 procesos), 16 (prueba de restauración en «verify» sin disco), 17 (columna nueva antes de «Hecho»), 18 (web de
fuera: fecha mínima, «La fecha no ha cambiado.», «Copia tu texto…», la miniatura abre la imagen y cuenta como descarga),
19, 20, 21, 22 y 25. NO a 6, 12, 14, 23, 24, 26 y 27. 5 y 9 quedan para rondas propias; 8 sigue pendiente (cuesta un
proyecto de Railway).

**Decisiones de la ronda 70 (ya aplicadas, v1.73.1):** encargo del propietario: mejoras operativas (experiencia de uso sin complicar la web, eficiencia, velocidad, seguridad, abaratar servidor sin bajar la calidad) y caza de bugs como cliente, editor, programador y atacante, hasta 10 vueltas o hasta que no saliera nada; lo evidente se arregla, lo opcional se pregunta y lo que se retira se pregunta antes de borrar. Criterio de parada: una vuelta sin hallazgos verificados de gravedad media o alta (se paró en la 5.ª, una pasada en Claude in Chrome en local sin hallazgos nuevos, para no gastar IA de más). Seguridad: nada explotable de gravedad alta. Hecho: «Varias tareas» pregunta al cerrar con texto; la web de fuera no publica el comentario repetido en 30 s (con el reloj de la app); caducidad de «Compartir fuera» sin clics repetidos; «Nueva tarea» respeta el prefijo escrito a mano; «Columna:» en Mis tareas; radios de visibilidad con grupo; imagen pegada sin espacios en el borde; Dockerfile sin copiar `static`/`public` dos veces; exportar/importar con las imágenes de las releases y tipos repetidos como «Nombre (2)»; tareas diarias que fallan se reintentan y Administración dice cuándo fallaron; restauración documentada con el rol de la app; Ctrl+Z con una sola recarga y avisos de deshacer con lo hecho desde fuera (cambios y comentarios); «Mover a…» sin las archivadas; etiquetas del detalle por cambio; «Aplicar plantilla» sin interbloqueo; móvil sin zoom de iOS (16 px) y web de fuera sin desbordes; baja de emails en el idioma de la persona; textos en inglés. **Descartado:** usar la caché de acceso en el canal en vivo (una vía que no la vaciase dejaría ver cambios hasta 5 min; se queda la consulta directa al abrir el canal). **Límite conocido:** la ventana de 30 s del comentario repetido usa el reloj de la app porque Prisma pone `createdAt` en la app; dos personas distintas que escriban lo mismo en 30 s cuentan como una. Opcionales y retiradas pendientes del «sí» del propietario: `docs/HANDOFF.md` §6.

**Decisiones de la ronda 69 (ya aplicadas):** el propietario dijo «adelante» a la propuesta de `docs/handoff/CHROME-R69.md` (retirado en la ronda 74; está en el historial de git)
(diálogo y pie de «Compartir fuera» más claros, imagen pegada como bloque propio, columna vacía sin generar web, aviso de
cambios sin publicar, «Compartida por <nombre>» en la web, sin apartados vacíos, los fallos de los informes y las preguntas
2g, 3, 4 y 8 de la ronda 68). Cualquier miembro del proyecto puede revocar el enlace (no solo administradores ni quien lo
generó), y el globo, el pie y el diálogo dicen quién y cuándo (`ColumnShare.revokedById`). Pregunta 2g: el «Deshacer» de un
aviso propio ignora las entradas de fuera. Pregunta 3: el botón del pie del detalle es «Guardar y cerrar». Pregunta 4:
«Nueva tarea» no prefija el título con un tipo que solo viene de «el último usado». Pregunta 8: `npm start` lanza las tareas de
arranque en un proceso hijo. Decisión 2h aplicada: `generatedByName` ya no se escribe ni se lee (la columna se quita en la
v1.74). Los avisos de mover no llevan «Deshacer» por diseño (la flecha ↶ ya lo hace) y «Casa y familia» ofrece todos los
tipos con plantilla: no son fallos. No se hizo el aviso en la campana a quien generó la web cuando otra persona la revoca:
necesita un valor nuevo de enum (se añade en una versión y se escribe en la siguiente). «Cambios sin publicar» no detecta
ediciones de una tarea ya publicada (la web ya lee el contenido en vivo). Trabajo: modelo de los agentes a elección,
revisando con Opus, y Claude in Chrome todo lo posible. La Release de la v1.73.0 quedó pendiente de lanzar por el
propietario (no estaba delante).

**Decisiones de la ronda 68 (ya aplicadas):** columna «Compartir fuera» en vez de una página por contacto: una web por
columna (rol NONE + `ColumnShare`), activable solo por administradores y proyecto a proyecto, caducidad 7 días / 1 mes /
3 meses sin uso (1 mes por defecto), 30 días de «ha caducado», sin indexar, desde fuera marcar hecha, cambiar la fecha,
comentar y descargar adjuntos, diálogo con la dirección (copiar y `mailto:`; Pizarro no envía), dirección guardada cifrada
para volver a verla; plan para IA más corto; sin reducir las consultas en reposo (NO por ahora); topes de emails como
estaban (SÍ); leer menos al arrancar (§0b a `docs/handoff/LOCAL.md`, PRUEBAS-CHROME solo cuando toca); migrador propio
más adelante; `npm test` sin la trampa de `NODE_OPTIONS`; `dist/` con trozos compartidos y caché de `npm ci`; e2e con
esperas a una condición al tocar cada suite; una sola guía de Railway con texto para una IA del navegador; retirados
`MovedSectionRedirect`, `/admin/types`, `public/icons/*.png`, `SERIAL` y la historia de `railway.json`; `legacyLogLabel`
hasta marzo de 2027; Dependabot (marked 18.2.1) aceptado con el arreglo del editor. Revisión: imágenes de la descripción
que no cuentan como descarga, subidas que no guardan con el editor cerrado, avisos con «Deshacer» anulado y pausa,
resumen diario con los lotes completos, sin aviso de fecha de tareas terminadas.

**Decisiones de la ronda 67 (ya aplicadas):** esqueleto de Releases con el puntero sobre el enlace (precarga al cambiar
`href`, `HoverPrefetchLink`); arranque sin la CLI de Prisma si la base está al día; la Release pasa también `test:db`;
«Organizar por personas» en equipo, solo miembros y admins con el proyecto en su lista; WhatsApp real con Claude in Chrome
y el propietario delante (prompt 4 de `docs/PRUEBAS-CHROME.md`); «Varias tareas» sin el prefijo de título (NO); sin
«Orden manual» de proyectos (usados recientemente o alfabético, en el perfil); la cabecera de columna sigue siendo una
parada de Tab; «Agenda» de Eventos y viajes no se renombra; una URL por tarea, SÍ, en una ronda propia. Revisión: hilos de
bcrypt que se cierran a los 90 s, topes de mensajes a terceros en el mapa de seguridad, topes de emails que no bloquean a
nadie, Alt+flechas que solo toca las columnas que cambian, plan para IA con ZIP sin adjuntos repetidos, aviso de Railway sin
margen de apagado, `e2e-all.sh` que no se cuelga. Propuesta del enlace externo para proveedores (R67F1), pendiente.

**Decisiones de la ronda 66 (ya aplicadas):** ideas de la auditoría en esta ronda (arrastrar cabeceras de columna, roles
según la plantilla con «Más roles…», «Organizar por personas» en Casa y familia); avisar antes de perder una plantilla a
medio editar; línea en el historial con las subtareas que cambia el tipo; pruebas con base de datos en cada PR y en orden
al azar (`--shuffle`); orden de los proyectos a elegir en el perfil («Usados recientemente» de serie, o «Alfabético»; sin
«Orden manual»); «Descartar cambios» del pie del detalle pasa a «Deshacer todo» («Guardar» se queda); Railway con
*Teardown* de 15 s (prueba y real); no se guarda aparte el inglés de las páginas vistas, no se rellenan los Logs anteriores
a la v1.69 y la vista previa de «Importar tareas» no dice el tipo (las tres, NO); el email propio de un admin solo se cambia
en Mi perfil; «Cerrar las demás sesiones» quita también «Recordar este dispositivo»; Logs enmascara los emails que no son
de ninguna cuenta (también con Google) y enseña entero el de una cuenta atacada; tope diario a la prueba de WhatsApp de
Integraciones; plantillas de serie «De serie» y con tipo por defecto; «Cambios técnicos» del Historial solo para admins.

**Decisiones de la ronda 65 (ya aplicadas):** Historial de versiones con 10 versiones y «Ver más»; Mis tareas con línea de
resumen; Logs también en inglés (`messageEn`); errores de extensiones fuera también en `client.window`; aviso por email del
informe semanal rechazado; cambiar de tipo en el detalle sustituye las subtareas sin tocar, con Deshacer; tipo por defecto
en plantillas, «Varias tareas» e importar tareas; plan para IA con el tipo una vez; «miembros» en Administración →
Proyectos; «Reenviar invitación» desde Ajustes del proyecto; retirados `reencryptIfStale`, `parseTaskLines` y el texto
de abrir tarea; CI solo en las PR (la Release pasa antes `checks`); `test:db` en 3 bases; HANDOFF en núcleo + anexos;
roles Agenda y Entrega fuera del enum. No: atenuar los botones laterales del diálogo; recalcular la fecha entre columnas
de persona; «Ver más» de Avisos por páginas. Botón de informar y copia de «Nueva tarea» siempre enteros sobre el fondo.

**Decisiones de la ronda 64 (ya aplicadas):** retirados de la oferta los roles *Agenda* y *Entrega al cliente* (fase 1;
sus columnas a «Sin rol»); «Tipo por defecto…» por columna (`Column.defaultKindId`); suite e2e de «Asignación a persona»;
subtareas de *Vibecoding* como criterios; margen de 100 MB de la copia diaria; errores de copias traducibles; retirada
`listTemplates`; PDF de columna descargados con el botón ocupado; DMARC `p=none` hecho. Respuesta a la pregunta 2 de la
ronda 63: el «PDF de plan» común compartiría motor y aspecto, pero cada rol agrupa distinto (por día o por vencimiento).

**Decisiones de la ronda 63 (ya aplicadas):** columna «Asignación a persona» con dos campos en `Column` (`assigneeId`,
`assignDueDays`, rol `NONE`; sin valor nuevo de enum para poder volver a la v1.66) y «Generar plan» en PDF; plantillas
propias usables por cualquiera (crear y editar, solo administradores); comprobación de espacio de la copia diaria (solo el
volcado y solo con copia anterior o un intento fallido por disco lleno); importar `.pizarro.zip` espera turno en la cola de
imágenes; Compose sin `NODE_OPTIONS` (`APP_HEAP_MB` en desuso, avisos en el diagnóstico); todos los `logEvent` con
plantilla traducible (prueba guardiana `tests/log-message.test.ts`); mostaza legible; avisos de actualización y de copias
por plataforma (`setupCodeSource`); códigos de release explicados; plan para IA un 23 % más corto; guardado automático del
detalle, no (ya avisa al cerrar con cambios y guarda borradores); negrita tras la etiqueta de plantilla, no; destino de
copia válido + otro mal configurado sigue «Correcta».

**Decisiones de la ronda 62 (ya aplicadas):** `FEEDBACK_EMAIL` = feedback@getpizarro.com con «Enviar por email» (mailto)
cuando la instalación no envía emails y GitHub como alternativa; guías de Render y Fly.io (`render.yaml`, `deploy/fly.toml`);
retirado `railway.json`; fechas con puntos siempre día/mes; *Curso o charla* en inglés americano; `MAX_USERS` mal escrito sin
tope (como estaba); no dejar a quien no es administrador usar plantillas propias con ejemplos; recordar todas las bajas del
informe y el interruptor del informe de errores, solo si se pide; rol «Presupuesto» como está; alta sin email solo con
enlace de invitación; «Cita» en índigo; copia externa mal configurada como error; retirado `dateNumeric`.

**Decisiones de la ronda 61 (ya aplicadas):** 6 plantillas de serie (*Vibecoding*, *Trabajo y clientes*, *Casa y
familia*, *Eventos y viajes*, *Estudios y aprendizaje*, *Curso o charla* con «Publicado») con «Con tarjetas de ejemplo» en
vez de la lista de ejemplos; no ocultar Documentación por plantilla; no estrechar columnas; fechas y «Esperando» de serie;
baja del informe recordada y avisada; una sola tarjeta de email; «Generar enlace de invitación nuevo» sin email; contador
de avisos exacto; «Responsable» en todas partes y sin «(opcional)»; Lista con pintado diferido; sesión en una consulta;
fechas día/mes por fichero; imágenes sin tipo; `MAX_USERS` opcional (sin tope por defecto; recomendación: 1 GB hasta ~25
personas activas, 2 GB hasta ~50); bloqueo de R2 en vez de segundo proveedor; retirados `db:generate`, la nota de
`JWT_SECRET`, `docs/IDEAS.md` (en el historial) y tres `export` de pruebas; suites de «Aplicar plantilla» unidas y
`tablero-e2e`/`pegar-e2e`; «check» en las guías inglesas; botón de informar de un error o enviar una sugerencia junto a
«Cerrar sesión», con captura y envío privado por email (desactivado si no es la última versión); «Descartar cambios» a la
altura del resto.

**Decisiones de la ronda 60 (ya aplicadas):** las 19 primeras preguntas de la ronda 59 (tablero en vivo por tarjeta, datos
sin campos por defecto, 50 tarjetas por columna desde el servidor, índice trigram de releases ya, plan para IA sin enlaces
y sin interruptor, cookie de dispositivo por cuenta, invitación en el idioma de quien invita, «Invitación pendiente»,
reintento de P3009, aviso de otra copia, «Esperando» con la casilla de fechas, citas «ha escrito:» y nombres reservados,
baja en un clic ya, informe semanal corto, fechas en-US, CSV de logs para Excel, aviso de cambio simultáneo, vuelta a Logs,
portada del administrador); `APP_URL` desde `RAILWAY_PUBLIC_DOMAIN`; `no-transform` contra la ofuscación de Cloudflare;
copias que toleran el bloqueo de R2; resaltado de la búsqueda de releases; cambiar de tipo sin perder lo escrito; crear
un proyecto abre su tablero; Dependabot de noviembre (Next 16.4.6…) incluido en la versión. Pizarro es el producto: la
instalación del propietario es solo una más, y lo que se revisa en ella (Cloudflare, Railway) se convierte en mejoras del
producto y de la guía.

**Decisiones de la ronda 59 (ya aplicadas):** administradores asignables a proyectos de equipo, aviso «te han añadido»,
invitar por email desde el proyecto y «Copiar enlace»; margen de intentos para dispositivos conocidos; «Forzar cambio de
contraseña» corta calendario, canales y Drive; privado sin miembros activos → de equipo; TLS obligatorio con `SMTP_*`
(`SMTP_ALLOW_PLAINTEXT`); calendario vacío para enlaces no válidos y «Último uso»; releases que cargan su texto al
desplegar; comentarios en vivo solo la primera página; limpiezas diarias; SMTP con `pool`; miniaturas 2 min; disco en
subidas; Compartir con tope por archivo; importar con los topes de la app; `/api/health` 200 con aviso de disco; fotos
grandes en Documentación; confirmaciones del calendario; «Nuevo proyecto» para miembros; «Próximos 7 días»; avance de
entregables único; repeticiones sin entregable vencido; Caddy sin URI; imagen sin sharp musl; `get.sh` desde `stable`;
imágenes por digest; migraciones entre `BEGIN`/`COMMIT`; PDF como adjuntos de la release; retiradas (páginas de admin,
`redoLast`, `capTitle`, `generateProjectReportPdf` como envoltorio, `passwordChangeRequired`, huellas `v2:` sin `b:`,
tabla «Nombres antiguos», suites solapadas, ZIP del histórico sin `?part`, una versión de `marked`); inglés americano;
no subir `PDF_WORKER_MAX_MB`.

**Decisiones de la ronda 58 (ya aplicadas):** borrar en un menú «⋯» en Releases y Documentación; informe semanal con
margen de 3 días; `MALLOC_ARENA_MAX=2`; workflow «Comprobaciones» en cada PR; sin precargas con Ahorro de datos; retirados
el ZIP por POST sin vale y `/viewers` sin `?open=`; no unificar «Nueva tarea» con el detalle; en inglés, «organisation»
(británico, como «licence»).

**Decisiones de la ronda 57 (ya aplicadas):** un solo selector de proyecto en escritorio (el de la barra lateral) y sin
«Informe PDF» en la cabecera; roles de columna en un submenú; recordar el último tipo usado; tareas fijas fuera del
avance del informe PDF; *Administración* en dos pestañas (*Ajustes* e *Integraciones*); no juntar «Varias tareas» e
«Importar» en «Nueva tarea»; no ampliar el deshacer fuera del tablero; en el móvil, avisos abajo, «Editar» comentarios
a la vista, archivadas en lectura, «Descartar cambios» con confirmación y «Compartir → Pizarro»; sondeo de presencia de
respaldo a 60 s; plantillas de serie mejoradas sin tocar *Vibecoding* ni *Curso o máster* (de esas se encarga el
propietario).

**Decisiones de la ronda 56 (ya aplicadas):** recarga de respaldo a 15 min con el canal sano; presencia por el canal en
vivo; ZIP de release en flujo; tareas de fondo a 60 s; destinatario del informe por nombre y emails ajenos ocultos;
duplicar una repetitiva no copia la repetición pero lo avisa; calendario del móvil en hoy; retiradas aprobadas (hecho);
e2e solo de las suites afectadas en cada ronda y todas al publicar; imagen arm64 en máquinas ARM nativas.

**Decisiones de la ronda 55 (ya aplicadas):** exportar sin transacción abierta mientras se leen los ficheros; una
subida a la vez por persona solo si hay más de una persona activa en los últimos 5 minutos (`user-activity.ts`; cualquier
petición con sesión cuenta como actividad); la zona horaria no se fija en la conexión (un parámetro `options` lo rechazan
poolers como PgBouncer): los `NOW()` propios se pasan desde la app y el disparador convierte a UTC.

**Decisiones de la ronda 54 (ya aplicadas):** importar no avisa a las personas mencionadas, sí al responsable; emails
ajenos al exportar un proyecto solo para administradores; caché de 60 s del calendario suscrito y de 3 s de
`/api/health`; «Nueva tarea» con etiquetas (solo existentes), color y enlace; el cursor de «Nueva tarea» sigue empezando
en el título.

## Paquetización: lo hecho

- Hecho: instalación en un paso (`deploy/get.sh`), actualizaciones con versiones e imagen publicada, aviso de
  versión nueva, proyectos de ejemplo al crear un proyecto (`src/lib/project-examples.ts`), página de presentación
  `/presentacion` simplificada (sin demo; la administración no enlaza a ella por decisión del propietario) y licencia
  (`LICENSE.md` + `/licencia`; `npm run license:sync` tras cambiarla).
- Hecho: web estática del producto en `site/` (plantillas y estáticos), generada con `scripts/build-site.mjs` y
  publicada con GitHub Pages por `.github/workflows/site.yml` (workflow «Web») en getpizarro.com. En
  *Settings → Pages → Build and deployment*, **Source debe ser «GitHub Actions»**: con «Deploy from a branch»
  GitHub publica el README del repositorio con Jekyll en lugar de la web. Las capturas de `site/static/img/` y las
  imágenes `og.png`/`og-en.png` se regeneran con `scripts/site-screenshots.mjs` (instrucciones en su cabecera;
  siempre contra una base de pruebas con datos de demostración) cuando cambie el aspecto de la app. Puesta en
  marcha (Pages, DNS, HTTPS, verificación del dominio): `docs/VENTA.md` §8.
- Hecho: guías de conexión en la web (`/guias/`, `/en/guides/`): una página por cada `docs/guias/<nombre>.md` con su
  `docs/guias/en/<nombre>.md` (Google, Google Docs, Sheets y Slides, Telegram, WhatsApp). La cabecera del fichero (`titulo`,
  `descripcion`, `orden`, `icono`) da la tarjeta del índice; `build-site.mjs` las añade solas al índice y al sitemap
  y falla si falta la versión en inglés, el título o la descripción. El workflow «Web» también se lanza al cambiar
  `docs/guias/`. La portada enlaza a cada guía desde «Se conecta con lo que ya usas». El pie lleva una línea de
  autoría: no escribas en ella ni en el manual dominios personales.
- Hecho: recordatorio de licencia para administradores (franja bajo la cabecera, como mucho cada 30 días, nunca en
  los 7 primeros días): lógica en `shouldShowLicenseNudge` (`src/lib/license-core.ts`), interfaz en
  `src/components/LicenseNudge.tsx`. Se oculta con licencia registrada o declarando uso personal o educativo.
- Modelo de venta decidido: gratis para uso personal y para uso educativo (centros de enseñanza públicos o
  privados, también academias, con su profesorado y alumnado; definición en `LICENSE.md` §2); empresas y profesionales, pago único por servidor con
  actualizaciones gratis para siempre y sin soporte. Precio: 100 € + IVA (pago con tarjeta y factura, NIF opcional); botón Comprar con `BUY_URL` en `src/lib/product.ts` (vacía hasta que el propietario cree el Payment Link de Stripe, ver `docs/VENTA.md`); *Administración → Licencia* solo informa. Todo uso que no sea personal ni educativo paga. La propuesta antigua de funciones para una licencia profesional e ideas de otros Kanban (ronda 38, estado de la v1.48) se retiró en la ronda 61: está en el historial de git (`git show v1.64.0:docs/IDEAS.md`).
- Hecho: las versiones se publican con *Actions → Release → Run workflow* sobre `main` (imagen en GHCR, GitHub Release
  y rama `stable`); el secreto `STABLE_PUSH_TOKEN` funciona y la instalación del propietario en Railway sigue `stable`.

## Ideas pospuestas

Desde la ronda 80, las ideas pospuestas, los menores sin numerar y los límites conocidos están en `docs/FUTURO.md`
(«Arreglos y desarrollos futuros»), con qué haría falta para cada uno.

## Límites conocidos y menores sin numerar

En `docs/FUTURO.md`. El límite de los nombres de tipos (un administrador podía saber si existía un tipo con cierto nombre en
un proyecto privado ajeno) se cerró en la ronda 80.
