# Changelog

Historial de versiones de Pizarro. Fuente: `changelog.json`.

## v1.88.1 — 2026-12-25 08:06

La política de privacidad al día, lo retocado vuelve al recargar, buscar con cualquier letra europea e importar hojas de cálculo caseras

### Nuevas funcionalidades

- Antes de borrar tu cuenta, Mi perfil te ofrece exportar tus proyectos privados.
- El asistente de instalación propone la zona horaria del navegador y, si recargas, sigue por donde ibas.

### Mejoras

- Al recargar vuelven el texto retocado de «Generar release» y de «Generar plan de trabajo» y lo escrito en el buscador del tablero. Con una red muy lenta, lo que escribes antes de que la página termine de cargar tampoco se pierde.
- Buscar encuentra å, ø, š, ł, æ o ß aunque se escriban sin su signo.
- Importar: valen las hojas hechas a mano con «Nombre» y «Tarea», los importes como «99,90 €» y las casillas de Google Docs, y lo completado en Planner ya no entra como pendiente. Si el botón está apagado, dice qué falta.
- Renombrar un documento ya no rompe los enlaces de otros que lo citan por el nombre que tenía.
- «Esperando»: si te toca recordar varias tareas a la vez, llegan en un solo email.
- Soltar un archivo donde no se puede ya no lo abre en el navegador: un aviso dice dónde soltarlo.
- El calendario dice desde qué día faltan tareas cuando un mes tiene más de 1000, y el informe PDF, cuántas archivadas hay y que no las cuenta.
- Se lee mejor: el texto pequeño en gris tiene más contraste, los botones principales llevan borde con el alto contraste del sistema y el lector de pantalla anuncia lo que se borra en los ajustes del proyecto.
- Dos administradores a la vez: el icono de la app, el espacio de un proyecto y borrar un tipo de tarea avisan antes de pisar lo del otro.

### Correcciones

- Política de privacidad de fábrica: ya dice que Pizarro es de código disponible, y figuran los avisos por Telegram, WhatsApp y el navegador y todas las cookies. Si editaste ese texto, el tuyo no cambia: revísalo en Administración → Textos legales.
- Al borrar o desactivar una cuenta, las pestañas que tuviera abiertas van solas a la pantalla de acceso, y su nombre se quita también del historial de los proyectos importados.
- Deshacer la creación de una tarea pregunta antes si otra persona la había puesto en «Bloqueada por» de la suya. Deshacer un comentario recién enviado deja también de seguir la tarea.
- WhatsApp: si Meta rechaza el token, Integraciones lo sigue diciendo después de reiniciar el servidor.
- Copias: ya no se avisa de una copia «mucho más pequeña» solo porque el destino externo no contestó un momento.
- Pedir otra vez a alguien que cambie la contraseña avisa de que el enlace que ya tenía deja de valer.
- Móvil muy estrecho: la X de la tarea se queda arriba, junto al título.

### Cambios técnicos / DB

- Refuerzos de seguridad en Logs. Lo que se apunta con la base de datos caída se guarda en cuanto vuelve.
- `npm run doctor` dice qué falta y dónde ponerlo si no hay `DATABASE_URL`.
- Una migración que no borra nada: la columna ProjectDocument.previousNames.

## v1.88.0 — 2026-12-25 05:36

Una caza de fallos de seis horas: lo escrito no se pierde, el editor guarda bien el subrayado y las tablas, copias y correo que avisan de verdad, importar más completo y mejor en el móvil y con el teclado

### Nuevas funcionalidades

- Las descargas de adjuntos y documentos se reanudan donde estaban si se cortan.
- Teléfono: deslizar el dedo sobre una imagen ampliada pasa a la siguiente.
- Administración avisa cuando el reloj del servidor da un salto.
- Si falla la prueba de restauración de una copia, los administradores lo ven y reciben un email, con el motivo en claro.
- Importar tareas por CSV: se leen también el cliente y la fecha de inicio.

### Mejoras

- Lo escrito no se pierde: si caduca la sesión, se cae la red o el servidor se actualiza con algo a medias, la página espera. «Varias tareas» guarda borrador, y dos pestañas con la misma tarea no se pisan.
- Calendario y tablero: Ctrl+Z deshace los cambios uno a uno, mantenerlo pulsado deshace una sola cosa, y los avisos dicen cuántas tareas vuelven y qué cambió otra persona.
- Dos personas a la vez: ajustes, etiquetas, tipos, entregables, plantillas e informe semanal avisan antes de pisar lo que ha cambiado la otra.
- Importar: la vista previa dice lo que no va a entrar y al terminar se lee con calma. Los CSV de Trello, ClickUp, Planner, Jira y Todoist también valen en «Nuevo proyecto», y las etiquetas nuevas ya no se quedan en 30.
- Un proyecto importado conserva sus enlaces: apuntan a las tareas y los documentos de la copia. Las plantillas creadas desde un proyecto llevan los días de espera, el destino de Rutinas y las cabeceras del plan para IA.
- Pegar en una tarea: las listas de Word, Google Docs y Notas de Apple, los registros de error, los mensajes y las columnas de Excel entran como se ven.
- Solo con el teclado: las flechas abren los desplegables sin elegir, y el foco no se pierde al guardar, borrar o comentar. El lector de pantalla lee las preguntas enteras.
- Un doble clic por costumbre ya no cierra ni acepta el diálogo que acaba de abrir.
- Archivadas, Releases, Documentación y Novedades buscan las palabras en cualquier orden, y Logs encuentra sin tildes.
- Copias en la nube, correo, Telegram y WhatsApp: cuando algo falla, el aviso dice qué revisar.
- PDF: el plan de una persona enseña las tablas fila a fila, el de la semana dice la fecha de cada tarea de «Otras fechas» y el informe cuenta las terminadas ya archivadas.
- Teléfono: la cabecera respeta la muesca, los avisos no tapan el título con el teclado abierto y los nombres largos caben.

### Correcciones

- El subrayado de la barra del editor se ve subrayado (desde la v1.83.1 salía entre signos). También se guardan bien las negritas y los enlaces pegados a otro texto, las casillas vacías y las tablas pegadas.
- El resumen diario, el informe semanal y el aviso de copia atrasada ya no se repiten cada hora si el servidor de correo corta sin contestar.
- Copias: con el disco externo sin montar se avisa, en vez de guardarlas en el disco del sistema como si nada.
- La traducción automática del navegador ya no provoca «Algo ha fallado» al aceptar una invitación o usar el tablero.
- Un corte breve de la base de datos ya no cambia el tablero por una pantalla de error.
- Borrar una cuenta: ningún proyecto privado se queda sin nadie, y no quedan su nombre anterior ni su dirección en el informe.
- Informe semanal: se recuerdan todas las bajas, no solo la última.
- Rutinas: las tareas que ya estaban en la columna también vuelven a ella al terminarlas.
- Releases: la imagen de una nota se sigue viendo aunque se borre la tarea.
- Tablero: soltar una tarjeta sobre el título de su columna la pone la primera, y sobre el de otra, la última.
- Una fecha escrita con el año en dos cifras vale, y una a medias no borra la que había.

### Cambios técnicos / DB

- Refuerzos de seguridad en los textos con formato, en «Compartir fuera» y en Logs. Se recomienda actualizar.
- Tres migraciones que no borran nada: la función que apunta la columna de Rutinas y las columnas ReportSchedule.earlierUnsubscribed y ReleaseAttachment.sourceId.

## v1.87.0 — 2026-12-24 14:13

Los cambios de otra persona se ven al momento, el aviso de una tarea asignada espera 20 segundos, importar CSV con coste y horas, y copias que explican sus fallos

### Nuevas funcionalidades

- Las subtareas que añade, marca, ordena o borra otra persona se ven al momento en la tarea abierta, sin perder lo que estés escribiendo.
- Quien pierde el acceso a un proyecto lo sabe al momento en cualquier página, y puede copiar lo que estaba escribiendo.
- Importar tareas por CSV: se leen también el coste y las horas estimadas y reales.
- Pegar una lista de Word u Outlook entra como lista de verdad, con sus niveles.

### Mejoras

- El aviso y el email de «te han asignado una tarea» salen a los 20 segundos: si se corrige antes, no llega nada. Al deshacer la asignación después, el aviso sin leer se retira.
- Los emails de avisos que fallan por algo pasajero se reintentan aunque el servidor se reinicie.
- Se guarda como borrador lo que dejas a medias al añadir una subtarea o editar un comentario.
- Deshacer la creación de una tarea dice cuántas subtareas y comentarios de otras personas se van con ella.
- Ajustes del proyecto: si otra persona cambia a la vez el nombre o la descripción, eliges con cuál te quedas. Quitar a alguien del proyecto pregunta siempre antes.
- Calendario, «Mis tareas» y Releases se ponen al día al volver a la pestaña.
- Teléfono y tableta: el botón «atrás» cierra el desplegable abierto, las subtareas y los botones de los comentarios se aciertan mejor con el dedo, y se ven los botones de editar y borrar.
- Importar: funcionan los CSV de Excel que empiezan por «sep=;», las tareas ya terminadas de Asana y Linear no entran como pendientes, y se dice qué datos pierde una fila que pasa a subtarea.
- Exportar un proyecto: el archivo ocupa mucho menos.
- Los diálogos de una columna («Asignación a persona», «Tipo por defecto», «Destino de la siguiente aparición») y el de nuevo usuario no pierden lo escrito si falla el guardado o los cierras sin querer.
- Al borrar un adjunto se avisa si la descripción o un comentario aún lo citan.
- Cuando el coste, las horas o la zona horaria no valen, el mensaje enseña cómo escribirlos.
- Teclado y lector de pantalla: al archivar una tarea el foco pasa a la de al lado, y las casillas de una descripción y el tablero del móvil tienen nombre.
- Copias de seguridad: si la carpeta no se puede escribir o el destino externo está lleno, se dice en claro y con qué hacer, también en «Última copia».

### Correcciones

- Una instalación recién hecha ya no avisa de «Copia atrasada» antes de poder hacer la primera copia.
- Calendario: soltar una tarea de varios días fuera de la cuadrícula la deja como estaba, y una que ya no existe desaparece al moverla.
- «Compartir fuera»: una descarga cortada solo cuenta en el límite por hora lo que se envió.
- Guardar una plantilla con tipos o etiquetas repetidos o de más dice cuáles sobran.
- Textos que se cortaban en pantallas estrechas: barra de selección, Novedades y «Proyectos existentes».

### Cambios técnicos / DB

- Dos migraciones que solo añaden: la tabla PendingAssignedNotice y la columna Notification.emailRetryAt.
- mysql2, que viene con la herramienta de Prisma y Pizarro no usa (va con PostgreSQL), sube a una versión sin avisos de seguridad.

## v1.86.1 — 2026-12-24 06:05

Guardar con Ctrl+Intro ya no borra texto, deshacer respeta lo que cambió otra persona, mejor en el móvil e instalación más clara

### Mejoras

- Deshacer pregunta siempre que otra persona haya cambiado lo mismo después, también desde el botón de los avisos y desde el calendario, y dice qué no ha podido volver.
- Móvil: los avisos salen por encima del teclado, se ve más texto al escribir una nota, los menús se cierran al girar y nada queda debajo de la muesca con el teléfono en horizontal.
- Móvil: cada botón pequeño tiene su propia zona de toque; antes, el borde de «Duplicar» abría «Borrar».
- Con la letra grande del teléfono se leen el título de la tarea y el nombre del proyecto, y con el contraste alto del sistema se distingue lo elegido.
- Mejor contraste de los textos secundarios en Verde bosque y Siena y de las etiquetas en modo oscuro.
- Con el teclado: el foco ya no se pierde al borrar o renombrar subtareas, descartar cambios o cerrar un diálogo, y «Varias tareas» se crean con Ctrl+Intro.
- Alt+R sin tarjetas en la próxima release dice qué falta, y la lista de atajos (?) incluye los del calendario.
- Instalación: una APP_URL sin https://, en mayúsculas o entre comillas se corrige al arrancar y se dice en el log. Una DATABASE_URL mal copiada, una base de otra aplicación o un usuario sin permiso se explican al momento.
- Las variables de sí o no valen también escritas «TRUE», «1» o entre comillas, y el diagnóstico señala las que no se entienden.
- Los emails declaran su idioma, para que un lector de pantalla los lea con la voz que toca.

### Correcciones

- Editor con barra: guardar con Ctrl+Intro ya no borra el texto seleccionado ni quita una tabla, y lo que escribes tras pegar una tabla va detrás.
- Deshacer ya no pisa un cambio que otra persona hizo a la vez en una tarea, una columna, un comentario o la plantilla del proyecto.
- «Nueva tarea» junto a otra tarea o a un documento: recargar o cerrar la pestaña con algo escrito avisa.
- Mantener pulsado Intro ya no repite la acción en las filas siguientes de Archivadas o Avisos.
- Móvil: un doble toque en «Crear tarea» no abre otra, y deslizar de lado en el tablero no vuelve a la página anterior.
- Vista Lista: solo se desplaza la lista, no la página entera.
- Con UPLOAD_DIR vacía, con espacios o entre comillas, los adjuntos ya no se guardan en una carpeta que se borra al actualizar.
- Ajustes del proyecto: guardar solo la descripción ya no devuelve el nombre que otra persona acababa de cambiar.
- Importar: una subtarea «Incomplete» o «En curso» ya no llega como hecha, y los bloques de código de Jira llegan enteros.
- Release y plan de trabajo para IA: una línea horizontal o un título subrayado ya no dejan el resto dentro de un bloque de código.
- El resumen diario sale aunque el reloj del servidor haya estado adelantado.
- Google: volver a conectar la cuenta en otra pestaña ya no deja la conexión borrada.
- Quitar a alguien de un proyecto o borrar varias tareas a la vez que otra persona despliega o mueve tarjetas ya no da error.
- Pedir acceso dos veces seguidas ya no repite los avisos.
- Un comentario de solo caracteres invisibles ya no se publica vacío.
- En inglés, varios textos que salían en español.
- Copias de seguridad: con dos instalaciones de Pizarro en el mismo PostgreSQL, la prueba mensual de una ya no interrumpe la de la otra.
- Refuerzos de seguridad importantes en el acceso y los permisos. Se recomienda actualizar cuanto antes.

### Cambios técnicos / DB

- Sin migraciones.
- npm start comprueba los secretos y DATABASE_URL igual que el contenedor. SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD siguen las mismas reglas que el asistente.
- AUTH_GOOGLE_ONLY, COOKIE_SECURE y las demás variables de sí o no que antes se ignoraban por cómo estaban escritas ahora se aplican: revísalas si las tienes puestas.

## v1.86.0 — 2026-12-23 15:05

Etiquetas sin repetidas en mayúsculas, tareas archivadas con todos sus datos, mejores importaciones, lo escrito no se pierde y muchos arreglos cuando varias personas trabajan a la vez

### Nuevas funcionalidades

- Archivadas: al abrir una tarea se ven su responsable, fechas, etiquetas, enlace y campos sin tener que restaurarla.
- Un proyecto ya no puede tener dos etiquetas que solo cambien en mayúsculas («Urgente» y «urgente»). Al importar o pegar tareas se usa la que ya existe. Las parejas que hubiera se conservan.
- Documentación: las tareas creadas junto al visor se abren en la última columna que has usado en el proyecto, y una nota editada dice cuándo se cambió.

### Mejoras

- Archivar una tarea con algo sin guardar pregunta antes, borrar una subtarea ofrece «Deshacer» y renombrar sin conexión ofrece «Copiar tu texto».
- Al recargar o cerrar con archivos pendientes de subir, Pizarro avisa. Los documentos que fallan se pueden reintentar.
- Los textos demasiado largos de plantillas y textos legales ya no se recortan sin avisar: sale el recuento y no se guarda hasta que quepan.
- Importar de Trello, Jira, Asana, ClickUp y CSV: se entienden más fechas, prioridades y nombres de columna, llegan las subtareas de Asana, la descripción de Jira conserva enlaces y listas, y se avisa de las fechas de Trello marcadas como cumplidas y de las columnas del CSV que no se han leído.
- Exportar o importar un proyecto: si se corta la conexión o caduca la sesión, la pantalla lo dice en vez de quedarse parada.
- Editor con barra: la lista de «@» acompaña al texto al desplazar, y una tabla copiada en Pizarro se pega con su formato y sus enlaces.
- «Bloqueada por» enseña antes las tareas sin terminar y dice cuántas más hay.
- Tras iniciar sesión se abre la página a la que ibas también si la sesión se cerró desde otro sitio o si Google falla.
- Administración → Integraciones: quitar el secreto de Google o desactivar Google o el envío de emails pide confirmación. Al cambiar el email de otra persona se dice que se avisará a la dirección antigua.
- Los botones «Copiar» funcionan también en instalaciones sin https.
- Escribir un comentario en una tarea con muchos es más fluido, y el calendario y los ajustes del proyecto piden menos datos al abrirse.
- Más mensajes que dicen qué ha pasado y qué hacer: carpetas soltadas, archivos que ya no están, enlace de Telegram caducado, límite de envíos por hora o lista de archivadas que no carga.

### Correcciones

- Dos personas a la vez: guardar solo cambia lo que has tocado, sin pisar lo que otra persona acaba de cambiar en tareas, columnas, miembros, tipos, etiquetas o ajustes.
- Un doble clic o un reintento tras perder la conexión ya no crea dos veces lo mismo.
- Deshacer el borrado de una tarea la devuelve con su historial, sus seguidores y sus avisos, y avisa si su columna ya no existe.
- Terminar o archivar una tarea que se repite: si la siguiente no se puede crear, se reintenta y, si no hay forma, se avisa.
- Avisos de fecha límite: si corriges la fecha a los pocos minutos, la buena también llega por email y mensajería.
- El resumen diario ya no repite al día siguiente lo ocurrido durante el envío, y el informe semanal no se pierde si el servidor se reinicia mientras lo prepara.
- Copias de seguridad: una hecha con el reloj del servidor adelantado ya no cuenta como la última, y un fichero dañado se detecta en la prueba mensual y lo repone la copia siguiente.
- Un corte breve de la base de datos ya no deja parados el correo programado, las copias ni Telegram, y una conexión que se queda sin respuesta se cierra y se abre otra.
- Calendario suscrito: los cambios llegan a Outlook y Apple, y salen el nombre actual de la columna y los enlaces con paréntesis enteros.
- Informe PDF: los totales cuentan todas las tareas, el 100 % sale solo si está todo hecho y las fechas usan la zona horaria de la instalación.
- Programa en PDF: una celda con más texto del que cabe en una página sale entera.
- Importar un CSV: las subtareas con estado «Hecho» llegan marcadas, y cada subtarea va con su tarea aunque se llamen igual.
- Plan de trabajo para IA y release: un bloque de código dentro de una lista ya no se traga el resto del texto.
- Abrir la descripción con Intro ya no añade una línea en blanco.
- Compartir fuera: un comentario que no se puede guardar vuelve escrito, con el motivo, y un enlace nuevo ya no nace revocado.
- Google Docs: si Google rechaza el permiso antes de que caduque, se renueva solo.
- Una imagen muy alta se guarda como imagen, y una con puntos en el nombre se descarga con el nombre entero.
- «Recargar» del aviso de versión nueva funciona con un diálogo abierto.
- WhatsApp: cambiar de número sin que el código pueda salir ya no te deja sin avisos en el de antes.
- Refuerzos de seguridad en las cuentas y en el editor. Se recomienda actualizar.

### Cambios técnicos / DB

- Sin migraciones.
- Los permisos y límites se comprueban con el proyecto bloqueado, en el momento de escribir.
- Menos consultas al archivar, comentar, abrir los ajustes de un proyecto y generar el informe PDF.

## v1.85.0 — 2026-12-23 05:33

Compartir en tu último proyecto y columna, selección con Mayús+clic, un borrador por tarea, actualizaciones y copias más seguras, y casi 70 arreglos

### Nuevas funcionalidades

- Compartir → Pizarro abre «Nueva tarea» en el último proyecto que has usado, también si fue en otro dispositivo, y en la columna en la que creaste tu última tarea en ese proyecto. Al elegir otro proyecto, se propone su última columna. Una columna de «Compartir fuera» no se propone sola.
- En el tablero, Mayús+clic selecciona todas las tarjetas desde la última marcada hasta la pulsada, dentro de la misma columna.
- Al quitar de un proyecto, desactivar o borrar a una persona, Pizarro dice antes qué columnas de «Asignación a persona» e informes semanales dejarán de funcionar.

### Mejoras

- Adjuntos: los botones son «Archivo» y «Cámara», en ese orden, al crear una tarea y en su detalle. En Chrome de Android (131 o posterior), «Archivo» y «Subir archivos» van directamente a los archivos, sin preguntar antes por la cámara.
- Borradores: cada tarea guarda el suyo, también si escribes en varias seguidas.
- Pegar una captura en la descripción sin conexión: al volver la red se puede reintentar sin pegarla otra vez.
- Alt+↑ y Alt+↓ con el buscador o un filtro puesto mueven la tarjeta entre las que se ven.
- Archivadas: las menciones se buscan por el nombre actual de la persona, tal como se leen.
- Al abrir demasiados tableros a la vez, la pestaña que se queda sin cambios al momento lo dice.
- Una release demasiado larga pregunta antes de abrir el editor: puedes elegir menos tareas o abrirla para recortarla.
- Emails: los avisos que fallan por un problema pasajero del servidor de correo se reintentan una vez.
- Correo, Telegram y Google: cuando el servicio falla, tarda o está mal configurado, el mensaje dice qué ha pasado y qué revisar.
- Copias de seguridad: las que necesitan una clave anterior salen marcadas, y un destino externo que no contesta ya no frena la copia local.
- Restaurar desde la terminal: admite el nombre de la copia tal como sale en la lista, sigue con los demás ficheros si uno falta o está dañado y explica los fallos de base de datos, clave y disco lleno.
- Asistente de instalación en el idioma del navegador desde el primer paso, y plantillas de proyecto incluidas en inglés cuando la cuenta está en inglés.
- Instalador: avisa si ya hay otra instalación en el servidor, si faltan las claves de unos datos que ya existen o si se da una IP en vez de un dominio. Mientras Pizarro arranca, la página lo dice y se recarga sola.
- Mi perfil → Email: como mucho cinco cambios al día. Licencia: «Quitar registro» pide confirmación.

### Correcciones

- Actualizar una instalación conserva los ficheros añadidos en deploy/ (por ejemplo, compose.override.yml) y aplica la configuración nueva de Caddy; la tuya queda guardada aparte.
- Una actualización cortada a medias o con el disco lleno se recupera sola en el arranque siguiente, sin dejar la app parada.
- Editor con barra: editar o pegar un texto con títulos, tablas, bloques de código, comentarios o etiquetas HTML ya no los borra ni los estropea.
- Un borrador ya no se pierde al recargar una tarea abierta por enlace, al abrir la de otro aviso o al volver a ella antes de que cargue.
- «Cerrar sin guardar» mientras se sube un adjunto pregunta antes, y una tarea que se archiva a mitad de la subida no recibe el archivo.
- Deshacer cambios de columnas o de tareas repetidas que después ha tocado otra persona avisa antes, y rehacer ya no deja repeticiones duplicadas.
- Soltar una tarjeta en el hueco de debajo de la última la deja al final de la columna, también en el móvil.
- Release: volver a generarla tras el despliegue de otra persona ya no se queda bloqueada, el cambio de código de un tipo se detecta antes de desplegar y el ZIP de adjuntos avisa si falta alguno.
- Importar: un CSV con unas comillas sin cerrar da error en vez de juntar filas, los archivos con caracteres no válidos dicen por qué se rechazan y el resumen avisa si el informe semanal cambia de destinatario. Exportar avisa de los adjuntos que faltan.
- Coste: admite «1.234,56» y «1,234.56».
- En el móvil, una dirección larga en una subtarea o una tabla ancha en la descripción ya no desplazan toda la tarea de lado.
- Aprobar y rechazar a la vez la misma petición de acceso ya no da las dos por buenas.
- Un enlace no permitido en una descripción se lee como texto.
- «Comprar licencia» lleva al precio en getpizarro.com.
- Historial y Logs en inglés: los tipos de tarea de serie salen traducidos.
- Refuerzos de seguridad. Se recomienda actualizar.

### Cambios técnicos / DB

- Tres migraciones que solo añaden: índice de búsqueda en Logs, clave de reintento de los adjuntos y última columna usada por persona y proyecto.
- La búsqueda en Logs usa un índice: con 200.000 registros, de unos 150 ms a 2 ms por consulta.
- Las copias comprueban que los ficheros que anuncian siguen en el almacén.

## v1.84.0 — 2026-12-10 18:41

Selección con Mayús+flechas, descripción antes que los adjuntos en la release, editor más cómodo al soltar archivos y al hacer clic a la derecha, y tres vueltas de caza de fallos

### Nuevas funcionalidades

- En el tablero, con el foco en una tarjeta, Mayús+↓ y Mayús+↑ amplían la selección a la tarjeta de abajo o de arriba de su columna (al volver hacia la de partida, la selección se reduce; se puede mantener la tecla pulsada). La barra de selección anuncia cuántas hay al lector de pantalla.

### Mejoras

- Release: la descripción de cada tarea va antes que su línea «Adjuntos:».
- Editor con barra: un clic en el hueco a la derecha de una línea, hasta el borde de la caja, pone el cursor al final de esa línea (también en listas y citas).
- Al arrastrar archivos que solo se adjuntan sobre la descripción, la caja ya no muestra la línea de inserción moviéndose por el texto; sigue saliendo con texto y con imágenes que se insertan en la descripción.
- Panel «Siempre en la release» o «Siempre en el plan»: con el teclado, el resaltado rodea toda la fila de la tarea y el Tab siguiente va a su interruptor de cadencia.
- Una release o un plan para IA de más de 200.000 caracteres desactiva «Marcar como desplegado» o «Guardar en Documentación» y dice cuántos caracteres tiene y cuántos caben; al recortar el texto, con cualquiera de los dos editores, se vuelve a activar.
- Administración → Plantillas de proyecto: cerrar el editor, ir atrás o recargar con cambios sin guardar pregunta antes; si falta un nombre (columna, tipo, cabecera, pie o etiqueta) o un plazo no es válido, «Guardar» dice cuál y lleva el cursor a ese campo.
- Logs: editar un usuario dice qué cambió (sin la dirección de email), las acciones que no cambian nada dicen por qué y los envíos repetidos tras un corte de red salen como «Envío repetido…»; ya no queda «OK» en esos casos.
- La web pública de «Compartir fuera» muestra las tablas de la descripción con bordes, y en el móvil se desplazan de lado.

### Correcciones

