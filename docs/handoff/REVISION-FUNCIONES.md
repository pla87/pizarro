# Revisión de las funciones de Pizarro, una por una

Hecha el 23-12-2026 sobre `main` tras la ronda 90 (`a95eab77`). Se han leído las 4000 funciones con nombre de `src` y `scripts`
(funciones y métodos declarados en el nivel principal de cada fichero; las internas, dentro de la que las contiene). Es una
lista de propuestas. **Aplicadas en la ronda 91** (sin publicar) menos dos: la 2-10, que no era un fallo (ya estaba protegido), y la
5-12, que el propietario descartó. Los números de línea son los de antes de los arreglos. Lo ya apuntado en `docs/FUTURO.md` y en «Mejoras
pendientes» de `docs/BUGS-300.md` no se repite.

Salieron 154 propuestas. La 6-01 (el informe semanal se perdía si el servidor moría mientras lo preparaba) ya está arreglada.
La 2-21 es de seguridad: arreglada, en privado. Tres estaban repetidas y se han unido (4-24 con 7-21, 3-23 con 7-22 y 7-17 con 3-22).
Quedan **149**. Tres se hicieron de otra forma: la 4-06 (qué columna cuenta como terminada; una llamada solo «Lista», no), la 4-10
(en los PDF, solo se parten entre páginas las filas de tabla de más de tres cuartos de hoja) y la 4-12 (solo avisa).

Coste: S, un cambio pequeño con su prueba; M, varios ficheros o más pruebas. «Leído, sin ejecutar» quiere decir que el caso
sale de leer el código: antes de arreglarlo hay que reproducirlo con una prueba. «Reproducido aparte» quiere decir que se
volvió a comprobar por separado.

## 1. Lo primero (20)

Se pierde algo, se duplica algo o un aviso o una copia no funciona cuando hace falta.

- **1-03** · `src/actions/google-settings.ts:19` · coste M
  - Hoy: Administración → Integraciones → Google no comprueba si otra persona cambió los datos (email, textos legales y ajustes sí). Siempre envía el ID de cliente y el dominio de la página abierta: si se abrió antes de que otro administrador configurase Google y desde ella solo se guarda el email de contacto, el ID llega vacío y se desactiva el acceso con Google y se borra su secreto. Con un dominio recién puesto por otro, se vuelve a dejar vacío.
  - Cambio: Enviar la versión que se abrió y rechazar el guardado si ha cambiado (assertVersion, con el aviso EditConflictNotice), como en MailSettingsSection.
  - Se gana: Un administrador no apaga sin querer el acceso con Google que otro acaba de configurar.
  - Riesgo: bajo: mismo mecanismo que ya usan los demás ajustes; con un solo administrador no se nota
  - Prueba: leído, sin ejecutar (necesita base de datos) · **reproducido aparte**
- **2-02** · `src/actions/tasks.ts:315` · coste S
  - Hoy: Añadir varias tareas a la vez no lleva clave de reintento. Si la conexión se corta después de guardar, el diálogo dice «Sin conexión: no se ha guardado» y sigue abierto con la lista (BulkTaskDialog.tsx:186-203); al pulsar otra vez se crean todas de nuevo. La guarda de la ronda 90 dice que todo lo que da de alta algo manda clave; «Nueva tarea», importar, duplicar y el plan de IA sí la llevan.
  - Cambio: Un segundo parámetro requestKey, once: requestKey en runAction y retryKeys() en el diálogo, como duplicateTask.
  - Se gana: Pulsar otra vez tras un corte de red no deja la lista entera duplicada en el tablero.
  - Riesgo: bajo: es el mismo mecanismo que ya usan las demás altas
  - Prueba: leído, sin ejecutar · **reproducido aparte**
- **2-03** · `src/actions/tasks.ts:1540` · coste S
  - Hoy: Pegar varias líneas en «Añadir subtarea» tampoco lleva clave de reintento (addSubtask, la de una sola, sí). Si se corta la red tras guardar sale un error, y al volver a pegar las subtareas quedan repetidas (hasta 100).
  - Cambio: requestKey y once en la acción, y retry.keyFor([taskId, send]) en addMany (TaskDialog.tsx:2345).
  - Se gana: Volver a pegar tras un corte no repite las subtareas.
  - Riesgo: bajo: el mismo mecanismo que addSubtask
  - Prueba: leído, sin ejecutar · **reproducido aparte**
- **3-04** · `src/components/board/TaskDialog.tsx:886` · coste S
  - Hoy: Con la descripción a medio escribir (o un comentario en edición), pulsar «Archivar» cierra la tarea sin preguntar y, al responder el servidor, borra el borrador: lo escrito se pierde. Con la X, Escape o un enlace a otra tarea sí se pregunta «Cambios sin guardar».
  - Cambio: Antes de archivar, la misma pregunta de closeOr si hay descripción, subtarea o comentario sin guardar. Sin nada pendiente, igual que ahora.
  - Se gana: No se pierde un texto largo por pulsar el icono de al lado de Guardar.
  - Riesgo: bajo: solo añade la pregunta cuando hay algo que perder
  - Prueba: leído, sin ejecutar (886-901; el caso sin red sí conserva el borrador, e2e/SUITES.md:891)
- **2-04** · `src/actions/tasks.ts:1002` · coste M
  - Hoy: Al terminar o archivar una tarea que se repite, el cambio se guarda primero y la siguiente aparición se crea después, sin protección. Si eso falla (base ocupada, interbloqueo, límite de tiempo), la acción entera sale como error aunque la tarea ya se movió: no queda paso de deshacer ni historial y la siguiente no nace. Repetir el movimiento no lo arregla, porque la tarea ya está en «Hecho». «Compartir fuera» ya lo protege (share-out.ts:418, sideEffect).
  - Cambio: Reintentar una vez si es un choque pasajero y, si vuelve a fallar, anotarlo en Logs y dar por bueno el movimiento, con un aviso de que la siguiente no se ha creado.
  - Se gana: Un fallo pasajero no corta la serie sin avisar ni quita el «Deshacer».
  - Riesgo: medio: hay que avisar de que falta la siguiente, para no tapar el fallo; el camino normal no cambia
  - Prueba: leído, sin ejecutar · **reproducido aparte**
- **6-02** · `src/lib/notify.ts:606` · coste S
  - Hoy: Si la fecha límite cambia otra vez (o se deshace el cambio) en los 3-4 minutos siguientes al primer aviso, el email, Telegram, WhatsApp o push de la fecha buena no sale: externalAllowed calla todo lo del mismo tipo y tarea durante 10 min, y el segundo aviso se crea 5-6 min después de su cambio (due-notices.ts, DUE_NOTIFY_DELAY_MS). Ejemplo: cambio a las 10:00, aviso 10:05; corrección 10:07, aviso 10:12, a 7 min del anterior: solo campana. Fuera queda escrita la fecha equivocada
  - Cambio: No aplicar la espera de 10 min a DUE_CHANGED cuando el extracto es distinto al del aviso reciente (los cambios seguidos ya se agrupan 5 min). Ajustar la frase de MANUAL.md línea 153
  - Se gana: Quien se entera por el correo o el móvil siempre recibe la última fecha, no la que se corrigió
  - Riesgo: bajo: siguen la agrupación de 5 min y los topes por hora; como mucho un envío cada 5 min por tarea
  - Prueba: leído, sin ejecutar (due-notices.ts:13-35 y notify.ts:606-650) · **reproducido aparte**
- **6-03** · `src/lib/backup-dest.ts:261` · coste M
  - Hoy: Una copia hecha con el reloj adelantado queda para siempre como «la última» al corregir la hora, porque se ordena por el nombre: 1) nothingToUpload la ve ya subida y las copias nuevas no salen al destino externo; «Copiar ahora» vuelve a subir esa y quita el aviso; 2) «latest» en dist/restore.mjs restaura esa, con datos viejos; 3) la descarga y la prueba mensual usan esa. La retención nunca la borra. La ronda 90 (BUGS 1211) solo lo arregló en latestBackupTime
  - Cambio: Que la elección de «la última» (nothingToUpload, latestLocalManifest, latestBackupPath, resolveStem, checkShrink, runRestoreTest) pase por un único ayudante que deje las de fecha futura (isPastTime) detrás de las demás; si solo hay futuras, se usan
  - Se gana: Si el reloj del servidor falla un día, las copias fuera de casa siguen siendo de hoy y restaurar «la última» no devuelve datos viejos
  - Riesgo: medio: toca la elección de copia al restaurar; no se borra ninguna y por su nombre se sigue pudiendo pedir cualquiera
  - Prueba: ejecutado: con copias del 21, 22 y 23-12-2026 y una del 20-03-2027, listStems y resolveStem(latest) dan la de 2027 y selectBackupsToKeep la conserva. La subida: leído (backup.ts:516-572)
- **6-04** · `src/lib/backup-alert-core.ts:75` · coste S
  - Hoy: Si el último email de «copia atrasada» se envió con el reloj adelantado, no sale otro hasta que llega esa fecha: con 90 días de adelanto, 90 días sin emails aunque no haya copias. Es la guarda de la ronda 90 (isPastTime), que aquí no se aplicó
  - Cambio: Devolver también true cuando la fecha guardada no cumple isPastTime(lastMailAt, now)
  - Se gana: El administrador vuelve a recibir el correo que avisa de que no hay copias
  - Riesgo: bajo: solo cambia con fechas de más de una hora en el futuro
  - Prueba: ejecutado: marca a +90 días → hoy false, +30 false, +89 false, +91 true · **reproducido aparte**
- **6-05** · `src/lib/backup.ts:830` · coste S
  - Hoy: La misma causa con la prueba mensual de restauración: con lastRestoreTest.at en el futuro, «now - last» es negativo y la tarea responde «notThisMonth» hasta esa fecha más un mes
  - Cambio: Tratar como 0 una fecha que no cumpla isPastTime(last, now), como ya hace la copia diaria
  - Se gana: Las copias se siguen comprobando solas cada mes después de corregir el reloj
  - Riesgo: bajo: solo cambia con fechas futuras; como mucho hace una prueba de más
  - Prueba: leído, sin ejecutar (backup.ts:835-838)
- **6-06** · `src/lib/backup-restore.ts:416` · coste S
  - Hoy: Un fichero guardado en la copia que quedó a 0 bytes o cortado (apagón: DirDestination.put no fuerza la escritura a disco antes de renombrar) cuenta como presente para siempre: ninguna copia lo repone, porque solo se miran los nombres, y la prueba mensual solo lo ve si le toca en la muestra de 5
  - Cambio: En checkObjects, pedir los tamaños (dest.list ya los da) y compararlos con objectSize(entry.s), y contar como que falta el que no coincida; abrir los ficheros de copia con flush: true. Reponerlo en la copia siguiente si el tamaño no coincide
  - Se gana: Una copia dañada se descubre en la prueba mensual, no el día que hace falta restaurarla
  - Riesgo: bajo: solo lectura; en carpeta, una consulta de tamaño por fichero una vez al mes (S3 ya los trae en la lista). La copia diaria sigue mirando solo nombres, salvo que se quiera reponer
  - Prueba: ejecutado: 40 ficheros, uno truncado a 0 a mano (el apagón no se ha reproducido): la copia siguiente sube 0, y checkObjects dice que todo está bien en 164 de 200 pasadas
- **7-01** · `src/components/ReleaseTemplateList.tsx:202 (igual en src/app/(app)/admin/templates/TemplatesAdmin.tsx:523 y :600)` · coste S
  - Hoy: El contenido se corta con .slice(0, 20000) sin decir nada. Con el editor con barra, lo que se escribe a partir del tope sigue en la pantalla pero no llega al formulario: se pulsa «Guardar», sale «Plantilla guardada» y el final se ha perdido. Al cruzar el tope el editor además se recarga y el cursor salta al final.
  - Cambio: Lo que ya hace KindsManager.tsx:170-217: no cortar, enseñar el recuento con <DescriptionTools max=…>, apagar «Guardar» y avisar si se pasa (el servidor ya lo rechaza con su mensaje).
  - Se gana: Nadie pierde el final de una plantilla larga creyendo que se ha guardado.
  - Riesgo: bajo: el tope sigue siendo el mismo y lo sigue comprobando el servidor; solo cambia que se avisa
  - Prueba: ejecutado: DescriptionField real en Chrome con el mismo slice y el tope puesto en 30. En pantalla «0123456789ABCDEFGHIJaaaaa bbbbKLMNOPxyz»; en el valor que se guardaría «0123456789ABCDEFGHIJaaaaa bbbb». La pantalla de plantillas entera, leída sin ejecutar
- **3-02** · `src/components/board/Board.tsx:1490` · coste S
  - Hoy: «Mover a…» de la barra de selección y soltar en el panel de fijas no toman turno (moveTurns), a diferencia de moveBlock, el arrastre y Alt+flechas. Caso: seleccionar 3 → «Mover a Hecho» → antes de que responda, arrastrar una a «Revisión». La primera respuesta la vuelve a pintar en «Hecho»; la segunda solo corrige la posición, así que se queda pintada en «Hecho» y en el servidor está en «Revisión» hasta recargar. Si la primera falla, restoreTasks deshace también el segundo movimiento en pantalla.
  - Cambio: const turn = moveTurns.start(ids) tras pintar y aplicar respuesta, vuelta atrás y omitidas solo a las que cumplan isLatest, como moveBlock (1299-1323).
  - Se gana: La tarjeta no aparece en una columna distinta de la que tiene de verdad al mover rápido o con mala red.
  - Riesgo: bajo: es el mecanismo que ya usan las demás formas de mover
  - Prueba: leído, sin ejecutar (Board.tsx 1504-1513 y 1931-1938)
- **3-01** · `src/components/board/upload.ts:196` · coste S
  - Hoy: Soltar una carpeta en una tarea, o adjuntar un archivo que se mueve o borra antes de subir, da en Chrome «Failed to fetch» con la red bien. isNetworkError lo toma por falta de red: en el detalle sale el aviso fijo «Sin conexión: no se ha subido «carpeta»», la página se marca sin conexión, al recargar avisa de que se pierde algo y «Reintentar» falla siempre. En «Nueva tarea» y en la tarjeta, «Sin conexión: no se ha guardado».
  - Cambio: Tras un fallo que parezca de red, comprobar si el archivo se puede leer (file.slice(0,1).arrayBuffer()); si no, error normal «No se puede leer «x»: si es una carpeta, comprímela o elige sus archivos», sin guardarlo para reintentar.
  - Se gana: Un mensaje verdadero que dice qué hacer, en vez de culpar a la conexión y quedarse pegado.
  - Riesgo: bajo: solo cambia el caso en que el archivo es ilegible; sin red el archivo sí se lee y sigue esperando como ahora
  - Prueba: ejecutado: Chromium con un servidor local; carpeta soltada → File de 4096 bytes sin tipo y fetch «TypeError: Failed to fetch» con navigator.onLine=true; igual con un archivo borrado antes de enviar. El aviso resultante, leído en upload.ts:196 y heldUploads.ts:44-61
