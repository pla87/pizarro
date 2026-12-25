# Registro de fallos por papeles

Búsqueda de 6 horas del 24 y 25 de diciembre de 2026, sobre la rama de trabajo (v1.87.0 más los cambios de la ronda 94); sus arreglos van en la v1.88.0. Papeles y mapa del
producto: [`mapa.md`](mapa.md). Los fallos de seguridad no se describen aquí hasta que estén arreglados y publicados: en su fila pone
«seguridad, en privado» y se le cuentan al propietario.

Gravedad: **crítica** (se pierden datos, se ve lo ajeno o el servicio se cae), **alta** (bloquea algo principal o se pierde trabajo),
**media** (estorba o engaña), **baja** (detalle). En total, 159: ninguna crítica, 7 altas, 76 medias y 76 bajas, todas arregladas; lo que queda abierto, más abajo. Estado: arreglado, abierto, decisión (la toma el propietario) o sospecha (sin reproducir).

| Nº | Papel | Pasos | Qué pasa | Qué debería pasar | Gravedad | Estado | Commit |
|---|---|---|---|---|---|---|---|
| 1 | Visitante | Web en el móvil: menú, *Precio* | Baja a la sección, pero el menú se queda abierto y la tapa; tampoco se cierra con Escape ni tocando fuera | Se cierra al elegir | media | arreglado | b2eb1470 |
| 2 | 12 · Quien borra su cuenta | Es la destinataria del «Informe semanal» de un proyecto (o lo fue y está desactivado) y borra su cuenta | Su dirección de email se queda en los ajustes del proyecto, a la vista de los administradores, que podían volver a activarlo hacia ella | Con la cuenta se va también su dirección | media | arreglado | d68ed620 |
| 3 | 12 · Quien borra su cuenta | Se cambia el nombre en «Mi perfil» y meses después borra la cuenta | El historial de las tareas sigue diciendo «Asignó la tarea a (su nombre anterior)»; con otra persona que se llame igual, también el actual | «Usuario eliminado», como promete el manual | media | arreglado | 32271944 |
| 4 | Administrador | Dos personas con Integraciones abierto: una baja el tope diario de WhatsApp y la otra guarda después otro campo | El segundo guardado devolvía el tope y la plantilla anteriores, sin decirlo | Avisar de que otra persona lo ha cambiado, como en Email y Google | media | arreglado | c7513046 |
| 5 | Administrador | Dos personas guardan el servidor de correo (o Google, WhatsApp, el nombre corto) en el mismo segundo | Las dos veían «guardado» y un cambio se perdía | La segunda recibe el aviso de cambio | baja | arreglado | 07071f1c |
| 6 | Administrador | Invitar con el email mal escrito y corregirlo en Editar | La invitación quedaba anulada sin decirlo, a la dirección buena no le llegaba nada y a la mala le llegaba el email nuevo | Decir que hay que enviar otra invitación y no escribir a la dirección equivocada | media | arreglado | 5c189b5b, 92a13f2c |
| 7 | Usuario habitual | En el detalle: pegar subtareas, Ctrl+Z, volver a pegar enseguida y «Cerrar sin guardar» | Las subtareas pegadas se quedaban en la tarea | «Cerrar sin guardar» quita todo lo añadido desde que se abrió | media | arreglado | 8ff4a150 |
| 8 | Recién llegado | Con la traducción automática del navegador activa, elegir la contraseña de la invitación y pulsar Guardar (o entrar con una contraseña mala) | «Algo ha fallado»; la contraseña sí se había guardado y al recargar el enlace ya no valía. En el tablero, fechas y botones se quedaban con el dato anterior | La aplicación no se deja traducir por el navegador (ya está en español e inglés); las páginas que solo se leen, sí | alta | arreglado | 3db2396f |
| 9 | Quien mantiene | Revocar en Telegram el token del bot y abrir Integraciones | Seguía «Activo», sin error | Decir que Telegram ya no acepta el token y cómo poner otro | baja | arreglado | dd268097 |
| 10 | Administrador | Reemplazar el token de Telegram por el de otro bot con gente conectada | Desconectaba a todo el mundo sin preguntar | Preguntar antes, con el número de personas afectadas | baja | arreglado | dd268097 |
| 11 | Persona de fuera, sin cuenta | seguridad, en privado | seguridad, en privado | seguridad, en privado | media | arreglado | (en el chat) |
| 12 | 13 · Quien mantiene | Cerrar la pestaña a mitad de una carga, o provocar muchos errores seguidos | Cada corte se apuntaba en Logs como error del servidor, sin la dirección IP y sin tope | No cuenta como error, y los de verdad llevan la IP y un máximo por minuto | baja | arreglado | 3a370037 |
| 13 | 13 · Quien mantiene | La prueba de restauración de la copia falla | Solo quedaba en Logs: nadie se enteraba de que la copia no servía | Punto en el menú, recuadro en Copias, email a los administradores y el motivo en claro | media | arreglado | 9a9b2d4a |
| 14 | 13 · Quien mantiene | Ver el motivo de una prueba de restauración fallida | Salía el error técnico en inglés | Qué ha pasado y qué revisar | baja | arreglado | 9a9b2d4a |
| 15 | 10 · Hacker con cuenta y 9 · sin cuenta | seguridad, en privado | seguridad, en privado | seguridad, en privado | alta | arreglado | 3e766d68 |
| 16 | 10 · Hacker con cuenta | seguridad, en privado | seguridad, en privado | seguridad, en privado | media | arreglado | a3f26496 |
| 17 | 8 · Persona torpe | Pegar en el editor con barra unos mensajes o una nota con «- » | Todo quedaba en un solo párrafo | Conserva sus líneas | media | arreglado | 44c0addb |
| 18 | 8 · Persona torpe | Pegar una configuración, una traza o una firma sangrada | Se perdía la sangría, o la firma acababa en un bloque de código | Tal como se copió | baja | arreglado | 44c0addb |
| 19 | 8 · Persona torpe | Escribir «120 * 60 * 75» en una descripción | Al guardar se perdían los asteriscos y salía en cursiva | Lo escrito | media | arreglado | d18aef29 |
| 20 | 8 · Persona torpe | Escribir «presupuesto.zip» o «informe.md» | Se convertía en un enlace a una web que no existe | Texto normal | baja | arreglado | d18aef29 |
| 21 | 3 · Usuario habitual | Escribir un comentario de varias líneas | Se veía todo seguido | Con sus saltos de línea | media | arreglado | 23f1257d |
| 22 | 8 · Persona torpe | Copiar una columna de Excel y pegarla en las subtareas | Se subía una foto de las celdas en vez de crear las subtareas | Una subtarea por celda | media | arreglado | c8f8e3cb |
| 23 | Persona de fuera | Página de «Compartir fuera» abierta desde ayer: «Cambiar fecha» | Pisaba la fecha que el equipo había puesto entretanto | Avisa y enseña la nueva | media | arreglado | b2b17f1e |
| 24 | Persona de fuera | Marcar «hecha», y el equipo la devuelve; recargar la página | Seguía diciendo «hecha» | El estado de ahora | baja | arreglado | b2b17f1e |
| 25 | 6 · Dos administradores | Los dos cambian el mismo tipo de tarea, entregable, plantilla de release o licencia | El segundo pisaba al primero sin decirlo | Se avisa y se elige | media | arreglado | 3a8676ea |
| 26 | 6 · Dos administradores | Aplicar una plantilla con el resumen abierto desde antes de que otra persona cambiara las columnas | Se aplicaba lo que ya no era | Se vuelve a enseñar el resumen | media | arreglado | 364ce375 |
| 27 | 6 · Dos administradores | «Deshacer» una plantilla cuando otra persona ha aplicado otra después | Deshacía el cambio de la otra persona | Solo el propio | media | arreglado | 364ce375 |
| 28 | 3 · Usuario habitual | Deshacer justo después de que otra persona deshaga lo suyo en la misma tarea | Le devolvía lo que acababa de quitar | Pregunta antes | media | arreglado | 9f41c0e9 |
| 29 | 3 · Usuario habitual | La misma tarea abierta en dos pestañas, con texto a medias en una | Cerrar la otra borraba el borrador | Cada pestaña cuida el suyo | media | arreglado | bd5aa56e |
| 30 | 3 · Usuario habitual | «Nueva tarea» en dos pestañas | La segunda pisaba el borrador de la primera | Se conservan los dos | media | arreglado | bd5aa56e |
| 31 | 3 · Usuario habitual | Recargar con dos borradores del mismo proyecto | Solo volvía uno, sin decirlo | Vuelve el de esta pestaña y se ofrece el otro | media | arreglado | bd5aa56e |
| 32 | 13 · Quien mantiene | El disco externo de las copias se desmonta | Las copias «externas» se escribían en el disco del sistema y todo parecía bien | «Con error», y dice que el disco no está | alta | arreglado | 3a4fbc46 |
| 33 | 13 · Quien mantiene | La prueba de restauración con copia externa | Solo miraba la copia local: una externa estropeada pasaba por buena | Mira también la base guardada fuera | media | arreglado | 3a4fbc46 |
| 34 | 13 · Quien mantiene | Dos instalaciones que copian al mismo sitio | Una borraba las copias de la otra al limpiar | Cada una limpia solo las suyas | media | arreglado | 3a4fbc46 |
| 35 | 13 · Quien mantiene | Se pierde `BACKUP_KEY` al rehacer el servidor | Dejaban de hacerse copias sin que nadie lo supiera | Aviso a las 48 h | media | arreglado | 343d6c2f |
| 36 | 6 · Administrador | Desactivar el email con gente que entra con un código por email | Esas personas se quedaban fuera | La pregunta dice quiénes son y qué hacer antes | media | arreglado | a1432f1f |
| 37 | 3 · Usuario habitual | La red cae justo al recargar o al abrir otra página | Salía la página de error del navegador y se perdían las líneas de «Varias tareas» | Espera a la red y repite | media | arreglado | 08d24a06 |
| 38 | 3 · Usuario habitual | Lo mismo con una tarea abierta | El tablero podía quedarse viejo hasta una hora | Se pone al día al volver la red | media | arreglado | 08d24a06 |
| 39 | 3 · Usuario habitual | Mis tareas → abrir una tarea → cambiarla → atrás | La lista salía como antes del cambio y no se corregía | Al día | media | arreglado | 52e55988 |
| 40 | 3 · Usuario habitual | Lo mismo en el Calendario, Avisos y Proyectos | Igual | Al día | media | arreglado | 52e55988 |
| 41 | 8 · Persona torpe | Teclear una fecha con el año en dos cifras (31/12/27) | Se guardaba el año 0027 o nada | 2027 | media | arreglado | 12d1bfa1 |
| 42 | 8 · Persona torpe | Dejar una fecha a medio teclear | Borraba la que había | La deja como estaba | baja | arreglado | 12d1bfa1 |
| 43 | 8 · Persona torpe | Doble clic por costumbre en «Nueva tarea», «Archivadas» o «Varias tareas» | El segundo golpe caía en el diálogo recién abierto y lo cerraba o aceptaba | No cuenta | media | arreglado | feea3e80 |
| 44 | 8 · Persona torpe | Doble clic en un botón que pide confirmación (borrar) | El segundo aceptaba el borrado sin leerlo | Hay que pulsar otra vez a propósito | media | arreglado | feea3e80 |
| 45 | 8 · Persona torpe | Doble toque en el móvil | Lo mismo | No cuenta | media | arreglado | feea3e80 |
| 46 | 8 · Persona torpe | Duplicar con doble clic | Dos copias | Una | baja | arreglado | feea3e80 |
| 47 | 7 · Solo teclado | Abrir «Mover a…» o un desplegable del detalle y bajar con la flecha | Cada parada se guardaba: la tarea pasaba por todas las columnas y avisaba a gente | La flecha abre la lista y se elige con Intro | media | arreglado | aeb94c12 |
| 48 | 7 · Solo teclado | Quitar la selección, archivar o borrar desde la barra | El foco se perdía y había que volver a empezar desde arriba | Se queda al lado | media | arreglado | aeb94c12 |
| 49 | 7 · Solo teclado | Comentar, editar o borrar un comentario | Igual | Igual | media | arreglado | aeb94c12 |
| 50 | 7 · Solo teclado | Limpiar filtros, quitar un adjunto o «Bloqueada por» | Igual | Igual | baja | arreglado | aeb94c12 |
| 51 | 7 · Lector de pantalla | Mencionar con «@» o elegir «Bloqueada por» | No se oía qué opción estaba elegida | Se lee cada opción | media | arreglado | ae0b387d |
| 52 | 7 · Zoom al 200 % | Seleccionar tareas con el teclado | La barra de abajo tapaba la tarjeta con el foco | Se desplaza y se ve | media | arreglado | ae0b387d |
| 53 | 3 · Usuario habitual | Asignar una tarea a quien tiene el tablero abierto | En «quién está» salía como «?» | Su nombre | baja | arreglado | 46d3ebb2 |
| 54 | Persona invitada | Abrir la invitación en el ordenador de otra persona con su sesión abierta | Al terminar se entraba en la cuenta ajena | Se cierra esa sesión y se dice | baja | arreglado | 26376e61 |
| 55 | Quien escribe en japonés o con tildes muertas | Escape a mitad de una letra | Cerraba la tarea | Solo anula la letra | baja | arreglado | 90ff80d4 |
| 56 | 2 · Recién registrado | Activar la verificación en dos pasos | Los códigos de recuperación quedaban fuera de la vista | Se ven | baja | arreglado | 12a15435 |
| 57 | 8 · Persona torpe | Nombres larguísimos en Documentación y Releases, en el móvil | Se salían de la pantalla | Se parten | baja | arreglado | 12a15435 |
| 58 | 3 · Usuario habitual | Llega un aviso, o se lee en otro dispositivo | El contador de «Avisos» no cambiaba hasta recargar | Cambia solo | media | arreglado | ae9aaee8 |
| 59 | 3 · Usuario habitual | Borrar avisos en otro dispositivo | El contador seguía igual | Baja | baja | arreglado | ae9aaee8 |
| 60 | 3 · Usuario habitual | Comentar sin buena red: se guarda, la respuesta se pierde, se recarga y se envía otra vez | Dos comentarios iguales | Uno | media | arreglado | 8155def4 |
| 61 | 3 · Usuario habitual | Lo mismo con «Nueva tarea» y con una subtarea | Dos | Una | media | arreglado | 8155def4 |
| 62 | 3 · Usuario habitual | Recargar con la lista de «Varias tareas» a medias | Se perdía | Vuelve | media | arreglado | 8155def4 |
| 63 | 3 · Usuario habitual | Lo mismo con «Varias tareas» ya enviada | Se duplicaban | No | baja | arreglado | 8155def4 |
| 64 | 3 · Usuario habitual | Soltar una tarjeta sobre el título de otra columna | Iba la primera, y no al final como dice el manual | Al final | baja | arreglado | 209539b3 |
| 65 | 13 · Quien mantiene | El reloj del servidor iba adelantado y se corrige | Avisos en espera que no salían nunca o que se repetían en cada arranque (cuatro sitios) | Salen una vez | baja | arreglado | 48fda97a |
| 66 | 3 · Usuario habitual | Mover un entregable en el Calendario, otra persona le quita la fecha y se deshace | Se la volvía a poner | Pregunta y lo deja sin ella | baja | arreglado | eacd68e3 |
| 67 | 13 · Quien mantiene | Bucket de copias en otra región o con bloqueo | El error de Amazon en inglés | Qué revisar | baja | arreglado | e1410652 |
| 68 | 5 · Muchos datos | Buscar «zapatos rojos» en Archivadas, Releases, Documentación o Novedades | No encontraba «rojos zapatos», y en el tablero sí | Igual en todos | baja | arreglado | ae73a585 |
| 69 | 5 · Muchos datos | Resumen diario con muchos avisos | El total no era el de verdad | El de verdad | baja | arreglado | b459ec03 |
| 70 | 5 · Muchos datos | Historial de una tarea con más de 200 cambios | No decía que faltaban | Lo dice | baja | arreglado | b459ec03 |
| 71 | 5 · Muchos datos | Calendario suscrito con más de 2.000 tareas | Las demás no salían, sin aviso | Hasta 5.000, y lo dice | baja | arreglado | b459ec03 |
| 72 | 8 · Persona torpe | Pegar de Gmail o WhatsApp Web un texto con emojis | Desaparecían | Se conservan | baja | arreglado | f3ec383d |
| 73 | 8 · Persona torpe | Un dato no válido dentro de «Campos extra» plegado | El botón no hacía nada, sin explicación | Se despliega y se señala | baja | arreglado | f3ec383d |
| 74 | 6 · Dos administradores | Deshacer un cambio de tipo cuando ese tipo se ha desactivado en el proyecto | La tarea volvía a un tipo que ya no está | Se queda con el de ahora | baja | arreglado | 4cab6900 |
| 75 | 3 · Usuario habitual | El servidor se actualiza con un diálogo abierto y texto escrito | La página se recargaba sola y se perdía | Avisa y espera | media | arreglado | 7ab78c8a |
| 76 | 3 · Usuario habitual | Lo mismo con un comentario a medias | Igual | Igual | media | arreglado | 7ab78c8a |
| 77 | 3 · Usuario habitual | Lo mismo, con la pestaña de fondo | Se recargaba al volver | Espera a terminar | baja | arreglado | 7ab78c8a |
| 78 | Quien viene de otra herramienta | Nuevo proyecto → Importar un CSV de Trello, ClickUp, Planner o Jira | Se leía mal: columnas, personas y fechas perdidas | Como al importar en el tablero | media | arreglado | 971851a9 |
| 79 | Quien viene de Linear | Tareas archivadas | Entraban como activas | Archivadas | media | arreglado | 971851a9 |
| 80 | Quien viene de Notion | Un intervalo de fechas «A → B» | Quedaba solo el principio, como fecha límite | Inicio y fin | media | arreglado | 971851a9 |
| 81 | Quien viene de Trello | Fecha de inicio, campos propios y comentarios que no se traen | No se decía | Se dice cuáles | baja | arreglado | 971851a9 |
| 82 | Quien viene de otra herramienta | Más de 50 subtareas en una tarea | Las demás se perdían sin aviso | Caben más, y si no, se dice | baja | arreglado | 971851a9 |
| 83 | Quien viene de otra herramienta | Dos etiquetas de más de 40 letras que empiezan igual | Se fundían en una | Se dice | baja | arreglado | 971851a9 |
| 84 | Quien viene de otra herramienta | Importar con más de 30 etiquetas nuevas | Las demás se perdían | Entran todas | media | arreglado | f50bef70 |
| 85 | Quien viene de otra herramienta | Personas, campos o etiquetas que no existen en el proyecto | Solo se decía al terminar, en un aviso de 6 segundos | En la vista previa, y al terminar queda la lista entera | media | arreglado | f50bef70 |
| 86 | Quien viene de otra herramienta | Una mención en el texto de la vista previa | Se veía con su código | Con el nombre | baja | arreglado | f50bef70 |
| 87 | Quien viene de otra herramienta | Importar un proyecto y cerrar el diálogo | Lo que no había entrado no se veía nunca | En el aviso y en «Importaciones recientes» | media | arreglado | e6cbe5ff |
| 88 | Quien cambia de servidor | Importar un .pizarro.zip con enlaces a sus propias tareas en campos, subtareas o descripción del proyecto | Apuntaban al servidor antiguo | A la copia | baja | arreglado | 4774e862 |
| 89 | 10 · Hacker con cuenta | seguridad, en privado (cuatro) | seguridad, en privado | seguridad, en privado | media | arreglado | 78f685a3 |
| 90 | 3 · Usuario habitual | La sesión caduca, o se cierra en otra pestaña, con texto a medias | La página se iba sola al acceso y el texto se perdía | Se queda, y un aviso ofrece iniciar sesión en otra pestaña | alta | arreglado | 211da9ac |
| 91 | 3 · Usuario habitual | Guardar con la sesión caducada | No decía nada claro | «Sesión caducada», y lo escrito sigue ahí | media | arreglado | 211da9ac |
| 92 | 7 · Solo teclado | Llegar a «Iniciar sesión» del aviso con un diálogo abierto | No se podía | Con Tab | media | arreglado | 211da9ac |
| 93 | 7 · Solo teclado | Pulsar un botón que se apaga mientras guarda, o que desaparece | El foco se perdía (siete pantallas: usuarios, proyectos, sesiones, archivadas, fijas, dos pasos y ajustes) | Vuelve al botón, al de la fila siguiente o al título | media | arreglado | 50729130 |
| 94 | 7 · Lector de pantalla | Una confirmación de borrado | Solo se leía el título, no qué se iba a borrar | Se lee entera | media | arreglado | 50729130 |
| 95 | 7 · Solo teclado | Escape dentro del editor con barra | No hacía nada: no se podía salir | Cierra, preguntando si hay texto | media | arreglado | 50729130 |
| 96 | 7 · Solo teclado | Una letra con un desplegable cerrado | Cambiaba el valor y lo guardaba | Abre la lista | media | arreglado | 50729130 |
| 97 | 7 · Solo teclado | Ctrl+Z y el último «Deshacer» en el Calendario | El foco se perdía | Se queda en la barra | baja | arreglado | 50729130 |
| 98 | 7 · Lector de pantalla | Cerrar una de las sesiones abiertas | Todos los botones se leían igual | Dicen de qué dispositivo | baja | arreglado | 50729130 |
| 99 | 7 · Solo teclado | Activar la verificación en dos pasos | No se enviaba con Intro | Sí | baja | arreglado | 50729130 |
| 100 | Quien viene de otra herramienta | Una mención copiada en el texto que se importa | Quedaba su código, «[@Ana](user:…)» | «@Ana» | baja | arreglado | dca7c6f9 |
| 101 | 12 · Quien borra su cuenta | Mientras se crea o se importa un proyecto privado suyo | El proyecto quedaba sin nadie: ni se veía ni se podía borrar | Espera, y pasa a ser de equipo | media | arreglado | 3f4fcd4e |
| 102 | 12 · Quien borra su cuenta | Había programado el informe semanal que recibe un cliente | «Borrar mi cuenta» no lo decía, y el informe fallaba días después | Lo dice antes, se apaga en el momento y queda en Logs | media | arreglado | 3f4fcd4e |
| 103 | 12 · Quien borra su cuenta | Su email es el contacto público de la política de privacidad | Seguía publicado | Se avisa antes de borrar | media | arreglado | 3f4fcd4e |
| 104 | 12 · Quien borra su cuenta | Otra persona tiene el tablero abierto | Seguía viendo sus tareas asignadas hasta recargar | Se refresca | baja | arreglado | 3f4fcd4e |
| 105 | 12 · Quien borra su cuenta | Avisos y pasos de «Deshacer» de otras personas | Conservaban su nombre | No | baja | arreglado | 3f4fcd4e |
| 106 | 12 · Quien borra su cuenta | Cambió una fecha un momento antes | El aviso a la persona asignada no salía | Sale, sin su nombre | baja | arreglado | 3f4fcd4e |
| 107 | 12 · Quien borra su cuenta | Se restaura una copia anterior | La cuenta vuelve, sin que nadie lo diga | El programa y el manual lo dicen | baja | arreglado | 3f4fcd4e |
| 108 | Persona de fuera | Escribir un comentario largo y enviarlo con el enlace ya revocado o caducado | Se perdía | La página lo devuelve para copiarlo | media | arreglado | f4525a25 |
| 109 | 7 · Solo teclado | «Generar» una release o un plan | El foco quedaba en «.md», que ocupa el mismo sitio: otro Intro descargaba un fichero | Va al título del paso 2 | media | arreglado | c707e8a1 |
| 110 | Quien instala | Segundo `npm start` con el puerto ocupado | Error técnico, y el código de /setup de la otra terminal dejaba de valer | Dice que ya está en marcha y no toca nada | baja | arreglado | 4e08b106 |
| 111 | Quien instala | Abrir por http una instalación configurada con https | Con la contraseña buena se volvía al acceso, sin explicación | Se avisa y se da la dirección buena | media | arreglado | 090cf185 |
| 112 | 7 · Poca vista | Tareas terminadas en el Calendario | Casi no se leían (contraste 2,3:1; en oscuro, 2,8:1) | 4,5:1 o más, en claro y en oscuro | baja | arreglado | cdc07783 |
| 113 | Quien usa Pizarro en inglés | Descargar los códigos de recuperación o el PDF de la semana | Nombre del fichero en español | En su idioma | baja | arreglado | 548c5ff1 |
| 114 | 13 · Quien mantiene | Logs de copias, exportaciones y calendario con uno solo | «1 tareas», «1 ficheros» | En singular | baja | arreglado | 548c5ff1 |
| 115 | 7 · Zoom | Administración → Ajustes con una ruta de ficheros larga, a 320 px | Se salía de la pantalla | Se parte | baja | arreglado | 548c5ff1 |
| 116 | 2 · Recién registrado, en el móvil con mala red | «Nueva contraseña» u «Olvidé mi contraseña»: pulsar antes de que cargue la página del todo | Se recargaba vacía, sin decir nada, y dejaba el email en la dirección | Se envía en cuanto carga | baja | arreglado | eb6e6c02 |
| 117 | 2 · Directora de una academia | Poner el rol «Rutinas» a una columna que ya tiene tareas que se repiten y terminar una | La siguiente nacía en la primera columna del tablero | En la de rutinas, o en su destino | media | arreglado | 6d7e717d |
| 118 | 10 · Hacker con cuenta normal | Seguridad, en privado | Seguridad, en privado | Seguridad, en privado | alta | arreglado | 68cb60e8 |
| 119 | 9 · Hacker sin cuenta | Seguridad, en privado | Seguridad, en privado | Seguridad, en privado | baja | arreglado | 01694b2d |
| 120 | 13 · Quien mantiene el producto | Resumen diario, informe semanal o aviso de copia atrasada con un servidor de correo que recibe el mensaje y corta (o tarda más de 15 s en contestar) | El mismo email salía otra vez cada hora, hasta medianoche | Uno solo | alta | arreglado | 70142f1b |
| 121 | 13 · Quien mantiene el producto | Entrar con el código por email y ese mismo servidor de correo | El código llegaba y no valía; nada en Logs | El código que llega vale | media | arreglado | 70142f1b |
| 122 | 13 · Quien mantiene el producto | Aviso de copia atrasada a tres administradores y a uno le falla el buzón un momento | No se le repetía hasta el día siguiente | Un reintento al minuto | baja | arreglado | 70142f1b |
| 123 | 6 · Administrador | Pedir restablecer la contraseña de una dirección sin cuenta y mirar Logs | «Email enviado», y no había salido ninguno | Nada | baja | arreglado | 70142f1b |
| 124 | 3 · Usuario habitual | Informe semanal: se da de baja una persona, se elige a otra que también se da de baja y se vuelve a elegir a la primera | Le volvía a llegar | Nadie más puede reactivárselo | media | arreglado | 26ff948e |
| 125 | 3 · Usuario habitual | Abrir «Dejar de recibir estos emails» de un informe en inglés | La página salía en español | En el idioma del email | baja | arreglado | 26ff948e |
| 126 | 3 · Usuario habitual | Desplegar una tarea con una imagen en la descripción, borrar la tarea y abrir la nota en Releases | La imagen salía rota, aunque la release guarda su copia | Se ve la copia (en las releases desplegadas desde esta versión) | media | arreglado | 88413c3c |
| 127 | 3 · Usuario habitual | Terminar o desplegar tareas, archivarlas y pedir el informe del proyecto | No salían en «Terminadas en los últimos 14 días»: tras un despliegue con «Archivar», el informe decía que no se había terminado nada | Salen, con «Archivada» en la columna | media | arreglado | 349db894 |
| 128 | 13 · Quien mantiene | Tablero abierto con un comentario a medio escribir; otra persona cambia algo y la base de datos se cae 3–5 s | La pestaña entera pasaba a «Algo ha fallado», se perdía de vista lo escrito y «Reintentar» volvía a enseñar el mismo error | Se sigue viendo el tablero con «Sin conexión» y se pone al día al volver; «Reintentar» pide la página otra vez | media | arreglado | e9f0fc18 |
| 129 | 9 · Hacker sin cuenta | Seguridad, en privado | Seguridad, en privado | Seguridad, en privado | alta | arreglado | a78c0a77 |
| 130 | 6 · Administrador | Usuarios abierto desde hace rato; la persona crea un proyecto privado; «Borrar» | El diálogo no ofrecía qué hacer con el proyecto y decía que nadie podría abrirlo; al borrar, pasaba a ser de equipo sin avisar | Avisa y deja elegir, con lo que hay en ese momento | media | arreglado | ee546054 |
| 131 | 3 · Usuario habitual | Desplegar una release con tareas fijas | «5 tarjetas pasarán a En producción», y dos (las fijas) se quedaban | Dice cuántas pasan y que las fijas se quedan en su columna | baja | arreglado | 45b8f2cb |
| 132 | 3 · Usuario habitual | Lista consolidada abierta; otra persona renombra o reordena una subtarea | Seguía el nombre viejo hasta cerrar y abrir | Cambia sola | baja | arreglado | d74aca11 |
| 133 | 13 · Quien mantiene | Publicar un comentario con una mención y que la base de datos se corte justo después de guardarlo; volver a enviarlo | El comentario estaba, pero la persona mencionada no se enteraba nunca | Al reintentar se avisa, una sola vez | baja | arreglado | 72ebcab3 |
| 134 | 6 · Administrador | «Vaciar papelera» con el aviso abierto; otra persona restaura un documento y borra otro | Se borraba para siempre uno que nadie había confirmado (solo se comparaba cuántos eran) | Pide revisar y confirmar otra vez | baja | arreglado | ab3a39aa |
| 135 | 6 · Administrador | Dos personas con la misma etiqueta abierta para editar; cada una le pone un nombre | Se quedaba el de la segunda, sin avisar a ninguna | A la segunda se le dice cómo se llama ahora | baja | arreglado | 9df01cb7 |
| 136 | 6 · Administrador | Dos personas programan a la vez el informe semanal de un proyecto que no lo tenía | Se quedaba el de la segunda, sin avisar | La segunda se entera y ve el que hay | baja | arreglado | 4a4e964c |
| 137 | Quien mantiene el producto | Borrar una tarea, pulsar Deshacer y que la base falle o se bloquee un instante | Decía «No se ha podido deshacer: ya no existe» y tiraba la entrada: la tarea borrada no se podía recuperar | Dice que ha fallado, conserva la entrada (la vuelve a guardar aunque la base tarde unos segundos) y la siguiente vez la recupera; ya deshecho, no pide repetir | media | arreglado | 2102d4c4 |
| 138 | Persona que borra su cuenta | Borrar la cuenta con «Borrar también estos proyectos» y que la base falle en ese momento | El proyecto privado pasaba a ser de equipo y lo veían los administradores | Sigue privado, no lo ve nadie y el mantenimiento lo borra en la siguiente pasada | media | arreglado | 5ebf13a2 |
| 139 | Quien mantiene el producto | Importar tareas o exportar un proyecto con la base sin responder un instante | Decía «Sesión caducada. Vuelve a iniciar sesión» o «No autorizado»: se buscaba el fallo donde no era | Dice que ha sido un error inesperado y que se vuelva a intentar | baja | arreglado | 40e65416 |
| 140 | Administrador | Borrar un proyecto, una cuenta o un tipo justo cuando otra persona mueve o despliega una de sus tareas | A veces, «Los datos han cambiado mientras tanto. Recarga e inténtalo de nuevo» y no se borraba | Se borra: la base repite sola la parte que se cruzó | baja | arreglado | 8d3b948b |
| 141 | Dos personas a la vez | Desplegar una release mientras otra persona borra el tipo de una de sus tareas | «Error inesperado», o el histórico con el nombre del tipo borrado | Se despliega y el histórico lleva el tipo al que ha pasado la tarea | baja | arreglado | ffdee02c |
| 142 | Dos personas a la vez | Llevar una subtarea al hueco que otra persona acaba de ocupar y pulsar Ctrl+Z | Volvía a otro sitio de la lista | Vuelve exactamente a donde estaba | baja | arreglado | f574b892 |
| 143 | Persona que usa solo teclado | Detalle de una tarea → «Color» con Intro → Tab | El foco salía de la página y la paleta se quedaba abierta tapando la tarea | Se cierra y sigue en la tarea; además se abre en el color elegido | baja | arreglado | 147e6cf5 |
| 144 | Lector de pantalla | Editar el título de una subtarea en el detalle | El campo no decía qué era | «Editar subtarea» | baja | arreglado | 147e6cf5 |
| 145 | Usuario que viene de otra herramienta | Importar un CSV de ClickUp con la prioridad en cifra (1 = urgente … 4 = baja) | «1» entraba como media, «3» como urgente y «4» se perdía | Las cuatro, con la suya | media | arreglado | 2e01470f |
| 146 | Usuario que viene de otra herramienta | Importar un CSV con columnas «Cliente» o «Fecha de inicio» («Client», «Start date») | Se quedaban fuera (con aviso), aunque Pizarro tiene esos campos | Entran y activan su campo; un inicio posterior a la fecha límite se avisa | baja | arreglado | 7c7c8315 |
| 147 | Persona torpe | Pegar en «Varias tareas» o en «Añadir subtarea» una lista copiada de Notas de Apple («⁃»), Word («◦», «▪») o Google Docs («●», «☐») | La viñeta o la casilla se quedaba en el título; una viñeta suelta creaba una tarea «-» | Títulos limpios, y las casillas marcadas entran como hechas | baja | arreglado | 1697518c |
| 148 | Usuario habitual | Subrayar una palabra de la descripción (botón «Subrayado» o Ctrl+U) y guardar; o abrir en el editor un ++subrayado++ | Desde la v1.83.1, en la tarea guardada se leía «<u>palabra</u>» con las etiquetas a la vista, y en el editor «++palabra++» | Se ve subrayado en los dos sitios, también lo que ya se guardó así | media | arreglado | badccfcc |
| 149 | Usuario habitual | Poner en negrita «Nota:» con el texto pegado detrás; cruzar una negrita y una cursiva; negrita en medio de un código | En la tarea guardada se veían los asteriscos («**Nota:**texto»), «<em>» o las marcas dentro del código | El formato se ve; el signo del borde queda fuera de la marca | baja | arreglado | badccfcc |
| 150 | Usuario habitual | Escribir una dirección con «_» («…/mi_pagina») al final de la descripción y guardar sin espacio detrás | El enlace se cortaba en el «_» y llevaba a otra página | El enlace es la dirección entera | media | arreglado | badccfcc |
| 151 | Usuario habitual | En el editor, una línea separadora dentro de una lista; un elemento de lista citado que empieza por «>»; una mención pegada a «!» | El párrafo de encima pasaba a título; el texto desaparecía; la mención salía como «[imagen: @Ana]» | Se guardan y se ven como en el editor | baja | arreglado | badccfcc |
| 152 | 8. Persona torpe | Pegar en una tarea una tabla de Word o de una web con «**Precio:**20 €» (negrita pegada al texto de al lado) | En la celda se veían los asteriscos | La negrita, sin signos a la vista | baja | arreglado | 1159f49e |
| 153 | 8. Persona torpe | Pegar o escribir una frase en negrita que empieza por un enlace con más formato dentro, o un subrayado con una negrita al final | Al guardar, las marcas se cruzaban: el enlace se rompía o se veían «~~» y «**» | El enlace funciona y el formato se ve | baja | arreglado | 87b1e8c7 |
| 154 | 3. Usuario habitual | Dejar en la descripción una lista de casillas con alguna vacía, para rellenarla luego, y volver a abrirla | Se veía «[ ]» en vez de la casilla; al editarla otra vez, la última quedaba en texto y la de debajo podía perder la suya. En el calendario, dos líneas salían juntas | Una casilla vacía, en todos los sitios | media | arreglado | 81dc2485 |
| 155 | 7. Solo teclado | Escribir un comentario, llegar con el tabulador a «Comentar» y pulsar la barra espaciadora | El foco se quedaba en ningún sitio unos segundos y luego iba al título del apartado | En el campo, listo para otro comentario | baja | arreglado | ffc9fd1e |
| 156 | 8. Persona torpe | Pegar una tabla con una dirección que lleva «~» (https://…/~nombre) | En la celda salía con una barra delante y el enlace no llevaba a ningún sitio | La dirección tal cual, y funciona | baja | arreglado | d0c5fa83 |
| 157 | 8. Persona torpe | Pegar una tabla con dos formatos seguidos sin espacio (negrita y negrita cursiva), o poner en negrita un texto que acaba en emoji pegado a una letra | Se veían asteriscos, en la tarea o al copiarla | El formato, sin signos a la vista | baja | arreglado | d0c5fa83 |
| 158 | 3. Usuario habitual | Descargar el PDF de la planificación semanal «Por día» con tareas de otras semanas | La sección «Otras fechas» no decía la fecha de cada tarea: no se distinguía una vencida de una de la semana que viene | Una columna con la fecha | baja | arreglado | 3e75e7e7 |
| 159 | 3. Usuario habitual | Arrastrar una tarjeta al título de otra columna pasando por encima de sus tarjetas | Quedaba la primera de la columna en vez de la última, según el recorrido del ratón | Al soltar en el título de otra columna, siempre la última | baja | arreglado | 58456d51 |

## Abierto: detalles vistos y sin arreglar

Ninguno pierde datos ni impide trabajar; se dejan apuntados para otra ronda.

**Sospechas (sin reproducir):**

- Borrar un tipo con la página sin actualizar: podría pasar las tareas a otro tipo distinto del que se veía.
- En los formularios de dentro de la app, lo escrito antes de que cargue el JavaScript (red muy lenta) podría perderse.
- Con la copia externa sin respuesta un momento, el aviso de «copia mucho más pequeña» podría salir sin motivo.

**Fallos pequeños:**

- Lector de pantalla: no se anuncia que se ha borrado un entregable o una etiqueta, ni el resultado al comentar en la web pública de una
  tarea; allí los campos «Comentario» y «Fecha» se llaman poco claro.
- Contraste: en el modo de alto contraste del sistema, los botones principales; y algún texto pequeño en gris.
- A 320 px, la X del detalle queda debajo del título. En Documentación, tras «Fijar en Notas generales» se pierde el foco.
- Al recargar se pierden el texto retocado de «Generar release», los pasos del asistente de instalación y lo escrito en el buscador.
- `/setup` en una instalación ya hecha dice que no existe, sin enlace para entrar; y no propone la zona horaria del navegador.
- `npm run doctor` sin `DATABASE_URL` enseña el error técnico; y tapa los nombres de las copias.
- Si otra persona ha puesto una tarea recién creada como «Bloqueada por» de la suya, deshacer la creación le quita ese bloqueo.
- Con dos administradores a la vez, en el icono de la app y en el espacio de un proyecto gana el último que guarda, sin decirlo.
- Si la base de datos está caída, los apuntes de Logs de ese rato se pierden; y un aviso de asignación a varias personas puede salir a medias.
- Tras reiniciar el servidor, *Integraciones* olvida que Meta había rechazado el token de WhatsApp hasta el siguiente envío.
- En «Buscar», las letras å, ø, š y ł no se encuentran escribiéndolas sin su signo.
- El calendario enseña como mucho 1000 tareas de un mes.
- Al borrar la cuenta, otro dispositivo con el tablero abierto lo sigue enseñando hasta que se toca; y las copias importadas conservan el nombre.

**Mejoras posibles:**

- Importar: hojas de cálculo caseras con «Nombre» y «Tarea», el «Completed» de Planner, las casillas de Google Docs y los importes «99,90 €».
- Quien deja un proyecto no puede volver a importar su copia; y al borrar la cuenta se podría ofrecer antes exportar.
- El botón «Importar» apagado no dice por qué. Soltar un archivo fuera del tablero no hace nada ni lo dice.
- «Esperando» manda un email por tarea en vez de uno con todas.
- Pedir dos veces a la misma persona que cambie la contraseña anula el primer enlace sin decirlo.
- Renombrar un documento rompe los enlaces que lo citan por su nombre.
- El progreso y los costes del informe no cuentan las tareas archivadas, y no lo dicen.
- Al deshacer un comentario se sigue «siguiendo» la tarea.

## Textos que conviene revisar (no se tocan: los decide el propietario)

- **Política de privacidad de fábrica** (`src/lib/legal-defaults.ts`, español e inglés):
  - Dice «Pizarro es software libre». No lo es: la licencia y la web lo llaman «software de código disponible», gratis solo para uso
    personal y educativo.
  - Entre los destinatarios faltan Telegram, WhatsApp (Meta) y los servicios de avisos del navegador (Google, Apple y Mozilla), que
    reciben datos si se activan. En las finalidades solo se habla de avisos por email.
  - Entre los datos pone «foto de perfil», que Pizarro no tiene.
  - En las cookies faltan dos técnicas: `tablon_last_project` (el último proyecto abierto) y `tablon_google_state` (al conectar Google
    Docs, unos minutos).