- Guardar un plan para IA, importar tareas o publicar el programa del curso cuando la conexión se corta justo antes de la respuesta ya no deja duplicados al volver a pulsar; y si el plan se guarda pero las tareas no se pueden mover, sale un solo aviso.
- Release y plan para IA: los títulos con «<Algo>», «__init__», «*» o acentos graves se ven igual que en la tarjeta (antes desaparecían trozos o salían con formato).
- Release y plan para IA: un bloque de código sin cerrar dentro de una lista se cierra con su sangría y ya no se traga los adjuntos, las tareas siguientes ni el pie; «```js» ya no cuenta como cierre, y la descarga .md/.txt convierte bien las imágenes de las tareas siguientes.
- «Varias tareas» y pegar varias subtareas: una línea con solo caracteres invisibles (copiados de una web o un documento) ya no hace fallar todo el lote.
- «Mover a…» la columna en la que ya están todas las tarjetas seleccionadas ya no avisa de «0 tareas movidas» ni borra la selección.
- Alt+D con la fecha que la tarea ya tenía (o «Sin fecha» sin fecha) solo cierra el panel: no deja un cambio en Logs ni un paso de deshacer vacío.
- Editor de tipos de tarea: con cambios sin guardar, un segundo Atrás del navegador tras «Seguir editando» ya no sale de la página.
- Documentación: al cerrar un documento abierto desde un enlace, la dirección ya no lo conserva (al recargar no se reabría el que no tocaba), y con Adelante se vuelve a abrir.
- «Descargar adjuntos» ya no avisa de un error de conexión cuando el ZIP sí se descargó.
- Los códigos de release de 6 o 7 cifras (tras importar un proyecto con muchas releases) se aceptan al desplegar con adjuntos y al bajar el ZIP.

### Cambios técnicos / DB

- Migración nueva que solo añade: ProjectDocument.clientRequestId (único) para la clave de reintento del plan y del programa; Importar usa la de Task.
- Los ids de fila que no son texto (null, números, listas) se rechazan como «no encontrado» en vez de llegar a la base como «Error inesperado».
- Las consultas que hace un diálogo al abrirse ya no se anotan en Logs cuando salen bien; borrar una tarea adjunta hace una consulta menos.
- Tres vueltas de caza de fallos (persona usuaria, administración, programación y ataque) con la app en marcha; sin fallos de seguridad. Cifras de e2e/README.md al día (3890 comprobaciones).

## v1.83.2 — 2026-12-06 13:23

Ajustes del proyecto sin saltos al guardar tras un enlace con otro nombre de pestaña y Logs que describen lo que antes salía como «OK»

### Mejoras

- Administración → Logs describe lo que antes salía solo como «OK»: tipos de tarea (crear, editar, mover, borrar y activar o desactivar un general en el proyecto), plantillas de release y del plan para IA (las tuyas y las del proyecto), calendario suscrito, avisos marcados como leídos, verificación en dos pasos, cambio de contraseña o de email, borrar un proyecto, copias de seguridad, Telegram y WhatsApp de prueba y los envíos repetidos al crear una tarea o un comentario.

### Correcciones

- Ajustes del proyecto abiertos con otro nombre de la pestaña en la dirección (por ejemplo «?tab=board» o «?tab=tipos»): al guardar algo, como un tipo de tarea nuevo, la página ya no salta arriba del todo ni se recarga entera. Lo mismo en Mi perfil.

### Cambios técnicos / DB

- La pestaña con otro nombre se corrige en la dirección con el enrutador de Next (antes con history.replaceState, y el siguiente refresco no casaba con la página guardada).
- Comprobadas en Linux todas las pruebas: unitarias, con base de datos, la build de producción con su PDF de prueba y las 43 suites e2e, incluida la de instalación.
- Cifras de e2e/README.md al día (3734 comprobaciones).

## v1.83.1 — 2026-12-06 00:41

Fecha de la tarjeta que se guarda al hacer clic fuera, avisos de comentarios de fuera con su autor y dependencias al día

### Mejoras

- En Mi perfil, la verificación en dos pasos de los miembros explica que también se pide al entrar con Google.
- Copias de seguridad: sin destino externo, la última prueba de restauración ya no dice «Ficheros comprobados en los destinos: 0, y 0…».

### Correcciones

- Con Alt+D en una tarjeta, una fecha escrita con el teclado se guarda también al hacer clic fuera del recuadro (antes se perdía).
- Deshacer o borrar un comentario hecho desde la web de «Compartir fuera» ya no deja su aviso como «Alguien ha comentado…»: sigue diciendo quién fue.

### Cambios técnicos / DB

- Dependencias al día (Dependabot #119): @react-pdf/renderer 4.9.2 (pdfkit 0.21, fontkit 3), TipTap 3.35.1, lucide-react 1.83 y tipos.
- El worker de los PDF empaqueta las fuentes estándar de pdfkit 0.21 y la tabla de unicode-properties 2 (antes la leía de un fichero que no estaba), y la build comprueba que genera un PDF desde una carpeta aislada.
- Avisos de seguridad de las herramientas de desarrollo (no van en la app): cross-spawn 7.1.1 y minimatch 11.0.10.

## v1.83.0 — 2026-12-05 00:57

Rehacer un despliegue deshecho, archivos soltados en la tarea elegida con dos abiertas, fechas escritas que se guardan con Intro y una pasada de revisión en móvil y escritorio

### Nuevas funcionalidades

- Rehacer el despliegue de una release que se había deshecho la devuelve tal como estaba (título, texto, tareas y adjuntos); si entretanto otra release ha tomado su número, no se rehace y se avisa.
- Con dos tareas abiertas lado a lado, un archivo arrastrado se adjunta a la tarea sobre la que se suelta; el aviso «Suelta para adjuntar» sale solo encima de ella.

### Mejoras

- Una fecha límite escrita con el teclado se guarda al pulsar Intro o al salir del campo, no a medio escribir; la elegida en el calendario, al momento.
- El recuadro para soltar archivos en una columna llega hasta el pie (o hasta «Siempre en la release»), haya scroll o no.
- En escritorio, «Seguir» y «Copiar enlace» van en la misma fila del detalle.
- Barra de desplazamiento más fina, con su hueco reservado en las columnas: aparecer o no ya no cambia cómo se parten los títulos de las tarjetas.
- El historial de la tarea enseña las fechas límite como las demás fechas («6 dic 2026»).
- Fuera de un proyecto, el menú «Releases» sale según el último proyecto abierto.
- Archivadas carga más rápido y se pueden restaurar varias seguidas sin esperar.
- Textos en singular cuando hay una sola tarea, y «Seguir editando» en las preguntas de descartar cambios.
- Botones pequeños (quitar un archivo, borrar la búsqueda) más fáciles de pulsar en el móvil.
- En Tipos de tarea, cerrar la edición con cambios (Escape, Cancelar o fuera) pregunta antes de descartarlos.
- Borrar un tipo sin tareas ya no pide elegir un tipo de destino.
- Textos legales avisa antes de salir con cambios sin guardar.
- «Deshacer» de archivar varias tareas dice cuáles («Archivó 2 tareas: «A», «B»»).
- La web de «Compartir fuera» de una columna vacía dice «Web publicada, sin tareas» en vez de «Se han publicado 0 tareas».

### Correcciones

- El resumen diario por correo ya no deja fuera las tareas que vencen hoy cuando hay cientos de vencidas.
- Exportar e importar un proyecto conserva si una nota toma el nombre de su primera línea.
- Exportar ya no cuenta las notas de Documentación como adjuntos.
- Pasar un proyecto a privado sin más miembros pide una confirmación clara.
- «Descartar cambios» en las plantillas del proyecto ya no deja la página a medias.
- La creación de una tarea nueva sin archivos ya no enseña «Subidos 0 de 0».
- Entrar con Google ya no se salta la verificación en dos pasos de quien la tiene activada.
- El calendario suscrito actualiza la serie de una tarea que se repite y está vencida (algunos Outlook la seguían enseñando en la fecha vieja).
- Logs anota con su nombre real (.webp) las imágenes vistas o descargadas desde la web de «Compartir fuera».

### Cambios técnicos / DB

- Pruebas más estables (exportación con autovacuum, resumen diario a última hora).
- PostgreSQL en Docker en el puerto 5433 para el trabajo en local (docs/handoff/LOCAL.md).
- Dependencias al día: 14 actualizaciones menores, la imagen de PostgreSQL del despliegue y minimatch 11.0.7 en la herramienta de revisión de código (aviso de seguridad; no va en la app).

## v1.82.1 — 2026-11-30 00:09

Abrir una tarea cambiando la dirección a mano, columnas que se reordenan sin tocar las archivadas, tipos generales sin desvelar los privados y comillas inglesas en inglés

### Mejoras

- Cambiar a mano el «#task=» de la dirección del navegador abre esa tarea, también si había otra abierta.
- Reordenar tarjetas en una columna con muchas tareas archivadas es más rápido: las archivadas ya no se renumeran.
- En inglés, los textos y el historial de versiones usan las comillas inglesas “…” en vez de «…».

### Correcciones

- Un administrador ya no puede deducir si un proyecto privado ajeno tiene un tipo de tarea con cierto nombre: puede crear el tipo general y, en ese proyecto, queda oculto para que no haya dos con el mismo nombre.

### Cambios técnicos / DB

- Documento de arreglos y desarrollos futuros (docs/FUTURO.md).

## v1.82.0 — 2026-11-29 18:12

Búsqueda rápida en Archivadas, base de datos afinada para discos SSD, copias más ligeras, peticiones de acceso sin insistir y nombres siempre visibles

### Mejoras

- La búsqueda en Archivadas responde enseguida también con miles de tareas archivadas (con 20.000, de unos 240 ms a unos 15 ms).
- Las listas grandes del tablero cargan más rápido: Pizarro ajusta sus conexiones con la base de datos a los discos SSD actuales.
- Las copias de seguridad ya no incluyen el registro de actividad (Logs) ni el historial de «Deshacer»: pesan mucho menos y se hacen antes. Al restaurar, Logs empieza vacío y no hay nada que deshacer.
- Pedir acceso a un proyecto: como mucho 3 peticiones por hora, y si te la rechazan y vuelves a pedirla antes de 24 h, sale en «Avisos» sin volver a avisar a los miembros.

### Correcciones

- Un nombre o título hecho solo de espacios o caracteres invisibles (como «⠀» o «ㅤ») ya no se acepta, y se quitan los caracteres que invierten el sentido de lectura (con ellos un nombre podía hacerse pasar por otro). También al importar.

### Cambios técnicos / DB

- Índice trigram parcial de los títulos de las archivadas y búsqueda en dos pasos (las 500 más recientes y, si no bastan, el índice).
- `random_page_cost=1.1` en el pool de conexiones de la app, sin tocar el servidor de PostgreSQL.
- Peticiones de acceso rechazadas conservadas con su fecha (`rejectedAt`).

## v1.81.1 — 2026-11-29 00:36

Revisión y caza de bugs en 5 vueltas: trabajo a la vez sin pisarse, datos raros, subidas cortadas, tareas diarias tras un despliegue, foco al cerrar una tarea

### Mejoras

- Al cerrar una tarea con Esc, la X o «Cerrar sin guardar», el foco vuelve a su tarjeta (para seguir con el teclado).
- Una imagen muy grande (más de 30 megapíxeles) adjuntada a una tarea se reduce en el navegador y tiene miniatura, como en Documentación.

### Correcciones

- Una subida que el usuario corta (se va la red, cierra la pestaña) ya no queda como error en Logs ni en la salud del sistema.
- Un resumen diario que el servidor de correo rechaza para siempre ya no se reintenta cada hora: un solo aviso al día en Logs.
- Una tarea diaria de mantenimiento cortada por un despliegue se repite en la pasada siguiente en vez de esperar 23 horas.
- Pedir acceso a un proyecto privado ya no deja su nombre a la vista de los administradores en Logs, no hace que quien pide aparezca como presente en ese tablero y no refresca los tableros de sus miembros.
- «Cerrar sin guardar» ya no deshace lo que otra persona cambió después en la misma tarea (fecha, columna, responsable, etiquetas, subtareas…).
- Dos personas reordenando subtareas a la vez ya no las dejan empatadas en un orden que cambia solo.
- Mover una tarjeta mientras otra persona hace un cambio en bloque ya no puede acabar en «Error inesperado» (interbloqueo): se pide recargar.
- Si una acción falla después de guardarse, las demás pestañas se ponen al día igualmente.
- Un carácter invisible no válido (NUL) en cualquier texto, o una fecha fuera de rango, da un mensaje claro en vez de «Error inesperado».
- La zona horaria «Africa/Asmera» funciona en las tareas de fondo; el servidor ya no acepta zonas como «+01:00».
- Importar tareas desde un CSV de una sola columna llamada «Título» (o title, name…) crea una tarea por fila.
- Las fechas de «Nueva tarea», «Varias tareas» y «Entregable» limitan el año entre 1900 y 2999.
- Subir un adjunto sin red muestra «Sin conexión: no se ha guardado» en vez de «Failed to fetch».
- Restaurar una copia de seguridad con una fila muy grande (por ejemplo, una descripción enorme) ya no tarda minutos: se leía de forma muy ineficiente.

### Cambios técnicos / DB

- Prueba de copias tras restaurar con el espacio libre fijo (fallaba según el orden en la Release).
- Pruebas: el calendario del móvil en la e2e de auditoría ya no falla los días 29 a 31.
- La prueba de restaurar copias se quedaba colgada en paralelo según el orden: la causa era esa lectura (`splitLines`), y la prueba ya no lanza la CLI de Prisma con `spawnSync`.

## v1.81.0 — 2026-11-28 21:52

La tarea abierta en la dirección, avisos de las peticiones de acceso, imagen sin la herramienta de Prisma

### Nuevas funcionalidades

- Al abrir una tarea, la dirección del navegador lleva «#task=…»: se puede copiar de la barra, recargar sin perderla, y Atrás/Adelante la cierran y la vuelven a abrir. Sin sesión, al entrar vuelves a esa tarea.
- Avisos de las peticiones de acceso: quienes pueden aprobar reciben un aviso en la app, por email al momento (con «Avisos de administración / importantes») y en sus dispositivos; quien pidió recibe un aviso cuando se lo dan. Al aprobar o rechazar, el aviso desaparece para todos.

### Mejoras

- La imagen de Docker ya no lleva la herramienta de Prisma: unos 144 MB menos. El arranque crea la base de datos si aún no existe.

### Cambios técnicos / DB

- Borrada la columna User.noteMentionEmail (sin uso desde la v1.79).
- NotificationType.ACCESS_REQUEST se escribe ya (excerpt «approved» para el aviso a quien pidió).
- Una migración fallida (P3009) se resuelve con una sentencia SQL (INSTALL §8.1); ya no existe PIZARRO_MIGRATOR.

## v1.80.0 — 2026-11-28 17:47

Una URL por tarea y pedir acceso a un proyecto, sin duplicados al reintentar, migrador propio, «Cerrar sin guardar», revisión y caza de bugs

### Nuevas funcionalidades

- Una URL por tarea: «Copiar enlace» en el detalle copia el enlace de la tarea, que abre su tablero con ella abierta para editarla; Ctrl+clic o clic central en una tarjeta la abre en otra pestaña.
- Pedir acceso: quien abre el enlace de un proyecto en el que no está ve «No tienes acceso a este proyecto» (sin datos del proyecto) con «Pedir acceso»; los miembros del proyecto (y, en los de equipo, los administradores) lo ven con un bocadillo ámbar junto a «Avisos» y lo aprueban o rechazan arriba en «Avisos».

### Mejoras

- Crear una tarea o comentar con la conexión cortada justo al enviar ya no duplica al reintentar.
- Al crear una tarea en el ordenador, la vista se acerca a su tarjeta con un destello; si un filtro la oculta, el aviso lo dice.
- El botón «Deshacer todo» del detalle pasa a llamarse «Cerrar sin guardar» («No guardar» si no cabe).
- Arranque: las migraciones se aplican con un migrador propio, más rápido y sin la herramienta de Prisma (que se queda una versión más como reserva).

### Correcciones

- «Varias tareas»: dos líneas con el mismo título pueden tener cada una su tipo.

### Cambios técnicos / DB

- Tabla ProjectAccessRequest y valor ACCESS_REQUEST de NotificationType (se escribirá en la v1.81).
- Columnas Task.clientRequestId y TaskComment.clientRequestId (únicas) para reconocer un envío repetido.
- noteMentionEmail fuera del esquema; la columna se borra en la v1.81 (expandir y contraer).
- PIZARRO_MIGRATOR=prisma fuerza la CLI de Prisma en esta versión.

## v1.79.1 — 2026-11-28 15:36

Pestaña Avisos más armoniosa, menú del móvil con borde, borrado de tareas sin choques, revisión y caza de bugs

### Mejoras

- Mi perfil → Avisos: las tarjetas de email, de este dispositivo y de Telegram/WhatsApp usan los mismos textos, el mismo orden de casillas y el mismo botón «Guardar»; la ayuda de «Probar» va a su lado y la lista de dispositivos queda separada.
- Móvil: el menú lateral tiene un borde discreto y, en modo oscuro, el fondo de detrás se oscurece más, para que no se mezcle con la página.
- Exportar «Sin adjuntos» avisa de que tampoco van las imágenes de descripciones, comentarios, releases y notas.
- «Probar» los avisos push solo prueba este dispositivo (ya no hay prueba a todos).
- Si otra persona (u otra pestaña) manda a la papelera la nota que tienes abierta, se avisa y lo escrito queda guardado en el navegador para recuperarlo al restaurarla.
- Exportar un proyecto enorme se rechaza al momento (con la sugerencia de «Solo el tablero») en vez de cargarlo todo en memoria.

### Correcciones

- Borrar tareas a la vez que otra persona las mueve ya no puede dar un error raro: se espera a que termine.
- Un comentario: lo que escribes mientras se envía el anterior ya no se borra al terminar el envío.
- Calendario: «Mes anterior/siguiente» en los extremos (enero de 2000, diciembre de 2100) ya no salta al mes actual.
- Importar un proyecto: las plantillas de cabecera y pie se ajustan a los topes de la aplicación (20 por tipo, nombres de 60) con aviso, y un número de release desmesurado se rechaza.

### Cambios técnicos / DB

- Cabecera Permissions-Policy sin cámara (la app no la usa; «Hacer foto» abre la cámara del sistema); el micrófono se mantiene para el dictado por voz.
- Límites de ritmo para crear, guardar y buscar notas (el editor reintenta solo).
- La limpieza diaria de ficheros huérfanos saca los ids de las entradas de deshacer en la base, sin cargar sus datos en memoria.

## v1.79.0 — 2026-11-28 13:34

Avisos por email más simples, avisos push que se prueban en este dispositivo y se renuevan solos, icono de silueta, revisión y caza de bugs

### Nuevas funcionalidades

- Mi perfil → Avisos → «Avisos por email» más simple: una casilla principal; una casilla de avisos de administración o importantes (siempre al momento); y los emails sobre proyectos («Menciones en tareas y notas», «Cuando me asignan una tarea», «Cambios de fecha límite y recordatorios», «Comentarios y respuestas en tareas que sigo») con «Frecuencia de los emails»: al momento o resumen diario.

### Mejoras

- Avisos en el dispositivo: «Probar» prueba solo este dispositivo y solo si está activado; si algo falla al activarlos, se dice qué y, en Windows y macOS, dónde mirar los permisos del sistema; textos más cortos; icono de silueta en la barra de estado de Android y vibración corta; la suscripción se renueva sola si el navegador la cambia.
- El resumen diario trae ahora también las menciones en tareas y los cambios de fecha y recordatorios, y solo los comentarios de tareas que sigues (sin repetir los que ya salen en menciones).
- Si el servidor estuvo parado el día del informe semanal, sale al día siguiente desde la hora elegida (si no cambiaste el horario).
- Una «Nueva nota» que se cierra sin escribir nada se descarta sola; los borradores locales de notas se borran al cerrar sesión.
- Móvil: el botón Atrás cierra el menú; con el teclado abierto se ocultan los botones flotantes de crear; «Recordar este dispositivo» conserva su marca si te equivocas de código.
- El primer administrador tiene 30 minutos para configurar el segundo paso; nadie puede agotar a otra persona el «¿Olvidaste tu contraseña?».

### Correcciones

- Rutinas: si su columna destino pasa a terminada o a Rutinas, deja de ser destino (con deshacer) y la siguiente aparición no nace ya hecha.
- Editar una tarea que otra persona acaba de archivar da un aviso en vez de cambiarla.
- Logs: crear un documento de Google, borrar o restablecer plantillas, recuperar las de serie y quitar adjuntos de una release dicen qué se hizo.

### Cambios técnicos / DB

- Migración que solo añade: User.emailNotices y User.notifyAdminEmail (User.noteMentionEmail deja de leerse).
- Notas: la cuota se comprueba al cruzar cada 64 KB, no en cada guardado; HEAD y 304 sin leer el texto.
- Logs: las categorías del filtro son fijas (sin recorrer la tabla).
- Ruta /api/push/renew para la renovación desde el service worker (mismo origen, sesión y solo la suscripción propia de esa sesión).

## v1.78.0 — 2026-11-27 23:09

Avisos en el dispositivo: notificaciones push del navegador y del móvil, gratis y sin configurar nada

### Nuevas funcionalidades

- Avisos en el dispositivo: notificaciones push del navegador y del móvil, gratis y sin configurar nada. Se activan en Mi perfil → Avisos → «Avisos en este dispositivo» (con la lista de dispositivos, «Quitar» y «Probar»), con sus propios tipos de aviso (por defecto menciones —también en notas—, asignaciones y fechas o «Esperando») y como mucho 30 por hora. Llevan solo quién y qué tarea o nota y el proyecto. En iPhone y iPad, con Pizarro instalado en la pantalla de inicio (iOS 16.4 o posterior).

### Mejoras

- Los avisos de un dispositivo van con su sesión: se cortan al cerrar sesión, al cerrarla desde otro dispositivo, al cambiar la contraseña o al caducar.

### Cambios técnicos / DB

- Web Push sin dependencias nuevas (VAPID y cifrado aes128gcm con node:crypto); claves de la instalación cifradas con ENCRYPTION_KEY y cubiertas por rotate-keys; solo se envía a los servicios push de Google, Mozilla, Apple y Microsoft, sin redirecciones y con 5 s como mucho.
- Pruebas del informe semanal que fallaban según la hora del día (pasadas las 22:00).

## v1.77.0 — 2026-11-27 21:16

Menciones en notas de Documentación con aviso (campana y email a elegir) y título automático de las notas

### Nuevas funcionalidades

- Mencionar a alguien con @ en una nota de Documentación le avisa en la campana (al pulsarlo se abre la nota). Por email lo decide cada persona en Mi perfil → Avisos: al momento, en el resumen diario o no.
- Las notas nuevas toman como título su primera línea mientras nadie las renombre.

### Cambios técnicos / DB

- Retirados el anexo docs/handoff/CHROME-R69.md (sus pendientes pasan a PRUEBAS-CHROME) y el nombre de prueba bh48a (ahora tests/db/name-spaces.test.ts).

## v1.76.0 — 2026-11-27 18:01

Notas generales en Documentación, «¿Descartar el texto?» al importar, pasar a privado dice quién conserva el acceso y plan por persona más ligero

### Nuevas funcionalidades

- Documentación: notas generales escritas en la app («Nueva nota») con el editor de las descripciones (formato, imágenes y menciones), guardado automático, aviso si cambian a la vez en otra pestaña o por otra persona, búsqueda en su texto y la opción de fijarlas arriba en «Notas generales» (también cualquier otro documento). Van a la papelera, se descargan como .md, entran en las copias y en la exportación del proyecto (también «Sin adjuntos»).

### Mejoras

- Importar tareas: al cerrar con un texto del que no se lee ninguna tarea, pregunta «¿Descartar el texto?» en vez de «Hay tareas sin importar».
- Pasar a privado un proyecto de equipo: la confirmación nombra a quienes mantienen el acceso (sus miembros, entre ellos quien lo creó, y tú).

### Cambios técnicos / DB

- PDF del plan por persona: las subtareas pendientes se leen con tope en la base (las 15 que salen y su número), no todas.
- Una imagen de Documentación pintada en una descripción ya no cuenta como descarga en Logs, y sus referencias se mantienen al exportar e importar.

## v1.75.1 — 2026-11-27 15:44

Revisión y caza de bugs: tope diario de WhatsApp, tablero en vivo con menos recargas, sesiones cerradas al restaurar una copia y arreglos de deshacer, avisos y arranque

### Nuevas funcionalidades

- WhatsApp: tope diario de avisos para toda la instalación (200 por defecto, configurable en Administración → Integraciones, que muestra «Hoy: N de M»). Al llegar, los avisos siguen en la app y en los demás canales.

### Mejoras

- Tablero en vivo: con la conexión al día ya no se recarga entero cada 15 minutos ni al volver a la ventana (una recarga de seguridad cada hora); si se pierde un aviso, se pone al día en el acto.
- Restaurar una copia cierra todas las sesiones: una sesión cerrada o una contraseña cambiada después de la copia no revive.
- Con más de 500 tarjetas seleccionadas, mover, archivar o borrar avisa antes («Como mucho 500 tarjetas a la vez») en vez de fallar con «Datos no válidos».
- «Mi perfil» y el calendario cargan antes (menos consultas seguidas).
- Como mucho 2 PDF a la vez por persona: una sola cuenta ya no llena la cola de todos.
- Buscar releases con 1 o 2 letras mira solo el título (es más rápido).
- Logs: los entregables (crear, cambiar, mover, borrar) dicen qué se hizo; «Compartir fuera» dice «(1 tarea)».
- En Mac, los atajos de la barra de formato salen con ⌘ y ⇧; «Espacio» traducido en la ayuda de atajos.

### Correcciones

- Borrar una tarea repetida y deshacerlo ya no duplica su siguiente aparición; archivar una repetida ya terminada no la vuelve a crear si se borró.
- Deshacer el borrado de una columna «En producción» o «Siguiente salto» cuando otra ya tiene ese rol: vuelve «Sin rol» en vez de fallar (y nunca pasa de 30 columnas).
- Los avisos de «Exportación lista» y «Proyecto importado» llegan aunque falle la red un momento.
- Un aviso del tablero en vivo ya no se pierde si se oculta la pestaña justo al llegar.
- Una plantilla de serie con un plazo de «Asignación a persona» o un límite WIP cambiados cuenta como modificada (no se pierde al actualizarla).
- El proyecto de ejemplo ya no reaparece al reiniciar si se borraron todos los proyectos.
- En el visor de imágenes, Tab ya no se escapa a lo de debajo.

### Cambios técnicos / DB

- Docker: al pasar a la base con el rol de la aplicación, también las funciones (una migración ya no falla con «must be owner of function»); el apagado durante las migraciones deja terminar el paso en curso.
- `npm start` se para con un aviso si faltan migraciones por aplicar.
- Seguridad: los tokens de las URL no llegan a los detalles de Logs; las cabeceras internas que mande el navegador se borran en todas las rutas; Caddy no registra el secreto del webhook de Telegram.
- Copias externas: sin nada que subir no se abre conexión a la base; la limpieza diaria de ficheros sin usar no revisa uno a uno los que sí se usan.

## v1.75.0 — 2026-11-27 12:08

Aviso al revocar un enlace de «Compartir fuera», historial desde el número de versión, «Varias tareas» siempre a mano, «Casa y familia» sin Persona 1/2, releases y plan que esperan sus datos, revisión y caza de bugs

### Nuevas funcionalidades

- «Compartir fuera»: si otra persona revoca el enlace de tu web, te llega un aviso (campana y, con los avisos de menciones activados, email, Telegram o WhatsApp).

### Mejoras

- «Historial de versiones» se abre pulsando el número de versión del pie del menú (sale del menú).
- Con una tarea abierta, «Varias tareas» sigue a mano encima del fondo, como «Nueva tarea», y abre «Varias tareas» al lado.
- «Casa y familia» ya no trae las etiquetas «Persona 1» y «Persona 2» (para repartir por personas está «Organizar por personas»).
- Web de fuera: pulsar una imagen de la descripción la abre en otra pestaña en vez de descargarla.
- Abrir una tarea con muchos comentarios, y la web de fuera, leen solo los comentarios que se enseñan.

### Correcciones

- «Generar release» espera a saber el número de la release (y avisa con «Reintentar» si no llega): las notas ya no salen sin «R{n}».
- «Generar plan de trabajo» espera a tus plantillas: ya no salen dos cabeceras al cambiarla.
- El enlace «Releases» del menú se pone al día tras aplicar una plantilla.
- Web de fuera: una descarga que no se sirve (fichero ausente o tope de bytes) no gasta el cupo de descargas.

### Cambios técnicos / DB

- Se borra la columna ColumnShare.generatedByName (en desuso desde la v1.73).
- «Releases» del menú: una sola consulta, en paralelo y compartida con el tablero; el tablero solo precarga el diálogo de release si se usa.

## v1.74.0 — 2026-11-27 09:28

Quien crea un proyecto es miembro, Releases solo donde se usan, columna nueva antes de «Hecho», web de fuera con tope de bytes y miniatura que abre la imagen, CI más rápida, limpieza de código

### Nuevas funcionalidades

- «Organizar por personas» también desde la tarjeta de bienvenida de un proyecto nuevo de «Casa y familia».
- Web de «Compartir fuera»: pulsar la miniatura de una imagen la abre en otra pestaña (el nombre la sigue descargando).

### Mejoras

- Quien crea un proyecto (también de equipo) o lo importa queda como su miembro.
- «Releases» en el menú y «Release con selección» solo en proyectos con columna «Siguiente salto» o con alguna release.
- «Añadir columna» pone la nueva justo antes de la primera columna terminada («Hecho»).
- Web de fuera: «Cambiar fecha» no deja elegir una fecha anterior al inicio y dice «La fecha no ha cambiado.» si no cambia; si un comentario falla, pide copiar el texto.
- Web de fuera: tope de 2 GB servidos por enlace y hora, además de las 300 descargas.
- Release .md y .txt: las imágenes de la descripción no se repiten en «Adjuntos:».
- «Importar tareas» pregunta antes de cerrar con tareas sin importar.
- La prueba mensual de restauración solo comprueba el archivo si no hay disco para restaurar entera.
- Errores de importar un proyecto, y el aviso de cambiar la contraseña, en el idioma de cada persona.

### Correcciones

- Un aviso cuya tarea o proyecto se borró dice «Esa tarea ya no existe.» o «El proyecto ya no existe.» al pulsarlo.
- Asistente /setup: «Atrás» tras un error al terminar ya no lo borra.

### Cambios técnicos / DB

- Nuevo tipo de aviso SHARE_REVOKED (aún sin usar: la v1.75 avisará a quien generó la web).
- ColumnShare.generatedByName sale del esquema (la columna se borra en la v1.75).
- Retirado código sin uso: parseProfileTab, listProjectDocuments/listTrashedDocuments, exports de htmlTableToMarkdown y runBoot.
- CI: PostgreSQL de pruebas sin fsync y 4 procesos en las pruebas con base.

## v1.73.1 — 2026-11-27 04:51

Revisión operativa y caza de bugs: Ctrl+Z sin doble recarga, móvil sin zoom, exportar con imágenes de releases, concurrencia y avisos de deshacer con lo hecho desde fuera

### Mejoras

- «Varias tareas» pregunta antes de cerrar si hay texto escrito, en vez de perder la lista sin avisar.
- En el móvil, el iPhone ya no amplía la página al tocar un campo, y la web de «Compartir fuera» no se sale de la pantalla con tablas, bloques de código o nombres largos.
- Al deshacer (Ctrl+Z), el aviso también cuenta lo que se hizo desde «Compartir fuera», incluidos los comentarios de fuera.
- La página «Dejar de recibir estos emails» sale en el idioma de la persona.
- En Administración, si una tarea diaria falla, se ve cuándo falló y se reintenta en la pasada siguiente.
- «Mis tareas» dice «Columna:» en la pastilla de la columna, y el calendario explica la raya roja de las tareas vencidas.
- Ajustes → Visibilidad se maneja bien con teclado y lector de pantalla.

### Correcciones

- Ctrl+Z y rehacer recargaban el tablero dos veces; ahora una.
- Un doble clic en «Comentar» en la web de fuera publicaba el comentario dos veces.
- Exportar e importar un proyecto ya conserva las imágenes del histórico de releases.
- Al importar, un tipo propio con el nombre de un tipo general entra como «Nombre (2)» con aviso, y sus columnas y tareas lo conservan.
- «Mover a…» ya no mueve una tarea que otra persona acaba de archivar.
- Si dos personas cambiaban las etiquetas de una tarea casi a la vez, se perdía la de una.
- «Aplicar plantilla» ya no se queda bloqueada si a la vez alguien usa «Mover a…».
- «Nueva tarea» ya no quita un prefijo que escribió la persona al cambiar de tipo.
- Los clics rápidos en la caducidad de «Compartir fuera» ya no desordenan lo guardado.
- El título del detalle ya no encoge al editarlo en el móvil.
- Una imagen pegada en medio de un párrafo ya no deja espacios sobrantes en los bordes.

### Cambios técnicos / DB

- Imagen Docker más pequeña (static y public ya no se copian dos veces) y restauración de la copia con el rol de la aplicación, explicada en INSTALL.

## v1.73.0 — 2026-11-27 01:15

Compartir fuera más claro (diálogo, pie, quién revocó, web con autor y miniaturas), imágenes pegadas como bloque propio, «Guardar y cerrar», avisos informativos, arreglos de Nueva tarea, Deshacer, Miembros y plantillas, y npm start con menos memoria

### Nuevas funcionalidades

- «Compartir fuera» más claro: el diálogo de la web enseña la dirección destacada (un clic la copia) con «Copiar», «Abrir» y «Enviar por email», dice qué puede hacer quien tenga el enlace y deja «Revocar enlace» aparte, con confirmación.
- En «Compartir fuera», el pie avisa con «Hay cambios sin publicar» cuando entran o salen tareas de la columna, y cualquier miembro del proyecto puede revocar el enlace: el globo, el pie y el diálogo dicen quién lo revocó y cuándo.
- La web de fuera dice «Compartida por <nombre> desde Pizarro», enseña una miniatura de los adjuntos que son imagen y muestra el aviso de cada acción en la tarjeta de su tarea.

### Mejoras

- El pie de «Compartir fuera» se acorta: un aviso breve, el botón «Link» con el mismo color que «Actualizar web» y la caducidad como botón con reloj que cambia entre 7 días, 1 mes y 3 meses.
- Una columna vacía no genera web («No hay tareas en…»), y con un enlace activo se puede actualizar vacía para despublicar.
- La web de fuera no muestra los apartados vacíos de la plantilla, enseña las imágenes de la descripción como bloque y, si el enlace está revocado, dice que la lista ya no está disponible.
- Una imagen pegada o soltada en la descripción queda en su propio párrafo, y en el plan para IA y en la Release (.md y .txt) va en su propia línea; en la Release apunta al fichero del ZIP de adjuntos.
- El botón del pie del detalle pasa a «Guardar y cerrar» (con poco ancho, «Guardar»).
- «Nueva tarea» ya no pone el prefijo del tipo en el título cuando el tipo viene solo de «el último usado».
- El aviso «Solo se puede deshacer el último cambio» sale como información (neutro, 6 s) y no en rojo.
- En Ajustes → Miembros, la nota dice dónde está el botón del enlace de invitación.
- El aviso ámbar de «La descripción guardada ha cambiado» sale en vivo también cuando el cambio viene de otra pestaña tuya.
- `npm start` (sin Docker) libera unos 170 MB de memoria tras el arranque.

### Correcciones

- El «Deshacer» de un aviso propio ya no falla porque lo último de la pila venga de la web de fuera.
- «Descartar cambios» del aviso «Cambios sin guardar» de Mi perfil → Plantillas y de Ajustes del proyecto ya funciona.
- Al quitar a un miembro desaparece su recuadro de invitación.
- La errata «lo que necesitas de mí» de la plantilla del tipo «Respuesta» se corrige si nadie la había cambiado.
- Las descargas y aperturas de la web de fuera aparecen en Logs con «(fuera)».
- Las tareas terminadas ya no cuentan como quitadas de «Compartir fuera».

### Cambios técnicos / DB

- Dos migraciones: `20261204100000_compartir_fuera_revocado_por` (quién revocó) y `20261204110000_respuesta_errata`.
- `ColumnShare.generatedByName` ya no se escribe ni se lee (se quitará en la v1.74).
- Las tareas de arranque de `npm start` corren en un proceso hijo aparte.

## v1.72.0 — 2026-11-25 20:14

Columna «Compartir fuera» con una web sin cuenta para proveedores y clientes, imágenes pegadas dentro de la descripción, avisos con «Deshacer» que no confunden, guía de Railway en una sola página con ayuda de una IA, plan para IA más corto, imagen más ligera, y revisión y caza de bugs

### Nuevas funcionalidades

- Columna «Compartir fuera»: sus tareas se publican en una web sin cuenta para alguien de fuera (un proveedor, un cliente), que puede marcarlas como hechas, cambiar la fecha, comentar y descargar los adjuntos. La activa un administrador en cada proyecto; el enlace caduca tras 7 días, 1 mes o 3 meses sin uso, no aparece en buscadores y se puede revocar.
- Una imagen pegada o soltada en la descripción mientras se edita se adjunta y además se inserta en el texto donde está el cursor; guardar espera a que termine de subirse.

### Mejoras

- Al llegar un aviso nuevo con «Deshacer», el de los anteriores se apaga, y con el ratón o el teclado encima los avisos no se cierran ni se mueven.
- Mover una columna con Alt+flechas deja un solo aviso que dice junto a qué columna queda.
- «Organizar por personas» crea las columnas antes de «Hecho» y el aviso nombra a cada persona; en «Casa y familia», «Planificación semanal» sale la primera en «Rol de la columna».
- «Generar plan» pasa a «Descargar plan (PDF)» y avisa al terminar; los botones de columna apagados dicen el motivo debajo.
- Plan de trabajo para IA más corto (hasta una cuarta parte menos de texto): «Depende de: la tarea N», la prioridad y las etiquetas comunes una sola vez, y las imágenes de la descripción con su ruta dentro del ZIP.
- Una sola guía para instalar en Railway, más corta, con qué hacer si falla y un texto para que una IA del navegador haga la instalación pidiéndote los inicios de sesión.
- El aviso del cambio de tipo dice si la plantilla de la descripción se aplica o se quita, y el botón del pie dice «Deshacer todo» siempre que cabe.
- Verificación en dos pasos: «Volver a iniciar sesión» y «Reenviar código» centrados y subrayados; la invitación pendiente dice cuándo se envió y que vale 72 horas.
- Resumen diario: «Asignadas a ti» solo con lo que sigue siendo tuyo y con todas las tareas de un lote.

### Correcciones

- Un cambio de otra persona mientras escribes la descripción ya no recarga el editor ni pierde lo escrito.
- Un bloque de código que acaba en una línea vacía, con sangría o con otro bloque dentro ya no cambia al guardarlo.
- El menú «PDF de la semana» se abre bajo su botón también en ventanas muy anchas.
- El «Deshacer» de «Descripción borrada» y de «Cambios descartados» deshace eso y no otra cosa.
- Descargar un PDF de columna con la sesión caducada muestra el aviso de sesión con «Iniciar sesión».
- Ya no llega el aviso de cambio de fecha de una tarea que se ha terminado mientras tanto.
- Las imágenes de una descripción ya no se registran como descargas en Logs.

### Cambios técnicos / DB

- Los scripts de dist/ comparten código (24,5 → 7 MB) y la imagen Docker reutiliza la instalación de dependencias entre versiones.
- npm test funciona aunque NODE_OPTIONS traiga --max-old-space-size.
- Retirados la redirección /admin/types, las anclas antiguas de Ajustes y los iconos PNG sin uso.
- Dependencias: lucide-react 1.74.0, marked 18.2.1 y nodemailer 10.6.0.

## v1.71.0 — 2026-11-25 12:33

Arranque más rápido, pruebas con base de datos antes de publicar, «Organizar por personas» solo con quien trabaja en el proyecto, topes de emails que no bloquean a nadie, el esqueleto correcto al ir a Releases, menos memoria y consultas en el servidor, plan para IA más corto con adjuntos, y revisión y caza de bugs

### Mejoras

- «Organizar por personas» en un proyecto de equipo crea columnas solo para sus miembros y para los administradores que lo tienen en «Proyectos en los que trabajo».
- Al mover varias tarjetas a una columna «Asignación a persona», el aviso dice cuántas se movieron y cuántas se asignaron («5 tarjetas movidas · 2 asignadas a Ana»).
- Plan de trabajo para IA con adjuntos: una imagen pegada en la descripción ya no se repite en «Adjuntos» y, con varios adjuntos, la carpeta se escribe una vez (menos texto para la IA).
- En Railway, el arranque y el diagnóstico avisan si falta RAILWAY_DEPLOYMENT_DRAINING_SECONDS (sin ella se corta lo que está a medias en cada despliegue).

### Correcciones

- Al ir a Releases justo después de cambiar de proyecto, con la red lenta, sale el esqueleto de carga de Releases y no el del tablero.
- Si el cambio de tipo en el detalle no se guarda (sin conexión, sesión caducada), el título y la descripción vuelven a los de antes junto con el tipo.
- La descripción ya no se abre sola en edición al volver a la pestaña después de guardarla con el teclado.
- Mover una columna con Alt+flechas deshace solo las columnas que cambió, no lo que otra persona movió después; y las columnas ya no saltan si llegan cambios mientras arrastras una cabecera.
- «Más roles…» vuelve a salir plegado cada vez que se abre el menú de la columna.
- Si el código de verificación por email no se puede enviar por el tope, la pantalla de verificación lo dice en vez de asegurar que se ha enviado.

### Cambios técnicos / DB

- El arranque no lanza Prisma si la base ya tiene todas las migraciones aplicadas: unos segundos menos sin servicio en cada despliegue.
- La publicación de una versión pasa también las pruebas con base de datos antes de crear la imagen.
- Los hilos que comprueban las contraseñas se cierran tras 90 s sin uso (unos 13 MB menos cada uno) y el tablero ya no lee las plantillas del plan para IA.
- «¿Olvidaste tu contraseña?» y los códigos de verificación por email tienen topes contra el envío masivo que no bloquean a nadie (el primer email del día y los pedidos desde un dispositivo conocido siempre salen); los topes de invitaciones, avisos, informes y Telegram ya no se pueden vaciar inundando el servidor.

## v1.70.0 — 2026-11-25 01:11

Columnas que se mueven arrastrando su cabecera, roles según la plantilla, «Organizar por personas», orden de los proyectos a elegir, aviso al asignar con Deshacer, historial del cambio de tipo, «Bloquea a» y volver, Logs con un solo periodo, plantillas de serie con tipo por defecto, pruebas con base de datos en cada PR, y revisión y caza de bugs

### Nuevas funcionalidades

- Las columnas se reordenan arrastrando su cabecera (o con Alt+← / Alt+→ con el foco en su nombre), con un solo paso de deshacer.
- El submenú «Rol de la columna» enseña primero los roles que encajan con la plantilla del proyecto; el resto, tras «Más roles…».
- «Organizar por personas» en los proyectos de Casa y familia: una columna «Asignación a persona» por cada persona, de una vez.
- Orden de los proyectos a elegir en Mi perfil: usados recientemente (de serie) o alfabético.
- Al entrar una tarjeta en una columna «Asignación a persona», aviso «Asignada a X · vence el …» con «Deshacer»; al asignar la columna se propone el nombre de la persona.
- El historial de la tarea dice qué subtareas quitó y añadió un cambio de tipo.
- «Bloquea a» en la tarea que bloquea y «← Volver a…» al abrir una tarea enlazada.
- Aviso antes de perder una plantilla a medio editar al cambiar de pestaña, irse a otra página, recargar o cerrar.

### Mejoras

- El aviso del cambio de tipo cuenta bien las subtareas añadidas y quitadas y dice si se aplicó la plantilla de la descripción; los avisos con «Deshacer» duran 10 s y el texto tras deshacer es más natural.
- Detalle de la tarea: «Descartar cambios» se llama ahora «Deshacer todo»; al guardar la descripción el foco se queda en ella y la columna no salta.
- «Varias tareas» pone la descripción de plantilla de cada tipo y avisa de la persona de una columna de asignación.
- Logs: un solo «Periodo» (con «Personalizado…») que usan la lista y el CSV; fechas en el idioma de la interfaz; el email de un acceso fallido que no es de ninguna cuenta se guarda enmascarado, y el de una cuenta atacada, entero.
- Historial de versiones: el buscador resalta lo encontrado y «Cambios técnicos» solo lo ven los administradores.
- Plantillas de serie: «De serie» en vez de «Por defecto» y tipo por defecto en las columnas donde encaja.
- Copias de seguridad sin jerga; Avisos enlaza a las tareas vencidas; Administración → Proyectos y Ajustes del proyecto explican qué administradores lo ven sin ser miembros.
- Calendario: siglas de proyecto en un cuadro y una leyenda de siglas y entregables.
- PDF de la semana y de la lista consolidada con el modo en el nombre del fichero; el plan para IA, con la fecha en el formato de la app.
- Seguridad: el email propio de un administrador ya no se cambia desde Usuarios (solo en Mi perfil); «Cerrar las demás sesiones» quita también «Recordar este dispositivo»; tope diario a la prueba de WhatsApp de Integraciones.
- Railway: la guía pide 15 s de apagado ordenado (Teardown); con ellos Pizarro espera hasta 10 s a lo que está en curso, y los avisos y el informe semanal ya no se pierden por un reinicio.

### Correcciones

- Una tarjeta arrastrada deprisa a varias columnas de distancia ya no se queda en una columna intermedia.
- La descripción del proyecto recién creado ya no desaparece al crear una columna.
- Tras usar «Bloqueada por», el color ya no pasa a un desplegable «Sin color».
- El enlace a una versión antigua del Historial de versiones baja hasta ella.
- Importar un .pizarro.zip con una clave de plantilla rara ya no rompe el tablero del proyecto.

### Cambios técnicos / DB

- Migraciones que solo añaden: orden de los proyectos (User.projectOrder, tabla ProjectVisit) y plantilla del proyecto (Project.templateKey).
- Las pruebas con base de datos se pasan en cada PR, en orden al azar (npm run test:db -- --shuffle, repetible con la semilla).
- Comprobaciones, pruebas y suites e2e que funcionan también en Windows.

## v1.69.0 — 2026-11-24 20:11

Botones siempre visibles sobre los diálogos, Historial de versiones más ligero, Mis tareas con resumen por grupos, Logs que se buscan en inglés, subtareas que siguen al tipo, tipo por defecto en plantillas y Varias tareas, roles Agenda y Entrega fuera de la base, pruebas más rápidas, y revisión y caza de bugs

### Nuevas funcionalidades

- Al cambiar el tipo de una tarea en el detalle, sus subtareas sin tocar se sustituyen por las del tipo nuevo, con aviso y «Deshacer».
- Tipo por defecto de columna también en las plantillas de proyecto, en «Varias tareas» y al importar tareas.
- Logs se buscan en el idioma de quien los lee (también en inglés).
- Si el servidor de correo rechaza para siempre al destinatario del informe semanal, quien lo configuró recibe un aviso por email.
- «Reenviar invitación» desde Ajustes del proyecto, que lleva a ese proyecto.

### Mejoras

- El botón de informar de un error y la copia de «Nueva tarea» se ven enteros por encima de un diálogo abierto, como Deshacer; «Nueva tarea» ya no cambia de texto.
- Historial de versiones: las 10 últimas con «Ver más» y buscador en todas; la página pesa unas 3,5 veces menos.
- Mis tareas: una línea de resumen con enlaces a cada grupo en lugar de filtros que repetían lo mismo.
- Plan para IA: el tipo se dice una sola vez si todas las tareas son del mismo tipo (hasta un 40 % menos de texto); «Guardar en Documentación» explica el límite de tamaño.
- Administración → Proyectos dice «miembros»; WhatsApp muestra el último error si Meta rechaza el token.
- Los errores de extensiones del navegador ya no llenan Logs.

### Correcciones

- Deshacer un cambio de plantilla aplicado sobre columnas con roles antiguos ya no falla.
- «Marcar como desplegado» se rechaza si una tarea cambió de tipo tras generar la release.
- Un tipo usado solo como tipo por defecto viaja al exportar el proyecto; renombrar un tipo en el editor de plantillas actualiza las columnas.
- Las descargas de Documentación llevan la extensión de su tipo y ya no cortan los nombres con puntos.
- Mis tareas con más de 500 tareas da recuentos correctos; marcar una subtarea mientras otra persona cambia el tipo ya no la borra.

### Cambios técnicos / DB

- Migración que quita AGENDA y DELIVERY del enum ColumnRole (las entradas antiguas se convierten en «Sin rol»); migración que añade AppLog.messageEn.
- npm run test:db en 3 bases en paralelo (~10 → ~2,5 min); «Comprobaciones» solo en las PR y la Release pasa antes tipos, lint y pruebas.
- Retirados reencryptIfStale, parseTaskLines y el PDF de entrega al cliente.
- Documentación de desarrollo en un núcleo corto con anexos (unos 120.000 tokens menos al empezar cada sesión).

## v1.68.0 — 2026-11-24 01:15

«Tipo por defecto» por columna, «Generar plan» y los PDF de columna que se descargan, roles Agenda y Entrega al cliente retirados, prefijos de tipo que no se acumulan, Logs y copias más claros, importar CSV grandes sin agotar la memoria, y revisión y caza de bugs

### Nuevas funcionalidades

- «Tipo por defecto…» en el menú de cada columna: el «+» de esa columna empieza con ese tipo; sin él, sigue el último usado.
- «Generar release» explica en el paso 1 qué hace (también que los títulos pasan a llevar su código) y propone el título con la fecha en el formato de la app («Release 23 nov 2026 · Proyecto»).

### Mejoras

- «Generar plan», «PDF de la semana» y el PDF de la lista consolidada se descargan sin abrir otra pestaña, con el botón ocupado mientras se generan; «Generar plan» va bajo la cabecera, como los demás.
- El plan por persona muestra lo rellenado de cada descripción, sin apartados vacíos, y sus etiquetas.
- Columna «Asignación a persona»: «Añadir personas al proyecto» desde el diálogo y la nota de «Nueva tarea» con el plazo.
- Plantilla Vibecoding: las subtareas son criterios de aceptación comprobables, no pasos de la persona.
- Logs: las acciones de Mi perfil dicen qué cambió, el cambio de rol de columna dice de qué a qué, los errores del navegador van en frase llana (sin los de extensiones o la consola) y las filas antiguas se leen traducidas.
- Copias: margen libre de 100 MB para la copia diaria, tareas de mantenimiento con nombres llanos y errores en el idioma de quien los lee.
- Usuarios: «N activos · M invitaciones pendientes»; Ajustes del proyecto dice «Miembros» y, con una invitación pendiente, ofrece un enlace nuevo.
- Detalle de la tarea: «Guardar descripción», aviso visible al cambiar de tipo con la descripción a medias y el diálogo ya no salta al subir un adjunto.
- Calendario: con un responsable elegido solo salen los entregables con tareas suyas; carga con menos consultas.
- Importar CSV (proyectos y tareas) gasta unas 12 veces menos memoria y es 20 veces más rápido.

### Correcciones

- Al cambiar de tipo, los prefijos de título ya no se acumulan («Gestionar Comprar …») ni se borra lo escrito por la persona.
- Logs ya no cuenta «con envío externo» en instalaciones sin email ni canales.
- Sin doble espacio tras elegir una mención; las copias flotantes de Deshacer y «Nueva tarea» se ocultan bajo «Cambios sin guardar»; las muestras de tarjeta siguen el tema de color.
- Deshacer el borrado o el movimiento de una columna ya no deja dos columnas en la misma posición; mover columnas a la vez no se pisa.
- Una tarea archivada a la vez que se fija ya no queda fija; las menciones salen legibles en Logs y en Deshacer.
- Una descripción con miles de citas anidadas ya no hace fallar el PDF del programa.
- El informe semanal con el destinatario rechazado no se reintenta cada hora; con el remitente rechazado, sí.
- Los topes de WhatsApp, avisos y emails de prueba ya no se pueden vaciar desde fuera.
- «Forzar cambio de contraseña» se rechaza para invitaciones pendientes; «1 fila / 1 tabla» en Copias; el aviso de importar ya no repite la frase.

### Cambios técnicos / DB

- Roles AGENDA y DELIVERY: dejan de ofrecerse y una migración pasa sus columnas (y las plantillas guardadas) a NONE; el valor se quitará del enum en la versión siguiente.
- Migración que añade Column.defaultKindId (nullable, ON DELETE SET NULL).
- La release construye la imagen sin caché de Docker (unos 3 min menos por arquitectura); fly.toml con kill_timeout de 15 s.
- Suite e2e nueva tablero-asignacion-e2e; retirada la acción listTemplates y las rutas .ics y de entrega de columna.

## v1.67.0 — 2026-11-23 13:06

Columna «Asignación a persona» con «Generar plan», plantillas propias para todos, Logs en el idioma de cada persona, copias que comprueban el espacio, plan para IA más corto, avisos de actualización por plataforma, y revisión y caza de bugs

### Nuevas funcionalidades

- Rol de columna «Asignación a persona»: todo lo que entra se asigna a la persona elegida en la cabecera, con un plazo opcional («Vence en N días»); «Generar plan» descarga un PDF con sus tareas agrupadas en vencidas, hoy, esta semana, este mes, más adelante y sin fecha.
- Cualquier persona puede usar las plantillas propias para sus proyectos privados (crearlas y editarlas sigue siendo de administradores).

### Mejoras

- Todos los mensajes de Administración → Logs se leen en el idioma de quien los consulta, también la lista de campos cambiados y el apagado del servidor.
- El plan de trabajo para IA es un 23 % más corto sin perder nada útil: sin apartados del formulario sin responder ni rótulos de relleno.
- La copia diaria comprueba antes si cabe en el disco y, si no, falla sin escribir nada; la importación de un proyecto espera su turno si el servidor procesa muchas imágenes.
- El aviso de versión nueva y la ayuda de copias dicen qué hacer en Railway, Render, Fly.io, Docker o npm start.
- Los códigos de release (R1F1) se explican al pasar el ratón; la página Releases vacía dice dónde está el botón «Generar release».
- Tema «Mostaza» con botones y textos que se leen bien; al cambiar a un tipo sin título automático se quita el prefijo del anterior.
- Copias sin destino externo: un solo aviso; las instrucciones, en gris en la tarjeta.
- Tamaños grandes del registro en MB o GB.

### Correcciones

- Logs en inglés: ya no salen «[…]» en las tareas editadas con varios campos ni el apagado en español.
- Con el bloqueo de R2, una subida reintentada ya no falla y dos copias en el mismo segundo ya no comparten nombre.
- Ids mal formados en descargas, informe PDF, exportar y calendario: «no encontrado» en vez de un error del servidor.
- Las tarjetas de ejemplo ya no pasan del tope de etiquetas; «Plantilla desde un proyecto» admite 30 columnas.
- Docker Compose sin --max-old-space-size, que anulaba el tope de memoria del generador de PDF (APP_HEAP_MB ya no se usa).

### Cambios técnicos / DB

- Migración que solo añade dos columnas a Column (assigneeId, assignDueDays): sin valor nuevo de enum, segura al volver a la v1.66.
- Prueba guardiana que exige plantilla traducible en cada mensaje de Logs.
- El informe PDF cuenta las subtareas con groupBy; compartir con Drive va en tandas de 5 con un plazo total.
- Documentación de Railway según lo visto en real: comprobación de salud en Build Logs y Timeout en el panel.

## v1.66.0 — 2026-11-23 01:04

Informes de errores en privado por email, guías para instalar en Render y Fly.io, alta de usuarios con enlace de invitación, cambiar de tipo sin mezclar formularios, doble clic en la descripción sin saltos, fechas y Logs en el idioma de cada persona, y revisión y caza de bugs

### Nuevas funcionalidades

- «Informar de un error» envía en privado a feedback@getpizarro.com: desde el servidor si la instalación envía emails o, si no, con «Enviar por email» desde tu programa de correo; GitHub queda como alternativa pública.
- Guías para instalar Pizarro en Render (botón «Deploy to Render») y en Fly.io, con la dirección pública deducida sola y las órdenes de recuperación de cada plataforma.
- Al crear un proyecto desde una plantilla, la primera vez se ve su descripción encima de las columnas (se cierra con la X y no vuelve).

### Mejoras

- Alta de usuarios sin email por un solo camino: se crea la cuenta y se muestra al momento el enlace de invitación (sin contraseña inicial); si el email falla, también.
- Al cambiar de tipo con el formulario a medias, cada respuesta va a su apartado sin repetir cabeceras ni dejar apartados vacíos; en el detalle, el aviso dice que el tipo está guardado y la descripción no.
- Doble clic en la descripción: el texto no se mueve y el cursor queda donde pulsaste.
- La lista de «@» se abre hacia arriba si no cabe, nunca queda cortada, y la opción elegida siempre está a la vista; los botones redondos del tablero se ocultan con un diálogo abierto.
- Fechas con hora legibles en cada idioma («22 nov 2026, 21:41» / «Nov 22, 2026, 9:41 PM») y mensajes de Logs en inglés para los eventos más comunes.
- Copias de seguridad: las tareas que no tienen nada que hacer dicen «Omitida» con su motivo, un solo aviso cuando solo se copian en el disco del servidor y un destino externo mal configurado sale como error.
- Releases despliega las coincidencias de la búsqueda; Mis tareas con el filtro «Vencidas y próximos 7 días»; el Calendario dice el nombre del proyecto al pasar por sus siglas y «Cita» pasa a índigo.
- Mi perfil → Avisos avisa arriba si el servidor no envía emails; la nota «i» de Usuarios empieza en sencillo; «¿Olvidaste tu contraseña?» muestra solo la orden de tu instalación.
- Al importar, las fechas con puntos («1.12.2026») son siempre día/mes y el JSON entiende las mismas fechas que el CSV.

### Correcciones

- «+ Nuevo proyecto» desde el menú: el nombre entra entero, el menú se cierra y el foco vuelve a su sitio.
- Informar de un error: resaltado de foco en toda la opción y un solo párrafo sobre GitHub; la pantalla de verificación en dos pasos ya no descoloca la elección de método.
- Zona horaria: el buscador ya no pega lo escrito detrás de la zona ni da error al volver a entrar; porcentaje del disco «usado» y con espacio.
- Atrás ya no pierde el enlace de invitación recién creado; «Forzar cambio de contraseña» anula también la invitación pendiente.
- Un CSV con la cabecera cortada a mitad de una letra ya no se lee como Windows-1252; «Curso o charla» y «Estudios» en inglés americano.
- Con el servidor de correo caído, los resúmenes e informes se cortan al primer fallo en vez de generarse para nada.

### Cambios técnicos / DB

- Retirado railway.json: Railway dejó de leerlo; la comprobación de salud se pone en el panel (Settings → Deploy).
- render.yaml y deploy/fly.toml; IP del cliente con la cabecera de cada plataforma; el workflow de comprobaciones valida deploy/Caddyfile.
- Menos servidor: Mis tareas cuenta subtareas con una consulta, registro de visitas con tope, optimizador de imágenes de Next apagado; la descripción del proyecto solo se lee con ?nuevo=1.
- Más secretos fuera de las capturas (Telegram, WhatsApp, códigos de 2FA, contraseña visible); retirado el formato de fecha dateNumeric.

## v1.65.0 — 2026-11-22 13:35

Seis plantillas de serie con tarjetas de ejemplo, botón para informar de un error o enviar una sugerencia con captura, avisos por email en una sola tarjeta, «Responsable» en todas partes, usuarios sin tope por defecto, fechas al importar decididas por fichero, y revisión y caza de bugs

### Nuevas funcionalidades

- Botón para informar de un error o enviar una sugerencia junto a «Cerrar sesión», con captura de la pantalla (sin el diálogo ni los códigos secretos) y envío privado por email; mientras Pizarro no tenga dirección para recibirlos, abre el formulario de GitHub. Atenuado si la instalación no tiene la última versión.
- Seis plantillas de serie (Vibecoding, Trabajo y clientes, Casa y familia, Eventos y viajes, Estudios y aprendizaje, Curso o charla) con la casilla «Con tarjetas de ejemplo» en «Nuevo proyecto»; Curso o charla tiene la columna «Publicado».
- Sin email configurado, «Generar enlace de invitación nuevo» para quien aún no ha entrado (pide confirmación).

### Mejoras

- Mi perfil → Avisos: todos los avisos por email en una sola tarjeta con un solo «Guardar»; en las cuentas nuevas, los cambios de fecha y «Esperando» vienen marcados.
- La baja del informe semanal se recuerda: quien lo configuró recibe un aviso y nadie salvo la propia persona puede volver a activárselo.
- «Responsable» en todas partes, sin «(opcional)» en Nueva tarea, sin la sección vacía de archivadas en los ajustes y «Restaurar» en vez de «Recuperar».
- Usuarios sin tope por defecto (MAX_USERS es opcional, con una recomendación de memoria en la documentación).
- Al importar, día/mes o mes/día se decide para todo el fichero; las imágenes que llegan sin tipo se reconocen por su extensión.
- El contador de avisos muestra siempre la cifra real; la vista Lista y la sesión cuestan menos al servidor.
- Calendario en tableta: deslizar ya no mueve fechas sin querer (para mover, mantener pulsada la franja); mejor teclado y textos en hebreo o árabe.

### Correcciones

- «Descartar cambios» tiene la misma altura que el resto de botones del pie.
- Papelera de Documentación en el móvil, contraste de la prioridad «Alta» y de los PDF, separador de miles en el informe PDF y foco tras «Cargar más» en Avisos.
- Inglés americano en plantillas, ejemplos y guías («check» en vez de «tick»), y nombres coherentes de plantillas «de serie» y «propias».
- Al volver a una versión anterior ya no reaparecen las plantillas retiradas; dos arranques a la vez ya no dejan un error en el log.

### Cambios técnicos / DB

- Al actualizar, las plantillas de serie antiguas sin modificar se retiran y las modificadas quedan como propias; los proyectos no cambian.
- Ruta /api/feedback con límites en el mapa de seguridad y captura con tope de tamaño y dimensiones (modern-screenshot cargado al pulsar).
- Retirados el script db:generate, la nota de JWT_SECRET y docs/IDEAS.md; suites de «Aplicar plantilla» unidas y tablero-e2e/pegar-e2e por tema.

## v1.64.0 — 2026-11-21 23:08

Tablero en vivo que trae solo las tarjetas cambiadas, guía de Railway sin terminal ni APP_URL, baja de emails en un clic, búsqueda de releases resaltada, cambiar de tipo sin perder lo escrito, fechas en inglés de EE. UU., copias que aguantan el bloqueo de R2, y revisión y caza de bugs

### Nuevas funcionalidades

- Baja en un clic: los emails de avisos, el resumen diario y el informe semanal llevan «Dejar de recibir estos emails» (y el botón «Cancelar suscripción» de Gmail y Outlook con https); la baja apaga solo ese tipo de email.
- Releases: lo buscado sale resaltado en el título, los datos, los adjuntos y el texto; con miles de releases la búsqueda sigue siendo inmediata.
- Guía de Railway sin terminal: botón «Generar mis variables» que crea las claves en el navegador, y ya no hace falta APP_URL (Pizarro usa la dirección de Railway).
- Aviso en Administración si otra copia de Pizarro usa la misma base de datos; «Invitación pendiente» y «Reenviar invitación» en los miembros del proyecto.
- Administración: aviso si otro administrador cambió una plantilla, un texto legal o un ajuste mientras lo editabas; nombre propio bajo el icono de la app; zona horaria con buscador.

### Mejoras

- Tablero en vivo: cuando otra persona cambia tarjetas, cada pestaña trae solo esas tarjetas en vez de recargar el tablero entero; con muchas tarjetas el servidor pinta primero 50 por columna (1.000 tarjetas: de 3,3 MB a menos de 1 MB).
- Cambiar de tipo no pierde lo escrito: «Leche y pan» pasa a «Comprar Leche y pan», y la descripción y las subtareas del tipo anterior se sustituyen sin mezclarse (también en el detalle).
- Crear un proyecto desde una plantilla abre su tablero, con la descripción de la plantilla; el editor de plantillas dice «Tipos generales que se usan», como el proyecto.
- Cada cuenta conserva su «Recordar este dispositivo» aunque varias personas usen el mismo navegador; la invitación llega en el idioma de quien invita.
- Recordatorios de «Esperando» por email con la casilla de fechas límite; las citas de los avisos dicen «Ana ha escrito:»; el informe semanal por email muestra 15 tareas por listado en proyectos grandes.
- En inglés, fechas y horas al estilo de EE. UU. («Nov 21, 2026», «8:05 AM») y el calendario empieza en domingo.
- CSV de logs listo para Excel en español; portada clara para un administrador sin proyectos elegidos; el máximo de usuarios explica de dónde sale.
- Plan de trabajo para IA sin enlaces a Pizarro (la IA no puede abrirlos).
- Menos servidor: contador de avisos con índice (de ~100 ms a ~4 ms), abrir un aviso no recarga el tablero dos veces, guardar ajustes no pinta dos veces y «Nuevo proyecto» recibe menos datos.

### Correcciones

- Una migración cortada por un reinicio se deshace y se reintenta sola si va entera en una transacción.
- Copias: «Omitida» en lugar de «Correcta» cuando no hay nada que hacer, y funcionan con un bloqueo de retención en el bucket de R2.
- Cloudflare ya no reescribe los emails de las páginas (no-transform).
- Railway no da el servicio por listo hasta que Pizarro lo está; las líneas de Prisma ya no salen en rojo.
- Compartir con Pizarro y cambiar de proyecto en «Nueva tarea» aplican la plantilla del tipo; la descripción a medio escribir no se pierde al cambiar de tipo.
- Horas de los ficheros de los ZIP en la zona de la instalación, «Semana del…» correcta en el PDF semanal, enlaces externos de la Documentación que se abren, errores de red traducidos y nombres reservados que no se saltan con letras de otros alfabetos.

### Cambios técnicos / DB

- Ruta /api/projects/<id>/board-tasks y avisos del canal en vivo con los ids de las tarjetas; datos del tablero sin campos por defecto.
- Índice trigram (pg_trgm) para buscar releases, que no impide arrancar si el servidor no permite la extensión.
- Healthcheck de Railway de hasta 10 minutos; APP_URL desde RAILWAY_PUBLIC_DOMAIN con una sola función.
- Dependencias al día (Next 16.4.6, TipTap 3.34, nodemailer 10.5, playwright-core 1.65); 27 export sin uso quitados; pruebas por tema.

## v1.63.0 — 2026-11-21 17:57

Administradores asignables e invitaciones por email desde el proyecto, móvil más cómodo, informes y emails más claros, menos servidor, inglés americano, y revisión de seguridad, eficiencia y caza de bugs

### Nuevas funcionalidades

- Los administradores se pueden asignar a un proyecto de equipo, como cualquier persona (en Ajustes del proyecto y en Administración → Proyectos).
- Al añadir a alguien a un proyecto le llega un email «te ha añadido al proyecto» con el enlace al tablero; un administrador puede además invitar por email a alguien sin cuenta, y «Copiar enlace» deja el enlace listo para pasarlo por otro canal.
- «Suscribirse» al calendario muestra cuándo se usó el enlace por última vez.
- Aviso en Administración cuando el disco del servidor está casi lleno (y Railway ya puede desplegar en ese caso).

### Mejoras

- En el móvil, todas las columnas llegan hasta abajo, la barra de desplazamiento es la del sistema y la pantalla no se apaga mientras dictas.
- Las fotos grandes se reducen antes de subirlas también en Documentación.
- El informe semanal llega en el idioma de quien lo recibe, dice de qué organización es y cuenta todas las tareas aunque haya más de 2.000.
- Emails más claros: remitente con el nombre de la organización, aviso de no responder, horas con su zona horaria, comentarios sin símbolos de Markdown y un solo aviso al asignar varias tareas.
- El avance de los entregables es el mismo en el calendario y en el informe PDF.
- Mis tareas agrupa «Próximos 7 días»; «Nuevo proyecto» también para quien aún no tiene proyectos.
- Logs: categorías con nombre, búsqueda literal, cualquier página igual de rápida y CSV con tope y aviso.
- Menos servidor: el histórico de releases carga cada texto al abrirlo, los comentarios en vivo releen solo los últimos, un solo cliente de base de datos y una cola de PDF por proceso, limpiezas diarias, conexión de correo reutilizable y calendario sin precargar tableros.
- Compartir con Pizarro admite varias fotos a la vez (tope por archivo); las subidas comprueban el disco antes de empezar.
- Inglés americano en toda la app, la licencia y la web.

### Correcciones

- Alguien podía bloquear el acceso de otra persona con contraseñas falsas aunque entrara desde su propio equipo; una cookie de dispositivo plantada desde fuera ya no sirve.
- Dos administradores editando a la misma persona se pisaban (podía volver a activarse una cuenta desactivada).
- «Forzar cambio de contraseña» ahora corta también el calendario suscrito, Telegram, WhatsApp y Google Drive.
- Un enlace de calendario no válido devuelve un calendario vacío, para que el móvil borre los eventos guardados.
- El último administrador ya no puede irse dejando solo invitaciones sin usar; un proyecto privado sin miembros activos pasa a verlo la administración.
- Con el email por variables, la contraseña ya no puede viajar sin cifrar (SMTP_ALLOW_PLAINTEXT para un relay interno).
- Importar un proyecto respeta los límites de la app (30 columnas, nombres de 40) y las tareas que se repiten no heredan un entregable vencido.
- Un informe semanal que no cabe en memoria ya no se reintenta cada hora: avisa una vez a quien lo configuró.
- Reenviar una invitación caducada conserva su proyecto; otras correcciones menores en el calendario, los logs, las plantillas y la verificación en dos pasos.

### Cambios técnicos / DB

- El instalador se descarga de la rama stable; imágenes de Node, Caddy y PostgreSQL fijadas por digest con Dependabot; el log de Caddy no guarda rutas; imagen 19 MB más pequeña.
- MANUAL.pdf y PRUEBAS.pdf ya no están en el repositorio: se adjuntan a cada GitHub Release.
- Las migraciones nuevas van entre BEGIN y COMMIT (con prueba); keepalive corto en la conexión del bloqueo de tareas de fondo.
- Retirados: páginas de admin sin uso, redoLast, capTitle, passwordChangeRequired, huellas de deshacer v2 sin bloqueo, el ZIP del histórico sin paquete y una de las dos versiones de marked; suites e2e reorganizadas por tema.

## v1.62.0 — 2026-11-21 01:40

PDF grandes en segundos, borrar en un menú «⋯», arranque que espera a la base de datos, tablero y calendario más ligeros, mejor contraste en oscuro, y revisión de seguridad, eficiencia y caza de bugs

### Nuevas funcionalidades

- En Releases y en Documentación, borrar va en un menú «⋯» al final de la fila, para no pulsarlo sin querer.
- Al arrancar, Pizarro espera hasta 3 minutos a que la base de datos responda, en vez de caerse; si una actualización se cortó a mitad de una migración, el registro explica qué hacer.
- Comprobaciones automáticas (tipos, lint, pruebas y traducciones) en cada propuesta de cambio del repositorio.

### Mejoras

- Los PDF largos (programa del curso, lista consolidada, entrega, informe, plan semanal) salen en segundos: uno de 150 páginas pasa de más de un minuto a unos 8 s. Si cierras la pestaña, el PDF deja de generarse.
- El informe semanal no se repite si el último salió hace menos de 3 días: si lo cambias del lunes al viernes después de enviarlo, el viernes llega.
- El resumen diario y el informe semanal salen a la hora elegida (un minuto después), no en cualquier momento de esa hora.
- El tablero se abre más rápido en servidores con mucho historial, y guardar o mover una tarjeta lee menos datos.
- Ajustes, Documentación, Releases y los textos legales cargan unos 44 KB menos; con el editor Markdown, el tablero no descarga el editor con barra.
- Marcar subtareas ya no recarga el tablero entero de quien las marca; menos comprobaciones de red al llegar cambios de otras personas y al volver a la pestaña.
- Con «Ahorro de datos» en el navegador no se descarga nada por adelantado.
- El servidor usa casi la mitad de memoria al procesar imágenes, y las subidas grandes ya no se copian dos veces en memoria.
- Mejor contraste en modo oscuro (textos rojos y de color) y en los textos grises que hay que leer.
- Un administrador sin proyectos ve «Aún no hay proyectos» y un botón «Nuevo proyecto».
- Sin email configurado, «¿Olvidaste tu contraseña?» muestra la orden exacta para generar el enlace desde el servidor.
- La app y el asistente enlazan a la guía de instalación de la web (en tu idioma), no a un fichero del repositorio.
- Calendario y Mis tareas cambian «Hoy» a medianoche aunque sigan abiertos; quitar a alguien de un proyecto se nota en su calendario suscrito en un minuto.
- Al actualizar en un servidor propio se actualizan también Caddy y PostgreSQL; la contraseña de administrador de la base ya no llega al contenedor de la app.
- En inglés: «Sign in» y «Sign out» en toda la app, y plurales escritos enteros.
- La búsqueda de releases avisa si hay más de 200 coincidencias.

### Correcciones

- Tras iniciar sesión, un enlace preparado («/.//otra-web») podía llevar a otra web.
- Restablecer la contraseña por email no levantaba el bloqueo por intentos fallidos.
- Cada petición HEAD a un adjunto o documento dejaba un fichero abierto en el servidor.
- Tras «Descartar cambios», una subida que esperaba turno se subía igualmente.
- Un reinicio durante el envío del informe semanal o del resumen diario lo daba por enviado sin enviarlo.
- Una copia de seguridad o una prueba de restauración fallida aparecía como «Correcta» en las tareas de mantenimiento.
- Dos cambios a la vez en las etiquetas de una tarea fallaban; archivar y mover a la vez dejaba mal la columna de origen; dos «Recuperar» a la vez salían bien los dos.
- El «Resumen para el cliente» se veía montado si una tarea tenía muchas subtareas hechas.
- «Borrar adjuntos» justo después de desplegar: los adjuntos volvían a aparecer.
- Importar un proyecto: un archivo preparado podía llenar el disco o frenar el servidor durante minutos; fechas del año 0 fallaban al final sin explicar por qué; las tareas mensuales sin día caían el 28.
- Una zona horaria mal escrita en APP_TIMEZONE dejaba la app sin funcionar.
- La memoria del calendario suscrito no soltaba lo caducado.
- Nombres de adjuntos muy largos o reservados en Windows (CON, NUL…) no se podían extraer del ZIP.
- Una descripción con HTML sin cerrar se tragaba el resto del plan para IA.
- Restaurar en un servidor nuevo siguiendo la guía fallaba si PostgreSQL aún no había arrancado.

### Cambios técnicos / DB

- Retirados el envío del ZIP por POST sin vale y la presencia sin `?open=` (pestañas de antes de la v1.60: si una no deja descargar los adjuntos, recárgala).
- Recuentos del tablero en una sola consulta con índices; `boundedMemo` con barrido y tope en bytes; HEAD propio en las descargas; subidas en flujo; `acquireUploadSlot` con señal; lotes de 10 en los avisos de fecha; transferencias con una sola consulta en reposo.
- `MALLOC_ARENA_MAX=2` en la imagen; `scripts/migrate.mjs` (espera a la base y detecta P3009); id de compilación único sin `GIT_SHA`; workflow «Comprobaciones» (`ci.yml`).

## v1.61.0 — 2026-11-20 17:52

Plantillas de serie para trabajo real, Compartir con Pizarro, Administración con Integraciones, cabecera más limpia, roles en submenú, archivadas en lectura, avisos abajo en el móvil, y revisión y caza de bugs

### Nuevas funcionalidades

- Plantillas de serie revisadas para trabajo real: usan los roles de columna (Esperando, Rutinas, Agenda, Presupuesto, Lista consolidada, Revisión con requisitos, Entrega al cliente, Planificación semanal) y los campos de cada sector, y hay dos nuevas: «Mantenimiento e instalaciones» y «Ventas».
- «Compartir → Pizarro»: con la app instalada, compartir desde otra app abre «Nueva tarea» con el texto, el enlace y las fotos o archivos.
- Las tareas archivadas se pueden abrir para leerlas enteras, sin cambiarlas.
- Administración tiene una pestaña nueva, «Integraciones» (email, Google, Telegram y WhatsApp), separada de «Ajustes».

### Mejoras

- Cabecera del tablero más limpia: un solo selector de proyecto en el ordenador (el de la barra lateral, con Alt+P), sin el botón de «Informe PDF» (sigue en el menú) y los botones de solo icono más juntos.
- El rol de una columna se elige en un submenú «Rol de la columna ›», y el menú de la columna se acorta a la mitad.
- «Nueva tarea» propone el último tipo con el que creaste una tarea en ese proyecto, con su título, texto y subtareas automáticas.
- El informe PDF no cuenta las tareas fijas en el avance ni en las pendientes.
- En el móvil, los avisos salen abajo y no tapan la cabecera.
- «Cancelar» del detalle pasa a «Descartar cambios» y pregunta antes si has cambiado algo; los comentarios propios tienen un botón «Editar» a la vista.
- El .ics de una columna Agenda se descarga sin salir del tablero.
- Las descargas grandes (adjuntos, documentos, exportaciones, copias) muestran el tamaño y el progreso en el navegador.
- Calendario y Mis tareas más rápidos y con mejor contraste.

### Correcciones

- El informe semanal seguía enviándose, con el PDF del proyecto, a una cuenta borrada.
- Las descargas de PDF y del .ics compartían un tope de 5 por minuto: el .ics podía bloquear los PDF y sacar a la persona del tablero.
- Las imágenes de la descripción de una tarea que se repite dejaban de verse al borrar la aparición anterior.
- Cambiar la hora del resumen diario o del informe semanal, o desactivarlo y volver a activarlo, lo reenviaba el mismo día o semana.
- Importar un proyecto podía repetir el número de una release ya borrada en el original.
- /robots.txt redirigía al acceso; ahora es público y pide no indexar la instalación.
- Elegir el rol que la columna ya tenía anotaba un cambio vacío; varios clics en el .ics bajaban varios ficheros.

### Cambios técnicos / DB

- La imagen de producción se compila con webpack, el mismo empaquetador que prueban las suites (con Turbopack el standalone arrastraba todo el proyecto).
- Componente MenuSub accesible; `X-Robots-Tag: noindex` en `/api/*`; presencia con topes y límite de ritmo; topes de descarga por tipo y uno común para los PDF de columna; HEAD sin efectos en la descarga de exportaciones.
- Copia de adjuntos por lotes (`copyAttachmentsBatch`) para Duplicar y las repeticiones; `share_target` con almacén temporal por persona (`UPLOAD_DIR/shared/`, 30 min) y limpieza en el mantenimiento.

## v1.60.0 — 2026-11-20 12:55

Tablero en vivo más barato (presencia por el canal y recarga cada 15 min), iconos de Nueva tarea junto a la X, auditorías de escritorio y móvil, ZIP de releases en flujo, emails ajenos ocultos, calendario y Administración en el móvil, accesibilidad y caza de bugs

### Nuevas funcionalidades

- Calendario: las tareas vencidas llevan borde rojo y, arriba, «N vencidas de antes de este mes» las lista; en el móvil el mes actual se abre en el día de hoy (o en ese aviso, con «Ir a hoy»).
- Página «No encontrado» propia y avisos al pedir una pestaña de Ajustes que no existe; las pestañas se pueden abrir por su nombre (`?tab=plantillas`), también con ancla.
- Administración → Usuarios en el móvil: las acciones de cada persona en un botón «⋯».

### Mejoras

- «Copiar tarea» e «Importar tarea» de «Nueva tarea» van junto a la X, como en el detalle (en el móvil, en «⋯»).
- La flecha de los desplegables se separa un poco del borde.
- Duplicar una tarea que se repite crea la copia sin repetición y lo avisa.
- Quién está en el tablero y quién tiene abierta cada tarea se actualiza al momento por la conexión en vivo, y el tablero solo se recarga entero cada 15 minutos mientras esa conexión funciona: mucho menos trabajo de servidor.
- Filtros: el panel no se mueve al activar uno, las columnas sin resultados dicen «Ninguna tarjeta coincide», con un aviso si no coincide nada, y «Generar Release» avisa de que incluye lo oculto por el filtro.
- Móvil: la lupa abre el buscador con el cursor puesto, salta a la columna con resultados, recuerda la última columna vista, muestra la columna recién creada, indica con un degradado que hay más pestañas y las tarjetas ya no saltan al cargar.
- Con una tarea abierta, los botones flotantes no tapan el diálogo; en Documentación (móvil) «Nueva tarea» va en el pie del visor.
- El informe semanal se dirige a una persona del proyecto por su nombre; las direcciones ajenas se ven enmascaradas y el cambio de email no permite averiguar qué emails tienen cuenta.
- Borrar una release avisa de que no se puede deshacer y su número no se reutiliza; al desplegar, el historial de cada tarea lo apunta.
- Descargar adjuntos en ZIP: lo descarga el propio navegador, con su progreso, y el servidor apenas usa memoria aunque el paquete sea grande.
- Mis tareas: el rojo solo marca las vencidas; plurales correctos.
- Barra de estado de la app instalada con el tema elegido; pestañas con el nombre del proyecto; zonas de toque más grandes en el detalle y Nueva tarea; textos de borrar tarea que recuerdan que se puede deshacer; uso de adjuntos en KB.

### Correcciones

- Error «Algo ha fallado» de hidratación (#418) en Mi perfil y Administración → Usuarios cuando un proxy (como Cloudflare) reescribe los emails.
- El informe semanal seguía yendo al email antiguo cuando la persona cambiaba de email.
- Al abrir y cerrar una tarea muy deprisa, otras personas podían seguir viendo que la tenías abierta.
- Una conexión en vivo cortada al abrirse dejaba a la persona como presente y ocupaba memoria.
- Dos personas que borran a la vez la misma release ya no ven un error.
- Con la búsqueda activa en el móvil, los cambios de otras personas ya no te cambian de columna.
- Una columna cuya única coincidencia es una tarea fija ya no dice «Ninguna tarjeta coincide».
- Alt+P abre el selector de proyectos también desde el buscador; la rueda del ratón sobre el detalle ya no desplaza la columna de detrás.
- Recuento de tarjetas anunciado dos veces y controles anidados en las tarjetas y en las tareas fijas (lectores de pantalla).

### Cambios técnicos / DB

- Canal en vivo con `event: ping` cada 25 s y eventos `presence` calculados una vez por proyecto; comprobación de acceso del canal cada 5 min.
- ZIP de releases en flujo (de +806 MB a +37 MB con 400 MB), vales de descarga, `Content-Length` conservado y huecos que se sueltan tras 60 s sin lectura.
- Tareas de fondo cada 60 s; retirados `hasTaskCapacity`, `IMAGE`, `zip.ts`, 43 exports y 29 tipos sin uso fuera de su módulo, y un índice redundante (migración nueva).
- Imagen arm64 en máquinas ARM nativas; suites e2e renombradas por tema, mapa e2e/suites.json y `AFFECTED=1 scripts/e2e-all.sh`.
- Diálogos con `inert` en el fondo; `EmailSafe`; mensajes de validación por defecto traducidos («Datos no válidos.»).

## v1.59.0 — 2026-11-20 02:51

Panel de fijas sin scroll de más y copia con Ctrl en el panel, detalle de tarea más compacto, subidas repartidas entre personas, exportar sin frenar despliegues, auditoría de seguridad, rendimiento y accesibilidad, y caza de bugs

### Nuevas funcionalidades

- Soltar una tarea con Ctrl (⌥ en Mac) sobre el panel «Siempre en la release» o «Siempre en el plan» crea la copia directamente como tarea fija en ese panel, con la misma cadencia si la original ya era fija, en un solo paso de deshacer.
- Las tareas fijas del panel se pueden coger con Espacio y mover con el teclado, como las demás tarjetas.
- Página «No encontrado» propia para las direcciones que no existen, en tu idioma y tema, y esqueleto de carga al cambiar de pestaña en Administración.

### Mejoras

- Detalle de tarea más compacto: la columna de campos muestra de dos en dos Columna y Asignada a, Fecha límite y los campos opcionales, y Repetir y Entregable; «Bloqueada por» ya no dice «(opcional)»; con muchos tipos y etiquetas la columna se ensancha en pantallas anchas.
- Abrir el panel de tareas fijas ya no encoge la lista con una barra de desplazamiento si las tarjetas caben.
- La copia con Ctrl aparece al momento donde se suelta.
- Subidas repartidas: con más de una persona usando Pizarro, cada una sube sus archivos de uno en uno (sola, hasta tres a la vez); el navegador lo sabe antes de empezar y no repite subidas, y las importaciones de texto pequeñas no esperan.
- Exportar un proyecto con muchos adjuntos ya no retrasa las actualizaciones de la aplicación.
- Contraste: textos secundarios legibles en modo oscuro, etiquetas con texto blanco u oscuro según su color, avatares y días de otros meses del calendario más legibles; casillas de selección más fáciles de tocar en el móvil.
- Las pestañas del navegador de Releases, Documentación y Ajustes llevan el nombre del proyecto.
- El tablero y la Documentación descargan menos código al abrirse (diálogos y lectores de formatos se cargan al usarlos).
- Importar de Jira (JSON o CSV, también con cabeceras en español) omite las incidencias resueltas y avisa de cuántas son.
- Avisos: el número de sin leer es el total real; a partir de 100, «Más de 99 sin leer».
- Con el tablero abierto, «Hoy» cambia solo a medianoche.

### Correcciones

- Soltar con Ctrl en el panel de fijas creaba la copia fuera del panel.
- Una tarea fija arrastrada a una lista y devuelta al panel ya no se podía volver a arrastrar hasta recargar; se ha endurecido también el arrastre entre la lista y el panel, posible origen del «Algo ha fallado» del tablero.
- Seguridad: una imagen en Markdown con «..» en la ruta podía cerrar la sesión de quien veía la tarea o lanzar descargas costosas; ahora solo se cargan imágenes que son adjuntos.
- Seguridad: cambiar, restablecer o forzar la contraseña (y desactivar la cuenta, cambiarle el rol o desvincular Google) anula también los accesos que estaban a medio completar.
- Una tarea repetitiva desplegada en una release con «Archivar» generaba la siguiente en la propia columna de la release; ahora nace en la primera columna no terminada.
- Reordenar una tarjeta dentro de una columna «Esperando» ponía su contador a 0 hasta recargar.
- El resumen diario perdía de «Terminadas» las tareas archivadas antes del envío.
- Con PostgreSQL en hora local, archivar varias, desplegar con archivo y la entrada en columna guardaban la hora desplazada.
- Renombrar un documento con un nombre vacío («   », «...») lo llamaba «documento» sin avisar.
- La fecha de alta de la licencia se calculaba en UTC.
- La copia provisional de Ctrl+arrastrar aceptaba acciones (renombrar, asignar, seleccionar) que fallaban y dejaba tarjetas duplicadas hasta recargar.
- En el móvil, la última tarjeta de una columna con panel de fijas podía quedar bajo la barra de selección.

### Cambios técnicos / DB

- Exportación de proyectos en dos fases: lecturas en una transacción corta y huellas y ZIP fuera de ella.
- Huecos de subida por persona según la actividad de los últimos 5 minutos (user-activity.ts), cabecera X-Pizarro-Upload-Per-User y ruta /api/upload-limit; la cola del navegador ajusta su concurrencia.
- Menos trabajo de servidor: recuentos del tablero con groupBy, repeticiones por lotes (500 tareas: de 6.010 consultas a 47), avisos sin leer contados hasta 100, subida externa de copias que no lee nada si ya está todo subido, trabajador de transferencias sin transacción con la cola vacía, historial de versiones que solo se reescribe si cambia, subtareas pegadas en una consulta, consultas del calendario en paralelo y visitas registradas como mucho cada 15 minutos.
- Límite global para los informes de error del navegador sin sesión; /api/auth/reset solo responde a navegación de página.
- Disparador task_column_entered en UTC (migración nueva) y hora de archivado enviada desde la app.
- Módulos task-json-core.ts y lazyDialog.tsx; suite e2e r55-tablero (75 comprobaciones).

## v1.58.0 — 2026-11-17 02:24

Importar tareas de Trello, Jira, GitHub, Asana y CSV, pegar una tarea en «Nueva tarea» con etiquetas, color y enlace, y caza de bugs

### Nuevas funcionalidades

- Importar tareas de otras herramientas: «Importar» del tablero (e «Importar tarea» si es una sola) entiende el JSON de un tablero o una tarjeta de Trello, las incidencias de Jira y GitHub, las tareas de Asana y cualquier CSV con cabecera (Linear, Notion, ClickUp, Todoist, GitHub Projects… o celdas copiadas de una hoja de cálculo), y dice qué formato ha detectado.
- «Nueva tarea» tiene etiquetas (las del proyecto), color y enlace externo, y los rellena al importar o pegar una tarea.

### Mejoras

- Exportar un proyecto solo incluye los emails de otras personas si exporta un administrador.
- Los tipos de serie se reconocen en los dos idiomas al importar o pegar: una tarea exportada en inglés como «Bug fix» llega como «Corrección».
- El calendario suscrito y la comprobación de salud se guardan unos instantes en memoria: menos trabajo para el servidor.
- Un enlace desde un HTML de la Documentación a «otro.md#apartado» abre el Markdown en ese apartado.

### Correcciones

- Pegar con Ctrl+V una tarea copiada en «Nueva tarea» funciona también con el cursor en el título, en cualquier campo sin tocar o fuera de ellos.
- En el histórico de releases, la descripción de cada tarea va debajo de su título, no en la misma línea.
- En el móvil, las opciones del menú lateral (también «Archivadas») lo cierran al tocarlas.
- Calendario: los filtros dicen al lector de pantalla qué está elegido y, al cerrar «+N más», el foco vuelve a su botón.
- «Aplicar plantilla» ya no muestra paréntesis dentro de paréntesis, y «No se pudo copiar» en Releases sale como error.
- Los ficheros en codificación de Windows ya no pierden sus últimos caracteres al importarlos.

### Cambios técnicos / DB

- Importar un proyecto con decenas de miles de tareas en una columna ya no bloquea el servidor.
- Importar tareas comprueba el acceso al proyecto antes de aceptar el texto, y el deshacer ya no lee operaciones que no usa.
- El registro de actividad espera a las escrituras en curso antes de darse por guardado.

## v1.57.0 — 2026-11-16 18:48

Importar y exportar tareas en JSON, responsable sin email, dependencias que vuelven al rehacer y caza de bugs

### Nuevas funcionalidades

- Importar tareas en el tablero: botón «Importar» junto a «Varias tareas» para traer muchas tareas a la vez desde un JSON (pegado, del portapapeles, de un fichero .json o .txt o arrastrado), con vista previa, columna de destino y un solo deshacer. Acepta el fichero de Exportar, listas y varios JSON seguidos, como los que devuelve una IA.
- Exportar tareas: al marcar tarjetas, el botón pasa a «Exportar (N)» (también en la barra de selección) y las descarga en un .json o las copia, listas para volver a importarlas aquí, en otro proyecto o en otra instalación.
- Botones discretos «Copiar tarea» e «Importar tarea» (desde el portapapeles o un fichero) en el detalle de la tarea y en «Nueva tarea», que rellena el formulario con la tarea importada.

### Mejoras

- Ctrl+V sobre una tarea abierta solo la sustituye si lo copiado es exactamente una tarea en JSON; con cualquier otra cosa se pega como siempre.
- Del responsable se copia su identificador y su nombre, nunca su email; quien importa es siempre el creador de las tareas nuevas, y una dependencia hacia otro proyecto se ignora.
- Deshacer un pegado o una importación borra también las etiquetas que creó, si nadie más las usa.
- El color del icono de la app elegido con las flechas se guarda aunque cierres o recargues la pestaña justo después.
- Las descargas ZIP con muchos adjuntos se preparan antes.

### Correcciones

- Al rehacer la creación (o deshacer el borrado) de una tarea, las tareas que otra persona hizo depender de ella recuperan la dependencia.
- Deshacer el rol «Presupuesto» vuelve a desactivar el campo Coste que había activado.
- Al quitar el rol de administrador, sus tarjetas en proyectos de equipo que ya no ve quedan sin asignar.
- Con un método de entrada (japonés, chino…), Enter ya no guarda el título ni elige un bloqueo a medio escribir.
- Los avisos, emails y mensajes de Telegram y WhatsApp ya no cortan un emoji por la mitad.
- Borrar etiquetas o entregables, las acciones de Google e invitación en Usuarios y las preferencias del perfil avisan «Sin conexión» cuando no hay red.

### Cambios técnicos / DB

- La importación de tareas va por una ruta propia con su tope (5 millones de caracteres), no por una acción de servidor de 1 MB.
- Un JSON con miles de etiquetas no válidas ya no puede ocupar el servidor, y rehacer no supera el tope de 50 etiquetas.
- Los identificadores que llegan del navegador solo admiten letras, cifras, «_» y «-»: uno con caracteres raros es «no encontrado», no un error inesperado.
- Huellas de deshacer que cubren las dependencias, compatibles con las ya guardadas, y prueba que ata el dibujo del icono a su revisión.

## v1.56.0 — 2026-11-16 00:46

Copiar y pegar tareas como JSON, ZIP del plan en inglés, codificaciones más listas, icono con flechas y adiós al formato antiguo de deshacer

### Nuevas funcionalidades

- En el detalle de una tarea, Ctrl+C sin texto seleccionado copia la tarea entera como JSON y Ctrl+V fuera de un campo de texto pega un JSON de tarea sobre ella (también desde el menú ⋯ «Copiar tarea (JSON)» y «Pegar tarea»), con «Tarea copiada» y «Tarea pegada». Sirve para pasar tareas entre proyectos o pedirle a una IA que rellene una.
- PRUEBAS.pdf: lista de lo que hay que probar en una instalación real (Google, WhatsApp, Telegram, email, Stripe, Railway…).

### Mejoras

- El ZIP de adjuntos del plan de trabajo usa la carpeta attachments/ cuando el plan se genera en inglés.
- Un HTML en UTF-8 que declara otra codificación (iso-8859-1) se ve bien.
- Cambiar el color del icono de la app con las flechas guarda el color en el que te detienes.
- Al pegar una tarea se entiende el JSON que devuelve una IA con texto alrededor, y el cuadro de pegado manual admite Ctrl+Enter.

### Correcciones

- Al deshacer el borrado de varias tareas vuelven también los bloqueos entre ellas, aunque se rehaga y se deshaga varias veces.
- Ctrl+C con una imagen seleccionada copia la imagen, no la tarea; Ctrl+V con el foco en una casilla o en la fecha pega la tarea.
- En la vista previa de un HTML, ir a un #apartado al abrirlo desde otro documento es fiable.

### Cambios técnicos / DB

- Se retira el formato antiguo de las huellas de deshacer: una acción guardada con él avisa y se descarta sin cambiar nada.
- El email de la persona responsable solo va en el JSON copiado si la tarea es tuya o eres administrador.
- Pegar un JSON enorme o malicioso ya no puede ocupar el servidor.
- Los botones de las columnas Agenda y Lista ya no se redibujan con cada cambio, y los iconos de la raíz responden 304 (ETag).

## v1.55.0 — 2026-11-14 20:28

Adjuntos en el plan de trabajo para IA, HTML enlazados y en Latin-1 o UTF-16, archivar y borrar al instante, botones de columnas vacías y flechas en los grupos de opciones

### Nuevas funcionalidades

- Plan de trabajo para IA: «Descargar adjuntos» baja un ZIP con una carpeta por tarea (adjuntos/03-titulo/…) y el texto del plan cita cada adjunto por su ruta en el ZIP, también las imágenes pegadas en las descripciones.
- Documentación: un enlace de una página HTML a otra de la misma Documentación (tema2.html, tema2.html#apartado) la abre en el visor; si no existe, el enlace queda apagado.

### Mejoras

- Las páginas HTML, textos y Markdown en Latin-1, Windows-1252 o UTF-16 se ven con sus tildes en la vista previa.
- Archivar o borrar desde el detalle de una tarea cierra la ventana y quita la tarjeta al instante; si falla, vuelve a su sitio y se recupera lo escrito.
- Las tareas fijas de cada columna de plan llevan su propio ritmo («cada dos», «cada tres»).
- Los botones de las columnas especiales se apagan sin tarjetas; al tocarlos dicen por qué.
- Salir por un enlace del pie de la release o del plan con el texto cambiado pide confirmación.
- Los grupos de opciones (icono de la app, tema, idioma, emails, agrupar) se recorren con las flechas.
- /favicon.ico, /apple-touch-icon.png e /icon.png usan el color del icono de la instalación, y el nombre corto bajo el icono se acorta.
- Un enlace a un documento que está en la papelera o ya no existe avisa.

### Correcciones

- La vista previa de un HTML ya no deja pasar contenido dentro de <template> (shadow DOM declarativo).
- Un HTML con charset=unicode (Word) sin BOM ya no se ve como caracteres chinos, y un binario que empieza como UTF-16 ya no se toma por texto.
- Un enlace de un HTML a sí mismo se desplaza dentro de la vista previa en lugar de abrir otra pestaña.
- Cambiar la columna desde el detalle dos veces seguidas ya no descoloca la tarjeta.
- «Reintentar» al descargar adjuntos vuelve a mostrar el indicador.
- Un adjunto llamado «.» o «..» ya no da una ruta especial dentro del ZIP.

### Cambios técnicos / DB

- Column.planCount para el ritmo de las fijas por columna.
- Las rutas fijas de iconos se generan con el color elegido y caché corta.
- El icono de la app guarda unos segundos el fallo de la base de datos para no reintentar en cada petición.

## v1.54.0 — 2026-11-14 04:01

Plan de trabajo para IA, versiones y tope del programa, icono de la app por instalación, esqueleto de carga del tablero y baja con contraseña de Google

### Nuevas funcionalidades

- Columna «Plan de trabajo para IA»: «Generar plan de trabajo» crea en dos pasos un plan en Markdown para un agente como Claude Code, con tareas fijas «Siempre en el plan», plantillas de cabecera y pie, Copiar, .md/.txt y guardado en Documentación con versión.
- Icono de la app por instalación (Administración → Ajustes): el color de uno de los temas y el nombre de la organización, para distinguir dos Pizarro en el mismo móvil.
- Los administradores reciben un aviso cuando un proyecto privado pasa a ser de equipo al borrarse una cuenta.

### Mejoras

- La plantilla «Curso o máster» une Ejercicios y exámenes, quita «Hecho» y trae la columna de plan para IA.
- El programa del curso se guarda como «Programa – fecha_vN.pdf» sin sustituir el anterior, y una columna Programa admite como mucho 100 sesiones.
- Todas las columnas especiales tienen el botón de acción con el mismo aspecto que «Generar Release».
- Al cambiar de proyecto vuelve un esqueleto del tablero con cuatro columnas y su cabecera; Releases, Documentación y Ajustes tienen el suyo.
- «Volver a entrar con Google» para borrar la cuenta exige escribir la contraseña de Google.
- Un administrador que abre un proyecto de equipo fuera de su lista ve su menú completo y puede «Añadir a mis proyectos».
- Aplicar plantilla: avisa de las tareas fijas que pasan a normales, «Añadir lo que falte» vuelve a mostrar los tipos generales que usa la plantilla y hay un límite de cambios.
- El aviso de copias muestra la hora con segundos y el nombre de cada copia.
- La pestaña «Releases» de Ajustes del proyecto pasa a llamarse «Plantillas» e incluye las del plan.

### Correcciones

- La opción elegida en Aplicar plantilla (y en otras tarjetas de opción) se lee en modo oscuro.
- Mover con Alt+flechas varias veces seguidas ya no descoloca la tarjeta.
- Una release o un plan con más de 500 tareas avisa claramente en lugar de dar un error en inglés.
- En el móvil, el «+» flotante respeta el tope del Programa y ya no tapa el panel de tareas fijas.
- Una tarea fija se puede arrastrar del panel de una columna al de otra.
- Un bloque de código sin cerrar en una descripción ya no rompe el plan de trabajo.
- Los documentos HTML de Documentación pierden también sus <link> (precargas y dns-prefetch).

### Cambios técnicos / DB

- Publicar el programa ya no bloquea las subidas del resto de proyectos.
- El límite de Aplicar plantilla no se puede saltar con cambios que fallan al final.
- QA más estable con la máquina cargada (QA_CPU_THROTTLE para probar con la CPU frenada).

## v1.53.0 — 2026-11-13 20:04

Plantilla de curso con programa en PDF, aplicar plantilla a un proyecto, arrastrar la selección entera, Google Slides, HTML en Documentación y baja con Google

### Nuevas funcionalidades

- Plantilla «Curso o máster» y proyecto de ejemplo «Preparación de un curso»: columnas para ideas, materiales, ejercicios, exámenes, programa y seguimiento de alumnos, y tipos de tarea con un encargo listo para un agente de IA.
- Columna con el rol «Programa del curso»: cada tarjeta es una sesión y «Publicar programa (PDF)» genera el programa del curso y lo guarda en Documentación.
- «Aplicar plantilla» en Ajustes del proyecto: añadir lo que falte de una plantilla o cambiar a otra emparejando columnas y tipos, sin borrar nada con tareas y con deshacer durante 24 horas.
- Arrastrar una tarjeta seleccionada mueve toda la selección, con un montón numerado, las demás atenuadas y el hueco «N tarjetas irán aquí»; también con Alt+flechas.
- Google Slides junto a Docs y Sheets: «Nuevo Slides» y @slides en las tarjetas.
- Documentación admite páginas HTML, que se ven en un marco aislado sin scripts ni contenido externo.

### Mejoras

- Borrar tu cuenta si entras con Google y no conoces tu contraseña: con el código de tu app, un código por email o volviendo a entrar con Google.
- Al borrar una cuenta, sus proyectos privados sin más miembros pasan a ser de equipo (los ven los administradores), salvo que marques «Borrar también estos proyectos».
- Cerrar «Generar release» con el texto cambiado pide confirmación.
- «La reducción es correcta» confirma la copia que estás viendo; si ha llegado otra entretanto, avisa.
- Duplicar con adjuntos avisa claramente si el disco del servidor está casi lleno.
- El menú de la columna muestra el icono y una explicación de cada rol.

### Correcciones

- Los párrafos vacíos del editor con barra ya no salen como &nbsp; en las releases copiadas, .md y .txt.
- Confirmar la reducción mientras se hace una copia ya no hace volver el aviso.
- Al cambiar de plantilla, las tareas archivadas de una columna unida a otra se recuperan en la columna de destino.
- El paso 2 de «Cambiar a esta plantilla» dice si un tipo general se ocultará o volverá a verse, como el resumen.
- Los enlaces internos (#apartado) de un HTML en Documentación desplazan la vista previa en lugar de romperla.
- «Borrar mi cuenta» solo ofrece las formas de confirmar que tiene el servidor y recargar tras volver de Google no reabre el diálogo.
- El PDF del programa no repite el tipo en el título de cada sesión.

### Cambios técnicos / DB

- Tiempo máximo de conexión a PostgreSQL por defecto de 20 s (DATABASE_CONNECT_TIMEOUT_MS).
- El Markdown del PDF del programa se procesa en el proceso de PDF, no en el servidor web.
- Limpieza de párrafos vacíos sin tiempo cuadrático con líneas largas de espacios.
- El borrado de cuenta descarta el historial de deshacer y las exportaciones después de comprobar con el candado que se puede borrar.

## v1.52.0 — 2026-11-13 16:46

Repeticiones en el calendario, borrar tu cuenta, duplicar con adjuntos, releases con barra de formato, tableros grandes fluidos y textos más breves

### Nuevas funcionalidades

- Las tareas que se repiten muestran sus apariciones futuras en el Calendario (con borde discontinuo) y como serie repetida en el calendario suscrito y en el .ics.
- «Nueva tarea» tiene el campo «Repetir» (cada día, semana o mes), igual que el detalle.
- Puedes borrar tu propia cuenta desde «Mi perfil», con contraseña, verificación en dos pasos y la palabra BORRAR; lo que creaste en proyectos compartidos queda como «Usuario eliminado».

### Mejoras

- Duplicar una tarea copia también sus adjuntos y documentos de Google enlazados; cada copia es independiente y cuenta para la cuota.
- Con «Con barra de formato» en Mi perfil, el texto de las releases se edita con la misma barra que las descripciones, sin «Editar / Vista previa».
- Al cambiar de proyecto, en lugar de columnas grises se dibuja el contorno del logo (solo si la carga tarda).
- Tableros con cientos o miles de tarjetas: el buscador y el arrastre van fluidos también en equipos lentos.
- Textos más breves en Administración, Mi perfil, Calendario, Documentación, importar y la instalación; los detalles pasan a notas «i».
- Los botones que no harían nada (vaciar una papelera vacía, Guardar sin cambios, Limpiar sin filtros…) aparecen atenuados y desactivados.
- Las copias de seguridad nunca borran la última copia buena y avisan si la última es mucho menor (con «La reducción es correcta» si fue a propósito).
- Exportar un proyecto incluye la papelera de Documentación, la cuota propia y los datos de los documentos de Google.
- Una importación cortada por un reinicio ya no deja ficheros sueltos.

### Correcciones

- Guardar un formulario sin conexión avisa «Sin conexión: no se ha guardado» en lugar de «Algo ha fallado», y conserva lo escrito.
- El .ics de una columna Agenda limita las series de repetición y su texto, como el calendario suscrito.
- La copia de una tarea muestra en su descripción las imágenes de sus propios adjuntos copiados, no las de la original.
- Al exportar e importar un proyecto, las imágenes de descripciones y comentarios se siguen viendo.
- En el Calendario sin conexión, mover una tarea o un entregable vuelve a su día con el aviso de sin conexión.
- Sin conexión, «Borrar los borradores al cerrar sesión» y borrar una release o sus adjuntos avisan en lugar de quedarse a medias.
- En «Nueva tarea» recuperada de un borrador, el día de «Repetir» sigue a la fecha límite.

### Cambios técnicos / DB

- TRUST_PROXY decide si la IP se toma de X-Real-IP / X-Forwarded-For (sí por defecto en Docker y Railway; no con npm start).
- Conexión a PostgreSQL con tiempo máximo de 10 s (DATABASE_CONNECT_TIMEOUT_MS) y DATABASE_POOL_SIZE validado.
- Imagen Docker unos 43 MB más pequeña y páginas legales con unos 45 KB menos de JavaScript.
- El calendario suscrito anota sus consultas como mucho una vez cada 6 horas por dirección.
- Acciones de GitHub actualizadas, Dependabot con 7 días de espera y minimatch corregido en la herramienta de lint (0 vulnerabilidades).

## v1.51.1 — 2026-11-13 10:36

Dependencias al día: Next 16.4.5, editor 3.32.3 y librería de emails con su corrección de seguridad

### Correcciones

- La librería de envío de emails se actualiza a una versión que corrige cómo interpreta direcciones raras (avisos de seguridad de nodemailer).
- Al abrir un diálogo (por ejemplo, Nueva tarea), si entras muy rápido en otro campo el foco ya no salta de vuelta al título.

### Cambios técnicos / DB

- Next 16.4.5, editor TipTap 3.32.3, nodemailer 10.3.1, marked 18.1.3, lucide-react 1.69.0, Tailwind 4.3.4 y @types/qrcode 1.5.6 (todas publicadas hace al menos 7 días).
- fast-uri 3.1.9 (dependencia de la herramienta de Prisma) con sus avisos corregidos; sin vulnerabilidades en las dependencias de producción.
- Prueba del tablero más estable: espera a que la caja de comentario se vacíe tras guardar.

## v1.51.0 — 2026-11-12 23:24

Guía de instalación en getpizarro.com, plantilla de autenticación de WhatsApp, funciona sin conexión, copias que siempre se restauran y cinco vueltas de revisión y caza de bugs

### Nuevas funcionalidades

- Guía de instalación completa y sencilla en getpizarro.com (/instalar/), en español e inglés.
- WhatsApp: el código de verificación llega con una plantilla de autenticación («Copiar código»), como exige Meta.
- Administración → Ajustes → Instalación: cambiar el nombre de la organización, el idioma por defecto y la zona horaria.
- «Reenviar invitación» para quien aún no ha entrado, e idioma al crear un usuario.
- Workflow «Mover stable» para poner la rama stable en la última versión sin publicar otra.

### Mejoras

- Sin conexión o con el servidor reiniciándose, la app ya no se cae: avisa, conserva lo escrito y se pone al día al volver.
- Las pestañas en segundo plano liberan su conexión en vivo; en red local sin HTTPS ya no se cuelga con muchas pestañas.
- Los conflictos de edición solo saltan si se cambia el mismo campo, también desde otra pestaña propia.
- Varias personas pueden comentar a la vez y todas ven todos los comentarios.
- Las contraseñas se comprueban en hilos aparte y con tope: un ataque de muchos intentos ya no frena la app.
- Recargas escalonadas tras cambios ajenos, menos precargas, caché en Administración y menos JavaScript en el navegador.
- Deshacer con muchos adjuntos, arrastrar con muchas tarjetas y la cabecera del tablero con nombres largos van mejor.
- Accesibilidad: «Saltar al contenido», tarjetas y campos del detalle con nombre, atajos anunciados y foco correcto.
- Los títulos cuentan los emojis como se ven y el contador dice cuánto cabe de verdad.
- Los resúmenes por email ya no esperan a las copias de seguridad; la copia usa su propia conexión.

### Correcciones

- Las copias de instalaciones con más de 500 tareas o comentarios vuelven a restaurarse siempre.
- Configurar un destino externo ya no borra de golpe los ficheros de las copias locales.
- Una descripción preparada a propósito ya no puede congelar el servidor al generar un calendario .ics.
- Con npm start, una instalación nueva muestra el código del asistente y crea las plantillas de serie.
- Cambiar el idioma en el asistente o en Mi perfil ya no borra lo escrito.
- Las invitaciones salen en el idioma de la instalación o el elegido.
- Una release ya no se registra con el título antiguo de una tarea renombrada mientras tanto.
- Si otra persona borra la tarea que tienes abierta, se avisa y se ofrece copiar tu texto.
- Avatares y calendario con emojis en el nombre, caracteres nulos en filtros, cuotas imposibles y otros detalles.

### Cambios técnicos / DB

- Bloqueos advisory en un único módulo, copia y subida externa con bloqueo entre procesos, conexiones pg con tope.
- Pruebas más estables (sin esperas fijas ni topes frágiles), nuevas suites e2e e install-e2e, diccionarios por tema.
- La rama stable se mueve con un token comprobado antes de usarlo.

## v1.50.0 — 2026-11-11 03:19

Avisos por Telegram y WhatsApp, guías de conexión en getpizarro.com, versiones con nombre para todas las instalaciones, informar de errores y tres vueltas de revisión y caza de bugs

### Nuevas funcionalidades

- Avisos por Telegram (gratis) y WhatsApp (de pago, API oficial de Meta): los activa un administrador en Ajustes y cada persona conecta su canal en Mi perfil, eligiendo qué avisos recibe.
- Guías de conexión en getpizarro.com: iniciar sesión con Google, Google Docs y Sheets, Telegram y WhatsApp.
- «Informar de un error» en Historial de versiones (en versiones oficiales) y «Copiar información técnica» para administradores.
- Las instalaciones de Railway pueden seguir la rama stable, que solo avanza con versiones publicadas.

### Mejoras

- El tablero, los ajustes, el calendario, las releases y el informe cargan mucho más rápido en instalaciones grandes.
- Abrir «Nueva tarea» u otros diálogos ya no hace parpadear el tablero.
- Las personas que no son administradoras pueden crear proyectos privados desde el selector.
- Dos personas pueden editar el título de la misma tarea sin que se pierda lo que escribe ninguna.
- La sesión caducada ofrece «Iniciar sesión» y conserva lo que estabas escribiendo.
- Las pantallas a las que llegas desde un email y la verificación en dos pasos salen en tu idioma.
- Los adjuntos y documentos conservan su nombre con paréntesis, comas o &, y la extensión aunque el nombre sea largo.
- La búsqueda de archivadas ignora las tildes.
- La web ya no repite el precio en la portada y enlaza a las guías; el pie indica la autoría del proyecto.
- Las acciones de GitHub van fijadas a commits exactos y Dependabot propone las actualizaciones.

### Correcciones

- Una release ya no se despliega si otra persona movió alguna de sus tareas mientras tanto.
- Las release notes, el informe PDF, los avisos y los ajustes ya no mezclan textos en español en la interfaz en inglés.
- Los códigos de release son los mismos para todo el equipo aunque cada persona use un idioma.
- El texto con `<`, `>` o `&` ya no sale como `&lt;` en avisos, emails, releases ni en el calendario suscrito.
- El informe PDF corta los títulos muy largos y ya no imprime los emojis como basura.
- Un cambio de cuota se aplica al momento a las subidas, y una subida que no cabe se rechaza antes de guardarla; con el disco lleno, el aviso lo dice.
- Deshacer muchas tarjetas ya no choca con otra persona que mueve las mismas.
- Los avisos de cambio de fecha ya no se pierden si el servidor se reinicia, aunque esté parado más de un día.
- Con `npm start`, las subidas ya no se guardan dentro de la carpeta que borra cada compilación.
- El resumen diario ya no cuenta como nuevas tus propias tareas.

### Cambios técnicos / DB

- Migraciones 20261120100000 (mensajería: UserChannel, TelegramLinkCode; las preferencias de WhatsApp salen de User) y 20261120130000 (primer intento de los avisos de fecha).
- Límite de memoria del generador de PDF (PDF_WORKER_MAX_MB) y limitador de intentos con IPv6 /64 y bloqueos de seguridad aparte.
- El workflow Release mueve la rama stable (con STABLE_PUSH_TOKEN opcional) y no republica una versión ya etiquetada.
- Plantilla de incidencias, SECURITY.md y Dependabot.

## v1.49.0 — 2026-11-10 23:41

Gratis también para centros educativos, «Nuevo proyecto» mucho más simple, web más concisa con «Instalación» en el menú, y correcciones de la revisión

### Nuevas funcionalidades

- Pizarro es gratis también para centros educativos: docencia, aprendizaje, investigación académica y gestión del propio centro.

### Mejoras

- «Nuevo proyecto» es mucho más simple: nombre, un desplegable «Empezar con» y una línea que describe la opción.
- Cerrar una tarea con un comentario a medio editar pide confirmación, y «Descartar cambios» también descarta el renombrado de una subtarea.
- Los borradores de comentarios se borran siempre al cerrar sesión.
- La web tiene «Instalación» en el menú y deja solo lo que distingue a Pizarro.
- Mientras subes un archivo, los comentarios de otras personas siguen apareciendo al momento.
- Los textos en inglés repetidos usan siempre la mejor traducción (por ejemplo, «Inline code» en la barra de formato).

### Correcciones

- Deshacer un comentario recién escrito ya no deja su texto en los avisos de otras personas.
- Deshacer el borrado de un comentario devuelve el texto a sus avisos.
- Una escritura de archivo fallida ya no deja ficheros sueltos.
- Relanzar a mano la publicación de una versión ya publicada se detiene antes de cambiar nada.

### Cambios técnicos / DB

- Limpieza: traducciones sin uso y repetidas, restos antiguos y nuevo `npm run i18n:unused`.
- Las pruebas en navegador buscan solas el Chromium instalado.

## v1.48.0 — 2026-11-10 02:03

Nueva web de getpizarro.com con capturas reales, deshacer mucho más rápido, apagado que espera a las subidas, micrófono del título solo al editarlo y columnas que indican que siguen

### Nuevas funcionalidades

- Nueva web del producto en getpizarro.com: explica qué es Pizarro con capturas reales de la app, en español e inglés y en modo claro y oscuro.

### Mejoras

- El micrófono del título solo aparece mientras editas el título, sin que el título se mueva.
- Las columnas con más tarjetas de las que caben tienen las esquinas inferiores rectas para indicar que siguen.
- Deshacer y rehacer tras mover cientos de tarjetas es mucho más rápido y ya no satura la base de datos.
- Al reiniciar o actualizar, el servidor espera a que terminen las subidas en curso y avisa al balanceador.
- Al pegar más de 100 subtareas, el aviso dice cuántas no caben.

### Correcciones

- Una subida cortada por un reinicio ya no deja un adjunto roto.
- Los avisos de un comentario editado o borrado ya no conservan el texto antiguo.
- Quitar y volver a poner una mención ya no avisa dos veces.
- Pegar HTML enorme o malformado ya no congela la pestaña.
- El recordatorio de licencia desaparece en cuanto registras la licencia o declaras uso personal.
- Mover o archivar muchas tarjetas mientras se genera una release ya no puede chocar con ella.
- El menú lateral en inglés vuelve a decir «Notifications».

### Cambios técnicos / DB

- Limpieza del repositorio: código muerto, scripts sueltos y restos del nombre antiguo.
- La publicación manual de versiones solo funciona desde main y los permisos de los workflows son mínimos.
- Nueva columna Notification.commentId (migración 20261119110000).

## v1.47.0 — 2026-11-09 21:25

Web getpizarro.com y recordatorio de licencia, comentarios editables con borrador y menciones legibles, pegado de imágenes y tablas fiable, detalle de tarea más cómodo

### Nuevas funcionalidades

- Web del producto en getpizarro.com: qué es, cómo se instala, precios y licencia, en español e inglés.
- Recordatorio discreto para administradores (como mucho una vez al mes) mientras la instalación no tenga licencia registrada ni esté declarada de uso personal; nada se bloquea.
- Administración → Licencia: registrar la licencia (titular y factura) o declarar uso personal.
- Editar tus comentarios con un lápiz discreto; se marcan «(editado)» y los demás lo ven al momento.
- El comentario sin enviar se guarda como borrador durante un día.
- Pegar una lista en «Añadir subtarea» crea una subtarea por línea.
- Las tablas copiadas de Word, Google Docs, Excel o una web se pegan como tabla.

### Mejoras

- Las menciones se ven como @Nombre resaltado mientras escribes, sin códigos.
- El título del detalle ocupa todo el ancho; «Guardado» aparece sin quitarle sitio.
- La columna de campos del detalle ya no tiene un scroll propio inútil.
- «Capturas y adjuntos (n)» muestra cuántos hay y los adjuntos se ordenan por nombre.
- Cerrar la tarea con la descripción o una subtarea a medio escribir pide confirmación.
- El enlace externo sin «https://» se completa solo.
- La barra de selección flota sobre el tablero sin cambiar el scroll de las columnas.
- Las plantillas de release se editan en su sitio, una a la vez.
- «Nuevo proyecto» reúne en una sola lista proyecto en blanco, ejemplos y plantillas.

### Correcciones

- Pegar una imagen en «Nueva tarea» ya no da avisos dobles de archivo vacío y funciona con el foco en cualquier parte.
- Copiar texto de Word, Excel u Outlook ya no adjunta una imagen de la selección.
- La importación de un proyecto grande con una conexión normal ya no se corta a los 30 minutos.
- Los avisos de asignación de varias tareas llegan en el idioma de quien los recibe.
- Dos guardados simultáneos de la descripción ya no se pisan.
- Una release ya no incluye una tarea archivada mientras se generaba.
- Ocultar a la vez los últimos tipos ya no deja el proyecto sin tipos.

### Cambios técnicos / DB

- Web estática en site/ generada con scripts/build-site.mjs y publicada con GitHub Pages.
- Nueva suite e2e de pegado y más comprobaciones en la del tablero.

## v1.46.0 — 2026-11-04 14:21

Pegar Markdown en la descripción, tablas e imágenes conservadas, campos de tarea más fiables, barra de formato como una sola caja y subidas lentas cortadas

### Nuevas funcionalidades

- Al chocar con el cambio de otra persona en el título o la descripción, el aviso ofrece «Copiar tu texto».

### Mejoras

- La barra de formato y el texto forman una sola caja: mismo borde, esquinas y contorno de foco, también pegada arriba y tras cambiar el tamaño de la ventana.
- El editor con barra muestra y conserva las tablas y las imágenes de Markdown.
- Coste y horas admiten coma decimal.
- Las subidas que van demasiado lentas se cortan y dejan libre el hueco para los demás.
- Con teclado en la tableta, Escape cierra primero el diálogo abierto y luego el menú.

### Correcciones

- Ya se puede pegar en la descripción texto Markdown con código dentro de una negrita o un enlace (antes no se pegaba nada).
- Abrir y guardar una descripción con una tabla en el editor con barra ya no la borra.
- «Sr. García…» o «a) …» ya no se convierten en listas numeradas perdiendo el texto; los escapes y el contenido de los fragmentos de código se conservan.
- «12,5» en coste u horas ya no se guarda como 125 ni se borra.
- Guardar un campo ya no borra lo que se estaba escribiendo en otro; el enlace externo sigue a deshacer y a los cambios de otros.
- Un borrador recuperado ya no pisa el cambio de otra persona.
- Cancelar con muchos cambios ya no borra ni pisa lo que hicieron otras personas.
- Un título enorme ya no frena el servidor.
- La pantalla de error en inglés ya no puede quedarse en blanco tras un despliegue; el canal en vivo se reabre si el servidor lo cierra; deshacer pendiente de confirmar ya no se anota como hecho; el color vuelve a la paleta abierta al pasar a móvil.

### Cambios técnicos / DB

- Prueba de exportar proyectos que ya no deja carpetas temporales.
- @tiptap/extension-code y @tiptap/extension-paragraph declaradas explícitamente.

## v1.45.0 — 2026-11-03 00:51

Deshacer con aviso y por lotes, PDF en segundo plano, modal de tarea más cómodo, títulos largos recortados y menos carga

### Nuevas funcionalidades

- Deshacer y rehacer avisan con su nombre si otra persona cambió lo mismo después, y piden confirmación.
- El conmutador Tablero/Lista es un solo icono junto al filtro, que no cambia de sitio.

### Mejoras

- Detalle de la tarea más ancho en escritorio, con los botones de guardar y cancelar siempre visibles y el color en un selector compacto cuando no cabe.
- La barra de formato fija ya no deja asomar nada por encima ni descuadra la esquina.
- Títulos largos: el campo se pone en rojo al pasarse y, al guardar, se recortan a 210 caracteres con aviso en lugar de perderse.
- Forzar el cambio de contraseña anula también la contraseña actual.
- Deshacer o rehacer acciones sobre cientos de tarjetas tarda una fracción de segundo (antes, varios segundos).
- Los PDF se generan en un proceso aparte: un informe grande ya no frena la app.
- El tablero no se recarga cada vez que vuelves a la pestaña si el canal en vivo funciona.
- En español, la pantalla de acceso y el tablero cargan unos 60 KB menos (el diccionario de inglés solo se descarga en inglés).
- Apagado ordenado al desplegar: se guardan los registros pendientes y se esperan los emails en curso.
- Los avisos sin leer se borran al año.

### Correcciones

- Los informes PDF con muchas tareas pendientes (más de unas 150 en una columna) fallaban siempre; ahora se generan y vuelven a mostrar el pie de página.
- Cancelar en el detalle con más de 10 cambios hechos ya no deja cambios antiguos sin revertir.
- El manual explica el límite de la privacidad de los proyectos privados frente a un administrador.

### Cambios técnicos / DB

- Generador de PDF en dist/pdf-worker.mjs (worker_thread).
- i18n separada en parte común y diccionario inglés cargado bajo demanda en el cliente.
- NEXT_MANUAL_SIG_HANDLE=1 y apagado propio.

## v1.44.0 — 2026-11-02 23:07

Revisión de toda la app: seguridad, rendimiento y fallos del tablero, las copias y el registro; cuadro propio en las columnas

### Nuevas funcionalidades

- Renombrar columna, el plazo de «Esperando» y el límite de tarjetas usan un cuadro propio de la app (el aviso del navegador no sale en algunas apps de móvil).

### Mejoras

- «Cancelar» en el detalle de una tarea deshace solo lo que hiciste tú desde que la abriste; lo que cambiaron otras personas se queda.
- La vista de lista muestra el candado de las tareas bloqueadas.
- El calendario suscrito deja fuera las tareas terminadas y sigue funcionando al cambiar la clave secreta del servidor.
- Importar CSV: las columnas terminadas van al final. Trello: se guardan los 200 comentarios más recientes de cada tarjeta. Tope de 25 MB para JSON y CSV. Jira deja de aparecer como origen admitido.
- Cada acción lee la sesión una sola vez (antes tres o cuatro); la presencia hace la mitad de peticiones y seguir una tarea ya no recarga el tablero de los demás.
- Las sesiones duran de verdad 14 días desde el último uso.
- «Instalar app» vuelve a aparecer en Android; el menú del móvil y los diálogos son accesibles con teclado y lector de pantalla.
- Copias: se guardan siempre las 3 más recientes y la variable BACKUP_PAUSE=1 detiene las automáticas mientras se restaura.

### Correcciones

- Seguridad: cambiar, restablecer o forzar la contraseña anula los cambios de email pendientes (alguien que conociera la contraseña podía quedarse con la cuenta).
- Seguridad: una petición enorme sin cuenta ya no puede llenar la memoria del servidor; las subidas se cortan al pasar del máximo aunque no indiquen su tamaño.
- Seguridad: con «solo Google», el formulario de contraseña ya no revela si la contraseña era correcta.
- Un mensaje con caracteres raros ya no bloquea para siempre el registro de Administración.
- Tras perder el disco o la base de datos, la primera copia automática ya no puede sustituir a la buena en el destino externo; la limpieza de ficheros no borra nada si la base está vacía.
- Un ZIP dañado ya no deja una importación colgada para siempre; los ZIP de releases ya no ocupan memoria más de la cuenta.
- Deshacer ya no deja tareas fijas fuera de la columna de release ni pisa roles de columna de otras personas.
- Deshacer el borrado de una tarea repetitiva ya no puede perderla; descartar deshaceres antiguos ya no borra ficheros que otro deshacer necesita; los comentarios importados conservan su autor.
- Los topes de subtareas, comentarios, tipos, proyectos privados y plantillas ya no se saltan con peticiones a la vez.
- Los recordatorios de «Esperando» ya no dejan sin email a otras personas cuando hay muchos.
- Textos sin traducir en el deshacer de una subida y en el nombre de una plantilla creada desde un proyecto.

### Cambios técnicos / DB

- next y eslint-config-next 16.4.3.
- Las rutas de subida salen del proxy (2 MB de cuerpo como mucho) y leen con tope propio; documentos y adjuntos comparten el tope de 300 subidas por minuto.
- Desempate de posiciones con una sola consulta; un sondeo de presencia por tablero.
- La importación comprueba el espacio en disco antes de recibir el archivo.

## v1.43.1 — 2026-11-02 20:24

Mantenimiento: seguridad y rendimiento de la importación, el calendario suscrito y las tareas bloqueadas, y correcciones

### Mejoras

- Importar desde Trello o CSV es mucho más rápido con archivos grandes y conserva el texto técnico como `Promise<void>`.
- Comprobar un bloqueo entre tareas pasa de hasta 1000 consultas a una sola.
- El calendario suscrito con «todas las de mis proyectos» muestra los mismos proyectos que la página Calendario.
- La página de presentación solo anuncia el pago con tarjeta y la factura automática cuando el enlace de pago existe.

### Correcciones

- El enlace secreto del calendario ya no puede quedar escrito en el registro de Administración si algo falla (tampoco los enlaces de restablecer contraseña o confirmar email).
- Una descripción preparada a propósito ya no puede bloquear el servidor al generar el calendario.
- Al mover o editar un entregable, Apple Calendar y Outlook ya actualizan la fecha.
- Dos bloqueos simultáneos A→B y B→A ya no dejan dos tareas bloqueadas en círculo.
- Importar un proyecto con muchísimas tareas encadenadas ya no deja el servidor colgado.
- Importaciones: un CSV con millones de filas, textos enormes o muchos comentarios ya no agotan la memoria; las tareas con más de 20 etiquetas se recortan (antes no se podían editar después); se evitan menciones falsas.
- La vista de lista ya no pinta cada tarea dos veces, e «ir a la tarea» desde un aviso funciona en esa vista.
- Los lectores de pantalla anuncian el límite superado en las pestañas de columna del móvil.
- Textos de ejemplo de Licencia y Textos legales traducidos.

### Cambios técnicos / DB

- Migración: fecha de última modificación en los entregables.
- Prueba intermitente de exportaciones estabilizada (el trabajador de fondo se detiene tras su prueba).
- marked pasa a dependencias de la aplicación y qrcode queda fijado.

## v1.43.0 — 2026-11-02 19:26

Importar desde Trello y CSV, calendario suscribible, límite por columna, tareas bloqueadas, vista de lista y licencia en Administración

### Nuevas funcionalidades

- Importar desde Trello (JSON) y desde CSV (Asana, Jira, Notion, GitHub Projects, Wekan, Kanboard…), además del ZIP de Pizarro.
- Suscribirse al calendario: enlace privado para Google Calendar, Apple Calendar u Outlook que se actualiza solo.
- Límite de tarjetas por columna: solo avisa, con la columna en rojo al pasarlo.
- Tareas bloqueadas: «Bloqueada por» otra tarea del proyecto, con candado en la tarjeta y enlace en el detalle.
- Vista de lista ordenable, junto al tablero.
- Administración → Licencia: muestra si la instalación tiene licencia comercial registrada (solo informativo) y lleva a la compra.
- Botón «Comprar» y precio «100 € + IVA» en la página de presentación; guía para configurar el pago con Stripe y la factura automática.

### Mejoras

- La barra de formato fija conserva el borde resaltado y las esquinas redondeadas del recuadro, y nunca sale de él.
- Las imágenes se reutilizan 10 segundos sin volver a preguntar, y las del detalle se cargan solo al aparecer en pantalla.
- Administración sigue con ocho pestañas: «Tipos de tarea» y «Plantillas de proyecto» se unen en «Tipos y plantillas».
- Tocar la etiqueta de un campo ya no corta el dictado.

### Correcciones

- El resumen diario parte del envío anterior y no pierde novedades aunque salga a otra hora.
- Una imagen borrada no puede volver a verse unos segundos por una lectura que coincidía con el borrado.
- En modo Markdown, la barra de formato fija ya no tapa los botones Guardar y Cancelar.

### Cambios técnicos / DB

- Migraciones: límite por columna, tarea que bloquea y suscripción al calendario.
- Diseño propuesto de reglas sencillas en docs/IDEAS.md (sin implementar).

## v1.42.0 — 2026-11-02 15:12

Precio de la licencia, dictado que se para al salir del campo, edición más cómoda en el móvil, imágenes más rápidas y seguridad del acceso

### Nuevas funcionalidades

- Precio de la licencia en la página de presentación: 100 €, pago único por servidor, con pago con tarjeta y factura (DNI opcional).

### Mejoras

- El dictado se para solo al pasar a otro campo o al pulsar fuera, en vez de seguir grabando.
- Móvil: el micrófono del título solo aparece mientras editas el título.
- Al editar la descripción, la barra de formato se queda fija arriba al hacer scroll.
- Las imágenes del tablero se sirven casi el doble de rápido, y siguen dejando de verse al momento al quitar el acceso.
- Desde un dispositivo recordado se admiten 10 intentos de contraseña en vez de 6: nadie puede bloquearte desde fuera tu propio equipo.
- La licencia deja claro que todo uso que no sea personal o familiar necesita licencia, sin excepciones.

### Correcciones

- El límite de intentos por cuenta ya no se puede saltar lanzando muchas peticiones a la vez.
- El enlace a la licencia mantiene el idioma elegido, y /licencia respeta el idioma de quien ha iniciado sesión.

### Cambios técnicos / DB

- Caché en memoria de los datos de cada adjunto y uso de la caché de permisos al servir imágenes; pruebas de revocación.
- Las imágenes WebP muy altas también se recomprimen.

## v1.41.0 — 2026-11-02 13:40

Licencia: gratis para uso personal y pago único para empresas; página de presentación simplificada; seguridad y correcciones

### Nuevas funcionalidades

- Licencia de Pizarro (LICENSE.md y página pública /licencia): gratis para uso personal; las empresas y profesionales necesitan una licencia de pago único por servidor, con actualizaciones gratis para siempre y sin soporte.
- Las condiciones del servicio por defecto incluyen el apartado «Licencia del software», y el pie del acceso enlaza a la licencia.

### Mejoras

- Página de presentación más corta y clara, centrada en lo que distingue a Pizarro: simple, pago único, tus datos en tu servidor; con precios y licencia. Se quitan la demo y la comparativa.
- La administración ya no enlaza a la página de presentación.
- Los micrófonos del título y de la descripción quedan perfectamente alineados.
- El límite por cuenta del acceso cuenta solo los intentos fallidos: quien acierta su contraseña ya no puede quedar bloqueado por sus propios intentos.
- Abrir una tarea ya no se anota en el registro de actividad (más ligero).
- Nueva cabecera de seguridad que aísla la pestaña de Pizarro de otras webs.
- Mi perfil explica a los administradores que la verificación en dos pasos también se pide al entrar con Google, y el registro anota esos accesos como «con Google y verificación en dos pasos».
- Nuevo proyecto: el nombre sugerido cambia al cambiar de ejemplo mientras no lo hayas escrito tú.

### Correcciones

- Liberar espacio nunca borra más elementos de los que se confirmaron, y la sección se actualiza si algo cambió.
- Archivadas: la búsqueda y «Cargar más» ya no se mezclan; recuperar una tarea que ya recuperó otra persona la quita de la lista.
- Un aviso repetido renueva su tiempo en pantalla en vez de desaparecer antes.

### Cambios técnicos / DB

- Se quita el límite por pareja IP+email, que ya no actuaba.
- Nuevo campo en el paso intermedio del acceso para recordar si vino de Google (migración).
- Prueba de que LICENSE.md y el texto de /licencia coinciden (npm run license:sync).

## v1.40.0 — 2026-11-02 12:42

Ejemplos de proyecto listos para usar, página de presentación mejorada, más seguridad en el acceso y correcciones

### Nuevas funcionalidades

- Nuevo proyecto → «Empezar desde»: proyecto en blanco o un ejemplo listo para usar (Equipo de software, Familia y casa, Preparación de un evento, Empresa y clientes), con sus columnas, tipos, campos y unas tarjetas de muestra con la etiqueta «Ejemplo».
- Administración → Ajustes: tarjeta «Página de presentación» con el enlace para verla.
- Página de presentación: secciones «Cómo se instala», «Precios» (próximamente, con el email de contacto) y «Preguntas frecuentes».

### Mejoras

- Inicio de sesión: además del límite por conexión, como mucho 6 intentos por cuenta cada 15 minutos.
- Los administradores que entran con Google pasan también por la verificación en dos pasos de Pizarro.
- Las imágenes de un proyecto dejan de verse en cuanto se quita el acceso (antes el navegador las guardaba hasta un día).
- Móvil: el título de la tarea ocupa como mucho dos líneas; al tocarlo se edita y se ve entero.
- El micrófono para dictar el título va dentro de la caja del campo.
- Liberar espacio: opciones de más de 7 y de 15 días.
- Ajustes del proyecto y de administración cargan más rápido (consultas en paralelo).

### Correcciones

- Dictado en Chrome para Android: ya no repite el texto («esto, esto es, esto es una…»).
- Liberar espacio ya no puede borrar adjuntos de una tarea recuperada ni un documento restaurado mientras tanto, y pide confirmar de nuevo si hay más contenido del mostrado.
- La purga automática de la papelera ya no borra el archivo de un documento restaurado a la vez.
- El aviso de cuota total superada mostraba «{used}» y «{limit}» sin rellenar a quien no es administrador.
- Archivadas: «Cargar más» ya no se pierde si se recupera una tarea mientras se pagina, ni mezcla resultados de una búsqueda anterior.
- Archivar varias tareas ya no cuenta ni anota las que ya estaban archivadas; recuperar dos veces seguidas no duplica el movimiento.
- Dos columnas creadas a la vez ya no superan el máximo ni comparten posición; mover una columna en el extremo no deja un deshacer vacío.
- Los avisos de error idénticos seguidos ya no se apilan duplicados.
- Una subida múltiple se detiene al alcanzar la cuota en vez de intentar todos los archivos.

### Cambios técnicos / DB

- Las subidas rechazan por tamaño declarado y por cola llena antes de ocupar un hueco de subida.
- El registro de errores del navegador rechaza cuerpos grandes antes de leerlos.
- Las cuotas generales se guardan en una sola transacción.

## v1.39.0 — 2026-11-02 02:29

Gestión del almacenamiento: cuotas configurables, desglose y liberar espacio por proyecto, y correcciones

### Nuevas funcionalidades

- Administración → Ajustes → Almacenamiento: dónde se guardan los ficheros, espacio del disco, cuánto ocupa cada cosa, los proyectos que más ocupan y las cuotas (por proyecto, 10 GB por defecto, y total opcional) sin tocar variables del servidor.
- Ajustes del proyecto → Adjuntos y límites → Almacenamiento: barra de uso, desglose (adjuntos de tareas activas y archivadas, copias en releases, documentación y su papelera), cuota propia del proyecto y acciones para liberar espacio: borrar copias de releases antiguas, adjuntos de tareas archivadas, vaciar la papelera y los 20 archivos más grandes.

### Mejoras

- Al superar la cuota, el aviso explica cómo liberar espacio o pedir que se amplíe (con enlace para admins); al desplegar una release que deja el proyecto por encima, se avisa.
- Tareas archivadas: búsqueda en el servidor por título o release y «Cargar más» (antes solo las 500 últimas).
- Crear varias tareas con responsable le avisa una vez («N tareas»).

### Correcciones

- Ya no llegan avisos de cambio de fecha si el cambio se deshizo o canceló.
- Archivar o borrar varias tarjetas funciona aunque otra persona haya quitado alguna.
- Recuperar una tarea que ya no está archivada da un aviso en lugar de moverla.
- Rehacer después de deshacer el despliegue de una release ya no mueve tareas sin release.
- Restaurar un documento de la papelera funciona aunque el proyecto esté al límite.
- Los emails de avisos distintos sobre la misma tarea ya no se bloquean entre sí.
- Solo quien lanzó una exportación o importación ve su estado; el kit de recuperación ya no muestra claves vacías.

### Cambios técnicos / DB

- Migración: Project.storageQuotaMb. Cuotas en AppState (uploadQuotaMbPerProject, uploadQuotaMbTotal); precedencia proyecto > variables > ajuste > 10 GB. src/lib/storage-cleanup.ts (borrado por lotes de filas y ficheros, invalida deshacer).

## v1.38.0 — 2026-11-02 01:44

Actualizaciones con versiones e imagen publicada, página de presentación con demo, subir archivos sin límite y descargas reanudables

### Nuevas funcionalidades

- Actualizaciones con versiones: cada release lleva su etiqueta en GitHub y una imagen Docker ya construida (ghcr.io/pla87/pizarro) para instalar y actualizar en segundos; se puede fijar o volver a una versión con --version.
- Aviso en Administración cuando hay una versión nueva de Pizarro, con enlace a las novedades y a cómo actualizar (se puede ocultar por versión o desactivar con UPDATE_CHECK=0).
- Página de presentación pública (/presentacion) con las funciones principales, comparativa con Trello, Asana, Notion y Jira, y una demo interactiva con un proyecto de ejemplo que funciona en el navegador.

### Mejoras

- Se pueden soltar o adjuntar todos los archivos que quieras de una vez: suben en cola de 3 en 3, con progreso y reintentos; un aviso indica los que no caben y por qué.
- La columna lateral del detalle de la tarea ya no tiene scroll horizontal y los colores se reparten en dos filas.
- Ajustes de correo y de Google más breves; cada proveedor indica de dónde salen el usuario y la contraseña.
- Exportaciones: la nueva sustituye a la anterior del mismo proyecto, las descargas se pueden reanudar si se cortan, se hacen dos a la vez y se deja más margen de disco libre.
- La guía de prueba en un VPS describe la instalación en un paso.

### Correcciones

- Cancelar o cerrar la tarea detiene las subidas pendientes; los contadores de la tarjeta no retroceden.
- El diálogo de nueva tarea no se cierra mientras crea y sube.
- Dos exportaciones casi simultáneas ya no se borran entre sí.
- El instalador ya no construye una versión sin publicar si GitHub no responde.

### Cambios técnicos / DB

- Workflow .github/workflows/release.yml (imagen multiarquitectura y GitHub Release con las notas del changelog); npm run release:tag. compose usa la imagen publicada (compose.build.yml para construir). Range/ETag en descargas de exportación. DISK_MIN_FREE_MB, PROJECT_TRANSFER_CONCURRENCY=2, LANDING_AT_ROOT, UPDATE_CHECK.

## v1.37.0 — 2026-11-02 00:16

Exportar e importar en segundo plano, dictado por voz, instalación en un paso y ajustes de interfaz

### Nuevas funcionalidades

- Exportar e importar proyectos en segundo plano, con barra de progreso: la exportación se descarga cuando está lista (disponible 24 horas) y se puede cerrar el diálogo; un aviso indica cuándo termina. Tienen su propia cola y no frenan las descargas de releases.
- Dictado por voz en títulos, descripciones y «Varias tareas» (botón de micrófono; gratis con el reconocimiento de voz del navegador). Se puede ocultar y cambiar de idioma en Mi perfil → Preferencias.
- Instalación en un paso en un servidor propio con un solo comando (deploy/get.sh), que también actualiza conservando la configuración y los datos; guía para Railway.

### Mejoras

- Documentación: botón de papelera en cada documento de la lista, sin abrirlo.
- Borrar proyecto: el nombre a escribir se ve fuera de la caja.
- Nuevo proyecto e importar: textos más cortos, «Crear como proyecto privado inicialmente» y el enlace de importar junto a los botones.
- La columna lateral del detalle de la tarea es más estrecha y deja más espacio a la descripción.
- Al sostener un archivo un segundo sobre «Siempre en la release» plegado, se abre para soltarlo en una tarea.

### Correcciones

- Una exportación solo la descarga quien la pidió y mientras siga gestionando el proyecto.
- El panel «Siempre en la release» vuelve a su estado tras soltar un archivo.
- El dictado en un título con menciones se guarda y respeta el largo máximo de cada campo.
- El aviso de exportación terminada sale una sola vez aunque haya varias pestañas abiertas.

### Cambios técnicos / DB

- Migración: ProjectTransferJob. PROJECT_TRANSFER_CONCURRENCY (1 por defecto). Máximo de 64 MB para los datos de un proyecto (project.json). Las copias de seguridad no incluyen exportaciones ni importaciones en curso. Permissions-Policy: microphone=(self).

## v1.36.1 — 2026-11-01 20:40

Guía de Google para dominio propio o dirección del servidor y correcciones de exportar e importar

### Nuevas funcionalidades

- Ajustes → Acceso con Google muestra la dirección pública de Pizarro (APP_URL), avisa si estás entrando por otra dirección y lista las direcciones de redirección de ambas para poder migrar sin cortes.
- Paso 0 en la guía de Google: dominio propio o dirección del servidor, y cómo pasar de uno a otro (Railway y Docker Compose).

### Mejoras

- Exportar: muestra el error del servidor si falla y, en Chrome, deja elegir dónde guardar el archivo mientras se descarga.
- El diálogo Nuevo proyecto no se puede cerrar mientras se importa.
- Importar respeta el orden de las tarjetas empatadas, de los tipos y de las plantillas, y conserva rutinas, avisos de espera ya enviados, seguidores y autor del contenido.

### Correcciones

- Importar usa el tamaño real de los archivos para la cuota y se detiene en cuanto la supera, sin bloquear las subidas de otras personas mientras importa.
- Nombres de adjuntos de releases y enlaces de Google importados saneados; títulos de más de 210 caracteres recortados con aviso.
- Etiquetas que solo se diferencian en mayúsculas ya no impiden importar.
- La cursiva sobre varias zonas en cursiva ya no rompe el texto; el menú «Más formatos» se coloca bien con el teclado del móvil.

### Cambios técnicos / DB

- Formato pizarro-project v1 con campos opcionales nuevos (compatible con los exports de la v1.36.0); lectura del export en una transacción RepeatableRead; límite del directorio central del ZIP.

## v1.36.0 — 2026-11-01 19:24

Exportar e importar proyectos, textos legales RGPD, diálogos fijos con el teclado del móvil y correcciones de la revisión

### Nuevas funcionalidades

- Exportar un proyecto (Ajustes del proyecto → General): con o sin adjuntos, y solo el tablero o todo el histórico (tareas archivadas, releases e historial). Descarga un archivo .pizarro.zip.
- Importar un proyecto desde ese archivo con «Importar desde un archivo…» en «Nuevo proyecto»: se crea un proyecto nuevo y las personas se asocian por email.
- Textos legales por defecto completos según el RGPD y la LOPDGDD, en español e inglés, para revisar por un profesional.

### Mejoras

- En el móvil, con el teclado abierto, los diálogos se quedan fijos en la zona visible y solo se desplaza su contenido.
- «Nuevo Doc» y «Nuevo Sheet» van en la misma línea.
- Los selectores de color de tipos y plantillas también se manejan con el teclado.

### Correcciones

- Con muchos PDF en cola se muestra el aviso «Hay muchos PDF generándose» en vez de un error genérico.
- En modo Markdown, el botón de cursiva ya no convierte la negrita en cursiva, y Mayús+Tab funciona con listas sangradas con tabuladores.
- El menú «Más formatos» se mantiene dentro de la pantalla y no se abre solo.
- Con Google configurado en el servidor ya se pueden guardar el dominio y el email de contacto público.
- Al cambiar servidor, puerto o usuario del correo aparece el campo de contraseña para escribirla de nuevo.
- Los registros ya no guardan enlaces de restablecimiento ni de confirmación.

### Cambios técnicos / DB

- Migración: TaskComment.authorName. Formato pizarro-project v1 (manifest.json, project.json y files/<sha256>) con comprobación de huellas y versión. PROJECT_IMPORT_MAX_MB (500 por defecto).

## v1.35.1 — 2026-10-31 14:16

Las apps instaladas se recuperan solas tras una actualización

### Nuevas funcionalidades

- Las pantallas de error ofrecen «Reintentar», «Recargar» y «Volver a iniciar sesión» (limpia la sesión y vuelve a la pantalla de acceso).

### Mejoras

- Tras una actualización, una página de acceso o de verificación en dos pasos que se quedó abierta (por ejemplo en la app instalada) se recarga sola en vez de fallar.
- Los errores del navegador en las páginas de acceso también quedan en Administración → Logs, marcados «(sin sesión)».

### Correcciones

- En la app instalada, iniciar sesión justo después de una actualización mostraba «Algo ha fallado» y no llegaba a pedir el segundo paso.

### Cambios técnicos / DB

- deploymentId de Next para detectar versiones distintas; /api/client-errors, /api/version y /api/auth/reset accesibles sin sesión (con límites).

## v1.35.0 — 2026-10-30 19:53

Textos legales editables, dominio propio, selector de color con teclado y anillos de foco sin recortar

### Nuevas funcionalidades

- Textos legales editables: nueva pestaña Administración → Textos legales con la política de privacidad y las condiciones en Markdown (español e inglés), vista previa, restaurar el texto por defecto, nombre del responsable y email de contacto.
- Guía para usar un dominio propio en Railway y redirección opcional al dominio principal (CANONICAL_REDIRECT=1).

### Mejoras

- El selector de color se maneja con el teclado: Tab entra en el color elegido, las flechas se mueven, Espacio o Enter eligen y el siguiente Tab sale.

### Correcciones

- Los anillos de foco ya no se recortan en el diálogo de tarea (Historial, Guardar…), en Varias tareas, en el menú lateral, en los registros ni al llegar al borde de una zona con scroll.

### Cambios técnicos / DB

- AppState legal.* para los textos legales; src/lib/canonical-url.ts.

## v1.34.0 — 2026-10-30 18:41

Guía de Google paso a paso con logo y páginas públicas, barra de formato en una línea y adjuntar el documento abierto

### Nuevas funcionalidades

- Guía paso a paso del acceso con Google, pantalla por pantalla de Google Cloud (Branding, Audience, Data Access, Clients), con botones para copiar cada dato y el logo de Pizarro (120×120) para descargar.
- Páginas públicas de privacidad y condiciones (/privacy y /terms), enlazadas desde la pantalla de acceso, con un email de contacto público opcional.
- Al crear una tarea desde Documentación, botón «Adjuntar «documento»» para añadir el documento abierto como adjunto.

### Mejoras

- La barra de formato ocupa siempre una sola línea: lo que no cabe pasa a «Más formatos». Se quita el botón de lista de tareas (para eso están las subtareas).
- Si hay 5 PDF esperando, los nuevos se rechazan con «inténtalo en un momento»; el informe semanal que falla se reintenta como mucho una vez por hora.
- El comando de emergencia de contraseñas queda apuntado en el registro de actividad.

### Correcciones

- Las tarjetas de opciones de Avisos por email se leen bien en todos los temas.
- Color de fondo en tema oscuro del calendario.

### Cambios técnicos / DB

- public/pizarro-logo-120.png; AppState google.publicContactEmail; acción de registro auth.resetLinkCli.

## v1.33.0 — 2026-10-30 16:33

Email y acceso con Google configurables desde Pizarro, más formato Markdown y plantillas de release para todo el proyecto

### Nuevas funcionalidades

- Acceso con Google configurable desde Administración → Ajustes (ID y secreto de cliente cifrado, dominio opcional, URIs para copiar y pasos en Google Cloud), sin variables del servidor.
- Avisos por email más claros: «Gmail de un administrador (uso familiar)» o «Servicio de correo de la empresa» con proveedores ya preparados (Workspace, Brevo, Mailchimp/Mandrill, SendGrid, Amazon SES, Mailgun, Microsoft 365) y botón para desactivar el envío.
- Barra de formato en todas las descripciones, también en modo Markdown: aumentar y reducir sangría (también con Tab y Mayús+Tab en listas), lista de tareas, cita, código, bloque de código, línea separadora y enlace (Ctrl+K).
- Las plantillas de proyecto de Administración incluyen cabeceras y pies de release.

### Mejoras

- Cualquier miembro del proyecto puede gestionar sus plantillas de release.
- Al cambiar de proyecto en los ajustes se mantiene la pestaña.

### Correcciones

- Las cabeceras y pies «Del proyecto» elegidos al generar una release ya no salen vacíos.
- Mover en el calendario una tarea de un solo día hacia atrás ya no falla.
- Los botones «+N» del calendario se cierran al volver a pulsarlos; en móvil se ven los rangos que acaban en los días del mes siguiente.
- Al cambiar servidor o usuario del correo, o el ID de cliente de Google, hay que volver a escribir la contraseña o el secreto.
- Más mensajes de error traducidos al inglés.

### Cambios técnicos / DB

- Migración: ProjectTemplate.releaseTemplates. Secreto de Google cifrado en AppState (rotación de claves y diagnóstico). Comprobación de traducciones también para errores del servidor.

## v1.32.0 — 2026-10-30 14:18

Email configurable desde Pizarro, ajustes del proyecto en pestañas con plantillas de release propias y arreglos del tablero

### Nuevas funcionalidades

- Envío de emails configurable desde Administración → Ajustes (servidor SMTP, botón «Usar Gmail», contraseña cifrada y email de prueba), sin tocar las variables del servidor.
- Cabeceras y pies de release propios de cada proyecto (Ajustes del proyecto → Releases), que salen en «Generar release» después de los tuyos, en el orden del proyecto.
- Ajustes del proyecto en pestañas: General, Tablero, Adjuntos y límites, Releases e Informes.

### Mejoras

- Al abrir una tarea desde Documentación, el visor conserva su ancho si caben los dos y la pareja queda centrada.
- El texto inicial de los tipos de tarea admite 20 000 caracteres, como las descripciones; si un texto pasa del límite se avisa en color de resaltado junto a copiar y borrar.
- El modal de editar tipo de tarea es más ancho.
- Los avisos de «Esperando» ya no se quedan cortos con muchas tareas, y los PDF tienen un tiempo máximo de 90 s para no bloquear a los siguientes.

### Correcciones

- Al soltar una tarjeta en otra columna ya no parece volver a su sitio.
- Soltar archivos entre dos tarjetas ya no crea una tarea: solo en el hueco libre bajo la última.
- El diálogo y la caja de descripción ya no cambian de tamaño al aparecer los iconos de copiar y borrar.
- El texto inicial de los tipos de tarea ya no se corta en silencio a 2000 caracteres.
- Al quitar el rol Esperando o Rutinas a una columna se borran sus ajustes (deshacer los recupera).

### Cambios técnicos / DB

- Migración: ProjectReleaseTemplate. Ajustes de email en AppState con la contraseña cifrada (incluida en la rotación de claves y en el diagnóstico). Avisos de espera por lotes con SQL; cola de PDF con tiempo máximo.

## v1.31.0 — 2026-10-30 13:19

Recuperar el acceso sin email, todo el calendario se arrastra, proyectos para admins y correcciones de la revisión

### Nuevas funcionalidades

- Sin email configurado, «Forzar cambio de contraseña» genera un enlace de un solo uso (30 minutos) que el admin copia y entrega; con email también puede copiarlo en vez de enviarlo.
- Comando de emergencia `node dist/reset-link.mjs <email>` para cuando ningún admin puede entrar (ver INSTALL.md).
- Calendario: las franjas de tareas con inicio y fin se arrastran para moverlas o se estiran por sus bordes; los entregables también se arrastran. Con deshacer.
- «Ver proyectos existentes» para administradores: lista los proyectos de equipo y permite añadirlos a sus proyectos de trabajo.
- Administración → Proyectos: un admin puede elegir proyectos para sí mismo y para otros admins pulsando su nombre.

### Mejoras

- La siguiente aparición de una tarea recurrente copia coste (sin pagar), horas estimadas, prioridad y cliente, y desplaza la fecha de inicio.
- El .ics de la columna Agenda exporta rangos de inicio a fin.
- Los «+N» del calendario abren la lista de franjas o entregables ocultos; en móvil aparecen los rangos que acaban después del mes.
- Los días «Esperando» se cuentan en días naturales de la zona de la app, igual en la tarjeta y en el aviso.

### Correcciones

- Convertir una columna en «Esperando» ya no dispara avisos de tareas antiguas; restaurar una tarea archivada reinicia su espera.
- Deshacer el borrado de una columna recupera los destinos de Rutinas; un destino no puede ser una columna terminada ni otra de Rutinas.
- El PDF de entrega al cliente muestra las menciones sin «@».
- El .ics ya no borra guiones bajos ni asteriscos dentro de palabras o enlaces.
- Deshacer entradas anteriores a la v1.30 vuelve a funcionar; restaurar una tarea conserva su origen de repetición y de Rutinas.
- Los documentos se revalidan siempre, así que quitar el acceso a un proyecto surte efecto al momento.
- Los nombres de archivo de las releases usan la fecha de la zona de la app.

### Cambios técnicos / DB

- Nuevas acciones moveDeliverable y setAdminProjectPick; página /projects. Menos consultas en subtareas, documentos y sugerencias de clientes.

## v1.30.0 — 2026-10-30 12:25

Un solo enlace externo, rangos en el calendario, recuperar el acceso sin email y un tablero más ligero en tiempo real

### Nuevas funcionalidades

- Calendario: con el campo «Fecha de inicio» activo, las tareas con inicio y fecha límite se dibujan como una franja de varios días (en móvil, «inicio → fin»).
- Recuperar el acceso: «¿Olvidaste tu contraseña?» aparece siempre; si el servidor no envía emails, explica las alternativas (Google o pedir a un admin que fuerce el cambio). Administración → Usuarios avisa si no hay ni email ni Google.
- Suelta archivos sobre una tarea de «Siempre en la release» para adjuntárselos; fuera de una tarea, dentro del panel, se crea una tarea fija con ellos.

### Mejoras

- Un solo «Enlace externo» por tarea: el campo opcional «Enlace de referencia» se integra en él.
- El borrador de tarea nueva guarda también los campos opcionales.
- La pestaña que mueve, edita, duplica, archiva o borra tareas ya no recarga todo el tablero por su propio aviso en tiempo real.
- El detalle de una tarea empieza a cargarse al pulsarla, así que se abre antes.
- La presencia y los avisos en tiempo real comprueban los permisos con menos consultas.

### Cambios técnicos / DB

- Migración: Task.externalUrl pasa a linkUrl si estaba vacío (si había dos enlaces distintos, el de referencia se añade al final de la descripción) y se quita de taskFields.
- Las acciones devuelven el id del cambio publicado (cid) en una lista de acciones revisadas; caché de acceso de 30 s para presencia y visores, vaciada al revocar.

## v1.29.0 — 2026-10-30 00:10

Campos opcionales y columna Presupuesto, cinco columnas especiales nuevas, visor de documentación ampliado y mejoras de rendimiento

### Nuevas funcionalidades

- Campos opcionales por proyecto (Ajustes del proyecto): coste con «pagado», horas estimadas y reales, prioridad, cliente, fecha de inicio y enlace de referencia. Se ven en el detalle, en la tarjeta y en los filtros.
- Columna «Presupuesto»: suma el coste de sus tareas en la cabecera y ofrece un resumen Pagado / Pendiente / Total. Activa el campo Coste, que no se puede desactivar mientras exista.
- Columna «Lista consolidada»: reúne las subtareas de todas sus tarjetas en una sola lista marcable, con copia como texto y PDF.
- Columna «Revisión con requisitos»: avisa antes de sacar una tarjeta con subtareas sin marcar.
- Columna «Agenda»: exporta sus tareas con fecha a un calendario (.ics).
- Columna «Rutinas»: muestra la próxima aparición de cada tarea recurrente y elige a qué columna va la siguiente.
- Columna «Entrega al cliente»: PDF de resumen sin comentarios ni datos internos.
- Documentación: zoom con clic en las imágenes, botones de nueva tarea y varias tareas en el visor, y soltar archivos sobre «Documentación» del menú para subirlos.

### Mejoras

- El visor de PDF e imágenes ocupa casi toda la pantalla y deja sitio para abrir una tarea al lado.
- El botón «Varias tareas» es más pequeño que el de «Nueva tarea», como en el móvil.
- Con 1 a 3 columnas, cada una mide lo mismo que con 4 (un cuarto del ancho).
- Mi perfil tiene una pestaña propia para las plantillas de release notes.
- Abrir una tarea y varias acciones sobre tareas hacen menos consultas; las subidas simultáneas hacen cola para no agotar la memoria.

### Cambios técnicos / DB

- Migraciones: campos opcionales (Project.taskFields y columnas de Task), roles BUDGET, CHECKLIST, REVIEW, AGENDA, ROUTINES y DELIVERY, Column.routineTargetColumnId y Task.routineColumnId con disparador.
- Como mucho 3 subidas procesándose a la vez en el servidor (el resto espera hasta 60 s). La suma global de almacenamiento solo se calcula si hay cuota global. INSTALL.md: no exponer el puerto 3000 sin el proxy.

## v1.28.0 — 2026-10-27 19:20

Columnas Esperando y Planificación semanal, varias tareas al lado, pestañas en Mi perfil y arreglos del tablero

### Nuevas funcionalidades

- Columnas «Esperando»: tras N días (3 por defecto) en la columna, avisa a la persona asignada (o a quien creó la tarea). Las tarjetas muestran «Esperando N d».
- Columnas «Planificación semanal»: el menú de la columna genera un PDF de la semana por día o por persona.
- Los roles Esperando y Planificación semanal se pueden poner en varias columnas del mismo proyecto.
- Suelta archivos en el hueco libre de una columna o en «Siempre en la release» para crear allí una tarea con ellos adjuntos.
- Botón «Varias tareas» encima del «+» del diálogo de nueva tarea: abre la creación múltiple al lado, con desplegable de proyecto.

### Mejoras

- El desplegable de proyecto solo aparece en la segunda tarea simultánea, más estrecho y separado del título; la primera siempre se crea en el tablero actual.
- Mi perfil se divide en pestañas: Cuenta, Preferencias y Avisos.
- Con tres columnas o más, el tablero ocupa todo el ancho en escritorio.
- El botón «Nueva tarea» ya no cambia de tamaño al arrastrar archivos sobre él.

### Correcciones

- El anillo de selección de la primera tarjeta de cada columna y del botón «+ Añadir» de las tareas fijas ya no se ve recortado.
- Deshacer un cambio de rol de columna devuelve el rol a la columna original y mantiene las tareas fijas como fijas.

### Cambios técnicos / DB

- Migración: roles WAITING y WEEKLY_PLAN, Column.waitingDays, Task.columnEnteredAt/waitingNotifiedAt con disparador al cambiar de columna; índice único de rol solo para NEXT_RELEASE e IN_PRODUCTION.
- Nueva tarea de mantenimiento «Recordatorios de tareas en espera» (cada hora). La restauración de copias borra también las funciones de la base.

## v1.27.0 — 2026-10-27 12:07

Soltar archivos en Nueva tarea, pestañas de Administración con forma de pestaña, Docker endurecido y guía de prueba en un VPS

### Nuevas funcionalidades

- Arrastra archivos al botón «Nueva tarea» para abrir el formulario con ellos ya adjuntos.
- Guía paso a paso para probar la instalación propia en un VPS, con copia a R2 y restauración (docs/PRUEBA-VPS.md).

### Mejoras

- Las pestañas de Administración muestran el foco redondeado arriba y recto abajo, como pestañas.
- Instalación propia endurecida: código de solo lectura, contenedor sin privilegios extra y rol de base de datos sin superusuario.

### Cambios técnicos / DB

- Dockerfile: el código pertenece a root; solo /app/uploads y /app/.next/cache son del usuario de la app. deploy/postgres-init crea el rol pizarro_app.

## v1.26.0 — 2026-10-26 01:27

Papelera de documentos, límites de adjuntos más flexibles, BACKUP_KEY más tolerante y aviso de versión nueva

### Nuevas funcionalidades

- Papelera en la documentación del proyecto: lo borrado se puede restaurar durante 7 días y después se elimina solo.

### Mejoras

- El total de adjuntos de una tarea puede superar el tamaño de un paquete ZIP de release (sus archivos se reparten en varios paquetes); solo cada archivo debe caber en un paquete.
- BACKUP_KEY admite también formato hex y se ignoran comillas y espacios; si no es válida, la página de copias explica por qué sin mostrarla.
- Tras un despliegue, una pestaña antigua avisa «Hay una versión nueva de Pizarro. Recarga para seguir.» en lugar de «Error inesperado».

### Correcciones

- El foco con el tabulador se ve completo en las pestañas de Administración y del tablero en móvil.
- Copias: restaurar no vacía una base de datos ajena sin --force, una copia fallida no deja volcados a medias y la subida al destino externo tolera ficheros borrados entretanto.

### Cambios técnicos / DB

- Migración: ProjectDocument.deletedAt y deletedById. Nueva tarea de mantenimiento documentsTrashPurge.

## v1.25.0 — 2026-10-25 20:22

Documentación del proyecto, copias completas con destino externo y restauración sin git, asistente de primer arranque e instalador, claves separadas y diagnóstico

### Nuevas funcionalidades

- Documentación del proyecto: nueva sección del menú para subir y consultar al momento textos, Markdown, PDF e imágenes.
- Copias de seguridad completas: base de datos y todos los ficheros, cifrados, con destino externo opcional (S3 compatible como Cloudflare R2 o Backblaze B2, o una carpeta montada) y botón «Copiar ahora a destino externo».
- Restaurar una copia sin git, con un solo comando (node dist/restore.mjs); la prueba mensual restaura de verdad en una base temporal.
- Instalación propia: asistente web del primer arranque (/setup, con código de un solo uso), instalador de un comando (deploy/install.sh) y kit de recuperación.
- Administración → Ajustes: Descargar diagnóstico para soporte, sin datos personales ni secretos (también node dist/doctor.mjs).

### Mejoras

- Al desplegar, el código de la release se añade delante del título sin quitar el anterior; los títulos admiten 210 caracteres.
- En el diálogo de release, las tareas fijas «Cada dos» o «Cada tres» indican si toca ahora, en la siguiente o dentro de N.
- Los avisos de cambio de fecha esperan 5 minutos.
- Claves separadas opcionales (TOKEN_SECRET y ENCRYPTION_KEY) con rotación gradual: cambiar SESSION_SECRET ya solo cierra las sesiones.

### Cambios técnicos / DB

- Migración: tabla ProjectDocument. Nuevos comandos dist/restore.mjs, dist/rotate-keys.mjs y dist/doctor.mjs; dist/restore-backup.mjs se sustituye por dist/restore.mjs.

## v1.24.0 — 2026-10-25 16:11

Comentarios por páginas con tope configurable y borrado que conserva el hilo, avisos de fecha agrupados, títulos con el código de la release y primeros pasos para instalarlo fuera de Railway

### Nuevas funcionalidades

- Al desplegar una release, cada tarea que pasa a producción (o al archivo) lleva delante su código: «R3R1: Respuesta».
- Administración → Ajustes: máximo de comentarios por tarea (500 por defecto, hasta 1000).
- Instalación propia con Docker Compose (Caddy con HTTPS automático, Postgres y la app) y guía docs/INSTALL.md.

### Mejoras

- Comentarios: se ven los 20 más recientes y «Ver anteriores» carga 100 más cada vez.
- Borrar un comentario con respuestas lo deja como «Comentario borrado» sin romper el hilo.
- Los avisos de cambio de fecha se agrupan: llegan unos 3 minutos después del último cambio, con la fecha final.
- La zona horaria (APP_TIMEZONE) se aplica al arrancar, también en el navegador, sin recompilar.
- Mantenimiento en un solo proceso a la vez, con su estado visible en Administración → Copias de seguridad; el control de salud comprueba también el disco.

### Cambios técnicos / DB

- Migraciones: TaskComment.deletedAt, tabla PendingDueNotice y tabla JobRun. Errores no capturados del proceso registrados en los logs.

## v1.23.0 — 2026-10-25 13:56

Tamaño máximo de un adjunto por proyecto sin recompilar, contadores de adjuntos exactos, Google bloqueado tras desvincular, aviso de copias atrasadas, Docs compartidos por proyecto y paso a privado sin perder miembros

### Nuevas funcionalidades

- Ajustes del proyecto: tamaño máximo de un adjunto (1–100 MB, nunca mayor que el total por tarea) y modo de compartir los documentos de Google.
- Aviso en Administración (y email a los admins) si la última copia de seguridad tiene más de 48 h.
- Administración → Usuarios: Permitir Google para quien tenga Google bloqueado.

### Mejoras

- Tras desvincular Google, no se vuelve a vincular solo: hace falta entrar con contraseña o que un admin lo permita.
- Pasar un proyecto de Equipo a Privado conserva a sus miembros (los admins que solo lo veían por su perfil pierden el acceso).
- Si un documento de Google se crea pero no se comparte, se avisa y queda marcado en la tarea.
- MAX_UPLOAD_MB se aplica al arrancar: cambiarlo ya no exige recompilar.

### Correcciones

- El total de adjuntos de una tarea se calcula siempre con los adjuntos reales (no puede quedarse con megas de adjuntos ya borrados).
- Borrar un tipo ya no pasa sus tareas a un tipo general oculto en ese proyecto; el calendario descarta fechas antiguas al recibir datos nuevos.

### Cambios técnicos / DB

- Migraciones: Project.fileMaxMb y googleShareMode, TaskLink.shareStatus, User.googleRelinkBlocked, tabla AppState e índice de avisos por fecha.

## v1.22.0 — 2026-10-25 11:42

Ritmo de las tareas fijas, crear tareas en otro proyecto, copiar y borrar la descripción, desvincular Google y endurecimiento tras la auditoría

### Nuevas funcionalidades

- Tareas fijas de la release con ritmo: En todas, Cada dos (releases pares) o Cada tres (múltiplos de 3).
- Nueva tarea en otro proyecto: desplegable de proyecto junto al título, con sus columnas, tipos, personas y entregables.
- Botones discretos para copiar (con formato) y borrar la descripción.
- Administración → Usuarios: Desvincular Google.

### Mejoras

- El aviso «Adjunto borrado» deshace exactamente ese borrado; Ctrl+Z sigue deshaciendo la última acción.
- Descarga de adjuntos de una release en varios paquetes protegida: si cambian a mitad, se avisa y se puede reintentar.
- Las copias de adjuntos del histórico se retoman solas si el servidor se reinicia al desplegar.
- Los adjuntos de hasta 20 MB ya se aceptan de verdad (antes el servidor cortaba en 12 MB).

### Correcciones

- Auditoría externa revisada: desplegar no omite en silencio tareas que ya no están, cuota de adjuntos atómica, identidad de Google verificada al conectar Drive, avisos que no salen si la persona perdió el acceso, comprobación de origen más estricta y varios endurecimientos más.
- Revisión del lote: copias de release sin duplicados ni filas sin fichero y bloqueos sin interbloqueos.

### Cambios técnicos / DB

- Migraciones: Task.evergreenEvery, Release.attachmentsPending y un nombre único por copia de adjunto en cada release. MAIL_OUTBOX_DIR se ignora en producción salvo MAIL_OUTBOX_IN_PRODUCTION=1.

## v1.21.0 — 2026-10-24 19:14

Orden de tarjetas estable, duplicar arrastrando con Ctrl, Cancelar en el detalle, límites separados de adjuntos y de paquetes, y móvil más cómodo

### Nuevas funcionalidades

- Arrastra una tarjeta con Ctrl pulsado al soltar (⌥ en Mac) para crear una copia en ese sitio, también en la misma columna.
- Botón Cancelar en el detalle de la tarea: deja la tarea como estaba al abrirla, en un solo paso de deshacer.
- Exportar logs a CSV entre dos fechas (por defecto, el último día).

### Mejoras

- Límites separados en Ajustes del proyecto → Releases: adjuntos de una tarea y cada paquete ZIP (el del paquete nunca es menor).
- Borrar un adjunto ya no pide confirmación: se puede deshacer desde el aviso.
- Móvil: Filtrar siempre a mano junto a Buscar, Deshacer y Rehacer también dentro de la tarea, y tras crear una tarea el tablero salta a su columna.
- Deshacer borra del historial de la tarea lo que había anotado la acción; rehacer lo vuelve a poner.
- Si un admin forzó el cambio de contraseña, también se pide al entrar con Google.

### Correcciones

- Las tarjetas de una columna ya no se reordenan solas al mover otras: dos tarjetas nunca comparten posición y las que la compartían se han corregido.
- Revisión de código: un ZIP de adjuntos a la vez por persona, aviso fiable de los paquetes de una release guardada, tope en la cola de imágenes y Cancelar sin confiar en datos del navegador.

### Cambios técnicos / DB

- Migraciones: posiciones sin empates, límite de adjuntos por tarea (Project.taskAttachMaxMb) e historial asociado al deshacer (UndoEntry.eventIds/events).

## v1.20.1 — 2026-10-24 12:04

Mover, editar y desplegar más rápidos; el selector Columna deja la tarjeta al final

### Mejoras

- Mover tarjetas, editar tareas y desplegar releases es más rápido (menos consultas a la base de datos; el despliegue responde sin esperar a copiar los adjuntos al histórico).

### Correcciones

- Al cambiar una tarea de columna desde el selector «Columna» del detalle, queda al final de la columna (antes podía quedar arriba).

### Cambios técnicos / DB

- Batería de pruebas de navegador de las acciones del tablero (351 comprobaciones) y pruebas de base de datos que fijan su comportamiento.

## v1.20.0 — 2026-10-24 10:48

Límites por proyecto, adjuntos con tope por tarea y releases en varios paquetes, soltar archivos en las tarjetas, tipos generales en inglés y proyecto que se mantiene en el menú

### Nuevas funcionalidades

- Arrastra archivos directamente sobre una tarjeta del tablero para adjuntarlos.
- Releases con muchos adjuntos: se descargan en varios paquetes ZIP del tamaño máximo del proyecto, con el menor número posible.
- Límites por proyecto: 50 etiquetas, 100 entregables y 1000 tareas activas.

### Mejoras

- El tamaño máximo del proyecto limita también la suma de adjuntos de cada tarea; la sección de adjuntos indica el máximo por archivo y el total usado, resaltado si se supera.
- El proyecto sigue elegido en el menú al ir al calendario, avisos, perfil u otras páginas generales.
- Los tipos generales de serie se muestran en inglés a quien usa Pizarro en inglés.
- La fecha de creación de una tarea incluye la hora.
- Arrastrar texto seleccionado a otro campo lo mueve; con Ctrl (⌥ en Mac) lo copia.
- Las tareas archivadas son de solo lectura hasta recuperarlas.

### Correcciones

- Revisión de seguridad: al cambiar el email de una cuenta se desvincula Google y caducan los enlaces enviados a la dirección anterior; cerrar sesión borra la cookie; los errores del navegador solo se registran con sesión válida.

### Cambios técnicos / DB

- Migración: índices por fecha de creación y por autor en tareas, comentarios, adjuntos, enlaces, releases y avisos.

## v1.19.0 — 2026-10-23 23:09

Plantillas en inglés, calendario con varias personas, cambio de proyecto sin perder la página, tope del ZIP por proyecto y correcciones del editor

### Nuevas funcionalidades

- Calendario: elige varias personas a la vez (incluida «Sin asignar»); tú apareces una sola vez, como «Nombre (yo)».
- Con la interfaz en inglés, las plantillas de serie se ofrecen en inglés y crean columnas, tipos y etiquetas en inglés.
- Ajustes del proyecto → Releases: tamaño máximo del ZIP de adjuntos de una release (80 MB por defecto).

### Mejoras

- Al cambiar de proyecto te quedas en la misma página (tablero, releases o ajustes).
- Al crear un proyecto se abren primero sus ajustes, con un botón «Ir al tablero».
- Adjuntos de hasta 20 MB.
- En una tarea, Tab desde el título entra directamente en la descripción.
- Pegar Markdown en el móvil conserva el formato.
- Las imágenes se guardan un día en la caché del navegador: los tableros con muchas imágenes cargan más rápido.
- Los logs solo anotan las descargas (no cada imagen vista) y muestran los destinatarios de avisos enmascarados (p***@dominio).

### Correcciones

- Supr o Retroceso con texto seleccionado borra toda la selección, también entre elementos de lista.
- El anillo de foco de los botones de archivar y duplicar ya no se corta.
- Revisión de código: logs de proyectos privados siempre ocultos a quien no es miembro, cambios de etiquetas y entregables en vivo, búsqueda de releases acotada y menos consultas repetidas.

### Cambios técnicos / DB

- Migración: Project.releaseZipMaxMb (tope del ZIP de adjuntos de releases).

## v1.18.0 — 2026-10-23 15:53

Cabecera adaptada a media pantalla, calendario con varios proyectos, rehacer protegido frente a cambios ajenos, 12 plantillas de serie y mejoras de rendimiento y robustez

### Nuevas funcionalidades

- Calendario: elige varios proyectos a la vez.
- Seis plantillas de serie nuevas: Soporte y atención al cliente, Selección de personal, Reformas y obras, Viajes, Estudios o tesis y Mudanza.
- Opción de plantilla «Ocultar todos los tipos generales» (activada en las de serie salvo Vibecoding).

### Mejoras

- Cabecera del tablero a media pantalla: botones con solo icono, «Nueva» y el número de tarjetas sin saltos de línea; el nombre del proyecto no se recorta.
- Los desplegables se ven completos si caben en la pantalla.
- El blanco de los selectores de color tiene borde en los temas claros.
- Tema Eva: verde más neón en modo claro; indicadores de foco de 3 px en todos los temas.
- Rehacer (y deshacer tras rehacer) no se aplica si otra persona cambió lo afectado entretanto.
- Las plantillas de serie que no hayas modificado se actualizan solas.

### Correcciones

- Varias correcciones de robustez y rendimiento de la revisión de código: deshacer/rehacer sin bloqueos por cambios propios, arranque tolerante, ZIP e informes PDF con límites, logs que no se pierden y menús que se recolocan.

### Cambios técnicos / DB

- Migraciones: opción de plantillas y huella de las de serie; huella en las entradas de deshacer.

## v1.17.0 — 2026-10-23 14:24

Asignación de usuarios a proyectos, botón de rehacer, calendario, plantillas de proyecto por defecto, QR para la verificación en dos pasos, tema Eva retocado y ajustes de seguridad

### Nuevas funcionalidades

- Asignación a proyectos: quien no es administrador solo ve los proyectos a los que está asignado; los administradores eligen en su perfil en cuáles trabajan; nueva pestaña Administración → Proyectos.
- Botón de rehacer junto al de deshacer (Ctrl/⌘+Mayús+Z, Ctrl/⌘+Y, Alt+Mayús+Z).
- Calendario: tareas por fecha límite con arrastrar para cambiarla, entregables con avance y estado, filtros y vista por semanas en móvil.
- 6 plantillas de proyecto por defecto (Vibecoding, Tareas familiares, Producción audiovisual, Negocio, Marketing y contenidos, Organización de eventos), restablecibles y recuperables.
- Código QR y clave al configurar la verificación en dos pasos.
- Opción de perfil para borrar los borradores al cerrar sesión.

### Mejoras

- Hasta 10 usuarios.
- Sesiones y dispositivos recordados de 14 días; descargar una copia de seguridad pide la contraseña.
- Los Google Docs de proyectos privados solo se comparten con sus miembros.
- Archivar y Duplicar como iconos: los botones de la tarea caben en una línea.
- Botones de Cámara y Añadir más visibles en móvil.
- Las tarjetas distinguen imágenes y archivos con su icono.
- Teclado: un Tab por tarjeta, Espacio selecciona y Alt+↑/↓ la mueve dentro de la columna.
- Tema Eva con el morado y el verde del Eva-01 y detalles en naranja; foco y bordes de escritura en verde.
- Mis tareas muestra claramente el proyecto de cada tarea.
- «Mi perfil» y «Plantillas de proyecto» como nombres de menú; códigos de recuperación centrados; añadir miembro en una línea en móvil.

### Correcciones

- El menú de Administración ya no tiene scroll vertical en móvil.
- En una instalación nueva los administradores no veían el proyecto de ejemplo.
- Correcciones de seguridad y rendimiento de la revisión de código.

### Cambios técnicos / DB

- Migraciones: asignación de proyectos (sin proyectos «visibles para todos»), ajustes de seguridad, rehacer, plantillas por defecto e índices del calendario.

## v1.16.0 — 2026-10-23 01:41

Cuentas más seguras (acceso con Google, verificación en dos pasos, enlaces por email, sesiones), proyectos privados compartidos, tema Eva, atajos y filtros nuevos, tareas recurrentes, colaboración ampliada y copias de seguridad cifradas

### Nuevas funcionalidades

- Iniciar sesión con Google (cuentas existentes, opcionalmente solo de tu dominio).
- Verificación en dos pasos con app o código por email: obligatoria para administradores, opcional para el resto, con códigos de recuperación y «recordar este dispositivo».
- ¿Olvidaste tu contraseña?, confirmación por email de los cambios de contraseña y de email, aviso de inicio de sesión desde un dispositivo nuevo y página de sesiones abiertas.
- Los administradores ya no escriben contraseñas: fuerzan el cambio o invitan por email.
- Proyectos privados compartidos: solo los ven sus miembros (tampoco los administradores) y cualquier persona puede crear uno.
- Tema de color Eva.
- Atajos sobre la tarjeta: Alt+M asignarme, Alt+←/→ mover de columna, Alt+D fecha, F2 renombrar, Alt+Mayús+D duplicar; y «Duplicar» en la tarea.
- Filtros rápidos (mis tareas, vencidas, esta semana, etiqueta, tipo, responsable), también en móvil.
- Tareas recurrentes y subtareas predefinidas por tipo.
- Avisos de asignación, cambio de fecha, comentarios y respuestas; seguir tareas; marcar avisos uno a uno; menciones en el título; respuestas a comentarios; historial de la tarea.
- Resumen diario por email (opcional) e informe PDF semanal por email.
- Mis tareas como bandeja diaria; accesos directos y contador en el icono de la app.
- Copias de seguridad cifradas automáticas con prueba de restauración mensual.

### Mejoras

- Botón Guardar en la tarea, también en escritorio, que guarda todo lo que se está editando.
- Se puede arrastrar con un filtro activo.
- Con una tarea abierta, «Nueva tarea» y deshacer siguen a mano en escritorio.
- Tabulador más cómodo en todos los modales; menús y confirmaciones propios de la app.
- Plantillas de release ordenables (la primera es la de por defecto).
- Textos blancos puros en los temas no azules y presencia junto al número de tarjetas.
- Quién tiene abierta cada tarea se ve en la propia tarjeta.
- El tablero redibuja solo las tarjetas que cambian y descarga el editor con barra solo si se usa.

### Correcciones

- Al abrir una tarea por enlace directo aparecía el error de React #418.
- Cerrar el visor de imágenes tocando fuera ya no cierra la tarea en móvil.
- Varias correcciones de seguridad y robustez de la revisión de código.

### Cambios técnicos / DB

- Política de seguridad del navegador estricta (nonce), corte inmediato de conexiones en vivo al perder el acceso, cuotas de adjuntos y limpieza diaria de archivos huérfanos.
- Pruebas de integración contra PostgreSQL real (npm run test:db).
- Migraciones: cuentas por email, proyectos privados con miembros, tema Eva, productividad, Google y 2FA, colaboración.

## v1.15.0 — 2026-10-22 02:35

Atajos de teclado y filtro del tablero, caracteres especiales intactos en las releases, y dos pasadas de revisión con correcciones de seguridad, fiabilidad, accesibilidad y rendimiento

### Nuevas funcionalidades

- Atajos de teclado: Alt+N nueva tarea, Alt+Mayús+N varias tareas, / filtrar, ? ver atajos, Alt+P cambiar de proyecto, Alt+Z deshacer en el tablero, Alt+A archivar, Alt+S guardar y cerrar, Alt+R generar release (⌥ en Mac).
- Filtro del tablero por título, tipo, responsable y etiquetas, con recuento «3 de 27».
- Subtareas editables con el lápiz o con Enter/F2, además del doble clic.
- «Cargar más» en Avisos.

### Mejoras

- Al cerrar «Nueva tarea» con algo escrito se pide confirmación.
- Con un modal abierto, el tabulador no sale al tablero; Escape cierra los menús desplegables.
- Botones de icono más fáciles de tocar en móvil; avisos de error anunciados a lectores de pantalla; visor de imágenes y pestañas de la release accesibles.
- Si una acción del tablero falla por red, se avisa, se revierte solo lo afectado y se recarga.
- El tablero carga más rápido: sin descripciones hasta abrir cada tarea.
- La fecha de los logs incluye el año; «1 resultado» en singular.

### Correcciones

- Los caracteres como >, < o & escritos con la barra de formato llegaban a la release como &gt;, &lt; o &amp;.
- Seguridad: las contraseñas cambiadas o restablecidas quedaban en claro en los logs; ya no se guardan y se han borrado las existentes.
- Las menciones en un proyecto privado avisaban a su dueño aunque se mencionara a otra persona.
- Varias correcciones de robustez: tareas archivadas no editables, archivado masivo de un solo proyecto, deshacer de releases acotado al proyecto, errores de concurrencia con mensaje claro, soltar un archivo con dos modales abiertos ya no lo sube dos veces.

### Cambios técnicos / DB

- Migraciones: índices de avisos y deshacer, y limpieza de contraseñas en logs antiguos.
- Límites de subidas, comentarios, subtareas, documentos de Google y tamaño del ZIP de adjuntos.
- Mantenimiento: borra avisos leídos de más de 90 días; limpieza de memoria de visores de tareas.

## v1.14.0 — 2026-10-21 22:55

Etiquetas de tipo legibles en cualquier color, foco y logo con el color del tema, plantillas de tipo con Markdown y correcciones de borradores, deshacer en inglés y la tecla Supr en listas

### Mejoras

- Las etiquetas de tipo se leen bien con cualquier color, también negro, marino o blanco: el texto se oscurece en modo claro y se aclara en modo oscuro.
- El recuadro de foco al moverse con el tabulador usa siempre el color del tema (antes aparecía blanco en algunos elementos).
- El logo de Pizarro toma el color del tema elegido.
- El texto inicial de la descripción de un tipo de tarea admite Markdown y se edita con el mismo editor que las descripciones.
- Sin plantilla, un proyecto creado por alguien que usa Pizarro en inglés trae las columnas en inglés.
- El aviso de deshacer sale en el idioma de cada persona.
- El círculo de la tarjeta indica «Asignada a …» al pasar el ratón.

### Correcciones

- Los borradores solo se guardan si queda algo sin guardar: una tarea ya creada, guardada o cancelada no se vuelve a abrir al entrar en el tablero.
- Corregido: pulsar Supr al final de una lista en la descripción creaba y borraba una línea vacía alternativamente.

### Cambios técnicos / DB

- Las etiquetas de deshacer se guardan como plantillas traducibles; las antiguas se muestran tal cual.

## v1.13.0 — 2026-10-21 15:44

Temas de color completos y más cuidados, historial de versiones en inglés, menciones con la barra de formato, barra de formato por defecto y optimizaciones.

### Nuevas funcionalidades

- Menciones en el editor con barra de formato: al escribir @ aparece la lista de personas (y @docs / @sheets); la mención se ve como una etiqueta.

### Mejoras

- Temas de color rehechos: cada tema (Verde bosque, Siena, Mostaza, Blanco y negro) cambia toda la app —fondos, columnas, tarjetas, bordes y textos—, no solo los resaltados. Blanco y negro es completamente en grises.
- Subtareas hechas en verde neón (casilla y barra) en el tema azul.
- Historial de versiones también en inglés.
- La edición con barra de formato es la opción por defecto.
- La pantalla de acceso sale siempre en español.
- El tablero carga menos código al abrirse: los diálogos y el editor se cargan al usarlos (con precarga en segundo plano).
- Los refrescos automáticos ya no registran una visita cada vez en los logs.

### Correcciones

- Tonos 200 y 300 del color principal que no estaban definidos (algunos textos y bordes salían sin color).

### Cambios técnicos / DB

- Migración v1_13: AppVersionLog.summaryEn/changesEn y editorMode WYSIWYG por defecto (también para los usuarios existentes). Escala slate-* y color on-brand por tema. Limpieza de código sin uso (exports, helpers obsoletos). @tiptap/extension-mention y @tiptap/suggestion 3.32.0.

## v1.12.0 — 2026-10-20 23:46

Pizarro en inglés, descripciones con formato (Markdown o barra de formato), informe PDF más útil con descarga en móvil, cambios casi al instante entre pestañas, borradores automáticos, colores de acento, releases numeradas y deshacer por tarea.

### Nuevas funcionalidades

- Idioma: español o inglés en «Mi perfil y plantillas» (interfaz, mensajes, fechas, informe PDF y emails de aviso).
- Descripciones con formato: se ven formateadas al no editarlas y se escriben en Markdown o con barra de formato (negrita, cursiva, subrayado, tachado, título, subtítulo, texto normal y listas), a elegir en el perfil. Pegar Markdown lo convierte en formato.
- Colores de acento: Azul, Verde bosque, Siena, Mostaza y Blanco y negro, en claro y oscuro; la barra de subtareas contrasta con cada uno.
- Colores de tarjeta nuevos: blanco, marrón, verde oscuro y azul marino.
- Releases numeradas por proyecto: los códigos llevan el número (R32M4) y el histórico lo muestra.
- Borradores: la tarea que creas o editas se guarda cada 5 s en el navegador y se reabre si cerraste la página sin cancelar ni guardar.
- Móvil: botón Guardar fijo abajo a la derecha (con Archivar y Borrar) que guarda el título y la descripción tal como estén escritos.

### Mejoras

- Informe PDF más corto y útil: resumen con 4 cifras, lo pendiente por columna, plazos, entregables, carga, terminadas recientes y últimas releases (solo las secciones con contenido). En móvil se genera en la app con botones Descargar y Abrir.
- Los cambios de otras pestañas y personas aparecen casi al instante (menos de un segundo).
- Deshacer con contexto: con una tarea abierta deshace solo lo de esa tarea; crear una tarea con sus adjuntos cuenta como una acción; el botón ya no queda borroso detrás del modal y el aviso lleva el icono de deshacer.
- «Respuesta» es un tipo general como los demás y se puede borrar.
- Historial de versiones con la hora de cada lanzamiento.

### Correcciones

- Error de React #418 en la página de releases (y en avisos): las fechas se formatean con la misma zona horaria en servidor y navegador.
- El recuadro de foco de las opciones del menú lateral ya no se corta.
- Espacio a la izquierda del candado de los proyectos privados.

### Cambios técnicos / DB

- Migración v1_12: User.accent/locale/editorMode, Release.number (rellenado por fecha), UndoEntry.taskId y se elimina TaskKind.system. i18n propio (src/i18n, clave = texto en español, npm run i18n:check). Canal SSE /api/projects/[id]/events. Editor TipTap 3 con @tiptap/markdown. changelog.json con releasedAt.

## v1.11.0 — 2026-10-20 19:10

Deshacer las 10 últimas acciones, avisos para trabajar varios a la vez, subtareas al crear y reordenables, indicador «Guardado», candado de privados y recarga automática tras desplegar.

### Nuevas funcionalidades

- Botón Deshacer (flecha de volver) junto al nombre del tablero, también en móvil y con Ctrl/⌘+Z: deshace tus 10 últimas acciones en el tablero, incluidos borrados con adjuntos y despliegues de releases.
- Al crear una tarea se pueden añadir subtareas.
- Subtareas: doble clic para editarlas y arrastre desde el icono de seis puntos para reordenarlas.
- Aviso «Fulano también tiene abierta esta tarea» y protección al editar el título o la descripción a la vez que otra persona.
- Móvil: círculos de quién está activo en el tablero, arriba a la derecha.

### Mejoras

- Indicador «Guardando… / Guardado» en el detalle de la tarea.
- Candado junto al nombre de los proyectos privados.
- Los círculos de actividad te incluyen a ti.
- Tras un despliegue, las pestañas abiertas se recargan solas al volver a ellas (o avisan si estás escribiendo).

### Correcciones

- Dos tareas a la vez: quedan juntas y centradas, con el mismo ancho y un hueco pequeño.
- Tarjetas que a veces volvían un momento a su orden anterior: un refresco pedido antes de un cambio ya no pisa ese cambio.
- Error «Server Action … was not found on the server» al usar una pestaña abierta antes de un despliegue.

### Cambios técnicos / DB

- Migración v1_11: UndoEntry y Task.contentUpdatedAt/contentUpdatedById. Operaciones inversas por acción (src/lib/undo.ts) guardadas por runAction; los ficheros de adjuntos borrados se conservan mientras su entrada exista. buildId propio y /api/version. Presencia por tarea en memoria (/api/tasks/[id]/viewers).

## v1.10.0 — 2026-10-19 22:57

Barra de progreso de subtareas, dos tareas a la vez en escritorio, Ctrl+Enter para crear, quién está activo en el tablero, sacar tareas de la sección de fijas, logs con solo cambios por defecto y borrado de usuarios.

### Nuevas funcionalidades

- Subtareas con barra de progreso verde junto al título, que se llena según la proporción de subtareas hechas. Las subtareas no pasan a las releases.
- Escritorio: con una tarea abierta, el botón «+» de fuera del modal abre una tarea nueva a la derecha (en Backlog) y la abierta pasa a la izquierda.
- Ctrl/⌘+Enter en cualquier campo de «Nueva tarea» la crea.
- Círculos con las iniciales de quién ha hecho algo en el tablero en los últimos 5 minutos, junto a «Informe PDF».
- Borrar usuarios: si tienen proyectos privados se avisa y se pide confirmación, y se borran con ellos.

### Mejoras

- Las tareas de «Siempre en la release» se pueden arrastrar a cualquier columna y posición (dejan de ser fijas).
- Logs: por defecto solo cambios; «Incluir consultas» muestra también páginas vistas, tareas abiertas, informes y descargas.
- Los proyectos privados de un dueño desactivado quedan bloqueados hasta que vuelva; ya no se borran solos a los 30 días.

### Correcciones

- Móvil: sin scroll vertical; las columnas acaban justo encima de la barra de gestos o navegación del sistema.

### Cambios técnicos / DB

- Presencia en memoria alimentada por los logs (GET /api/projects/[id]/presence, sin registro). Pila de modales con Escape y fondo para el de más arriba. purgeProject compartido entre borrar proyecto y borrar usuario.

## v1.9.0 — 2026-10-19 19:55

Arrastrar tareas a la sección de fijas, logs con acciones legibles y privacidad de los proyectos privados, búsqueda en todo el histórico de releases, bloqueo y borrado de privados huérfanos y columnas hasta abajo en móvil.

### Nuevas funcionalidades

- Arrastrar una tarea sobre «Siempre en la release» la convierte en fija; si la sección está cerrada, se abre al pasar por encima.
- Logs con acciones legibles: crear, modificar (qué campos), mover, reordenar, archivar, recuperar, borrar, comentar, desplegar releases, columnas y proyectos.
- Proyectos privados huérfanos: si su dueño se desactiva o deja de ser admin, se bloquean (nadie los ve) y a los 30 días se borran solos.

### Mejoras

- En Logs, la actividad de los proyectos privados ajenos aparece solo con hora y usuario (también en el CSV y en los filtros).
- La búsqueda del histórico de releases cubre todas las releases, sin distinguir mayúsculas ni tildes; sin buscar, se cargan de 50 en 50.
- Las tareas fijas solo se añaden al generar la release desde su columna, no con «Release con selección».
- Las copias de archivos que no son imagen guardadas al desplegar se borran a los 7 días.

### Correcciones

- Móvil: las columnas llegan hasta abajo y la barra de tareas fijas no queda tapada por los botones flotantes.
- Texto de la sección de tipos de tarea de los ajustes del proyecto.

### Cambios técnicos / DB

- Migración v1_9: Project.privateBlockedAt, ReleaseAttachment.isImage y AppLog.privateOwnerId. Tarea de mantenimiento horaria (instrumentation register). Contexto por acción (AsyncLocalStorage) para el texto y el proyecto de cada log.

## v1.8.0 — 2026-10-19 18:25

Proyectos privados, tipos generales por proyecto, plantillas de proyecto, tareas fijas en la release, adjuntos de cualquier tipo con arrastrar y soltar, buscadores, automatización de tipos y cambio de columna deslizando en móvil.

### Nuevas funcionalidades

- Proyectos privados: solo los ve su dueño, ni siquiera el resto de administradores (Ajustes del proyecto → Visibilidad o al crearlo).
- Cada proyecto elige qué tipos generales usa; los desmarcados no aparecen en él (al desmarcar uno con tareas se elige a qué tipo pasan).
- Plantillas de proyecto (Administración → Plantillas): columnas y roles, tipos propios, tipos generales ocultos y etiquetas; se eligen al crear un proyecto.
- Tareas fijas en la columna de release («Siempre en la release»): entran en cada release y no salen de la columna al desplegar.
- Adjuntos de cualquier tipo hasta 10 MB y arrastrar archivos a la tarea abierta (también desde las descargas del navegador).
- Buscadores en el histórico de releases y en el historial de versiones.
- Automatización por tipo de tarea: título y texto inicial de la descripción, con su explicación en la lista de tipos.
- Móvil: deslizar a los lados cambia de columna.

### Mejoras

- «Respuesta» es un tipo del sistema: viene de serie, explica lo que hace y no se puede borrar.
- Los modales tienen un borde claro que los separa del fondo (sobre todo en tema oscuro).

### Correcciones

- Los errores del navegador (pantalla «Algo ha fallado» y excepciones no capturadas) ahora quedan en Administración → Logs.

### Cambios técnicos / DB

- Migración v1_8: Project.privateOwnerId, ProjectHiddenKind, ProjectTemplate, Task.evergreen, TaskKind (titleTemplate, descriptionTemplate, system) y TaskAttachment (mimeType, isImage, medidas opcionales). Los ficheros que no son imagen se guardan tal cual (<id>.bin) y se sirven siempre como descarga con tipo restringido.

## v1.7.0 — 2026-10-19 00:38

Logs de administración, archivadas en un modal con recuperación a su columna, borrado de releases y adjuntos del histórico, tipo «Respuesta» y columnas que llenan la pantalla.

### Nuevas funcionalidades

- Administración → Logs: registro detallado de los últimos 7 días (visitas, inicios de sesión, cada acción con su duración y datos, adjuntos, informes, Google, emails, WhatsApp y errores), con filtros y descarga CSV.
- Tareas archivadas en un modal («Archivadas» en el tablero y en el menú lateral) con filtro, columna de origen y releases por las que pasaron; «Recuperar» las devuelve a su columna o a la primera si ya no existe.
- Archivar varias tareas desde la barra de selección.
- Histórico de releases: «Borrar release» y «Borrar adjuntos», con confirmación.
- Tipo especial «Respuesta»: al elegirlo, el título pasa a «Respuesta» y la descripción empieza por «Respondo a las preguntas y lo que necesitas de mi:».

### Mejoras

- Escritorio: con más de tres columnas, se reparten el ancho de la ventana.
- Cada página tiene su propio indicador de carga (antes Ajustes o Releases mostraban el esqueleto del tablero).
- Con tareas seleccionadas, las columnas dejan hueco para que la barra no tape las últimas tarjetas.

### Correcciones

- Cargas lentas ocasionales: las conexiones a la base de datos ya no se cierran tras 10 s sin uso (se mantienen 10 min).
- El círculo «sin color» ya no se corta en el detalle de la tarea.

### Cambios técnicos / DB

- Migración v1_7: tabla AppLog y Task.archivedFromColumnId. Registro en lote (sin coste por petición) y purga automática (LOG_RETENTION_DAYS).

## v1.6.0 — 2026-10-19 00:08

Tema claro u oscuro por usuario, sección de Administración, marcar una columna entera, releases numeradas por día con adjuntos en el histórico y modal de tarea compacto.

### Nuevas funcionalidades

- Tema por usuario en Mi perfil → Apariencia: Sistema, Claro u Oscuro.
- Marcar o desmarcar todas las tareas de una columna con la casilla junto a su nombre.
- Histórico de releases con adjuntos: al desplegar se guarda una copia reducida (960 px, WebP 55) con los nombres de la release, descargable en ZIP desde Releases.

### Mejoras

- Sección única de Administración (Usuarios y Tipos de tarea) y nuevo orden del menú lateral: Avisos, Mis tareas asignadas, Mi perfil y plantillas, Administración, Historial de versiones, Instalar app.
- Detalle de tarea en escritorio: se ve entero sin scroll, con la columna lateral más ancha y compacta y los botones Archivar y Borrar siempre visibles.
- Releases del mismo día numeradas tras la fecha: «Release 2026-10-18 (2) · Proyecto».
- Barras de scroll con los colores de Pizarro en ambos temas.

### Correcciones

- Barra de selección en escritorio en una sola línea; dice «1 seleccionada» / «N seleccionadas».
- El título de la release ya no aparece en el texto para copiar; se guarda solo en el histórico.

### Cambios técnicos / DB

- Migración v1_6: User.theme (enum Theme) y tabla ReleaseAttachment (copias en UPLOAD_DIR/releases); al borrar un proyecto se borran también esos ficheros.
- Variante dark de Tailwind por atributo data-theme con respaldo prefers-color-scheme.

## v1.5.0 — 2026-10-18 22:47

Pizarro (nuevo nombre), releases con códigos, descripciones y adjuntos en ZIP, visor de imágenes, borrado en grupo, botón atrás y mejoras en móvil.

### Nuevas funcionalidades

- Releases: cada punto lleva un código por tipo (F1, C2…), su descripción y sus adjuntos renombrados `código_nombre.webp`; botón «Descargar adjuntos» con un ZIP de todos ellos.
- Visor de imágenes: al tocar un adjunto se ve a pantalla completa; se cierra con la X, tocando fuera, con Escape o con atrás.
- Borrar en grupo las tareas seleccionadas.
- Botón atrás: cierra el modal abierto y, en móvil, vuelve a la columna anterior (hasta 5 pasos).
- Reordenar tareas arrastrando dentro de su columna también en móvil, con un asa en cada tarjeta.

### Mejoras

- La aplicación pasa a llamarse Pizarro.
- Nueva tarea: Título, Tipo y Descripción primero; en móvil el modal se abre arriba y sigue visible con el teclado.
- El detalle de la tarea cabe entero en pantallas de escritorio.
- Barra de selección en móvil: «Mover a Siguiente salto» y «Mover a…» en la misma línea.

### Correcciones

- Móvil: el scroll vertical de una columna con muchas tareas no funcionaba (el gesto iniciaba un arrastre). Se quita el arrastre entre columnas en móvil.
- Release: el título va antes de la cabecera.
- Release: se incluye la descripción de cada tarea.

### Cambios técnicos / DB

- Ruta POST /api/projects/[id]/release-attachments que genera el ZIP en el servidor (sin dependencias nuevas) y acciones getReleaseTaskDetails y deleteTasks.
- Se mantienen los identificadores técnicos con el nombre anterior (cookies, base de datos y clave de cifrado) para no cerrar sesiones ni invalidar tokens guardados.

## v1.4.0 — 2026-10-18 18:14

Tipos de tarea exclusivos de cada proyecto.

### Nuevas funcionalidades

- Tipos de tarea exclusivos de un proyecto: se gestionan en Ajustes del proyecto (cualquiera con acceso) y se suman a los generales en los selectores, las releases y el informe PDF.

### Mejoras

- La página de admin pasa a llamarse «Tipos de tarea generales»; crear y editar tipos se hace en un modal.

### Cambios técnicos / DB

- Migración v1_4: TaskKind.projectId (opcional, se borra con el proyecto); el nombre deja de ser único global y pasa a serlo entre los generales y dentro de cada proyecto (índices parciales sin distinguir mayúsculas).

## v1.3.1 — 2026-10-18 17:56

Ver la contraseña al escribirla y corrección en «Crear varias tareas».

### Mejoras

- Icono de ojo en los campos de contraseña (inicio de sesión, cambio de contraseña y administración de usuarios) para ver lo que se escribe.

### Correcciones

- Crear varias tareas: «Tipo para todas» cambia ahora todas las líneas, también las que se habían cambiado a mano.

## v1.3.0 — 2026-10-18 17:45

Crear varias tareas pegando una lista, formularios más compactos en móvil y entregables en un modal.

### Nuevas funcionalidades

- Crear varias tareas a la vez: pega una lista (una tarea por línea), elige el tipo para todas o línea a línea y, si quieres, asigna responsable, fecha límite, entregable y etiquetas comunes. Botón «Varias tareas» en escritorio y botón flotante pequeño sobre el «+» en móvil.

### Mejoras

- Nueva tarea: el botón «Crear tarea» queda fijo abajo y siempre visible; «Asignada a» y «Fecha límite» en la misma fila y descripción más baja.
- «Asignada a» se indica como campo opcional.
- Detalle de tarea: textos de ayuda acortados a una línea (y ocultos en móvil cuando hablan de atajos de teclado).
- Entregables: el formulario se abre en un modal al pulsar «Añadir entregable» (y al editar uno).
- En móvil, las pestañas de columnas ya no muestran barra de scroll horizontal.

### Cambios técnicos / DB

- Acción createTasks: alta en bloque en una transacción (createManyAndReturn), máximo 100 tareas.

## v1.2.0 — 2026-10-18 17:11

Tipos de tarea configurables, varias plantillas de release, app instalable en el móvil y mejoras de uso en móvil y escritorio.

### Nuevas funcionalidades

- Tipos de tarea configurables por los administradores (nombre, color y orden); cada tipo es una sección de la release.
- Varias cabeceras y pies de release por usuario, con nombre; se eligen en el diálogo de «Generar release» y se sustituyen en el texto ya editado.
- Instalar Pizarro como app en Android, iPhone y escritorio (pantalla de inicio, pantalla completa).
- Preferencia de apariencia: tarjetas con franja de color o teñidas enteras de su color.
- En móvil, arrastrar una tarjeta sobre la pestaña de otra columna (manteniéndola medio segundo) muestra esa columna para soltarla en su sitio; soltarla sobre la pestaña la deja al final.

### Mejoras

- Cambio rápido de proyecto desde el título del proyecto (desplegable en móvil y escritorio).
- Botón «Cámara» también en el detalle de tareas existentes (móvil).
- Añadir columna: barra vertical estrecha al final del tablero (escritorio) y botón redondo tras las pestañas (móvil).

### Correcciones

- Se añade favicon.ico (evitaba un 404 en cada carga).

### Cambios técnicos / DB

- Migración v1_2: tabla TaskKind (Feature/Chore/Refactor → Funcionalidad; Fix/Hotfix → Corrección), tabla ReleaseTemplate (migra las plantillas existentes) y User.cardStyle.
- Manifiesto web, iconos PNG (incl. maskable y apple-touch-icon) y service worker mínimo sin caché; la imagen Docker incluye public/.

## v1.1.2 — 2026-10-18 14:19

Mensaje claro en los logs si faltan variables de entorno al arrancar.

### Mejoras

- Al arrancar se comprueban DATABASE_URL y SESSION_SECRET: si faltan, los logs indican cuál y cómo configurarla, en lugar de reiniciarse en bucle con un error de Prisma.

## v1.1.1 — 2026-10-18 14:11

Compatibilidad del build Docker con Railway.

### Cambios técnicos / DB

- Dockerfile sin cachés de BuildKit (--mount=type=cache), que el builder de Railway rechaza si no llevan su identificador de servicio.

## v1.1.0 — 2026-10-18 13:56

Informe PDF del proyecto, plazos y entregables, Google Docs/Sheets desde las tarjetas y menciones con avisos.

### Nuevas funcionalidades

- Informe PDF del proyecto: resumen y avance, estado por columna, entregables, plazos vencidos y próximos, carga por persona, tipos, últimas releases y detalle de cada columna.
- Fecha límite en las tarjetas, con aviso visual de plazo vencido, de hoy o próximo en el tablero y en «Mis tareas».
- Entregables (hitos con fecha objetivo) que agrupan tarjetas, gestionables desde «Ajustes del proyecto».
- Google Docs y Sheets: @docs o @sheets en una tarjeta crea el archivo en tu Drive, lo abre en otra pestaña y lo deja enlazado.
- Comentarios en las tarjetas con menciones @persona y autocompletado.
- Avisos de menciones en la app (campana con contador), por email y por WhatsApp.

### Mejoras

- Las columnas pueden marcarse como «terminadas» para calcular el avance y no avisar de plazos ya cumplidos.
- Preferencias de aviso y conexión con Google en «Mi perfil y plantillas».

### Cambios técnicos / DB

- Migración v1_1: Task.dueDate y deliverableId, Column.isDone y tablas Deliverable, TaskLink, GoogleAccount, TaskComment y Notification.
- OAuth de Google con permiso mínimo drive.file y tokens cifrados con AES-256-GCM.
- Envío de avisos tras responder (after) para no añadir espera; SMTP con nodemailer y WhatsApp Cloud API con plantilla.
- Nuevas variables opcionales: GOOGLE_*, SMTP_*, WHATSAPP_* y APP_TIMEZONE.

## v1.0.0 — 2026-10-18 13:25

Primera versión de Pizarro: kanban multiproyecto y generador de release notes.

### Nuevas funcionalidades

- Tablero Kanban multiproyecto con arrastrar y soltar entre columnas y dentro de cada columna.
- Columnas configurables por proyecto: crear, renombrar, reordenar, asignar rol y borrar cuando están vacías.
- Tarjetas con tipo (Feature, Fix, Chore, Refactor, Hotfix), color, responsable, etiquetas, enlace externo, checklist y descripción en Markdown.
- Capturas pegadas desde el portapapeles o subidas desde archivo/cámara, optimizadas a WebP.
- Selección múltiple y movimiento en lote a «Siguiente salto a producción».
- Generador de release notes con cabecera y pie personales, editor con vista previa, copiar, descargar .md/.txt y «Marcar como desplegado».
- Histórico de releases por proyecto.
- Vista «Mis tareas asignadas».
- Visibilidad de proyectos restringible por usuario.
- Gestión de usuarios (máx. 5) con roles Admin y Miembro.
- Historial de versiones de la aplicación.

### Mejoras

- Interfaz adaptada a móvil con pestañas de columnas y botón flotante para crear tareas o subir capturas.

### Cambios técnicos / DB

- Next.js (App Router) + PostgreSQL con Prisma; migración inicial y seed.
- Sesiones en base de datos con cookie HttpOnly, SameSite=Lax y limitación de intentos de login.
- Despliegue en un único contenedor Docker con volumen persistente para adjuntos (Railway).