- **3-03** · `src/components/board/TaskFieldsGroup.tsx:84` · coste S
  - Hoy: La «Fecha de inicio» del detalle se guarda con cada tecla. Con 20/12/2026 puesta, escribir 15/11/2027 lanza 5 guardados con fechas que nadie quiso, cada uno con su línea de historial y su paso de deshacer. Es lo que ya se arregló en la fecha límite (TaskDialog.tsx:1545-1565), pero no aquí.
  - Cambio: La misma regla que la fecha límite: tecleada, se guarda al salir o con Intro; elegida en el calendario, al momento. En «Nueva tarea» (sin onCommit) no cambia nada.
  - Se gana: El historial y «Deshacer» muestran un solo cambio, y la fecha no pasa por valores falsos que ven los demás.
  - Riesgo: bajo: se guarda lo mismo, una sola vez; el onBlur del grupo ya guarda al salir
  - Prueba: ejecutado: Chromium, teclear sobre una fecha puesta emite 2026-01-20, 2026-12-20, 2026-12-01, 2026-12-11 y 2027-12-11 como fechas completas (más tres de año < 1900, que se descartan). El guardado por cada una, leído
- **5-05** · `src/components/docs/NoteEditor.tsx:397` · coste S
  - Hoy: Soltar o pegar en el texto de una nota una foto y un PDF a la vez: el campo se queda con todos los archivos (DescriptionField.tsx:212-216) y la nota solo sube las imágenes. El PDF se pierde sin ningún aviso. Si un archivo de imagen se guarda como «otro» (no se pudo convertir), sube a Documentación, pero no aparece en la nota ni se dice.
  - Cambio: Subir también los demás a Documentación (sin insertarlos) y avisar de los que no han quedado en el texto.
  - Se gana: Ningún archivo desaparece sin decirlo.
  - Riesgo: bajo: las imágenes siguen igual; los límites y las cuotas los aplica el servidor en cada subida
  - Prueba: leído, sin ejecutar
- **1-04** · `src/app/(app)/admin/integrations/GoogleSettingsSection.tsx:129 y 165; src/app/(app)/admin/integrations/MailSettingsSection.tsx:281` · coste S
  - Hoy: «Quitar» (junto a «Reemplazar»), «Desactivar el acceso con Google» y «Desactivar el envío de emails» borran al instante, sin preguntar, el ID y el secreto o el servidor y la contraseña. «Quitar» parece borrar solo el secreto, pero apaga todo el acceso con Google. Quitar el bot de Telegram, en la misma pantalla, sí pregunta.
  - Cambio: Pedir confirmación (useConfirm) diciendo qué deja de funcionar y que habrá que volver a escribir el secreto o la contraseña.
  - Se gana: Un clic equivocado no deja a todo el equipo sin entrar con Google o sin emails.
  - Riesgo: bajo: un paso más solo en tres botones que casi nunca se usan
  - Prueba: leído, sin ejecutar
- **7-02** · `src/components/VersionWatcher.tsx:84-92 (con src/components/ui/Modal.tsx:139-161)` · coste S
  - Hoy: Con el aviso «Hay una versión nueva… Recargar» a la vista, al abrir cualquier diálogo el aviso queda desactivado (inert) aunque se siga viendo encima. Pulsar «Recargar» no recarga: el clic cae en el fondo del diálogo y lo cierra. Tampoco se anuncia a los lectores de pantalla.
  - Cambio: Poner role="status" aria-live="polite" en el contenedor del aviso, como ConnectionNotice: inertBackground ya respeta lo que lleva aria-live.
  - Se gana: El botón «Recargar» funciona siempre y no cierra por error el diálogo abierto.
  - Riesgo: bajo: un atributo en un elemento; ningún otro comportamiento depende de él
  - Prueba: ejecutado: Modal y VersionWatcher reales en Chrome. El botón queda dentro de [inert], bajo el puntero está el fondo del diálogo y, tras el clic en «Recargar», el diálogo se ha cerrado
- **4-02** · `src/lib/foreign-import/csv.ts:271` · coste S
  - Hoy: Al importar un CSV con tarea madre, una fila hija solo cuenta como hecha si hay una columna «Completed» o parecida. Si lo dice el estado, se pierde: «Title,Status,Parent task / A,En curso, / B,Hecho,A» → la subtarea B llega sin marcar y sin aviso. El estado de las hijas no se usa para nada más.
  - Cambio: Si la fila no trae valor en la columna de completada, mirar isDoneName(estado). Solo para las filas que pasan a subtarea.
  - Se gana: Quien trae su trabajo de otra herramienta no se encuentra como pendientes las subtareas que ya había terminado.
  - Riesgo: bajo: solo pasa a «hecha» lo que el archivo dice que está hecho; la columna «Completed» sigue mandando
  - Prueba: ejecutado: v1.ts (7b), la subtarea con estado «Hecho» sale con done:false y warnings vacío
- **4-03** · `src/lib/foreign-import/tasks.ts:146` · coste M
  - Hoy: La descripción de una incidencia de Jira (API v3) pierde datos sin aviso: los enlaces se quedan en su texto («la guía», sin la dirección), las tarjetas de enlace (inlineCard) desaparecen, las casillas se pegan («LlamarEnviar», sin saber cuál estaba hecha), la lista numerada sale con guiones, la lista anidada pierde la sangría y los títulos dejan de serlo.
  - Cambio: En el mismo recorrido: marca «link» → mdLink(texto, safeHttpUrl(href)); inlineCard/blockCard/embedCard → su URL; taskItem → «- [x] / - [ ]»; orderedList con números; heading con «#» según el nivel; sangría en las listas de dentro. Conservar los topes de nodos y profundidad.
  - Se gana: Lo que se pega desde Jira llega con sus enlaces, sus casillas y su orden, no como un párrafo apelotonado.
  - Riesgo: bajo: el resultado sigue pasando por cleanMarkdown y safeHttpUrl; la descripción en texto (API v2) no cambia
  - Prueba: ejecutado: v1.ts (3/4), «Ver la guía y», «- Uno / - hijo / - Dos» y «LlamarEnviar»
- **4-07** · `src/lib/foreign-import/csv.ts:271` · coste S
  - Hoy: Al crear un proyecto desde un CSV, las filas sin estado van a la primera columna. Si los únicos estados que aparecen son de terminado («Title,Status / A,Hecho / B, / C,»), la única columna es «Hecho» y B y C, que están pendientes, entran como terminadas sin aviso.
  - Cambio: Si hay filas sin estado y todas las columnas son de terminado, crear delante una columna «Por hacer» para ellas.
  - Se gana: Una hoja de cálculo en la que solo se apuntó lo hecho no convierte en terminado todo lo que falta.
  - Riesgo: bajo: solo se da cuando no hay ninguna columna de pendientes; en los demás archivos no cambia nada
  - Prueba: ejecutado: v1.ts (7), columns:['Hecho'] y B, C con column:null; create.ts pasa null a la columna 0 (leído, sin base)

## 2. Los demás fallos (40)

### Cuentas, acceso y administración

- **1-01** · `src/app/(app)/admin/users/UsersAdmin.tsx:397` · coste S
  - Hoy: Al pulsar «Copiar enlace en lugar de enviarlo» (o «Generar enlace» sin email), el botón «Cancelar» sigue activo mientras se genera, aunque la X y Escape sí se bloquean para no perder el enlace. Si se pulsa en ese instante, la contraseña de la persona ya no vale y el enlace, que solo se enseña una vez, no llega a verse.
  - Cambio: Poner disabled={pending} al botón «Cancelar», como los otros dos.
  - Se gana: Quien administra no se queda sin el enlace por un clic a destiempo.
  - Riesgo: bajo: solo se desactiva el botón durante el segundo que tarda; antes y después funciona igual
  - Prueba: leído, sin ejecutar
- **1-02** · `src/app/(app)/admin/users/UsersAdmin.tsx:232` · coste S
  - Hoy: Al cambiar el email de otra persona debería salir «Se avisará por email a la dirección antigua del cambio.» (línea 307), pero el formulario de edición se abre sin decirle si hay email configurado (falta emailAvailable) y el aviso no sale nunca.
  - Cambio: Pasar emailAvailable={emailAvailable} al UserForm de edición.
  - Se gana: Quien administra sabe, antes de guardar, que la persona recibirá un aviso.
  - Riesgo: bajo: el texto y su traducción ya existen; solo aparece donde estaba previsto
  - Prueba: leído, sin ejecutar
- **1-10** · `src/lib/unsubscribe.ts:41` · coste S
  - Hoy: Enlace «Dejar de recibir estos emails» de un resumen diario antiguo, si después se pasó a recibirlos «Al momento»: la página dice «Hecho: ya no recibirás el resumen diario y los demás emails sobre proyectos (…)» y no enseña el botón, pero las casillas siguen marcadas y los emails siguen llegando.
  - Cambio: Para el resumen, mirar solo si queda alguna casilla de proyectos marcada (lo mismo que apaga applyUnsubscribe), sin exigir dailyDigest; y contar también la casilla general emailNotices, que se lee y no se usa.
  - Se gana: La página no dice que ya está hecho cuando no lo está.
  - Riesgo: bajo: el botón hace lo que ya hace la baja en un clic; no se apaga nada nuevo
  - Prueba: leído, sin ejecutar (necesita base de datos)
- **1-11** · `src/actions/storage.ts:117; src/lib/app-icon-save.ts:22 y 39; src/lib/unsubscribe.ts:92` · coste S
  - Hoy: Cuatro mensajes de Logs guardan un valor sin traducir. En español: «Cambió el color del icono de la app de blue a forest», «Ana se ha dado de baja de los emails «due»». En inglés: «Permanently deleted 3 adjuntos de tareas archivadas», «from “automático” to…».
  - Cambio: Guardar esos valores como plantilla traducible ({ k: … }), como hace updateAccent con «Verde bosque», y añadir las traducciones que falten; para el icono, APP_ICON_LABEL.
  - Se gana: Los registros se entienden, en español y en inglés.
  - Riesgo: bajo: solo cambia el texto de las entradas nuevas; hay que actualizar tests/db/installation-settings.test.ts:95, que espera «blue a forest»
  - Prueba: ejecutado: renderLabel con esas plantillas da los textos citados
- **1-13** · `src/lib/setup.ts:55` · coste S
  - Hoy: Con SETUP_TOKEN=abc123 (menos de 8 caracteres), el log del arranque dice «También vale el valor de SETUP_TOKEN», pero el asistente lo rechaza como código incorrecto.
  - Cambio: Decirlo solo si tiene 8 caracteres o más y, si es más corto, avisar: «SETUP_TOKEN no se usa: tiene menos de 8 caracteres».
  - Se gana: Quien instala no pierde tiempo con un código que nunca va a valer.
  - Riesgo: bajo: solo cambia una línea del log; el mínimo de 8 sigue igual
  - Prueba: ejecutado: announceSetup escribe la línea y verifySetupCode("abc123") da false

### Tareas, columnas y proyectos (servidor)

- **2-01** · `src/actions/columns.ts:354` · coste S
  - Hoy: En una columna «Asignación a persona» se marca «poner el nombre de la persona»: la columna cambia de nombre (líneas 325 y 367), pero no se toca Project.updatedAt. El calendario suscrito escribe «Columna: X» en cada evento y solo sube su versión si cambian la tarea o el proyecto (calendar-feed.ts:176 y 196). renameColumn sí lo hace (columns.ts:182, ronda 89). También falta al deshacer o rehacer un cambio de nombre (column.set con name, undo.ts:1234-1246) y, fuera de este bloque, en «Aplicar plantilla» y su deshacer (template-apply.ts:310 y 480).
  - Cambio: Tocar Project.updatedAt en la misma transacción siempre que se escriba el nombre de una columna; lo mejor, una función pequeña que usen los cuatro sitios.
  - Se gana: Google, Apple u Outlook enseñan el nombre nuevo de la columna; hoy algunos pueden seguir con el viejo.
  - Riesgo: bajo: solo se actualiza una fecha interna, como ya hace «Renombrar»
  - Prueba: leído, sin ejecutar
- **2-05** · `src/lib/action.ts:144` · coste S
  - Hoy: Si una acción falla después de haber guardado, la rama de error general avisa a las demás pestañas para que recarguen (156-165). La rama de choques (P2002, P2003, P2025, 40P01) no lo hace, aunque también puede llegar después de guardar (p. ej. el caso 2-04).
  - Cambio: Hacer el mismo aviso full: true en las dos ramas, con una función común.
  - Se gana: Los compañeros no se quedan viendo la tarjeta en su sitio antiguo hasta recargar.
  - Riesgo: bajo: como mucho una recarga de más en las otras pestañas tras un choque, que es raro
  - Prueba: leído, sin ejecutar
- **2-06** · `src/actions/tasks.ts:2250` · coste S
  - Hoy: Se comprueba que la tarea está activa y su tope de documentos, luego se crea el archivo en Google (puede tardar segundos) y el enlace se guarda sin volver a mirar. Si entretanto otra persona archivó la tarea, la archivada recibe un enlace. Dos altas a la vez pueden pasar del tope. Si la borraron, sale «Los datos han cambiado» y el archivo queda suelto en Drive sin decirlo.
  - Cambio: Guardar el enlace en una transacción con lockActiveTask y el recuento repetido; si ya no cabe o la tarea no está, un mensaje que diga que el archivo se ha creado en Drive y cómo se llama.
  - Se gana: La tarea archivada no cambia, y quien creó el documento sabe dónde está.
  - Riesgo: bajo: el camino normal queda igual
  - Prueba: leído, sin ejecutar
- **2-07** · `src/actions/tasks.ts:2279` · coste S
  - Hoy: El texto del historial usa el título tal cual (task: task.title). Con una persona mencionada en el título sale «Creó el documento de Google «Acta» en «Llamar a @[Ana](user:abc123)»». Las demás acciones pasan por mentionsToPlain.
  - Cambio: mentionsToPlain(task.title).
  - Se gana: El historial, Logs y el aviso de deshacer dicen «Llamar a @Ana».
  - Riesgo: bajo: una llamada que ya se usa en el resto
  - Prueba: ejecutado: renderLabelEs con esa etiqueta devuelve el código de la mención sin limpiar (trabajo-2/p1.ts); la acción, leída
- **2-08** · `src/actions/tasks.ts:2456` · coste S
  - Hoy: Al pegar una tarea en JSON, las subtareas y los documentos de Google se escriben con lockTaskRow, que no mira si la tarea sigue activa. Si otra persona la archiva justo entonces, se sustituyen las subtareas de una tarea archivada, que es de solo lectura (guarda de la ronda 90).
  - Cambio: Usar lockActiveTask en los dos sitios; soft() ya convierte el error en un aviso de lo que no se pudo pegar.
  - Se gana: Una tarea archivada no cambia por un pegado que llega tarde.
  - Riesgo: bajo: solo cambia el caso en que la tarea ya está archivada o borrada
  - Prueba: leído, sin ejecutar
- **2-09** · `src/actions/project-kinds.ts:19` · coste S
  - Hoy: Al ocultar un tipo general se pasan sus tareas a otro sin bloquearlas antes en orden: a la vez que un movimiento de muchas tarjetas puede fallar por interbloqueo. Además, una tarea creada en ese instante puede quedarse con el tipo ya oculto, que el proyecto no enseña en su lista de tipos. deleteKind ya bloquea el tipo y las tareas (kinds.ts:221-224).
  - Cambio: Bloquear las tareas en orden de id antes de cambiarlas, y volver a comprobar el tipo dentro de la transacción de alta.
  - Se gana: Ocultar un tipo mientras otros trabajan no falla ni deja tareas con un tipo que no se puede elegir.
  - Riesgo: bajo: el resultado es el mismo; solo cambia el orden de los bloqueos. Es un caso raro
  - Prueba: leído, sin ejecutar
- **2-10** · `src/actions/tasks.ts:422` · coste S
  - Hoy: Al soltar una copia en el panel de fijas se comprueba que la columna admite fijas ANTES de bloquearla (líneas 451-456). Si otra persona le cambia el rol en ese momento, nace una fija en una columna normal, que no la enseña. createTask y makeEvergreen repiten la comprobación con la columna bloqueada.
  - Cambio: Mover la comprobación detrás de lockColumns (hasEvergreenRole).
  - Se gana: Ninguna copia desaparece de la vista.
  - Riesgo: bajo: cambiar de sitio una comprobación; caso muy raro
  - Prueba: leído, sin ejecutar
- **2-11** · `src/actions/tasks.ts:202` · coste S
  - Hoy: Estas altas bloquean a la persona responsable antes que la columna, al revés del orden escrito en access.ts:134 (proyecto, columnas, tarjetas, persona). Con otra persona moviendo tarjetas y un administrador quitando el acceso a la vez, las tres operaciones se esperan entre sí y una falla con «Los datos han cambiado». En createMany, además, la regla «Asignación a persona» se lee antes de bloquear la columna y puede ser la de antes. createOne y duplicateTask ya siguen el orden.
  - Cambio: Poner lockColumns antes de assertAssignable (y de fresh en createMany).
  - Se gana: Un error raro menos al crear tareas, y las repetidas nacen siempre de la persona actual de la columna.
  - Riesgo: bajo: mismas comprobaciones en otro orden; hacen falta tres operaciones a la vez
  - Prueba: leído, sin ejecutar

### Tablero y detalle de tarea (pantalla)

- **3-05** · `src/components/board/NewTaskDialog.tsx:520` · coste S
  - Hoy: Dos pérdidas sin aviso. a) Con 50 subtareas el botón «+» se apaga, pero Intro borra lo escrito sin añadirlo; y al crear, la que quedó a medio escribir se descarta. b) El campo deja escribir 210 caracteres y al añadir se corta a 200 (líneas 523, 543 y 596): los 10 últimos desaparecen y un emoji en el corte queda partido. Pegar una lista y el detalle sí admiten 210.
  - Cambio: a) Con 50, conservar el texto y avisar con subtasksDidNotFit, como al pegar. b) Usar MAX_TITLE con el recorte que no parte emojis (cutText).
  - Se gana: Lo que se escribe es lo que se crea y, si no cabe, se dice.
  - Riesgo: bajo: el servidor ya acepta títulos de 210 en las subtareas
  - Prueba: b) ejecutado: taskTitle (el del servidor) guarda 205 caracteres enteros; slice(0,200) deja medio emoji (\ud83d). a) leído, sin ejecutar
- **3-14** · `src/components/board/ShareColumn.tsx:24` · coste S
  - Hoy: La fecha de caducidad de «Compartir fuera» usa la zona horaria del navegador, no la de la app. Cerca de medianoche, quien está en otra zona ve otro día que la propia web compartida, y el HTML del servidor puede no coincidir con el del navegador.
  - Cambio: formatDate(iso, "date", locale), que usa la zona de la app.
  - Se gana: La misma fecha en el tablero, en la web compartida y en el correo.
  - Riesgo: bajo: solo el formato
  - Prueba: ejecutado: 2027-03-20T23:30Z → 20 mar 2027 en un navegador de Ciudad de México y 21 mar 2027 en la zona de la app

### Releases, importar, informes y textos

- **4-01** · `src/lib/report-pdf.tsx:397` · coste S
  - Hoy: En «Últimas releases» del informe PDF la fecha es deployedAt.slice(0,10), el día en UTC, no el de la zona de la app. Una release desplegada a las 00:30 del 11 de diciembre en Madrid (23:30 UTC del 10) sale como día 10; en zonas de América, las de última hora de la tarde salen con el día siguiente. La página de Releases enseña el instante en hora local, así que no coinciden.
  - Cambio: Que report-build.ts mande el día ya calculado con todayIso(appTimeZone(), r.deployedAt), como se hace con el resto de fechas del informe, y que el PDF lo pinte tal cual.
  - Se gana: La fecha de cada release en el informe es la misma que se ve en la aplicación.
  - Riesgo: bajo: solo cambia el día en las releases hechas cerca de medianoche; el formato es el mismo
  - Prueba: ejecutado: v4.mts, 2026-12-10T23:30Z → el recorte da 2026-12-10 y todayIso en Madrid 2026-12-11. El PDF con releases, leído, sin ejecutar
- **4-04** · `src/lib/course-program.ts:83` · coste S
  - Hoy: Quita el comienzo automático del título sin comprobar que la palabra acabe ahí. Con un tipo cuyo comienzo es «Clase », una tarea titulada «Clases prácticas» sale en el programa PDF como «s prácticas».
  - Cambio: Quitarlo solo si lo que sigue no es una letra ni una cifra pegada (o si el comienzo ya termina en signo, como «Sesión:»).
  - Se gana: El programa que se entrega a alumnos o clientes no lleva títulos cortados.
  - Riesgo: bajo: «Sesión: Fundamentos» → «Fundamentos» sigue igual y lo cubren las pruebas de course-program
  - Prueba: ejecutado: v1.ts (1), sessionTitle('Clases prácticas','Clase ') → 's prácticas' · **reproducido aparte**
- **4-05** · `src/lib/dictation.ts:24` · coste S
  - Hoy: Al empezar frase pone en mayúscula la primera letra que encuentra, aunque delante haya un número: se dicta «3 de mayo a las 5» y se escribe «3 De mayo a las 5»; «2 kg de arroz» → «2 Kg de arroz».
  - Cambio: Poner la mayúscula solo si antes de esa letra no hay ninguna cifra (los signos como «¿» o comillas sí se saltan).
  - Se gana: Lo dictado que empieza por un número o una fecha queda bien escrito sin corregirlo a mano.
  - Riesgo: bajo: «hola» → «Hola» y «¿vienes?» → «¿Vienes?» no cambian
  - Prueba: ejecutado: v1.ts (2)
- **4-06** · `src/lib/foreign-import/text.ts:211` · coste S
  - Hoy: Al crear un proyecto desde Trello o CSV, una columna cuenta como terminada solo por cómo empieza: «Release planning», «Production issues», «Complete profile» y «Archivos por revisar» se marcan como terminadas (en un CSV van además al final). Sus tareas salen del avance y de los plazos. En cambio «Listo», «Listas» y «Hechas» no se reconocen.
  - Cambio: Pedir que el nombre sea la palabra sola o seguida de signos o de un complemento conocido («✔», «this week»…), quitar «release» y «archivo(s)» como participios y añadir listo/a/os/as y hechas.
  - Se gana: El proyecto importado cuenta bien desde el primer día lo pendiente y lo terminado.
  - Riesgo: medio: cambia una heurística; hay que dejar pasar todos los nombres de la prueba de foreign-import.test.ts:324. No toca proyectos ya creados y la marca se puede cambiar en la columna
  - Prueba: ejecutado: v1.ts (11) · **reproducido aparte**
- **4-08** · `src/lib/foreign-import/tasks.ts:277` · coste S
  - Hoy: Del JSON de Asana no se leen las subtareas y no se avisa: una tarea con «subtasks» llega sin ninguna. Tampoco se avisa de las tareas sin título que se saltan (ni en GitHub), mientras que Jira y Trello sí lo cuentan. El email del responsable, si viene, no se usa y solo se busca por nombre.
  - Cambio: Pasar «subtasks» (nombre y completed) a subtareas como en readJira, contar las que no tienen título con el mismo aviso y añadir assignee.email cuando exista.
  - Se gana: Quien viene de Asana no pierde los pasos de cada tarea sin enterarse.
  - Riesgo: bajo: solo añade lo que hoy se tira; el tope de subtareas por tarea se aplica después igual. El email sigue la regla de siempre (solo vale si importa un administrador o es el propio)
  - Prueba: ejecutado: v1.ts (5 y 5b), la tarea sale sin subtareas ni email y con warnings vacío
- **4-09** · `src/lib/foreign-import/tasks.ts:168` · coste S
  - Hoy: Con un Jira propio publicado bajo una ruta (https://jira.example.com/jira/rest/api/2/issue/10001), el enlace de la tarea se queda en https://jira.example.com/browse/AB-1, sin «/jira», y no abre la incidencia.
  - Cambio: Conservar lo que haya en la dirección antes de «/rest/»: origen + esa ruta + /browse/CLAVE.
  - Se gana: El enlace a la incidencia original funciona también en los Jira instalados en la empresa.
  - Riesgo: bajo: en atlassian.net no hay ruta delante de /rest/ y el enlace sale igual
  - Prueba: ejecutado: v1.ts (3/4), link → https://jira.example.com/browse/AB-1
- **4-10** · `src/lib/report-pdf.tsx:770` · coste S
  - Hoy: En el programa PDF ninguna fila de tabla se parte entre páginas. Si una celda ocupa más de una página, el texto se monta sobre lo anterior y el resto queda fuera de la hoja: con una celda de 900 palabras (tabla de dos columnas) no se ven 82; con 2.500, 1.813. Con 300 sale bien.
  - Cambio: Dejar que se parta (wrap) solo la fila cuyo texto estimado, con las mismas cuentas de textUnits, no quepa en una página.
  - Se gana: Una tabla con mucho texto en la descripción de una sesión sale entera en el programa.
  - Riesgo: bajo: las filas normales siguen sin partirse; solo cambia lo que hoy sale roto. Es un caso raro
  - Prueba: ejecutado: v2.mts con renderInWorker; @react-pdf avisa «can't wrap between pages» y pdftotext encuentra dentro de la hoja 818 de 900 y 687 de 2.500 palabras; página mirada como imagen

### Documentación, compartir y calendario

- **5-01** · `src/lib/document-kind.ts:120` · coste S
  - Hoy: Al subir a Documentación un .txt o .md de más de 64 KB escrito en chino o japonés, el corte de la muestra puede caer en mitad de un carácter. La segunda prueba quita siempre 3 bytes, que solo acierta si lo que queda termina justo en un carácter. El archivo queda como «otro»: sin vista previa, solo descarga. También una nota larga importada (project-export/import.ts:395) entra como archivo y no como nota.
  - Cambio: Comprobar la muestra con TextDecoder en modo stream (acepta un carácter a medias al final) o quitar solo los bytes del último carácter incompleto.
  - Se gana: Los textos largos en esos idiomas se pueden leer en la app y las notas importadas se pueden seguir editando.
  - Riesgo: bajo: solo admite textos UTF-8 válidos que hoy se rechazan; los binarios siguen fallando por los mismos controles
  - Prueba: ejecutado: confirmDocumentKind con 60 posiciones de corte: chino 40 de 60 rechazados, japonés 40 de 60, ruso 2 de 60, español 0, emojis 0
- **5-02** · `src/app/(app)/p/[projectId]/settings/ProjectSettings.tsx:871` · coste S
  - Hoy: Crear la etiqueta «Urgente», borrarla y volver a crearla igual (mismo color) antes de 10 minutos: se envía la misma clave de reintento y el servidor devuelve el resultado de la primera. La lista enseña una etiqueta que ya no existe en la base y que falla al usarla.
  - Cambio: Llamar a retry.done() cuando el alta sale bien, como hacen los demás formularios con retryKeys.
  - Se gana: La etiqueta que se vuelve a crear existe de verdad.
  - Riesgo: bajo: la protección contra el doble clic y el reintento sin red se queda igual
  - Prueba: ejecutado: retryKeys y once juntos, con la base simulada: sin done() la segunda alta devuelve el id borrado; con done(), uno nuevo
- **5-03** · `src/app/(app)/p/[projectId]/settings/ProjectSettings.tsx:125` · coste S
  - Hoy: Los campos opcionales de las tareas se copian al abrir la página y no se ponen al día al refrescarse (los entregables y los textos sí). Si otra persona apaga «Horas», esta página se refresca y aquí se activa otro campo y se guarda, «Horas» vuelve a encenderse. Las etiquetas, la visibilidad y el modo de compartir en Google tampoco se actualizan hasta recargar.
  - Cambio: Volver a tomar el valor del servidor cuando cambia, como ya hace Deliverables; en los campos, guardar como «vistos» los del momento en que se copiaron o aplicar solo lo tocado.
  - Se gana: Guardar un ajuste no deshace lo que acaba de cambiar otro administrador, y se ven sus etiquetas nuevas.
  - Riesgo: medio: hay que conservar lo marcado y aún sin guardar al llegar los datos nuevos
  - Prueba: ejecutado solo el cálculo: mergeToggles(['a'], ['a','horas','nuevo'], ['a']) devuelve «horas» otra vez. La pantalla: leído, sin ejecutar
- **5-04** · `src/components/docs/NoteEditor.tsx:364` · coste S
  - Hoy: Pulsar «Listo» mientras el guardado automático está en marcha no cierra el editor: save() vuelve en el acto (líneas 136-139), la nota sigue contando como «sin guardar» y finish() no sale del modo edición. El texto sí se guarda, pero hay que pulsar «Listo» otra vez. Más fácil de ver con conexión lenta o notas largas.
  - Cambio: Que finish() espere al guardado en curso, con la misma espera que ya usa «Adjuntar a una tarea» (flushNote).
  - Se gana: «Listo» funciona a la primera.
  - Riesgo: bajo: reutiliza una espera que ya existe; con conflicto, error o sin red el editor sigue abierto como hoy
  - Prueba: leído, sin ejecutar
- **5-08** · `src/app/api/attachments/[attachmentId]/route.ts:104` · coste S
  - Hoy: Al descargar una imagen adjunta se quita todo lo que va tras el último punto, sea o no una extensión: «Plano v1.2 final» baja como «Plano v1.webp». Pasa en la app, en la web de «Compartir fuera» (src/app/x/[token]/a/[attachmentId]/route.ts:91 y src/lib/share-out.ts:318) y al nombrar los adjuntos de una release (src/lib/release.ts:262). Solo afecta a nombres sin extensión de imagen, poco frecuentes.
  - Cambio: Usar documentDownloadName(nombre, "IMAGE"), que ya lo hace bien en Documentación. De paso, un solo ayudante para la cabecera del nombre, repetida en tres rutas.
  - Se gana: Los archivos conservan su nombre entero.
  - Riesgo: bajo: con «foto.png» el resultado es el mismo que hoy
  - Prueba: ejecutado: «Plano v1.2 final» da «Plano v1.webp» y «Factura nº 3.450» da «Factura nº 3.webp»; con documentDownloadName salen enteros
- **5-13** · `src/lib/ics.ts:193` · coste S
  - Hoy: En el calendario suscrito y en los avisos de Telegram y WhatsApp, un enlace cuya dirección lleva paréntesis (muchos de Wikipedia) sale con las marcas: «[Madrid](https://…/Madrid_(…))». Y un enlace interno sale con media dirección que no lleva a ningún sitio: «ver tarea (/p/abc?task=x)».
  - Cambio: Admitir un nivel de paréntesis en la dirección, con los mismos límites de largo, y dejar solo el texto en los enlaces que empiezan por «/».
  - Se gana: Descripciones más limpias en el calendario y en los avisos.
  - Riesgo: medio: esa expresión se acotó a propósito para que un texto preparado no bloquee el servidor; hay que repetir esa prueba
  - Prueba: ejecutado: markdownToPlain con los dos ejemplos devuelve esos textos · **reproducido aparte**

### Avisos, copias de seguridad y sistema

- **6-07** · `scripts/restore.ts:118` · coste S
  - Hoy: Tras restaurar, el aviso «ENCRYPTION_KEY no es la de la copia» solo mira si alguien tiene la verificación en dos pasos (User.totpSecretEnc). Si nadie la usa pero están guardados la contraseña SMTP, Google, Telegram o WhatsApp, dice que todo va bien y el correo y los avisos fallan al arrancar. El propio texto del aviso y el comentario («el primer secreto que haya») prometen más
  - Cambio: Probar también un valor cifrado de AppState y de GoogleAccount, con la lista que ya hay en lib/key-rotation.ts
  - Se gana: Quien restaura se entera de que falta la clave antes de arrancar, no cuando los correos dejan de salir
  - Riesgo: bajo: solo lectura y solo cambia si sale el aviso
  - Prueba: leído, sin ejecutar (restore.ts:118-130 y key-rotation.ts:23-35)
- **6-09** · `src/lib/messaging-config.ts:110` · coste S
  - Hoy: Al guardar se vacía la configuración en memoria antes de volver a leerla. Si esa lectura falla (corte breve de la base), Telegram y WhatsApp quedan «sin configurar», y el bucle que escucha al bot (startPolling), que acepta esa copia hasta 10 min, termina y nadie lo relanza: /start y /stop no funcionan hasta reiniciar o volver a guardar. Pasa también con setWhatsappCodeTemplateError, que no llama a syncTelegram
  - Cambio: No poner config a null: marcarla como caducada (at = 0) para que, si la lectura falla, valga la última conocida, como en el resto del fichero
  - Se gana: Un corte de un segundo no deja el bot de Telegram sordo
  - Riesgo: bajo: con la base bien, se lee igual lo recién guardado. Es raro: hace falta que la base falle justo tras guardar
  - Prueba: ejecutado: con la base inaccesible, una lectura normal conserva «activo»; tras reloadMessagingConfig da «no activo», y lo mismo lee el bucle. El cierre del bucle: leído (telegram.ts:152-223)
- **6-10** · `src/lib/periodic-mail.ts:43` · coste S
  - Hoy: El resumen diario busca desde el envío anterior sin límite final. La marca que se guarda es la hora en que empezó la pasada, así que lo que ocurre entre ese momento y el turno de cada persona sale hoy y otra vez mañana. Con muchas personas y un correo lento son minutos
  - Cambio: Poner tope también por arriba: createdAt >= since y < now en las ocho consultas por fecha
  - Se gana: Nada sale repetido en dos resúmenes seguidos, como promete el comentario de la función
  - Riesgo: bajo: lo que queda fuera hoy entra mañana, porque mañana empieza justo en ese «now»
  - Prueba: leído, sin ejecutar (periodic-mail.ts:43-122 y 262-301)
- **6-11** · `src/lib/push-client.ts:98` · coste S
  - Hoy: En Safari para Mac, tras «Probar» un aviso, la ayuda dice: Ajustes del Sistema → Notificaciones → Google Chrome
  - Cambio: Reconocer Safari (Version/… Safari sin Chrome) y decir «Safari»
  - Se gana: Quien usa Safari sabe dónde mirar si no ve el aviso
  - Riesgo: bajo: solo cambia el nombre en Safari
  - Prueba: ejecutado: con el texto de identificación de Safari 17 en Mac devuelve browser «Google Chrome» · **reproducido aparte**
- **6-14** · `src/lib/backup.ts:574` · coste S
  - Hoy: Si falla la limpieza de copias viejas del destino, su aviso sustituye al que hubiera antes («No se pudo comparar con la última copia del destino») y se calla el de los ficheros que no se subieron: esa parte solo se añade si la limpieza sale bien
  - Cambio: Sumar los avisos a una lista en vez de sustituir, y anotar sync.missing fuera del try de la limpieza
  - Se gana: En Administración se ve todo lo que pasó con la copia externa, no solo lo último
  - Riesgo: bajo: solo cambia el texto del aviso
  - Prueba: leído, sin ejecutar (backup.ts:594-609)
- **6-15** · `src/lib/seed.ts:111` · coste S
  - Hoy: Si el primer arranque se corta después de crear el proyecto de ejemplo y antes de sus tareas, el siguiente ve que ya hay un proyecto, pone la marca de «hecho» y el ejemplo queda vacío. El comentario dice que se reintenta al arrancar, y no es así
  - Cambio: Crear el proyecto, el entregable, las tareas y la marca en una sola transacción
  - Se gana: Una instalación nueva nunca empieza con un ejemplo a medias
  - Riesgo: bajo: el resultado normal es el mismo; si algo falla no queda nada y se reintenta
  - Prueba: leído, sin ejecutar (seed.ts:140-209)
- **6-16** · `src/lib/doctor.ts:75` · coste S
  - Hoy: En el diagnóstico, con la base sin contestar, todos los apartados dicen «La base de datos no contesta» al momento menos «sessions», que usa section en vez de dbSection y vuelve a esperar por su cuenta
  - Cambio: Usar dbSection también en report.sessions
  - Se gana: El diagnóstico tarda menos justo cuando la base va mal
  - Riesgo: bajo: con la base bien es lo mismo; sin ella, el tope de usuarios (una variable) dejaría de salir igual que hoy
  - Prueba: leído, sin ejecutar (doctor.ts:88 y 235)

### Interfaz común

- **7-04** · `src/components/ui/RichTextEditor.tsx:208-249 y 477-522` · coste M
  - Hoy: En el editor con barra, la lista que sale al escribir «@» se queda clavada en su sitio si se desplaza la página o el diálogo (el texto se va y la lista no), y sigue abierta al pulsar fuera del editor.
  - Cambio: Recolocarla al desplazar o cambiar el tamaño, como ya hace MentionTextarea.tsx:211-226 (volver a pedir clientRect), y cerrarla cuando el editor pierde el foco (los botones de la lista ya usan preventDefault en onMouseDown, así que elegir no quita el foco).
  - Se gana: La lista de personas acompaña al texto y desaparece al irse a otra cosa, como en los comentarios.
  - Riesgo: bajo: no cambia qué se sugiere ni cómo se elige; hay que probar elegir con ratón y con el dedo
  - Prueba: ejecutado: RichTextEditor real en Chrome. Al desplazar 200 px, el editor pasa de 372 a 172 y la lista sigue en 409; tras blur() y tras un clic fuera sigue abierta
- **7-05** · `src/components/ui/MentionTextarea.tsx:173-177` · coste S
  - Hoy: En la descripción en modo Markdown y en el título, elegir una persona con «@» cambia el texto por programa y el navegador pierde el historial: Ctrl+Z ya no deshace nada, ni la mención ni lo escrito antes.
  - Cambio: Insertarla con applyTextareaEdit (textarea-edit.ts), que ya usan los botones de formato del mismo campo y conserva el historial.
  - Se gana: Ctrl+Z sigue funcionando después de mencionar a alguien.
  - Riesgo: bajo: applyTextareaEdit ya tiene su alternativa si el navegador no lo admite; probar que la lista no se vuelve a abrir tras insertar
  - Prueba: ejecutado: MentionTextarea real en Chrome. Tras elegir a «Ana López», uno y tres Ctrl+Z dejan el texto igual
- **7-06** · `src/components/ReleaseTemplateList.tsx:100-114` · coste S
  - Hoy: Al subir o bajar una plantilla sin conexión sale el aviso de error, pero la lista se queda en el orden nuevo, que no se ha guardado; al recargar vuelve el de antes. Solo se restaura si el servidor contesta con un error.
  - Cambio: Añadir .catch((e) => actionThrowResult(e, t)) a actions.move, como el borrado de la línea 239: así pasa por el mismo setItems(previous).
  - Se gana: Lo que se ve es lo que está guardado, también cuando falla la red.
  - Riesgo: bajo: el aviso es el mismo y solo se añade la vuelta atrás que ya existe
  - Prueba: leído, sin ejecutar (useActionTransition.ts:24-35 recoge el error después de saltarse la línea 110)
- **7-12** · `src/components/AppShell.tsx:648 y 720` · coste S
  - Hoy: Mientras se crea el proyecto, la X y Escape están bloqueados pero «Cancelar» no: cierra el diálogo y el proyecto se crea igual, y luego se abre. Y ya creado, mientras carga, la X, Escape y «Cancelar» cierran el diálogo, lo que según el comentario de la línea 598 cancela la navegación.
  - Cambio: Incluir `target` en la condición de la línea 648 y desactivar «Cancelar» con pending || !!target.
  - Se gana: «Cancelar» no da a entender que no se ha creado un proyecto que sí se ha creado.
  - Riesgo: bajo: si la creación falla, pending vuelve a false y se puede cerrar
  - Prueba: leído, sin ejecutar
- **7-14** · `src/lib/subtask-lines.ts:9-17` · coste S
  - Hoy: Al pegar una lista de subtareas, un título demasiado largo se corta por caracteres sueltos y puede partir un emoji compuesto: con tope 10, «aaaaa👨‍👩‍👧‍👦» queda «aaaaa👨‍👩». cutText (src/lib/graphemes.ts:47) hace lo mismo bien.
  - Cambio: Usar cutText(line, max).trimEnd() y quitar clampLength (tests/subtask-lines.test.ts:20-21 pasa a probar cutText).
  - Se gana: Los emojis no salen partidos, y hay una función menos.
  - Riesgo: bajo: con texto normal el resultado es idéntico
  - Prueba: ejecutado: con node, subtaskLines da «aaaaa👨‍👩» y cutText «aaaaa» · **reproducido aparte**

## 3. Más cómodo para quien lo usa (50)

### Cuentas, acceso y administración

- **1-05** · `src/lib/session.ts:200` · coste S
  - Hoy: Si la sesión se cerró desde otro dispositivo, caducó en el servidor o se cambió la contraseña, el navegador aún guarda la cookie: al abrir /p/<proyecto>?task=<id> se va a /login sin recordar la dirección y, tras entrar, se acaba en la portada. Sin cookie sí se recuerda (proxy.ts, ?next=).
  - Cambio: Redirigir a /login?next=<ruta> con la ruta que el proxy ya pasa en la cabecera x-pz-path (requestContext().path); para «/», sin next.
  - Se gana: Tras volver a entrar se abre la tarea o el proyecto que se quería ver.
  - Riesgo: bajo: el acceso ya valida next con safeNextPath (solo rutas internas); sin cabecera, como hoy
  - Prueba: leído, sin ejecutar
- **1-06** · `src/app/login/page.tsx:38` · coste S
  - Hoy: Con dos pestañas en /login?next=…, se entra en una y se recarga la otra: como ya hay sesión, va a la portada y se olvida de la página que tenía pendiente.
  - Cambio: Redirigir a safeNextPath(next) en vez de a «/» cuando ya hay sesión.
  - Se gana: La segunda pestaña abre lo que se pidió en ella.
  - Riesgo: bajo: misma validación que al entrar; sin next, la portada como hoy
  - Prueba: leído, sin ejecutar
- **1-07** · `src/app/api/auth/google/callback/route.ts:43` · coste S
  - Hoy: Si el acceso con Google falla o se cancela, se vuelve a /login?error=… sin la dirección a la que se iba, aunque está guardada en la cookie del intento. Al entrar a la segunda, se va a la portada en vez de a la tarea del enlace del email.
  - Cambio: Añadir &next=<ruta> con safeNextPath al volver a /login (si la cookie se pudo leer).
  - Se gana: Un tropiezo con Google no hace perder el enlace que se abrió.
  - Riesgo: bajo: el valor es el de la propia cookie y se valida igual que en el acierto
  - Prueba: leído, sin ejecutar
- **1-08** · `src/actions/two-factor.ts:110` · coste S
  - Hoy: Con el email configurado pero roto (p. ej. contraseña SMTP mal escrita en las variables del servidor), un administrador nuevo no puede activar la verificación, obligatoria, ni con la app: también se le manda un código por email. Solo ve «No se pudo enviar el código por email.» y no sabe cómo seguir. En una instalación nueva es el único administrador.
  - Cambio: Para el alta de la app, un mensaje que diga la causa y la salida: el correo del servidor no funciona; quien instaló Pizarro debe corregir SMTP_* (o quitarlas mientras tanto) y reiniciar, o corregirlo otro administrador en Integraciones. La exigencia del código no cambia.
  - Se gana: Quien instala sabe qué arreglar en vez de quedarse fuera sin pista.
  - Riesgo: bajo: solo cambia el texto; la protección (código por email si hay email) se queda
  - Prueba: leído, sin ejecutar
- **1-09** · `src/actions/users.ts:426` · coste S
  - Hoy: Si el email con el enlace no sale, la contraseña ya no vale y sus sesiones están cerradas, pero solo se dice «no se pudo enviar el email con el enlace». Hay que adivinar que repitiendo con «Copiar enlace» se consigue. Al crear una cuenta o reenviar la invitación, en ese mismo caso se enseña el enlace.
  - Cambio: Devolver el enlace con mailFailed, como createUser, y mostrarlo en el diálogo.
  - Se gana: Se puede pasar el enlace a la persona en el momento, sin repetir la operación.
  - Riesgo: bajo: es el mismo enlace que ya da «Copiar enlace», a la misma persona administradora
  - Prueba: leído, sin ejecutar
- **1-14** · `src/lib/instance.ts:29; src/lib/app-icon.ts:26 y 51` · coste S
  - Hoy: Si falla una consulta (base de datos reiniciándose), se devuelven los valores de fábrica aunque se conozcan los buenos: una instalación en inglés, con su nombre e icono verde, sale unos segundos en español, sin nombre y en azul. Los ajustes de Google, email y textos legales sí conservan lo último conocido.
  - Cambio: En el catch, devolver lo último que haya en memoria y, solo si no hay nada, los valores de fábrica.
  - Se gana: Un corte breve de la base no cambia el idioma, el nombre ni el icono.
  - Riesgo: bajo: sin nada en memoria, igual que hoy; se mantiene la espera antes de reintentar
  - Prueba: ejecutado con una base inaccesible: con «Obra/en/forest» en memoria devuelve «»/es/blue
- **1-15** · `src/components/feedback/FeedbackDialog.tsx:145` · coste S
  - Hoy: «Informar de un error»: con el texto ya escrito (hasta 5000 caracteres) y la captura hecha, Escape, un clic fuera o «Cancelar» cierran el diálogo y lo escrito se pierde sin preguntar.
  - Cambio: Con texto escrito, preguntar antes de cerrar (useConfirm), o recordar el texto hasta que se envíe.
  - Se gana: No se pierde un informe largo por un clic fuera.
  - Riesgo: bajo: sin texto se cierra como hoy, y tras enviarlo también
  - Prueba: leído, sin ejecutar
- **1-16** · `src/lib/feedback.ts:68` · coste S
  - Hoy: Tras 20 intentos en una hora sin que salga ninguno (p. ej. el correo del servidor caído), se dice «Ya has enviado 5 informes hoy. Vuelve a intentarlo mañana.», cuando no se ha enviado ninguno y basta con esperar una hora.
  - Cambio: Un código propio para ese tope con «Demasiados intentos. Espera unos minutos.» (texto que ya existe).
  - Se gana: El mensaje dice la verdad y no hace esperar al día siguiente.
  - Riesgo: bajo: los topes no cambian, solo el texto
  - Prueba: leído, sin ejecutar
- **1-17** · `src/app/(app)/settings/MessagingSection.tsx:58` · coste S
  - Hoy: El código QR para conectar Telegram caduca a los 10 minutos: desaparece de la pantalla y vuelve el botón «Conectar Telegram» sin explicación.
  - Cambio: Mostrar un aviso al caducar: «El enlace ha caducado. Vuelve a pulsar «Conectar Telegram».»
  - Se gana: Se entiende por qué ha desaparecido y qué hacer.
  - Riesgo: bajo: solo se añade un aviso; los demás casos ya lo tienen
  - Prueba: leído, sin ejecutar
- **1-18** · `src/app/(app)/admin/legal/LegalAdmin.tsx:180 y 181` · coste S
  - Hoy: «Partir del texto por defecto» y «Restaurar texto por defecto» cambian de golpe lo escrito en el editor: si no se había guardado, un texto legal largo se pierde.
  - Cambio: Preguntar antes solo si hay texto propio con cambios sin guardar.
  - Se gana: No se pierde un texto largo por un clic.
  - Riesgo: bajo: con el editor vacío o ya guardado sigue siendo inmediato
  - Prueba: leído, sin ejecutar
- **1-19** · `src/app/(app)/admin/legal/LegalAdmin.tsx:186` · coste S
  - Hoy: «Última modificación: 2026-03-04 09:12 UTC»: formato técnico y hora de otro país (en España, una o dos horas menos que la real). El resto de Administración usa la zona y el formato de la instalación.
  - Cambio: Usar formatDate(…, "dateTime", locale), como en Copias.
  - Se gana: La hora coincide con la del reloj de quien la lee.
  - Riesgo: bajo: solo cambia cómo se escribe la fecha
  - Prueba: leído, sin ejecutar
- **1-20** · `src/app/(app)/admin/backups/BackupsAdmin.tsx:320` · coste S
  - Hoy: El botón «Crear copia ahora» pasa a decir «Creando…» también cuando lo que se está haciendo es otra cosa (subir al destino externo o aceptar una reducción).
  - Cambio: Recordar qué operación está en marcha y poner «Creando…» solo en la suya; los demás botones siguen bloqueados.
  - Se gana: No parece que se esté creando una copia que nadie ha pedido.
  - Riesgo: bajo: el bloqueo mientras trabaja es el mismo
  - Prueba: leído, sin ejecutar
- **1-21** · `src/lib/validation.ts:72` · coste S
  - Hoy: En WhatsApp, un número con el prefijo escrito como «0034600111222» se rechaza, aunque es el mismo que «+34600111222».
  - Cambio: Cambiar el «00» inicial por «+» antes de comprobarlo.
  - Se gana: Se admite otra forma habitual de escribir el prefijo.
  - Riesgo: bajo: ningún número internacional válido empieza por 00; los que hoy valen no cambian
  - Prueba: ejecutado: «0034600111222» → «Usa el formato internacional…»; «+34 600-111-222» vale

### Tareas, columnas y proyectos (servidor)

- **2-13** · `src/actions/projects.ts:70` · coste S
  - Hoy: Al undécimo proyecto en una hora sale «Demasiados intentos. Espera unos minutos.», pero la espera puede ser de casi una hora. También cuentan los intentos fallidos, y afecta a un administrador que está montando la instalación.
  - Cambio: Decir los minutos que faltan (rateLimitRetryAfterSec ya los calcula) y devolver el uso si el proyecto no llegó a crearse (releaseRateLimit).
  - Se gana: Quien monta varios proyectos seguidos sabe cuánto tiene que esperar.
  - Riesgo: bajo: el límite no cambia, solo el mensaje y no contar los fallos
  - Prueba: leído, sin ejecutar
- **2-14** · `src/actions/projects.ts:138` · coste S
  - Hoy: Logs dice siempre «Cambió el nombre y la descripción del proyecto», aunque la pantalla solo haya mandado uno de los dos (o ninguno).
  - Cambio: Tres textos según lo que venga: nombre (con el de antes y el nuevo), descripción o los dos; si no hay cambio, ninguno.
  - Se gana: El registro cuenta lo que pasó de verdad, útil para saber quién renombró un proyecto.
  - Riesgo: bajo: solo textos, con su traducción al inglés
  - Prueba: leído, sin ejecutar
- **2-15** · `src/actions/projects.ts:430` · coste S
  - Hoy: A mano se pueden crear «Urgente» y «urgente» en el mismo proyecto: el nombre se compara tal cual. Los tipos de tarea ya no lo permiten, y al pegar o importar tareas las etiquetas se buscan sin mirar mayúsculas ni tildes, así que con dos iguales se usa una de ellas.
  - Cambio: Comparar sin mayúsculas (mode: "insensitive") al crear y al renombrar. Las repetidas que ya existan se quedan.
  - Se gana: No hay etiquetas gemelas que parten en dos los filtros y los recuentos.
  - Riesgo: bajo: solo se rechazan nombres nuevos; conviene confirmar que nadie quiere las dos a propósito
  - Prueba: leído, sin ejecutar
  - **Lo decides tú**: ¿alguien quiere «Urgente» y «urgente» como etiquetas distintas?
- **2-16** · `src/lib/undo.ts:946` · coste S
  - Hoy: Se borra una tarea, otra persona borra su columna y se deshace: la tarea vuelve en la primera columna y el aviso no lo dice. Al deshacer un movimiento en el mismo caso sí se cuenta y se avisa (líneas 1046-1048).
  - Cambio: Contar también ese caso en los dos caminos, el de una en una y el de lotes.
  - Se gana: Quien recupera la tarea sabe que ha vuelto a otra columna y la encuentra.
  - Riesgo: bajo: la tarea vuelve igual; solo cambia el aviso. undo-batch.test compara los dos caminos, así que hay que cambiar ambos
  - Prueba: leído, sin ejecutar

### Tablero y detalle de tarea (pantalla)

- **3-06** · `src/components/board/TaskDialog.tsx:2367` · coste S
  - Hoy: Si renombrar una subtarea en el detalle o una tarjeta con F2 falla (sin red, sesión caducada, otra persona cambió el título), vuelve el nombre anterior y lo tecleado desaparece. El título del detalle, en el mismo caso, conserva lo escrito u ofrece «Copiar tu texto».
  - Cambio: Al fallar, aviso con «Copiar tu texto» (como saveNow) o volver a abrir el campo con lo escrito.
  - Se gana: No hay que volver a escribirlo.
  - Riesgo: bajo: solo cambia lo que pasa al fallar
  - Prueba: leído, sin ejecutar
- **3-07** · `src/components/kinds/KindsManager.tsx:222` · coste S
  - Hoy: a) En «Subtareas predefinidas», 60 líneas guardan 50 y una de más de 200 caracteres se corta, y sale «Tipo actualizado» sin decir nada. b) Con el formulario a medias (la plantilla de descripción puede ser muy larga), recargar o cerrar la pestaña no avisa; plantillas de release, textos legales, entregables y perfil sí (useUnsavedChangesGuard).
  - Cambio: a) Contar las líneas y avisar en rojo de cuántas sobran. b) useUnsavedChangesGuard con la comparación que ya hace closeForm.
  - Se gana: No se pierden subtareas ni una plantilla larga sin enterarse.
  - Riesgo: bajo: avisos; lo guardado es lo mismo
  - Prueba: a) ejecutado: parseSubtaskLines con 60 líneas → 50; con una de 250 caracteres → 200. b) leído, sin ejecutar
- **3-08** · `src/components/board/ShareTarget.tsx:96` · coste S
  - Hoy: «Compartir → Pizarro» desde el móvil: si la red falla un instante al recoger el archivo, se dice «Lo compartido ya no está disponible (se guarda 30 minutos). Vuelve a compartirlo.», aunque sigue guardado en el servidor. Si fallan las opciones del proyecto, solo queda «Ir al tablero».
  - Cambio: Ese texto solo con 404; con otro fallo, «No se ha podido cargar» y un botón «Reintentar» (o loadWhenOnline, como el detalle).
  - Se gana: No hay que volver a la otra app y compartirlo otra vez por un corte.
  - Riesgo: bajo: el envío ya se conserva 30 minutos
  - Prueba: leído, sin ejecutar
- **3-09** · `src/components/board/ImportTasksDialog.tsx:179` · coste S
  - Hoy: Pegar más de 5 millones de caracteres (un tablero grande exportado) lo recorta el navegador justo al máximo. El aviso «demasiado largo» solo sale si se pasa, así que nunca sale: se ve un error de formato de un texto cortado que en origen estaba bien.
  - Cambio: maxLength={TASKS_TEXT_MAX_CHARS + 1}, para que el control que ya existe lo detecte.
  - Se gana: Se entiende por qué no se puede y que hay que partirlo o usar el fichero.
  - Riesgo: bajo: un carácter más, que el control rechaza
  - Prueba: ejecutado: parseTasksText con el texto entero → tooLong true; con el cortado a 5.000.000 → tooLong false; en Chromium un textarea con maxlength 10 deja 10 de 25
- **3-10** · `src/components/board/AiPlanDialog.tsx:266` · coste S
  - Hoy: a) Si «Al guardar, mover las tareas a» apunta a una columna «Asignación a persona», se les pone responsable y fecha pero no se dice a quién. GUARDAS (Ronda 66) lo pide para toda vía de mover tarjetas. b) Si otra persona borra la columna elegida con el diálogo abierto, el desplegable enseña otra, y al guardar no se mueve nada ni se avisa.
  - Cambio: a) showAssignedNotice con res.assigned y su undo. b) Si moveTo ya no existe, pasar a la primera disponible y avisar.
  - Se gana: Se sabe a quién se han asignado las tareas y que se mueven de verdad.
  - Riesgo: bajo: aviso que ya existe en las demás vías
  - Prueba: leído, sin ejecutar (263-304 y 387)
- **3-11** · `src/components/board/BlockerPicker.tsx:47` · coste S
  - Hoy: La lista para «Bloqueada por» se corta en 8 sin decirlo, en el orden interno del tablero, e incluye tareas ya terminadas (que no bloquean nada). Con muchas tareas parece que la buscada no existe. También ofrece la copia provisional de un arrastre con Ctrl, que el servidor rechaza.
  - Cambio: Las no terminadas primero, saltar isPendingCopy (como ya hace la lista «Bloquea a») y una línea «y N más: sigue escribiendo».
  - Se gana: Se encuentra antes la tarea correcta.
  - Riesgo: bajo: las terminadas siguen saliendo, detrás
  - Prueba: leído, sin ejecutar
- **3-12** · `src/components/board/DueDatePopover.tsx:64` · coste S
  - Hoy: Las fechas límite de la tarjeta (Alt+D) y del detalle, y la de inicio sin fecha límite, no llevan máximo: Chrome admite años de 6 cifras y «20255-01-01» pasa el control. «Nueva tarea», «Varias tareas» y los entregables sí lo llevan.
  - Cambio: min="1900-01-01" max="2999-12-31" en los tres.
  - Se gana: Teclear una cifra de más en el año no llega a guardarse.
  - Riesgo: bajo: el mismo límite que los otros campos
  - Prueba: ejecutado: Chromium, teclear 0101202555 da 202555-01-01 sin max; con max el año se queda en 4 cifras
- **3-13** · `src/components/board/ArchivedDialog.tsx:70` · coste S
  - Hoy: Si la lista no se puede cargar, queda «No hay tareas archivadas.» (o «Ninguna tarea coincide.»), que es falso; el error solo sale unos segundos. Pasa también al restaurar todas las cargadas quedando más: «No hay tareas archivadas.» encima de «Cargar más».
  - Cambio: Estado de error propio con «Reintentar»; y no decir que no hay mientras exista «Cargar más».
  - Se gana: Nadie cree que se han perdido sus tareas archivadas.
  - Riesgo: bajo: solo textos
  - Prueba: leído, sin ejecutar (54-72 y 162)
- **3-15** · `src/lib/connection.ts:214` · coste S
  - Hoy: Si el código de un diálogo falla al bajar por un corte de un instante y el servidor ya responde al comprobarlo, se da por «versión nueva»: pantalla de error y recarga. No se vuelve a intentar ni una vez.
  - Cambio: Un segundo intento antes de rechazar. Con una versión nueva falla igual y acaba donde ahora.
  - Se gana: Un corte breve al abrir una tarea no recarga el tablero.
  - Riesgo: bajo: la prueba de «otra versión» (tests/connection.test.ts:237) sigue valiendo, su carga falla siempre
  - Prueba: ejecutado: una carga que falla solo la primera vez, con /api/health bien → rechazada tras 1 intento. La recarga posterior, leída (ErrorScreen)
- **3-16** · `src/components/board/TaskDialog.tsx:2445` · coste S
  - Hoy: Borrar una subtarea es inmediato y sin aviso, y en el móvil la X está siempre visible junto al lápiz. Se puede deshacer con la flecha, pero nada lo dice. Borrar un adjunto sí enseña «Adjunto borrado · Deshacer».
  - Cambio: Que deleteSubtask devuelva su entrada (trackUndoEntry, como addSubtasks) y mostrar «Subtarea borrada» con «Deshacer».
  - Se gana: Un toque equivocado se arregla en el momento.
  - Riesgo: bajo: el borrado no cambia; usa undoEntry, que ya existe
  - Prueba: leído, sin ejecutar
- **3-17** · `src/components/board/ArchivedTaskView.tsx:27` · coste M
  - Hoy: La vista de una tarea archivada no enseña responsable, fecha límite, etiquetas, enlace externo, prioridad ni coste. Para saber quién la hizo o cuánto costó hay que restaurarla, y eso la devuelve al tablero de todos.
  - Cambio: Una línea con esos datos (los que tenga), en solo lectura; hay que traerlos en la consulta de esa tarea.
  - Se gana: Consultar el pasado sin mover nada.
  - Riesgo: bajo: solo lectura, mismos permisos que el detalle
  - Prueba: leído, sin ejecutar

### Releases, importar, informes y textos

- **4-11** · `src/lib/foreign-import/text.ts:318` · coste S
  - Hoy: No se entienden fechas habituales de otros programas: milisegundos («1798675200000», como las que pone ClickUp en «Due Date», con el día legible aparte en «Due Date Text»), «2026-12-31 9:05», «2026-1-5» y «Tue Jan 15 2026». Se avisa de que se han ignorado, pero la tarea llega sin fecha.
  - Cambio: Admitir una o dos cifras en mes, día y hora del formato año-mes-día, el nombre del día delante y 13 cifras seguidas como instante; con ClickUp, usar «Due Date Text» si «Due Date» no se entiende.
  - Se gana: Las fechas límite llegan con la tarea en vez de tener que volver a ponerlas una a una.
  - Riesgo: bajo: son textos que hoy dan «no se entiende»; los que ya se leen no cambian. Conviene probarlo antes con una exportación real de ClickUp: no hay ninguna en las pruebas
  - Prueba: ejecutado: v1.ts (6 y 6b), los cuatro dan null y el CSV con milisegundos avisa «1 fecha límite no se pudo interpretar»
- **4-12** · `src/lib/foreign-import/trello.ts:44` · coste S
  - Hoy: No se mira dueComplete: una tarjeta de Trello con la fecha marcada como cumplida entra con su fecha pasada, y en Pizarro sale como vencida. No hay aviso.
  - Cambio: Contar esas tarjetas y avisar («{n} tarjetas tenían la fecha marcada como cumplida en Trello: revísalas») o importarlas sin la fecha, con el día en la descripción. compactTrelloBoard tiene que conservar el campo.
  - Se gana: Al traer un tablero de Trello no aparece una lista de falsos retrasos ni avisos de tareas ya hechas.
  - Riesgo: bajo con el aviso (no cambia ningún dato); medio si se quita la fecha: esa parte es decisión del propietario
  - Prueba: ejecutado: v1.ts (12), due 2026-01-15 con dueComplete:true y ningún aviso sobre ello
  - **Lo decides tú**: avisar no cambia nada; quitar la fecha al importar sí.
- **4-13** · `src/lib/task-json.ts:762` · coste S
  - Hoy: Al pegar 900 tareas como objetos sueltos, uno por línea, se dejan de contar en la 501 y el mensaje dice «Hay 501 tareas y se importan como mucho 500». Las mismas en una lista dicen 900. Quien quita una y lo repite vuelve a ver el mismo mensaje.
  - Cambio: Marcar cuándo se paró de contar y decir entonces «Hay más de 500 tareas…», en ImportTasksDialog.tsx:201 y task-import.ts:146.
  - Se gana: Se sabe desde el principio que hay que partir el texto en varios trozos.
  - Riesgo: bajo: el tope y el corte de la lectura no cambian, solo la frase
  - Prueba: ejecutado: v1.ts (16 y 16b), total 501 en líneas sueltas y 900 en lista
- **4-14** · `src/lib/foreign-import/csv.ts:202` · coste S
  - Hoy: Hay dos tablas de prioridades distintas. Ninguna entiende «Más alta», «Muy alta» ni «Más baja», y la del JSON de Pizarro tampoco «highest», «lowest» ni «critico», aunque la del CSV sí entiende las dos primeras. La prioridad se queda sin poner (con aviso).
  - Cambio: Una sola tabla de nombres compartida, con esos valores añadidos; las cifras (0-3) y P0-P4 se quedan solo en la del CSV.
  - Se gana: Las prioridades llegan también desde un Jira en español o desde un JSON escrito por una IA.
  - Riesgo: bajo: solo se añaden nombres que hoy no se reconocen; ninguno cambia de valor
  - Prueba: ejecutado: v1.ts (15 y 15b)
- **4-15** · `src/lib/markdown-edit.ts:251` · coste S
  - Hoy: Con la aplicación en inglés, al pulsar Negrita, Cursiva, Código o Enlace sin nada seleccionado en el editor de símbolos se escribe texto en español: «**negrita**», «[texto](https://)». Está fijo en el código.
  - Cambio: Pasar el texto de relleno ya traducido con t(): un parámetro en insertLink y t(…) en los de toggleWrap.
  - Se gana: Quien usa Pizarro en inglés no tiene que borrar palabras en español de sus descripciones.
  - Riesgo: bajo: en español sale lo mismo
  - Prueba: ejecutado: v5.mts, insertLink('',0,0) → [texto](https://). Los de toggleWrap, leídos en DescriptionField.tsx, sin ejecutar · **reproducido aparte**
- **4-16** · `src/components/transfer/useTransferJob.ts:12` · coste S
  - Hoy: Mientras se ve el progreso de una exportación o importación, si la consulta falla (sesión caducada, sin conexión) se repite cada 2 s sin fin y sin decir nada: la barra se queda parada como si siguiera trabajando. TransferJobWatcher.tsx:45 sí espacia los reintentos.
  - Cambio: Espaciar los reintentos como el vigilante y, tras varios fallos seguidos, devolver un estado «sin conexión» para que el panel lo diga; con 401, dejar de preguntar y pedir que se inicie sesión.
  - Se gana: Se distingue un trabajo lento de una conexión cortada, y se sabe que el trabajo sigue en el servidor.
  - Riesgo: bajo: el trabajo corre en el servidor y no depende de la consulta; al volver la red se retoma
  - Prueba: leído, sin ejecutar

### Documentación, compartir y calendario

- **5-07** · `src/components/calendar/CalendarView.tsx:937` · coste S
  - Hoy: Una tarea vencida con fecha de inicio y fin se dibuja en el ordenador como franja sin la marca roja, sin «Plazo vencido» al pasar el ratón ni para el lector de pantalla. La misma tarea sí sale marcada en el móvil, y las de un solo día en los dos.
  - Cambio: Añadir a la franja (en su último tramo) y a su fila de «+N más» la marca y el texto que ya usa el chip (isOverdue y OVERDUE_MARK).
  - Se gana: Se ven todas las tareas vencidas, no solo las de un día.
  - Riesgo: bajo: solo cambia el aspecto y el texto de ayuda
  - Prueba: leído, sin ejecutar
- **5-09** · `src/app/(app)/p/[projectId]/docs/DocsManager.tsx:613` · coste S
  - Hoy: Al buscar una palabra que solo está dentro de una nota, durante la espera (0,4 s más la respuesta) sale «Ningún documento coincide con «…»». Si la búsqueda falla (sin red o demasiadas seguidas), ese mensaje se queda y no se dice que no se ha buscado en las notas.
  - Cambio: Enseñar «Buscando en las notas…» mientras llega y «No se ha podido buscar en el texto de las notas» si falla.
  - Se gana: Nadie da por perdida una nota que sí existe.
  - Riesgo: bajo: solo cambia el mensaje. Es distinto de la mejora 27 (rehacer la búsqueda al cerrar una nota)
  - Prueba: leído, sin ejecutar
- **5-11** · `src/app/x/[token]/t/[taskId]/route.ts:88` · coste M
  - Hoy: Quien comenta desde la web de «Compartir fuera» y llega al tope vuelve a la lista con «Copia tu texto antes de volver a intentarlo», pero la caja está vacía: no hay nada que copiar. Con el tope por dirección de internet (línea 44) ni siquiera sale esa frase.
  - Cambio: Responder a un comentario no guardado con la página que ya existe para cuando la base no contesta (shareDownHtml), que devuelve el texto escrito, con el motivo que toque.
  - Se gana: La persona de fuera no pierde lo que ha escrito.
  - Riesgo: bajo: los topes no cambian y el texto solo se devuelve a quien lo envió
  - Prueba: ejecutado: sharePageHtml con aviso «rate» de un comentario pinta la frase y el <textarea> vacío. El paso por la ruta: leído
- **5-12** · `src/lib/calendar-feed.ts:184` · coste S
  - Hoy: Con la suscripción «Todas las de mis proyectos», el evento dice proyecto, columna y descripción, pero no de quién es la tarea: en Google Calendar no se distinguen las propias de las de otros.
  - Cambio: Añadir «Responsable: …» a la descripción del evento cuando la suscripción es de todas y la tarea lo tiene.
  - Se gana: Se ve de quién es cada cosa sin abrir Pizarro.
  - Riesgo: medio: quien tenga el enlace vería además esos nombres (con el de pila basta); la fecha y el resto no cambian. Conviene que lo decida el dueño
  - Prueba: leído, sin ejecutar
  - **Lo decides tú**: los nombres de los responsables los vería quien tenga el enlace del calendario.
- **5-14** · `src/components/docs/uploadDocuments.ts:9` · coste S
  - Hoy: Una captura pegada se llama «captura-FECHA-HORA» con la hora universal, no la de la persona: en España sale con una o dos horas menos, y en América cerca de medianoche, con otro día. Lo mismo en los adjuntos de tareas (src/components/board/upload.ts:52).
  - Cambio: Formar el nombre con la hora local, en una sola función para los dos sitios.
  - Se gana: El nombre de la captura coincide con la hora a la que se hizo.
  - Riesgo: bajo: solo cambia el nombre de las nuevas
  - Prueba: ejecutado: con la zona de Bogotá, a las 6:33 el nombre es «captura-2026-12-23-11-33-34.png»
- **5-16** · `src/app/(app)/p/[projectId]/docs/DocsManager.tsx:428` · coste M
  - Hoy: La lista y el visor de Documentación enseñan solo la fecha de creación (líneas 428 y 756). Una nota que se edita a diario parece de hace meses.
  - Cambio: En las notas ya editadas, enseñar «cambiada el …». El campo updatedAt también se mueve al fijar o renombrar: o se acepta, o se guarda la fecha del último texto aparte.
  - Se gana: Se sabe qué notas están al día.
  - Riesgo: bajo con updatedAt; medio si se añade una columna a la base
  - Prueba: leído, sin ejecutar
  - **Lo decides tú**: con la fecha que ya existe, fijar o renombrar también cuenta como cambio.

### Avisos, copias de seguridad y sistema

- **6-08** · `src/actions/messaging.ts:373` · coste S
  - Hoy: Al cambiar un número de WhatsApp ya confirmado, se guarda el nuevo sin confirmar antes de enviar el código. Si Meta rechaza la plantilla del código, el código nunca sale, el número bueno ya se ha borrado y la persona se queda sin avisos por WhatsApp; no puede volver al anterior porque también pide código
  - Cambio: Cuando el envío falla con CODE_TEMPLATE_REJECTED, devolver la fila que había (número, verifiedAt y consentAt) si estaba confirmada
  - Se gana: Un cambio de número que no puede acabar no deja a nadie sin sus avisos
  - Riesgo: bajo: solo en el caso en que es seguro que el código no salió (la app ya lo distingue); el error se sigue mostrando
  - Prueba: leído, sin ejecutar (messaging.ts:304-317 y 384-397)
- **6-12** · `src/lib/notify.ts:606` · coste S
  - Hoy: Al pasar de 40 envíos por hora de una misma persona, los emails siguientes no salen y solo queda una línea en la consola del servidor. En Administración → Logs aparece «0 con envío externo», sin el motivo. Los topes de Telegram, WhatsApp y push sí dejan una advertencia clara. notifyNoteMentions, notifyProjectsToTeam y notifyProjectPerson ni siquiera escriben en la consola
  - Cambio: Un logEvent de advertencia, uno por hora y persona, con el mismo patrón «:warned» que deliver
  - Se gana: El administrador puede explicar por qué a alguien no le llegó un correo
  - Riesgo: bajo: no cambia qué se envía, solo se registra
  - Prueba: leído, sin ejecutar (notify.ts:636-647 frente a 242 y 353)
- **6-13** · `src/lib/backup.ts:644` · coste S
  - Hoy: «Copiar ahora a destino externo» antes de la primera copia completa responde «Copia a destino externo iniciada. Recarga la página en unos minutos» y no hace nada: syncExternalLocked devuelve [] sin copia local y no lo registra
  - Cambio: En copyToExternalNow, si no hay ninguna copia local con manifiesto, responder con un error: «Todavía no hay ninguna copia. Pulsa antes Crear copia ahora»
  - Se gana: No se espera por algo que no va a pasar
  - Riesgo: bajo: solo afecta a cuando no hay nada que subir
  - Prueba: leído, sin ejecutar (actions/backups.ts:39-50, backup.ts:581-582 y 644-648, BackupsAdmin.tsx:379)
- **6-21** · `scripts/restore.ts:45` · coste S
  - Hoy: «node dist/restore.mjs -h» no enseña la ayuda: responde que «-h» no es el nombre de una copia. El código quiere admitirlo (flags.has("-h")), pero solo guarda lo que empieza por «--»
  - Cambio: Mirar args.includes("-h") antes de separar los argumentos
  - Se gana: Quien restaura con prisas ve la ayuda a la primera
  - Riesgo: bajo: hoy «-h» siempre da error
  - Prueba: ejecutado: parseSource("-h") lanza «-h» no es el nombre de una copia…; la condición muerta: leído (restore.ts:46-51)

### Interfaz común

- **7-07** · `src/app/(app)/admin/integrations/GoogleGuide.tsx:14, src/app/(app)/admin/integrations/MessagingSettingsSection.tsx:50, src/components/calendar/CalendarSubscribe.tsx:144` · coste S
  - Hoy: Estos tres botones «Copiar» llaman directamente a navigator.clipboard, que no existe si la app se abre por http sin certificado (una red local): siempre sale «No se pudo copiar». Los demás botones de copiar usan copyText, que tiene una alternativa para ese caso.
  - Cambio: Usar copyText de src/components/ui/clipboard.ts. CopyRow y TemplateBox repiten además el mismo código del botón: puede ser un solo CopyButton.
  - Se gana: Copiar funciona también en instalaciones caseras sin https.
  - Riesgo: bajo: con https el camino es el mismo de ahora
  - Prueba: ejecutado: copyText en Chrome sin navigator.clipboard devuelve true. Los tres botones, leídos sin ejecutar
- **7-08** · `src/components/ui/clipboard.ts:3-19` · coste S
  - Hoy: En esa alternativa (sin https) se crea un campo oculto que se queda el foco; al quitarlo, el foco cae en la página y quien usa el teclado vuelve al principio.
  - Cambio: Guardar document.activeElement antes y devolverle el foco después.
  - Se gana: Con el teclado se sigue donde se estaba tras copiar.
  - Riesgo: bajo: solo afecta a la alternativa
  - Prueba: ejecutado: en Chrome sin navigator.clipboard, el foco pasa del botón a BODY
- **7-09** · `src/components/ui/DescriptionTools.tsx:17-35 y 71-72` · coste S
  - Hoy: Si «Copiar descripción» falla no se dice nada: el icono no cambia y parece que no se ha pulsado. Además se espera a cargar un módulo antes de escribir en el portapapeles, y Safari puede rechazarlo por no estar ya dentro del clic (se queda con el texto sin formato o con nada).
  - Cambio: Avisar con «No se pudo copiar» (texto que ya existe) y pasar al portapapeles la promesa del contenido, como copyTextLater en taskClipboard.ts:66.
  - Se gana: Se sabe si se ha copiado, y en iPhone o Mac se copia con formato.
  - Riesgo: bajo: el contenido copiado es el mismo
  - Prueba: leído, sin ejecutar (lo de Safari se apoya en el comentario de taskClipboard.ts; no probado en Safari)
- **7-10** · `src/components/ui/googleFiles.tsx:11-15` · coste S
  - Hoy: Las palabras que hacen salir las órdenes de Google tras «@» están solo en español o son el nombre del producto: con la app en inglés, «@spreadsheet» y «@presentation» no encuentran nada.
  - Cambio: Añadir «spreadsheet», «document» y «presentation» a `keys`.
  - Se gana: En inglés se encuentran las órdenes por su nombre natural.
  - Riesgo: bajo: solo añade palabras
  - Prueba: leído, sin ejecutar (el filtro es k.startsWith(q))
- **7-11** · `src/components/UndoButton.tsx:108-147` · coste S
  - Hoy: El botón se desactiva mientras deshace; si se usa con el teclado pierde el foco y para deshacer otra vez hay que volver a buscarlo con Tab (se pueden deshacer hasta 10 acciones seguidas).
  - Cambio: Usar aria-disabled en lugar de disabled: busyRef (línea 40) ya impide la segunda llamada. Mantener el aspecto atenuado.
  - Se gana: Con el teclado se puede deshacer varias veces seguidas pulsando Intro.
  - Riesgo: bajo: la protección contra la doble pulsación ya está en run()
  - Prueba: ejecutado: un botón igual (disabled durante 200 ms) en Chrome; el foco pasa a BODY y el segundo Intro no hace nada. UndoButton en sí, leído
- **7-13** · `src/components/ui/MentionTextarea.tsx:273-274` · coste S
  - Hoy: En los comentarios, pegar un texto que lleva una mención y no cabe en el máximo (10.000) no hace nada ni avisa. Sin mención, el navegador pega hasta donde cabe.
  - Cambio: Avisar de que no cabe, o pegar lo que quepa.
  - Se gana: Se entiende por qué no se ha pegado.
  - Riesgo: bajo: solo cambia el caso que hoy no hace nada
  - Prueba: ejecutado: MentionTextarea real con maxLength 20 en Chrome; pegado impedido y campo vacío

## 4. Más rápido (5)

### Cuentas, acceso y administración

- **1-12** · `src/lib/bcrypt-pool.ts:81` · coste S
  - Hoy: Las contraseñas se comprueban en hilos aparte para no parar el servidor. A los 3 fallos de un hilo se deja de usarlos, pero la cuenta nunca baja: tres tirones sueltos en semanas (p. ej. el servidor saturado más de 10 s) y, hasta reiniciar, cada inicio de sesión vuelve a parar a todos unos 0,2 s.
  - Cambio: Poner state.failures a 0 cuando un hilo termina bien una operación: así solo cuentan los fallos seguidos.
  - Se gana: El servidor no se queda más lento para siempre por fallos aislados.
  - Riesgo: bajo: si los hilos fallan de verdad (3 seguidos) se sigue pasando al hilo principal
  - Prueba: ejecutado: 3 tiempos agotados con una operación correcta después de cada uno → failures 3 y hilos desactivados

### Tareas, columnas y proyectos (servidor)

- **2-12** · `src/lib/dates.ts:98` · coste S
  - Hoy: Cada llamada prepara de nuevo el formateador de fechas del sistema (unos 0,05 ms). La tarjeta llama a formatDay dos veces por fecha límite (TaskCard.tsx:209 y 439): un tablero con 300 tarjetas con fecha gasta unos 26 ms solo en esto en el servidor y otra vez en el navegador, más en un móvil lento.
  - Cambio: Guardar un formateador por idioma (con y sin año) y uno por zona horaria, y reutilizarlos.
  - Se gana: Los tableros grandes con fechas se abren algo más deprisa, sobre todo en móviles.
  - Riesgo: bajo: 5.400 fechas comparadas en tres idiomas, ninguna distinta
  - Prueba: ejecutado: 1.000 llamadas a formatDay 42-53 ms; zona horaria, 1.000 en 51 ms frente a 1,2 ms reutilizando (trabajo-2/p1.ts y p2.ts)

### Documentación, compartir y calendario

- **5-06** · `src/components/calendar/CalendarView.tsx:940` · coste S
  - Hoy: Los chips del mes llevan prefetch={false} porque cada tarea visible pedía su página al servidor (el propio comentario, línea 676: de 23 a 97 consultas). Faltó en las franjas con rango (940), los paneles «+N más» (922 y 976), la lista del móvil (1101 y 1111) y las vencidas (1158, hasta 50 al desplegarlas).
  - Cambio: Poner prefetch={false} en esos seis enlaces.
  - Se gana: El calendario gasta menos datos y carga menos el servidor, sobre todo en el móvil, donde cada tarea a la vista cuenta.
  - Riesgo: bajo: el enlace abre lo mismo; al pulsar puede tardar un poco más en salir el esqueleto, como ya pasa con los chips
  - Prueba: leído, sin ejecutar (la medida es la del comentario del código)
- **5-10** · `src/app/(app)/p/[projectId]/settings/page.tsx:90` · coste S
  - Hoy: Cada pestaña de Ajustes cuenta las tareas por tipo dos veces: generalUsage ya agrupa todas las del proyecto y kindUsage repite la cuenta para los tipos propios. Esos recuentos, el de entregables y la lista de personas se piden también en las pestañas que no los usan.
  - Cambio: Quitar kindUsage (sale de generalUsage) y pedir los demás solo en su pestaña, como ya se hace con almacenamiento, plantillas e informes.
  - Se gana: Los ajustes abren con hasta cuatro consultas menos; se nota poco salvo en proyectos con muchas tareas.
  - Riesgo: bajo: los números son los mismos (un tipo propio solo lo usan tareas de su proyecto)
  - Prueba: leído, sin ejecutar

### Interfaz común

- **7-03** · `src/components/ui/Markdown.tsx:26-42 (usa src/components/ui/markdown-parts.tsx:12)` · coste S
  - Hoy: Cada vez que se repinta la pantalla de alrededor se vuelve a leer todo el Markdown, y además los enlaces y las imágenes se quitan y se crean de nuevo, porque markdownComponents(t) devuelve componentes nuevos cada vez. En los comentarios pasa con cada tecla (el texto que se escribe vive en TaskComments, junto a la lista).
  - Cambio: Envolver Markdown en memo() y guardar los componentes con useMemo(() => markdownComponents(t), [t]).
  - Se gana: Escribir un comentario en una tarea con muchos comentarios va fluido en móviles modestos, y las imágenes y los enlaces no se recrean en cada tecla.
  - Riesgo: bajo: el resultado depende solo del texto, el idioma y las opciones, que memo compara. En un visor que pase una función resolveUrl nueva en cada pintado no se gana ni se pierde nada
  - Prueba: ejecutado: 20 comentarios cortos en Chrome, repintado del bloque: 16 ms (47 ms con la CPU frenada ×4). Con memo, 0,1 ms y el enlace es el mismo elemento. El repintado por tecla en TaskComments, leído sin ejecutar

## 5. Código más simple (no se nota al usarlo) (34)

### Cuentas, acceso y administración

- **1-22** · `src/app/(app)/settings/ProfileSettings.tsx:260, 298, 401, 411 y 423` · coste S
  - Hoy: Cinco copias de lo mismo (cambiar en pantalla, guardar, volver atrás si falla). Ya se han separado: en unas, pulsar la opción activa no hace nada; en editor, tarjetas, tema y color vuelve a guardar y deja en Logs «Cambió el tema…» sin haber cambiado.
  - Cambio: Una sola función useChoice(inicial, guardar, aplicar) que no guarde si el valor es el mismo; el idioma puede usarla también.
  - Se gana: Menos registros falsos en Logs y un solo sitio donde arreglar.
  - Riesgo: bajo: mismo comportamiento al elegir otra opción; hay pruebas e2e de Mi perfil
  - Prueba: leído, sin ejecutar
- **1-23** · `src/lib/person-duties.ts:25` · coste S
  - Hoy: La condición «proyecto privado con esta persona como única activa» está escrita dos veces: aquí y en soloPrivateWhere (src/lib/user-delete.ts:32). El aviso y el borrado deben contar lo mismo: al cambiar una sin la otra, el aviso diría un número distinto.
  - Cambio: Exportar soloPrivateWhere y usarla en los dos sitios.
  - Se gana: El aviso antes de borrar o desactivar a alguien no puede separarse de lo que luego pasa.
  - Riesgo: bajo: hoy las dos condiciones son idénticas
  - Prueba: leído, sin ejecutar
- **1-24** · `src/lib/user-agent.ts:10` · coste S
  - Hoy: Dos funciones reconocen el navegador y el sistema con las mismas reglas escritas dos veces: esta (Dispositivos) y describeBrowser (src/lib/bug-report-core.ts:50, informes de error).
  - Cambio: Que describeBrowser use summarizeUserAgent y solo añada la versión.
  - Se gana: Un navegador nuevo se reconoce en los dos sitios con un solo cambio.
  - Riesgo: bajo: tests/bug-report.test.ts fija los textos; los casos raros (sin versión) hay que conservarlos
  - Prueba: leído, sin ejecutar
- **1-25** · `src/app/(app)/settings/SessionsSection.tsx:17` · coste S
  - Hoy: A la lista de sesiones abiertas se le manda la fecha de inicio de cada una (createdAt) y no se usa en ningún sitio.
  - Cambio: Quitar el campo del tipo, de la consulta y del envío (settings/page.tsx:94 y 165).
  - Se gana: Nada visible: algo menos de código y de datos enviados.
  - Riesgo: bajo: ningún uso en src, tests ni e2e
  - Prueba: leído, sin ejecutar

### Tareas, columnas y proyectos (servidor)

- **2-17** · `src/actions/tasks.ts:86` · coste S
  - Hoy: Lee el título y también el nombre de la columna, que ninguna de sus 9 llamadas usa. Además es una consulta aparte cuando makeEvergreen, archiveTask, addSubtask, addSubtasks y addComment acaban de leer esa misma tarea.
  - Cambio: Quitar la columna, y en esas cinco pedir title: true en loadTaskWithAccess.
  - Se gana: Nada que se vea; una consulta menos al archivar, comentar o añadir subtareas.
  - Riesgo: bajo: los textos salen iguales
  - Prueba: ejecutado: grep de taskLabel( en src/actions, las 9 llamadas usan solo .title; el resto, leído
- **2-18** · `src/actions/columns.ts:411` · coste S
  - Hoy: Vuelve a leer waitingDays (línea 416) cuando findColumn ya lo trae y lockColumnAsRead comprueba después que no ha cambiado.
  - Cambio: Usar column.waitingDays, como hacen setColumnWipLimit y setColumnRoutineTarget.
  - Se gana: Nada que se vea; una consulta y una línea menos.
  - Riesgo: bajo: el valor es el mismo y ya se comprueba con el candado
  - Prueba: leído, sin ejecutar
- **2-19** · `src/lib/undo.ts:246` · coste S
  - Hoy: La copia para deshacer de un adjunto y de un documento enlazado está escrita campo a campo en tres sitios, y la de un comentario en dos. Un campo nuevo que se olvide en uno se pierde al deshacer. Hoy están todos (comparado con schema.prisma; solo falta la clave de reintento, que no hace falta).
  - Cambio: Una función por tipo (attachmentRow, commentRow, linkRow) usada en todos.
  - Se gana: Menos riesgo de que «Deshacer» devuelva algo incompleto en el futuro.
  - Riesgo: bajo: mismos campos; lo cubren las pruebas de deshacer
  - Prueba: leído, sin ejecutar
- **2-20** · `src/lib/presence.ts:390` · coste S
  - Hoy: El parámetro projectId no lo usa nadie: solo la llama revokeUser, sin él, y la prueba también. Además ese camino está incompleto, porque no quita a la persona de las tareas abiertas de ese proyecto.
  - Cambio: Quitar el parámetro y sus tres condiciones.
  - Se gana: Nada que se vea; se evita que alguien use un camino a medias.
  - Riesgo: bajo: ninguna llamada lo pasa
  - Prueba: ejecutado: grep en src, tests, e2e y scripts

### Tablero y detalle de tarea (pantalla)

- **3-18** · `src/components/board/BulkTaskDialog.tsx:44` · coste M
  - Hoy: Los dos diálogos repiten unas 60 líneas: opciones del proyecto elegido, caché, carga, vuelta atrás si falla, refresco y columna perdida. Fallos de esta parte ya hubo que arreglarlos dos veces.
  - Cambio: Un gancho común useProjectForm(initialProject) con form, loading, selectProject y refreshForm; cada diálogo conserva su applyForm.
  - Se gana: Ninguno directo: un arreglo futuro vale para los dos.
  - Riesgo: medio: toca los dos diálogos de crear; hay pruebas e2e de ambos con selector de proyecto
  - Prueba: leído, sin ejecutar
- **3-19** · `src/components/board/Board.tsx:1128` · coste S
  - Hoy: La regla «¿coincide con el buscador y los filtros?» está escrita dos veces con el mismo contexto: si se cambia una y no la otra, el tablero y el aviso «la oculta el filtro» se contradicen. Y clientOptions repite boardClients (context.ts:105).
  - Cambio: Una función matches(task) en useCallback para las dos, y usar boardClients.
  - Se gana: Ninguno directo: menos riesgo al añadir filtros.
  - Riesgo: bajo: misma lógica
  - Prueba: leído, sin ejecutar
- **3-20** · `src/components/ui/useIsMobile.ts:8` · coste S
  - Hoy: El mismo gancho de matchMedia está copiado cinco veces (Board.tsx:200, ColumnView.tsx:479, ListView.tsx:27, TitleField.tsx:24 y useIsMobile); solo cambian la consulta y el valor en el servidor.
  - Cambio: useMediaQuery(consulta, valorServidor) en ui/ y que las cinco lo llamen.
  - Se gana: Ninguno directo: unas 50 líneas menos.
  - Riesgo: bajo: mismo código con parámetros
  - Prueba: leído, sin ejecutar
- **3-21** · `src/components/board/ColumnView.tsx:871` · coste S
  - Hoy: Son el mismo diálogo (texto, desplegable, guardar pintando antes, volver atrás si falla) escrito dos veces, unas 45 líneas cada uno.
  - Cambio: Un ColumnSelectDialog con título, texto, opciones, valor y guardar.
  - Se gana: Ninguno directo.
  - Riesgo: bajo: mismos textos y acciones
  - Prueba: leído, sin ejecutar
- **3-22** · `src/components/board/ReleaseDialog.tsx:203` · coste S
  - Hoy: La pregunta «Cambios sin guardar» con su control para no apilarla está copiada en los tres (askingClose, confirm, catch) y solo cambia el mensaje. Copiarla a mano es cómo KindsManager se quedó sin el aviso al recargar (3-07).
  - Cambio: useConfirmDiscard(dirty, mensaje), que además active useUnsavedChangesGuard.
  - Se gana: Los formularios avisan todos igual.
  - Riesgo: bajo: mismos textos
  - Prueba: leído, sin ejecutar

### Releases, importar, informes y textos

- **4-17** · `src/lib/report.ts:213` · coste S
  - Hoy: El informe calcula datos que el PDF no enseña: columns[].byType, columns[].overdue, people[].done, types[].done y kpis.archived. Para el último se hace una consulta más a la base en cada informe (contar las archivadas). byType y columns[].overdue no los usa nadie; kpis.archived, people[].done y types[].done, solo tests/report.test.ts.
  - Cambio: Quitar esos campos, archivedCount y su consulta, y ajustar las pruebas que los dan de entrada o los comparan (report, pdf-text y task-fields).
  - Se gana: Nada visible: una consulta menos por informe y menos código que mantener.
  - Riesgo: bajo: el PDF no los lee (grep en src, tests, e2e y scripts)
  - Prueba: leído, sin ejecutar (grep de los usos en report-pdf.tsx, report-build.ts y tests)
- **4-18** · `src/lib/release.ts:352` · coste S
  - Hoy: El cambio de una imagen de la aplicación por su fichero o por «[imagen: …]» está escrito dos veces en la misma función (líneas 362-369 y 381-391): sacar el identificador, la etiqueta sin barras y el texto final. Un arreglo en una parte puede no llegar a la otra.
  - Cambio: Una función interna appImage(alt, dest) que devuelve el texto o null, usada en los dos sitios. El espacio de delante y el salto de línea se quedan donde están.
  - Se gana: Nada visible: un arreglo futuro de las imágenes de la release vale para todos los casos.
  - Riesgo: bajo: el resultado es idéntico y lo cubren las pruebas de la descarga
  - Prueba: leído, sin ejecutar
- **4-19** · `src/actions/releases.ts:108` · coste S
  - Hoy: Son la misma función tres veces; solo cambia el campo que comparan (title, kindId, columnId).
  - Cambio: Una sola, changedCount(rows, expected, campo).
  - Se gana: Nada visible: menos código en el paso de generar la release.
  - Riesgo: bajo: función pura con las mismas entradas; los mensajes no cambian
  - Prueba: leído, sin ejecutar
- **4-20** · `src/app/api/projects/[projectId]/columns/[columnId]/plan/route.ts:11` · coste S
  - Hoy: Las tres rutas de PDF de una columna son el mismo código (permiso, cola llena, no encontrado, registro y descarga); solo cambian el generador, el parámetro «by» y dos textos. El trozo que convierte los errores de la cola se repite además en program/route.ts:62.
  - Cambio: Una función en lib/column-route.ts (columnPdfRoute) que recibe la acción, el generador, el texto del registro y los detalles; cada ruta queda en unas líneas.
  - Se gana: Nada visible: un cambio en los permisos o en los errores se hace una vez y vale para los tres PDF.
  - Riesgo: bajo: los textos del registro van fijos en cada ruta, para que la prueba de traducciones los siga encontrando
  - Prueba: leído, sin ejecutar (diff entre las rutas de week y plan)
- **4-21** · `src/app/api/projects/[projectId]/release-attachments/route.ts:158` · coste M
  - Hoy: Las dos descargas en ZIP repiten unas 25 líneas: hueco por persona con su 429, preparar el paquete soltando el hueco si falla, 404 si queda vacío y las mismas nueve cabeceras de respuesta.
  - Cambio: Llevar a la librería del ZIP las cabeceras (zipResponse) y el tramo «hueco + preparar + soltar»; el vale y el registro se quedan en cada ruta.
  - Se gana: Nada visible: las dos descargas se comportan siempre igual.
  - Riesgo: medio: el orden en que se suelta el hueco importa (si se suelta mal, esa persona no puede descargar otro ZIP); hay que pasar las pruebas de las dos rutas
  - Prueba: leído, sin ejecutar
- **4-22** · `src/lib/markdown-edit.ts:191` · coste S
  - Hoy: La opción «task» (casillas) no la usa ningún botón: DescriptionField.tsx solo llama con h2, h3, ul, ol y quote; el resto son dos pruebas. Además está mal: con «- [x] a / - [ ] b» seleccionado, repetirla desmarca todo en vez de quitar las casillas.
  - Cambio: Quitar «task» de LineFormat y de prefixFor con sus dos pruebas. O bien, si se quiere un botón «Casillas» en el editor de símbolos, arreglar primero esa comparación para que admita [x].
  - Se gana: Nada visible al quitarla. Con el botón, se podrían hacer listas de casillas sin escribir los corchetes.
  - Riesgo: bajo: ningún uso en src, e2e ni scripts
  - Prueba: ejecutado: v1.ts (8), «- [x] a / - [ ] b» → «- [ ] a / - [ ] b»
- **4-23** · `src/lib/foreign-import/create.ts:53` · coste S
  - Hoy: Al importar Trello o CSV se lee dos veces de la base el idioma de la misma persona (líneas 43 y 58).
  - Cambio: Que importForeignFile lo pase en opts; createProjectFromBoard lo busca solo si no viene (hoy lo llama así una prueba).
  - Se gana: Nada visible: una consulta menos por importación.
  - Riesgo: bajo: es el mismo valor
  - Prueba: leído, sin ejecutar

### Documentación, compartir y calendario

- **5-15** · `src/lib/share-out.ts:55` · coste S
  - Hoy: La regla «este enlace funciona» y la lista de columnas que necesita están escritas dos veces en revokeProjectShares y countActiveShares, y la lista, otras dos en purgeEndedShares. sameHash (share-out-core.ts:26) y safeEqualHex (calendar-feed-core.ts:36) son la misma función.
  - Cambio: Una constante con las columnas, una función isLiveShare(fila, ahora) y una sola comparación de huellas.
  - Se gana: Nada a la vista. Evita que el número que avisa Ajustes y los enlaces que se cortan de verdad lleguen a ser distintos si se cambia un sitio y no el otro.
  - Riesgo: bajo: mismo resultado; ya hay pruebas de «Compartir fuera»
  - Prueba: leído, sin ejecutar

### Avisos, copias de seguridad y sistema

- **6-17** · `src/lib/web-push-core.ts:207` · coste S
  - Hoy: Recorta el título y el texto del aviso push por unidades sueltas: si el corte cae en un emoji, lo parte y se ve un carácter roto. Ya existe ellipsize (lib/graphemes.ts), que es lo que usan email, Telegram y WhatsApp
  - Cambio: Usar ellipsize tras juntar los espacios y borrar el recorte propio
  - Se gana: Un recorte menos que mantener y ningún emoji partido en la pantalla del móvil
  - Riesgo: bajo: graphemes.ts no tiene dependencias; los límites son los mismos
  - Prueba: ejecutado: título de 198 letras con un emoji y más texto → termina en «a\ud83d…»
- **6-18** · `src/lib/notify.ts:764` · coste S
  - Hoy: Enviar «tras responder o aquí mismo» está escrito cuatro veces: deliverLater y, copiado, en notifyNoteMentions, notifyProjectsToTeam y notifyProjectPerson
  - Cambio: Que las tres llamen a deliverLater
  - Se gana: Un solo sitio que cambiar si cambia cómo se envían los avisos
  - Riesgo: bajo: el código es el mismo línea por línea
  - Prueba: leído, sin ejecutar (notify.ts:448-456, 683-691, 746-754 y 764-772)
- **6-19** · `src/lib/periodic-mail.ts:348` · coste S
  - Hoy: reportTooLargeMail y reportRejectedMail repiten el asunto, el texto y todo el HTML; solo cambian los párrafos
  - Cambio: Una función con los párrafos como dato y las dos llamándola
  - Se gana: Los dos correos se verán siempre igual y se corrigen una vez
  - Riesgo: bajo: el correo que sale es idéntico, se puede comprobar comparando el texto antes y después
  - Prueba: leído, sin ejecutar (periodic-mail.ts:348-386)
- **6-20** · `scripts/migrate.mjs:386` · coste S
  - Hoy: localMigrations y readLocalMigrations recorren la misma carpeta y calculan la misma huella dos veces en cada actualización; solo difieren en que una devuelve null y la otra lanza
  - Cambio: localMigrations = readLocalMigrations dentro de un try que devuelve null
  - Se gana: Imposible que la comprobación y la migración lean cosas distintas
  - Riesgo: bajo: mismo resultado; migrationsUpToDate ignora el campo de más
  - Prueba: leído, sin ejecutar (migrate.mjs:386-394 y 481-488)

### Interfaz común

- **7-15** · `src/components/ui/RichTextEditor.tsx:180-191 y 477-522; src/components/ui/MentionTextarea.tsx:129-140 y la lista del final` · coste M
  - Hoy: La búsqueda de personas y órdenes tras «@» y el dibujo de la lista (unas 40 líneas) están escritos dos veces, con los mismos arreglos y comentarios copiados. La propuesta 7-04 es justo un arreglo que solo llegó a una de las dos.
  - Cambio: Una función mentionOptions() y un componente <SuggestionsList>, junto a suggestionsPopup.ts.
  - Se gana: Las dos listas se comportan igual y un arreglo vale para ambas.
  - Riesgo: medio: es la escritura de todos los textos; hacerlo con las pruebas de menciones de los dos editores. Conviene junto a 7-04
  - Prueba: ejecutado: script de bloques repetidos (16 líneas seguidas iguales); revisado a mano
- **7-16** · `src/components/board/NewTaskDialog.tsx:608-624 y src/components/board/TaskDialog.tsx:1046-1060` · coste S
  - Hoy: Las mismas 14 líneas para leer una sola tarea en JSON, con sus tres avisos, en los dos diálogos.
  - Cambio: Una función readOneTask(text, opciones) que devuelva la tarea o el mensaje de error.
  - Se gana: Los mensajes no se separan con el tiempo.
  - Riesgo: bajo: función pura con las mismas entradas; las comprobaciones propias de cada diálogo se quedan
  - Prueba: ejecutado: script de bloques repetidos; revisado a mano
- **7-18** · `src/lib/share-core.ts:57-76 y src/lib/share-out-core.ts:83-101` · coste S
  - Hoy: La comparación del origen de la petición con la dirección de la app está copiada en las dos (unas 15 líneas) y otra vez, con más casos, en isSameOrigin (src/lib/request.ts:25).
  - Cambio: Una función pura originMatches(origin, host, appUrl) para las dos primeras; las reglas sobre las cabeceras que faltan se quedan en cada una, porque son distintas a propósito.
  - Se gana: Una comprobación delicada en un solo sitio.
  - Riesgo: medio: es una comprobación de acceso; no unificar la regla de «sin cabeceras» ni la de X-Forwarded-Host
  - Prueba: ejecutado: script de bloques repetidos; revisado a mano
- **7-19** · `src/lib/calendar-feed-core.ts:36, src/lib/share-out-core.ts:26, src/lib/two-factor-core.ts:68, src/app/api/auth/google/callback/route.ts:24` · coste S
  - Hoy: La misma comparación en tiempo constante, escrita cuatro veces con tres nombres.
  - Cambio: Una sola en un fichero pequeño. No tocar safeEqual de messaging-core.ts:164 ni las demás, que hacen otra cosa.
  - Se gana: Nada visible: menos sitios donde equivocarse.
  - Riesgo: bajo: las cuatro son equivalentes
  - Prueba: ejecutado: script de funciones repetidas; revisado a mano
- **7-20** · `src/lib/telegram.ts:128 y src/lib/upload-queue.ts:225` · coste S
  - Hoy: La misma espera interrumpible, copiada. En telegram.ts:141-142 hay además dos comentarios seguidos y el primero describe POLL_CONFIG_MAX_AGE_MS, que está más abajo.
  - Cambio: Exportar una sola (módulo sin dependencias, porque upload-queue va al navegador) y mover el comentario a su constante.
  - Se gana: Nada visible.
  - Riesgo: bajo: son idénticas
  - Prueba: ejecutado: script de bloques repetidos; revisado a mano
- **7-21** · `src/lib/task-json.ts:176 y src/lib/ai-plan.ts:79` · coste S
  - Hoy: Repiten a mano slugify (src/lib/search-accents.ts:19).
  - Cambio: Llamar a slugify y dejar en cada una solo el recorte y el valor por defecto.
  - Se gana: Los nombres de los ficheros descargados siguen una única regla.
  - Riesgo: bajo: folderSlug queda idéntico; tasksExportFileName solo cambiaría con marcas de escrituras no latinas dentro de un nombre
  - Prueba: ejecutado: con node, comparadas carácter a carácter hasta U+2FFE; difieren solo en marcas fuera de U+0300-036F
- **7-22** · `src/components/ReportButton.tsx:37, src/components/board/ProgramDialog.tsx:86, src/app/(app)/admin/settings/SettingsAdmin.tsx:61` · coste S
  - Hoy: El nombre del fichero que manda el servidor se saca con la misma expresión copiada; ya existe fileNameOf (src/components/board/columnDownload.ts:25).
  - Cambio: Exportar fileNameOf y usarla en los tres.
  - Se gana: Nada visible.
  - Riesgo: bajo: misma expresión (la de SettingsAdmin exige comillas y el servidor siempre las pone)
  - Prueba: ejecutado: grep en src; revisado a mano
- **7-23** · `src/lib/form-sections.ts:7, 9 y 16; src/lib/notify.ts:517; src/lib/upload-slots.ts:185; src/lib/retry-key.ts:16; src/lib/shutdown.ts:102; src/lib/transfer-jobs.ts:30; src/lib/undo.ts:81, 92 y 466; useDocTaskDialogs.tsx:32` · coste S
  - Hoy: Doce nombres se exportan y nadie los importa en src, tests, e2e ni scripts. FENCE_OPEN y FENCE_CLOSE no se usan ya en ningún sitio (fenceTracker lleva sus propias expresiones; solo los cita un comentario de release.ts:424); los otros diez, solo en su propio fichero.
  - Cambio: Borrar FENCE_OPEN y FENCE_CLOSE (y poner fenceTracker en el comentario de release.ts); a los otros diez, quitarles la palabra export.
  - Se gana: Nada visible: el código dice mejor qué es interno.
  - Riesgo: bajo: lo confirma el compilador
  - Prueba: ejecutado: script con el compilador de TypeScript (1.278 ficheros, 3.603 exports) y grep de cada nombre; descartados los que carga scripts/build-site.mjs
- **7-24** · `src/components/ImportProjectPanel.tsx:37 y 166` · coste S
  - Hoy: La referencia `input` se crea y se asigna, pero nadie la lee.
  - Cambio: Quitarla.
  - Se gana: Nada visible.
  - Riesgo: bajo
  - Prueba: ejecutado: grep en el fichero
