# Registro de comprobaciones (rondas 85 y 89)

Cada fila es una comprobación que se ejecutó y dejó resultado (quién, dónde, con qué dato raro, qué debía pasar y qué pasó).
Si una sesión se corta, la siguiente sigue por el número que toque. Partida: v1.84.0 (1 a 689) y v1.85.0 con la ronda 88 (690 en adelante). El repositorio es público: sin datos
personales, dominios reales ni claves; los fallos de seguridad graves salen solo como «seguridad, en privado».

- **Resultado:** bien, fallo o mejora. **Gravedad:** crítica (se pierden datos o dinero sin remedio), alta (deja sin servicio o hace
  perder trabajo), media (molesta y tiene salida), baja (detalle).
- **Estado:** «—» si no hay nada que hacer; «arreglado», «pendiente» o «decisión» en los demás.

## Riesgos: qué, si falla, hace perder dinero, datos o un cliente

Ordenados por daño. Por aquí se empieza.

| # | Riesgo | Qué se pierde | Bloque |
|---|---|---|---|
| R1 | La copia que se creía buena no se puede restaurar, o se restaura a medias sin avisar | Todos los datos | Copias |
| R2 | Restaurar o actualizar borra lo que había antes de saber que lo nuevo vale | Todos los datos | Copias, Instalar |
| R3 | Actualizar borra configuración o ficheros del cliente (destino externo de copias, copias manuales, ajustes propios) | Datos y servicio | Instalar |
| R4 | La actualización se corta (disco lleno, reinicio, apagado) y la app no vuelve a arrancar | Servicio, el cliente | Instalar |
| R5 | La primera instalación se atasca y el mensaje no dice qué hacer | El cliente, antes de empezar | Instalar |
| R6 | Perder o cambiar una clave deja a todos fuera o las copias ilegibles, sin aviso previo | Datos, acceso | Copias |
| R7 | Alguien ve un proyecto, un adjunto o un título que no debe (o lo sigue viendo tras quitarle el acceso) | Confianza, problema legal | Quién ve qué |
| R8 | Un enlace público revocado o caducado sigue sirviendo contenido | Confianza | Quién ve qué |
| R9 | Dos personas a la vez: una tarjeta se pierde, se duplica o vuelve lo borrado | Trabajo | Tablero, Tarjetas |
| R10 | Lo escrito en una tarea se pierde (red cortada, sesión caducada, conflicto, cierre) | Trabajo | Tarjetas |
| R11 | Deshacer revierte el trabajo de otra persona o deja datos a medias | Trabajo | Tablero, Releases |
| R12 | Un proyecto exportado no vuelve entero al importarlo, y nadie se entera | Datos | Exportar e importar |
| R13 | Un fichero manipulado al importar tumba el servidor o escribe donde no debe | Servicio | Exportar e importar |
| R14 | La release sale con tareas de menos, de más o marcada como desplegada sin estarlo | Confianza del cliente final | Releases |
| R15 | Avisos que se envían de más, a quien no toca o que cuestan dinero (WhatsApp); o que dejan de salir en silencio | Dinero, confianza | Avisos |
| R16 | Un servicio externo caído o lento bloquea la app entera | Servicio | Avisos |
| R17 | Quien compra no entiende qué paga, qué recibe o qué soporte tiene | Dinero | Compra |

## Resumen

| Bloque | Vueltas | Bien | Fallos | Mejoras |
|---|---|---|---|---|
| Instalar | 46 | 33 | 11 | 2 |
| Copias | 73 | 55 | 6 | 12 |
| Quién ve qué | 67 | 65 | 2 | 0 |
| Tablero | 73 | 59 | 11 | 3 |
| Tarjetas | 125 | 102 | 17 | 6 |
| Releases | 57 | 53 | 2 | 2 |
| Exportar | 58 | 50 | 3 | 5 |
| Avisos | 55 | 42 | 4 | 9 |
| Idiomas | 31 | 24 | 4 | 3 |
| Compra | 12 | 7 | 4 | 1 |
| Revisión independiente | 18 | 8 | 5 | 5 |
| Repaso final | 61 | 51 | 3 | 7 |
| Compilación definitiva | 13 | 13 | 0 | 0 |
| Documentación (ronda 89) | 73 | 54 | 9 | 10 |
| Cuentas y accesos (ronda 89) | 68 | 39 | 27 | 2 |
| Calendario y fechas (ronda 89) | 60 | 47 | 12 | 1 |
| Tablero y tareas (ronda 89) | 60 | 42 | 15 | 3 |
| **Total** | **950** | 744 | 135 | 71 |

Ronda 85, fallos por gravedad (varias filas pueden ser el mismo fallo visto desde otro sitio): crítica, 1 (arreglados 1); alta, 14 (arreglados 13); media, 36 (arreglados 36); baja, 21 (arreglados 19).

Ronda 89, fallos por gravedad: alta, 3; media, 24; baja, 36. Arreglados todos.

## Mejoras pendientes, por orden

Coste: S (menos de una hora), M (medio día), L (más de un día). Las hechas salen como «arreglado» en la tabla.

| # | Mejora | A quién ayuda | Coste | Recomendación |
|---|---|---|---|---|
| 1 | Enlace de pago y un email de contacto en la web: hoy no se puede comprar ni preguntar | Dueño y clientes | S | Preparada (ronda 86); faltan los dos datos del dueño |
| 2 | Avisar al quitar o desactivar a alguien que es la persona de una columna «Asignación a persona» o recibe el informe semanal | Administradores | S | Hecha (ronda 86) |
| 3 | Un borrador por tarea, en vez de uno por proyecto | Todos | M | Hecha (ronda 86) |
| 4 | Reintentar una vez los emails con un fallo pasajero del servidor | Todos | M | Hecha (ronda 86) |
| 5 | Marcar las copias que necesitan una `BACKUP_KEY` anterior | Quien instala | S | Hecha (ronda 86) |
| 6 | Importar un proyecto: decir que el informe semanal pasa a quien importa | Administradores | S | Hecha (ronda 86) |
| 7 | Mayús+clic para seleccionar un tramo de tarjetas | Todos | M | Hecha (ronda 86) |
| 8 | Que un almacenamiento S3 que no contesta no retrase la copia local | Quien instala | M | Hecha (ronda 86) |
| 9 | Reintentar la captura pegada sin red | Todos | M | Hecha (ronda 86) |
| 10 | Asistente de instalación en el idioma del navegador desde el primer paso | Clientes en inglés | S | Hecha (ronda 86) |
| 11 | «Copia atrasada» no debe salir en los primeros minutos de una instalación nueva | Quien instala | S | Sí |
| 12 | Avisar al borrar un adjunto citado en una descripción | Todos | S | Sí |
| 13 | Tras archivar con Alt+A desde el detalle, llevar el foco a la tarjeta vecina | Quien usa teclado | S | Sí |
| 14 | Decir el formato esperado cuando el coste o la zona horaria no valen | Todos | S | Sí |
| 15 | Importar tareas por CSV: coste y horas, o avisar de que no se leen | Quien migra | M | Cuando se pida |
| 16 | Pegar de Word las viñetas como lista | Todos | M | Cuando se pida |
| 17 | Avisar al recargar o cerrar con subidas en cola, y poder reintentar un documento que falló por la red (los adjuntos ya lo hacen) | Todos | M | Sí |
| 18 | Importar un CSV: leer también los nombres de campo del JSON («dueDate»…) y decir qué columnas no se han leído | Quien migra | S | Sí |
| 19 | Documentación: si otra persona restaura o borra lo que tienes delante, decirlo y poner la lista al día, en vez de «No encontrado o sin acceso» | Equipos | S | Sí |
| 20 | «Nueva tarea» junto a un documento: si se borra la columna elegida, pasar a otra (en el tablero ya lo hace) | Equipos | S | Sí |
| 21 | Archivadas: tras restaurar con el teclado, dejar el foco en la siguiente | Quien usa teclado | S | Sí |
| 22 | Avisar al responsable cuando se deshace un cambio de fecha del que ya se le avisó | Equipos | S | Sí |
| 23 | Avisar al desactivar a la última persona activa de un proyecto privado | Administradores | S | Sí |
| 24 | Pegar un PDF y una captura juntos sin red: guardar también el PDF y decir cuál no ha subido | Todos | S | Sí |
| 25 | Guías .md: que los enlaces e imágenes a otros documentos funcionen, como en los HTML | Quien documenta | M | Sí |
| 26 | Texto con un byte dañado: enseñarlo como UTF-8 y no con las tildes rotas | Todos | S | Cuando se pida |
| 27 | Buscador de Documentación: rehacer la búsqueda al cerrar una nota cambiada | Todos | S | Cuando se pida |
| 28 | Archivar en lote: contar solo las archivadas de verdad | Todos | S | Cuando se pida |
| 29 | Descargas grandes que se puedan reanudar | Todos | M | Cuando se pida |

## Vueltas

| Nº | Bloque | Rol y pantalla | Qué se probó | Resultado | Prueba | Gravedad | Estado |
|---|---|---|---|---|---|---|---|
| 1 | Instalar | dueño · servidor vacío | instalar la 1.60.0 con get.sh en modo red local, con Docker de verdad | bien | sana en 24 s; muestra dirección y código de /setup | — | — |
| 2 | Instalar | dueño · asistente /setup | terminar la configuración y dar de alta la verificación en dos pasos en el navegador (1.60.0) | bien | entra en el tablero | — | — |
| 3 | Instalar | dueño · get.sh | actualizar con compose.override.yml (carpeta externa de copias) y un pg_dump recién hecho en deploy/, como dice la guía | fallo | los dos ficheros desaparecen sin aviso y /copias-externas deja de estar montada | crítica | arreglado |
| 4 | Instalar | dueño · get.sh | lo mismo con el arreglo, con Docker de verdad | bien | override, volcado y montaje siguen; Caddyfile cambiado queda como .anterior | — | — |
| 5 | Instalar | dueño · get.sh | corte después de cambiar la carpeta y antes de pasar los ficheros propios | bien | la siguiente ejecución los recupera de .old (tests/get-sh) | — | — |
| 6 | Instalar | dueño · actualización | 1.60.0 → 1.84.0 con 606 tareas, 900 comentarios y un adjunto | bien | 26 migraciones; cuentas y huella md5 iguales | — | — |
| 7 | Instalar | admin · navegador | sesión abierta antes de actualizar | bien | sigue abierta; copias, ajustes, usuarios y registros responden 200 | — | — |
| 8 | Instalar | admin · /admin/backups | entrar en los primeros minutos tras instalar | mejora | avisa de «copia atrasada» antes de que haya dado tiempo a hacer la primera | baja | pendiente |
| 9 | Instalar | dueño · consola | doctor.mjs dentro del contenedor | bien | JSON limpio, salida 0 | — | — |
| 10 | Instalar | dueño · consola | enlace de restablecimiento para un email que existe y para otro que no | bien | enlace válido; error claro con salida 1 | — | — |
| 11 | Instalar | contenedor de la app | escribir en el código (/app/server.js) | bien | solo lectura | — | — |
| 12 | Instalar | contenedor de la app | buscar la contraseña del superusuario de PostgreSQL en su entorno | bien | POSTGRES_PASSWORD y APP_DB_PASSWORD vacías | — | — |
| 13 | Instalar | dueño · get.sh | --version 1.61.0, que nunca se publicó | bien | error de descarga y la instalación intacta | — | — |
| 14 | Instalar | dueño · get.sh | --version 1.38.0, la primera según la guía | fallo | 404 que manda comprobar la conexión: la primera publicada es la 1.47.0 | media | arreglado |
| 15 | Instalar | dueño · get.sh | --version 1.49.0 --no-start descargando de GitHub | bien | código e imagen fijados, nada arrancado | — | — |
| 16 | Instalar | dueño · get.sh | volver de la 1.84.0 a la 1.60.0 con la base ya migrada | fallo | funciona, pero termina con «Pizarro está actualizado» sin decir que la base no se deshace | media | arreglado |
| 17 | Instalar | dueño · get.sh | volver a subir a la 1.84.0 | bien | datos iguales | — | — |
| 18 | Instalar | dueño · get.sh | segunda instalación en otra carpeta del mismo servidor | fallo | deja parada la que funcionaba (mismo volumen, otra contraseña) | alta | arreglado |
| 19 | Instalar | dueño · get.sh | repetir la instalación en la primera carpeta para recuperarla | bien | vuelve con los datos intactos | — | — |
| 20 | Instalar | dueño · get.sh | la segunda instalación, con el arreglo | bien | se niega, dice dónde está la otra y la que funciona sigue en 200 | — | — |
| 21 | Instalar | dueño · install.sh | deploy/.env perdido con los datos en su volumen | fallo | genera otra contraseña; la app no arranca nunca y espera 6 minutos con un mensaje genérico | alta | arreglado |
| 22 | Instalar | dueño · guía 6.4 (nueva) | rehacer .env solo con el kit y poner contraseña nueva desde el contenedor | bien | 606 tareas; arranca a la primera | — | — |
| 23 | Instalar | visitante · navegador | abrir la dirección mientras la app arranca | mejora | página en blanco (502 vacío); ahora sale un aviso en los dos idiomas que se recarga solo | baja | arreglado |
| 24 | Instalar | dueño · actualización | 1.47.0 → 1.84.0 de un salto con 5.006 tareas | bien | 39 migraciones, huella igual | — | — |
| 25 | Instalar | Docker · parada ordenada | docker stop en mitad de una migración | bien | termina el paso, sale con 143 y arranca bien | — | — |
| 26 | Instalar | Docker · dos contenedores | arrancar dos a la vez sobre una base antigua | bien | el segundo espera el bloqueo y no repite nada | — | — |
| 27 | Instalar | Docker · corte brusco | kill -9 en mitad de una migración | fallo | PostgreSQL la confirma sin el proceso, el arranque la repite («already exists») y la app queda parada | alta | arreglado |
| 28 | Instalar | Docker · corte brusco | lo mismo con el arreglo | bien | arranca sola, datos iguales | — | — |
| 29 | Instalar | servidor · disco | migrar con 1 MB libre | bien | termina | — | — |
| 30 | Instalar | servidor · disco lleno | migrar con 0 bytes libres, liberar espacio después | fallo | agotaba el único reintento y pedía SQL a mano aun con espacio | alta | arreglado |
| 31 | Instalar | servidor · disco lleno | tres reinicios con el disco lleno y luego espacio, con el arreglo | bien | mensaje claro cada vez; al liberar arranca sola con los datos iguales | — | — |
| 32 | Instalar | dueño · actualización | Caddyfile distinto en la versión nueva | fallo | el contenedor de Caddy sigue con el viejo: el ajuste no llega nunca | media | arreglado |
| 33 | Instalar | dueño · app en marcha | reiniciar PostgreSQL | bien | 503 un momento y sana en 4 s, sin reinicios de la app | — | — |
| 34 | Instalar | dueño · app en marcha | PostgreSQL muerto (kill) y páginas abiertas | bien | salud 503 «database»; la página dice «Algo ha fallado» con Reintentar; se recupera sola | — | — |
| 35 | Instalar | dueño · arranque | la app arranca 20 s antes que PostgreSQL | bien | reintenta cada 3 s con un mensaje claro y arranca | — | — |
| 36 | Instalar | dueño · .env | fichero guardado en Windows (CRLF) | bien | Compose y el instalador leen los valores sin el retorno de carro | — | — |
| 37 | Instalar | dueño · .env | contraseña de correo con «$» | fallo | Docker la recorta sin avisar (ab$cd llega como ab) | media | arreglado |
| 38 | Instalar | dueño · install.sh --domain | dirección completa con mayúsculas y ruta | bien | queda ejemplo.example.com | — | — |
| 39 | Instalar | dueño · install.sh --domain | puerto, tilde, sin sufijo, comodín, dos puntos seguidos, guion bajo, espacios | bien | rechazados sin escribir nada en .env | — | — |
| 40 | Instalar | dueño · install.sh --domain | una dirección IP | fallo | la acepta y deja un https sin certificado válido | media | arreglado |
| 41 | Instalar | dueño · install.sh | repetirlo, y repetirlo con otro dominio | bien | .env idéntico byte a byte | — | — |
| 42 | Instalar | dueño · install.sh | servidor sin openssl ni hostname | bien | genera los secretos con /dev/urandom, con la misma longitud | — | — |
| 43 | Instalar | dueño · guía 3.5 | pasar una instalación existente al rol sin superusuario | bien | la app conecta como pizarro_app; sana en 2 s | — | — |
| 44 | Instalar | dueño · guía 4.3, 6.1 y 6.2 | volcado manual, estropear los datos y restaurar base y adjuntos copiando las órdenes de la guía | bien | 606 tareas, 900 comentarios y ficheros iguales | — | — |
| 45 | Instalar | dueño · servidor perdido | borrar todo y restaurar desde la carpeta externa siguiendo el kit al pie de la letra | fallo | «No hay ninguna copia»: el kit no decía que hay que montar la carpeta | media | arreglado |
| 46 | Instalar | dueño · servidor perdido | lo mismo con la carpeta montada | bien | 46 tablas y el adjunto; huella idéntica y ficheros con su dueño | — | — |
| 47 | Copias | admin · Administración → Copias | «Crear copia ahora» con la base rellena de datos hostiles en 46 tablas (emojis ZWJ, U+2028, RTL, JSON falso de manifiesto, 20.000 ñ) y ficheros (0 B, 5 MB, nombre con emoji y espacios, duplicados) | bien | pantalla «Correcta», 595 filas, 46 tablas, 9 ficheros 8 nuevos (duplicado guardado una vez); v1.mjs | — | — |
| 48 | Copias | operador · dist/restore.mjs | restaurar .pzman por ruta en base nueva y comparar las 49 tablas fila a fila | bien | iguales salvo AppLog, UndoEntry, Session, KnownDevice, PushSubscription (documentadas) y fechas de _prisma_migrations; cmp.sh | — | — |
| 49 | Copias | operador · dist/restore.mjs --files | ficheros 0 B, 5 MB, nombre «ñandú 👩‍💻 con espacios.pdf», dos con el mismo contenido, subcarpetas | bien | diff -r idéntico: 9 restaurados | — | — |
| 50 | Copias | admin restaurado · /login | tras restaurar en base limpia, entrar con contraseña con ñ€ y código TOTP guardado cifrado | bien | v2.mjs: llega a / y Administración → Copias responde 200 | — | — |
| 51 | Copias | admin restaurado · Administración → Copias | primera visita tras restaurar (carpeta de subidas sin backups/) | bien | avisa «todavía no hay ninguna copia»; no muestra estado antiguo como si fuera actual | — | — |
| 52 | Copias | operador · restore.mjs | volcado truncado a 100 KB, con manifiesto, base limpia | bien | «El sha256 del volcado no coincide con el manifiesto»; base sin tablas | — | — |
| 53 | Copias | operador · restore.mjs | un byte cambiado en el .pzbak | bien | mismo mensaje, base intacta (0 tablas) | — | — |
| 54 | Copias | operador · restore.mjs | manifiesto .pzman presente pero falta su .pzbak (copiado a medias) | mejora | dice «No existe la copia X en <carpeta>» aunque el .pzman está ahí; debería decir que falta el .pzbak | baja | arreglado |
| 55 | Copias | operador · restore.mjs | .pzbak suelto truncado y más nuevo que copias con manifiesto | bien | avisa «probablemente se cortó a medias» y falla sin tocar la base | — | — |
| 56 | Copias | operador · restore.mjs | .pzman con un byte cambiado | bien | «No se pudo descifrar el manifiesto (¿BACKUP_KEY distinta o fichero dañado?)»; 0 tablas | — | — |
| 57 | Copias | operador · restore.mjs latest | la copia más reciente no tiene manifiesto (cortada) | bien | usa la anterior completa; --list marca «incompleta» | — | — |
| 58 | Copias | operador · restore.mjs | nombre de copia a secas (como lo imprime --list), sin local: | mejora | «No existe la copia X en <carpeta actual del contenedor>»; debería buscarla en UPLOAD_DIR/backups o sugerir local:X | baja | arreglado |
| 59 | Copias | operador · restore.mjs | orígenes mal escritos: latest.pzbak, s3:latest sin S3, external:latest sin carpeta, ruta inexistente, .json | bien | mensaje claro y exit 1 en cada uno | — | — |
| 60 | Copias | operador · restore.mjs --files | copia de 300 ficheros a la que le falta UN objeto de files/ (el primero del manifiesto), dos intentos | fallo | aborta en el primero: solo 3 y luego 6 de 299 ficheros buenos restaurados; no hay forma de saltarlo (first.mts) | media | arreglado |
| 61 | Copias | operador · restore.mjs --files | un objeto de files/ dañado (2 bytes cambiados) en copia de 9 ficheros | fallo | «No se pudo restaurar att1.webp…» y quedan sin restaurar 3 ficheros sanos (6 de 9) | media | arreglado |
| 62 | Copias | operador · restore.mjs | .pzbak suelto (el de «Descargar») con --files, dos veces | mejora | restaura la base (15 tareas) pero termina con «ERROR: Esta copia no incluye ficheros», exit 1 y sin decir que la base SÍ quedó restaurada; debería avisar antes de tocar nada o decirlo | baja | arreglado |
| 63 | Copias | tarea de copia + usuario que borra un adjunto a la vez | fichero borrado mientras se copian 1.501 ficheros (dos veces) | fallo | copia «Correcta» con 1501 ficheros pero el objeto no está en files/: restore.mjs --files acaba con «No se pudo restaurar zz-borrado.bin: ENOENT» exit 1; la prueba de restauración dice «Faltan 1 de 1501»; createBackup ignora sync.missing | media | arreglado |
| 64 | Copias | tarea mensual | prueba de restauración sobre la copia con un objeto ausente | bien | marca fallida «Faltan 1 de 1501 ficheros en UPLOAD_DIR/backups» | — | — |
| 65 | Copias | operador · restore.mjs | BACKUP_KEY en hexadecimal (minúsculas y MAYÚSCULAS), base64url sin =, entre comillas, con «BACKUP_KEY=», con espacios y CRLF | bien | las 7 variantes restauran 595 filas | — | — |
| 66 | Copias | operador · restore.mjs | BACKUP_KEY vacía o corta | bien | mensaje claro con formatos admitidos, exit 2 | — | — |
| 67 | Copias | operador · restore.mjs | clave distinta (base64 y hex de 64) | bien | «No se pudo descifrar el manifiesto (¿BACKUP_KEY distinta o fichero dañado?)», base intacta | — | — |
| 68 | Copias | operador · restore.mjs | clave en base64 pegada con un espacio en medio (salto de línea al copiar) | bien | se acepta y restaura | — | — |
| 69 | Copias | operador · restore.mjs | volcado de una versión más nueva (migración 2099…), con y sin --force | bien | se niega antes de tocar la base: «La copia es de una versión de Pizarro más nueva… actualiza» | — | — |
| 70 | Copias | operador · restore.mjs | destino con una tabla de otra aplicación (facturas con 1 fila), y con una tabla «User» ajena vacía | bien | se niega («tablas que no son de Pizarro»), los datos ajenos siguen | — | — |
| 71 | Copias | operador · restore.mjs | destino con datos de Pizarro sin --force | bien | se niega: «NO está vacía… añade --force» | — | — |
| 72 | Copias | operador · restore.mjs | base de destino inexistente y servidor PostgreSQL apagado | mejora | solo el texto crudo en inglés de pg («database … does not exist», «connect ECONNREFUSED»), sin decir qué revisar (DATABASE_URL, servicio db) | baja | arreglado |
| 73 | Copias | operador · restore.mjs | opciones mal escritas (--forze, -f) | bien | imprime «Opción desconocida»/uso, exit 2 sin tocar nada | — | — |
| 74 | Copias | operador · restore.mjs --force | conexión con PostgreSQL cortada (pg_terminate_backend) mientras carga sobre una base con 15 tareas | mejora | quedan 0 tareas y 0 usuarios; solo dice «terminating connection due to administrator command», no que la base ha quedado vacía ni que se puede repetir (kill.sh) | baja | arreglado |
| 75 | Copias | operador · restore.mjs | repetir la restauración tras ese corte, sin --force | bien | vacía las tablas sin datos y restaura: 15 tareas, 14 usuarios (como la copia) | — | — |
| 76 | Copias | operador · restore.mjs --force con la app arrancada (paso 5 de Railway) | restaurar mientras otro proceso pide /login y /api/health 200 veces | bien | termina bien (595 filas, 9 ficheros); 2 peticiones con 500 durante el vaciado, después /login 200 y entra con 2FA | — | — |
| 77 | Copias | operador · restore.mjs --files-only | matar con kill -9 a mitad (104 de 1.500 ficheros) y repetir | bien | segunda pasada: 1400 restaurados, 100 ya estaban; árbol idéntico (quedan 4 .restore.tmp, excluidos de copias) | — | — |
| 78 | Copias | operador · restore.mjs --files-only | destino con un fichero cambiado (otro tamaño), otro del mismo tamaño con ceros y uno de más | bien | 2 restaurados, 1498 ya estaban; contenidos idénticos; el sobrante no se borra (documentado) | — | — |
| 79 | Copias | operador · restore.mjs --files-only | disco de destino lleno (tmpfs de 4 MB, 29 MB de ficheros) | mejora | para con «ENOSPC: no space left on device, write» en crudo (204 ficheros, sin .tmp); el copiado de la app sí lo traduce; convendría «No queda espacio…» | baja | arreglado |
| 80 | Copias | tarea de copia | primera copia con disco casi lleno (tmpfs 4 MB) | bien | falla «No hay espacio suficiente en el disco…», sin .pzbak ni temporales | — | — |
| 81 | Copias | tarea de copia | reintento tras esa copia fallida | bien | no escribe nada: «se estiman 256 KB… 288 KB libres… DISK_MIN_FREE_MB; no se ha escrito nada» | — | — |
| 82 | Copias | admin · Administración → Copias | BACKUP_KEY no válida (texto de 15 caracteres) con copias anteriores | bien | «copias desactivadas: la clave no es válida. Avisa a quien instaló Pizarro»; «Crear copia ahora» desactivado; lista y descarga de las antiguas siguen | — | — |
| 83 | Copias | admin · Administración → Copias | BACKUP_KEY cambiada por otra válida; quedan 2 copias cifradas con la anterior | mejora | copia nueva «Correcta» y prueba ok, pero las antiguas se siguen listando como «Copias guardadas» sin decir que necesitan la clave anterior (v3.mjs) | baja | arreglado (ronda 86) |
| 84 | Copias | tarea de copia + destino externo | BACKUP_KEY cambiada con carpeta externa que tiene copia con la clave vieja | mejora | sube y poda igual; solo aviso «No se pudo comparar…» y «No se limpió el almacén»: la protección contra copia casi vacía queda desactivada mientras no se pueda leer la última | baja | pendiente |
| 85 | Copias | admin · Descargar copia | contraseña mala y luego la buena (con ñ€) | bien | «La contraseña no es correcta.»; descarga 218.487 bytes idéntica al .pzbak (cmp) | — | — |
| 86 | Copias | admin · enlace de descarga | reutilizar el mismo enlace ?token= ya usado; sin token; sin sesión | bien | 403, 403, 401 | — | — |
| 87 | Copias | admin · URL directa | pedir backups/status.json por /uploads, /api/uploads, /api/files/../ y /backups | bien | 404 en las cuatro | — | — |
| 88 | Copias | miembro · acciones de copia (createBackupNow, copyToExternalNow, acceptBackupReduction, requestBackupDownload) | llamadas directas como miembro | bien | las 4 «No tienes permiso para esta acción»; 0 copias creadas (app/tests/zz/copias-perm.test.ts) | — | — |
| 89 | Copias | admin degradado o desactivado con la sesión abierta | createBackupNow tras cambiar su rol/estado en la base | bien | «No tienes permiso» y «Sesión caducada» | — | — |
| 90 | Copias | admin · confirmar descarga | 7 contraseñas malas seguidas y luego código | bien | a la 6ª «Demasiados intentos»; el código tampoco salta el límite | — | — |
| 91 | Copias | admin x2 · Crear copia ahora | dos pulsaciones simultáneas (acción y createBackup) | bien | una crea, la otra «Ya hay una copia en curso»; status.lastBackup queda ok | — | — |
| 92 | Copias | tarea horaria de subida | S3 falso que responde 500 a todo | bien | falla tras reintentos (3,2 s), 0 objetos, job «Con error» con el motivo | — | — |
| 93 | Copias | tarea horaria de subida | S3 cae justo al subir el manifiesto; luego vuelve | bien | sin manifiesto fuera tras el fallo; a la vuelta completa (up=0 ficheros) y lastOk | — | — |
| 94 | Copias | admin · subida | secreto S3 mal y access key mal (403) | mejora | falla bien, pero el mensaje es «S3 GET (bucket): HTTP 403 SignatureDoesNotMatch (SignatureDoesNotMatch)»; un no técnico no sabe que son las claves | baja | pendiente |
| 95 | Copias | tarea de subida | endpoint sin https:// y bucket sin definir | bien | no sube; job «Destino externo … mal configurado: BACKUP_S3_ENDPOINT no es una URL válida» | — | — |
| 96 | Copias | tarea de subida | bucket con bloqueo de retención y «Copiar ahora» repetido | bien | OK, no reescribe lo que ya está | — | — |
| 97 | Copias | tarea de subida | falla al subir el volcado (bucket lleno) | bien | FAIL claro, ningún manifiesto nuevo fuera (2 antes y 2 después) | — | — |
| 98 | Copias | prueba de restauración | objeto borrado en S3 fuera de Pizarro, y «Copiar ahora» después | bien | «Faltan 1 de 9 ficheros en S3…»; la subida forzada lo repone | — | — |
| 99 | Copias | tarea de subida + tarea diaria | S3 que acepta la conexión y no contesta (183 s) mientras toca la copia local | mejora | la copia local queda bloqueada («Ya hay una copia en curso») hasta que S3 expira; la tarea diaria no lo marca como omitida (hang.mts) | baja | arreglado (ronda 86) |
| 100 | Copias | operador · restore.mjs latest --files (destino externo configurado: copia local sin ficheros) | volumen nuevo o adjuntos borrados, ejecutando el ejemplo «local:… --files» de INSTALL 6.3 | fallo | restaura la base y falla con «ENOENT: … backups/files/29/…» en vez de decir que la copia local no lleva ficheros y que use external:/s3:; el mensaje previsto en el código no llega a salir | media | arreglado |
| 101 | Copias | tarea de subida | BACKUP_EXTERNAL_DIR inexistente (disco sin montar) | bien | no la crea; «La carpeta del destino externo no existe… Créala o monta el disco»; la copia local sigue haciéndose | — | — |
| 102 | Copias | tarea de subida | BACKUP_EXTERNAL_DIR que es un fichero, y ruta relativa | bien | mensajes claros; job con error | — | — |
| 103 | Copias | tarea de subida | carpeta externa llena (tmpfs 2 MB) | mejora | falla limpio (sin .pzbak ni .pzman fuera) pero el error guardado y mostrado es «ENOSPC: no space left on device, write» en crudo, no el mensaje de disco lleno de la copia local | baja | pendiente |
| 104 | Copias | operador · restore.mjs external:latest | copia externa en carpeta: restaurar ficheros | bien | 5 restaurados, diff idéntico | — | — |
| 105 | Copias | operador · rotate-keys --dry-run | ENCRYPTION_KEY nueva sin _PREVIOUS | bien | TOTP y Compartir fuera «1 ilegibles», aviso con pasos y exit 3; no cambia nada | — | — |
| 106 | Copias | operador · rotate-keys | ENCRYPTION_KEY_PREVIOUS equivocada | bien | ilegibles y exit 3 | — | — |
| 107 | Copias | operador · rotate-keys --dry-run | previa correcta (SESSION_SECRET) | bien | 1 TOTP y 1 enlace por poner al día, exit 0 | — | — |
| 108 | Copias | admin con TOTP · /login/verify | ENCRYPTION_KEY cambiada sin _PREVIOUS (dos intentos) | fallo | «Error inesperado. Inténtalo de nuevo.» (log: «Secreto cifrado con una clave que ya no está configurada»); la persona no sabe que debe usar un código de recuperación o pedir reinicio | baja | arreglado |
| 109 | Copias | admin con TOTP · /login/verify | misma instalación rota, con un código de recuperación | bien | entra | — | — |
| 110 | Copias | admin con TOTP · login | rotación con ENCRYPTION_KEY_PREVIOUS: entrar antes de ejecutar rotate-keys | bien | entra y el secreto queda recifrado con la clave nueva (id de clave cambia) | — | — |
| 111 | Copias | operador · rotate-keys | ejecutar dos veces con la previa puesta, luego quitarla y entrar | bien | 1ª: enlace puesto al día, 2ª: todo «ya al día»; sin previa se entra con TOTP | — | — |
| 112 | Copias | operador · rotate-keys | kill -9 a mitad de 3.001 secretos (125 ya rotados) y repetir | bien | 2ª pasada: 125 ya al día, 2.876 puestos al día, 0 ilegibles | — | — |
| 113 | Copias | admin · TOKEN_SECRET cambiada sin / con _PREVIOUS | código de recuperación; después rotate-keys | bien | sin previa: «código incorrecto» (documentado); con previa entra; rotate-keys rehace la huella del enlace de Compartir fuera | — | — |
| 114 | Copias | operador · restaurar en servidor nuevo con SESSION_SECRET distinta (sin ENCRYPTION_KEY) | restore.mjs y luego login del admin con TOTP | mejora | la restauración no avisa de nada (0 líneas sobre claves) y el login da «Error inesperado»; el restaurador podría comprobar que los secretos se descifran y decirlo | media | arreglado |
| 115 | Copias | admin · rotar solo SESSION_SECRET (ENCRYPTION_KEY y TOKEN_SECRET fijas) | cookie de antes y nuevo login con TOTP | bien | la cookie vieja va a /login; entra con TOTP | — | — |
| 116 | Copias | tarea de copia | matar el proceso con kill -9 a mitad de copiar 1.500 ficheros nuevos y repetir | bien | sin .pzbak/.pzman a medias (solo .dump.tmp), la siguiente copia 2.500 ficheros ok y restaurables; la diaria dice alreadyToday | — | — |
| 117 | Copias | operador · restore.mjs | tareas de una columna puesta como Rutinas después de crearlas (routineColumnId vacío): comparar antes y después | fallo | al restaurar, el disparador Task_routine_origin les pone origen (2→4 de 4): única tabla que no vuelve igual; efecto menor (recurrentes volverían a esa columna si luego deja de ser Rutinas) | baja | arreglado |
| 118 | Copias | admin · móvil 375 px (táctil) | Administración → Copias y modal «Confirma tu identidad» | bien | sin desbordamiento (scrollWidth 375); modal anclado abajo, 375 de ancho | — | — |
| 119 | Copias | admin · Administración → Copias (cuenta en inglés) | página completa en EN con pausa y copias | bien | todos los textos en inglés, fechas «Dec 22, 2026, 7:22 PM» | — | — |
| 120 | Quién ve qué | anónimo · rutas /api de un proyecto privado | adjunto, miniatura, documento, board-tasks, export, informe, ZIP, viewers y PDFs de columna sin cookie | bien | 401 en las 12 rutas (m1.mjs) | — | — |
| 121 | Quién ve qué | miembro ajeno (m3) · rutas /api | las mismas 12 rutas con ids reales de un proyecto privado ajeno | bien | 404 en todas (export 400 sin parámetros; POST 404, m2.mjs) | — | — |
| 122 | Quién ve qué | administrador no miembro · rutas /api | las mismas 12 rutas sobre un proyecto privado ajeno (promesa del manual: ni los administradores) | bien | 404 en todas; export estimate y POST 404 (m1/m2.mjs) | — | — |
| 123 | Quién ve qué | miembro · exportar | m1/m2 exportan proyecto de equipo (no lo gestionan) y privado (sí) | bien | equipo 403, privado 200/202; admins: equipo 202, privado ajeno 404 (m2.mjs) | — | — |
| 124 | Quién ve qué | miembro y administrador · exportaciones de otra persona | estado, lista, ack y descarga del trabajo de m1 como m2 y a1 | bien | 404 en estado/descarga/ack; la lista solo trae los propios; notifiedAt intacto (m3.mjs) | — | — |
| 125 | Quién ve qué | exportador expulsado · descarga de su exportación | m1 quitado del proyecto con el ZIP ya hecho; luego Range bytes=5-9, HEAD y Sec-Fetch cross-site | bien | descarga 404 (estado 200, es suya); readmitido: 206 bytes 5-9/7841; HEAD 405; cross-site 403 (m3.mjs) | — | — |
| 126 | Quién ve qué | miembro · acciones con ids de otro proyecto (mover) | moveTask a columna ajena, tarea ajena a columna propia, vecina ajena, moveTasks/archivar/borrar mezclando ids propios y ajenos | bien | rechazado o ignorado; la tarjeta ajena sin cambios (t2.mjs) | — | — |
| 127 | Quién ve qué | miembro · acciones con ids de otro proyecto (datos) | bloquear por tarea ajena, etiqueta ajena, tipo ajeno, tipo sustituto ajeno, columna por defecto ajena | bien | «La tarea que bloquea no existe», «Etiqueta no válida», «El tipo no existe/no es válido»; BD intacta (t2.mjs) | — | — |
| 128 | Quién ve qué | miembro · asignar a quien no ve el proyecto | responsable m3 y administrador ajeno en privado; persona de columna m3 | bien | «No encontrado o sin acceso» (t2.mjs) | — | — |
| 129 | Quién ve qué | miembro · crear y duplicar cruzando proyectos | createTask con columna/etiquetas ajenas; duplicar hacia y desde proyecto ajeno | bien | rechazado; 0 filas creadas (t2.mjs) | — | — |
| 130 | Quién ve qué | miembro · leer tarea ajena por acción | getTaskDetail, historial, seguir, archivadas, formulario, comentar, deshacer del proyecto ajeno | bien | «No encontrado o sin acceso»; TaskFollower 0 (t2.mjs) | — | — |
| 131 | Quién ve qué | miembro · exportTasksJson/subtareas pendientes/lista consolidada | projectId propio con taskIds o columna de otro proyecto | bien | el JSON solo trae la propia, sin SECRETO-Q ni emails; pendientes []; columna ajena 404 (t3/t4.mjs) | — | — |
| 132 | Quién ve qué | miembro · informe semanal | programarlo en proyecto ajeno; destinatario ajeno, administrador no miembro y dirección externa en privado | bien | 404 / «debe ser alguien con acceso» / «Elige a una persona del proyecto» (t4.mjs) | — | — |
| 133 | Quién ve qué | miembro · generar release | taskIds de otro proyecto (ajeno o mezclados) y release en proyecto ajeno | bien | rechazado, tarea ajena sin archivar (t5.mjs) | — | — |
| 134 | Quién ve qué | ajeno y administrador · ZIP y texto de una release privada | plan del ZIP, getReleaseContent y deleteRelease como m3, a1, a2, anónimo, miembro | bien | 404/«sin acceso» para ajenos y admins; 200 miembros; 401 anónimo (t5.mjs) | — | — |
| 135 | Quién ve qué | miembro · vale del ZIP de adjuntos | vale de m1 usado por m2, en otro proyecto, anónimo, items de otro proyecto, sin Origin, y tras expulsar a m1 (con v correcta) | bien | 404/404/401/404/403/404 (t5.mjs) | — | — |
| 136 | Quién ve qué | miembro sin gestión · Compartir fuera | m1 (equipo) activa la columna y genera; m3 ajeno lo intenta | bien | m1 ok (el manual lo permite a quien trabaja en el proyecto); m3 404 (feed.ts) | — | — |
| 137 | Quién ve qué | persona de fuera · página /x | contenido y cabeceras; buscar tareas de otro proyecto y emails en el HTML | bien | 200 con las 3 tareas, sin SECRETO-P ni @; no-store, DENY, no-referrer (s1.mjs) | — | — |
| 138 | Quién ve qué | persona de fuera · adjuntos peligrosos | html y svg con ?inline=1, txt con nombre con comillas, emoji y marca RTL | bien | html/svg octet-stream attachment + CSP + nosniff; nombre codificado (s1.mjs) | — | — |
| 139 | Quién ve qué | persona de fuera · adjunto de otro proyecto o documento | id de adjunto privado y de documento con el token propio | bien | 404 (s1.mjs) | — | — |
| 140 | Quién ve qué | persona de fuera · adjunto de tarea que sale de la columna y luego archivada | mover a otra columna; archivar | bien | movida: sigue 200 (documentado: hasta Actualizar web); archivada: 404 y fuera de la página (s1.mjs) | — | — |
| 141 | Quién ve qué | persona de fuera · formularios | POST desde otro origen; marcar hecha y comentar una tarea de otro proyecto | bien | 403; m=gone; tarea y comentarios intactos (s1.mjs) | — | — |
| 142 | Quién ve qué | persona de fuera · datos hostiles | comentario con mención falsa @[..](user:id) e <img onerror>; fecha 2026-02-31; fecha vacía | bien | mención neutralizada, 0 avisos, HTML escapado; fecha mala m=invalid; vacía quita la fecha (s1.mjs) | — | — |
| 143 | Quién ve qué | persona de fuera · enlace caducado | lastUsedAt de hace 31 días: GET, adjunto y POST | bien | 410 «caducado», adjunto 404, comentario no guardado (s2.mjs) | — | — |
| 144 | Quién ve qué | persona de fuera · enlace con la función apagada o la columna cambiada de rol | proyecto apagado; rol NEXT_RELEASE; columna pasa a Asignación | bien | 410 y adjunto 404 en los tres (s2.mjs) | — | — |
| 145 | Quién ve qué | persona de fuera · tokens mal formados | 43 letras iguales, recortado, alargado, ../ y %00 | bien | 404 (el de ../ 307 del proxy) sin error de servidor (s2.mjs) | — | — |
| 146 | Quién ve qué | miembro no autor · revocar enlace | m1 revoca el enlace de a1 y genera otro | bien | viejo 410, url distinta, aviso SHARE_REVOKED a a1 (t28.mjs) | — | — |
| 147 | Quién ve qué | persona de fuera · tarea borrada y deshecha | a1 borra la tarea publicada y deshace | bien | desaparece de la web y vuelve (t28.mjs) | — | — |
| 148 | Quién ve qué | persona de fuera · columna borrada y deshecha | borrar la columna compartida y Ctrl+Z | bien | 410 antes y después de deshacer (t28.mjs) | — | — |
| 149 | Quién ve qué | miembro expulsado · calendario .ics caliente | feed «ALL» ya pedido; quitar de un privado y de un equipo y volver a pedirlo | bien | las tareas de ese proyecto desaparecen al momento (t6/t18.mjs) | — | — |
| 150 | Quién ve qué | usuario desactivado · calendario y API | desactivar con cookie y feed vivos: .ics, adjunto, transfer-jobs, acción y página | bien | calendario vacío; 401/401/«Sesión caducada»/307 (t6.mjs) | — | — |
| 151 | Quién ve qué | usuario · calendario regenerado y desactivado | pedir la URL vieja tras regenerar y tras «desactivar» | bien | calendario vacío (ETag común), la nueva 200 (t18.mjs) | — | — |
| 152 | Quién ve qué | usuario con «Forzar cambio de contraseña» · calendario | feed vivo antes de que el admin fuerce | bien | n=0 eventos (t18.mjs) | — | — |
| 153 | Quién ve qué | miembro expulsado · SSE abierto | canal de eventos abierto y le quitan del proyecto; luego otro cambio | bien | canal cerrado, 0 cambios nuevos, reapertura 404 (t7.mjs) | — | — |
| 154 | Quién ve qué | administrador no miembro · SSE al hacerse privado | a2 con canal abierto, a1 convierte el proyecto en privado | bien | cerrado; reapertura a2 404, a1 200 (t7.mjs) | — | — |
| 155 | Quién ve qué | administrador degradado · canal, sesión y rutas de admin | a2 pasa a miembro con canal abierto; luego con sesión nueva logs/doctor/copia y createUser | bien | canal cerrado, sesión vieja fuera; 403/403/403 y «No tienes permiso» (t7.mjs) | — | — |
| 156 | Quién ve qué | usuario · cambiar contraseña, salir y «Cerrar las demás» | con canal SSE abierto en la sesión afectada | bien | canales cerrados y cookie vieja 401; la actual sigue (t7.mjs) | — | — |
| 157 | Quién ve qué | último administrador | quitarse el rol, desactivarse y borrarse a sí mismo | bien | rechazado las tres (t7.mjs) | — | — |
| 158 | Quién ve qué | dos administradores a la vez | cada uno degrada al otro en paralelo (x4); desactivar y borrar cruzado | bien | siempre queda 1 administrador activo (t11.mjs) | — | — |
| 159 | Quién ve qué | miembro · acciones de administración de usuarios | createUser, updateUser a ADMIN, forzar contraseña, enlaces de invitación, borrar, 2FA, Google | bien | «No tienes permiso» en las 8 (t9.mjs) | — | — |
| 160 | Quién ve qué | invitado · enlace de invitación dos veces, desactivado y regenerado | usar, reusar; desactivar/reactivar y usar; usar el anterior tras generar otro | bien | solo vale la primera y el último; el resto «no es válido o ha caducado» (t9.mjs) | — | — |
| 161 | Quién ve qué | usuario · dos enlaces de restablecimiento y uso concurrente | forzar dos veces; dos usos a la vez del mismo; enlace de cuenta desactivada | bien | viejo no vale; 1 de 2 gana; desactivada: rechazado y 0 sesiones (t10.mjs) | — | — |
| 162 | Quién ve qué | miembro expulsado · campana, Mis tareas, inicio y calendario | con avisos de mención y asignación antiguos y una asignación huérfana por SQL | bien | sin título ni texto del proyecto en las 4 páginas (t8.mjs) | — | — |
| 163 | Quién ve qué | miembro · mencionar a quien no ve el proyecto | comentario y descripción que mencionan a m3 y a un admin ajeno de un privado | bien | 0 avisos y 0 seguidores para ellos (t8.mjs) | — | — |
| 164 | Quién ve qué | miembro expulsado · deshacer su acción | undoEntry, undoLast y undoChecked de un cambio hecho antes de salir | bien | «No encontrado o sin acceso», título sin cambiar (t8.mjs) | — | — |
| 165 | Quién ve qué | miembro · deshacer/rehacer que reasignaría a una expulsada | reasignar, borrar, rehacer y persona desactivada, luego Ctrl+Z/Y | bien | nunca queda asignada a quien perdió el acceso (t20.mjs) | — | — |
| 166 | Quién ve qué | seguidor expulsado o admin degradado | seguía la tarea; después comentario y cambio de fecha | bien | 0 avisos para él (t15.mjs) | — | — |
| 167 | Quién ve qué | miembro · columna «Asignación a persona» de una expulsada | crear y mover tarjetas a la columna tras quitarla; abrir el tablero | bien | no asigna; la cabecera avisa en ámbar «ya no tiene acceso al proyecto» (t16/t19/u5.mjs) | — | — |
| 168 | Quién ve qué | miembro · subir adjuntos/documentos/importar en proyecto ajeno | POST multipart, import-tasks con columna ajena, programa, importar proyecto como miembro, sin Origin | bien | 404/403, recuentos sin cambios (t12.mjs) | — | — |
| 169 | Quién ve qué | usuario · «Compartir → Pizarro» de otra persona | leer y borrar el envío de m1 como m2/admin/anónimo, índices raros, cross-site | bien | 404/401/403; el borrado ajeno no quita nada (t13.mjs) | — | — |
| 170 | Quién ve qué | usuario · renovar suscripción push ajena | oldHash de m1 desde m2, anónimo, otro origen y otra sesión de m1 | bien | 404/401/403/404; solo la sesión dueña 200 (t17.mjs) | — | — |
| 171 | Quién ve qué | miembro · documentos peligrosos | subir html, svg, html disfrazado de pdf, txt declarado text/html y xhtml y abrirlos | bien | text/plain o attachment octet-stream, CSP sandbox, nosniff (t14.mjs) | — | — |
| 172 | Quién ve qué | ajeno · documento en la papelera y borrado definitivo | enlace directo tras borrar; borrarlo del todo un ajeno y un miembro | bien | papelera: miembro 200, ajeno 404, anónimo 401; definitivo por ajeno rechazado; después 404 (t14.mjs) | — | — |
| 173 | Quién ve qué | miembro · adjunto de tarea borrada y deshecha; ETag ajeno | HEAD, Range, Sec-Fetch image y If-None-Match de otra persona | bien | 404 al borrar, 200 al deshacer; m3 con ETag válido 404 (t14.mjs) | — | — |
| 174 | Quién ve qué | miembro expulsado · caché de acceso caliente | 7 rutas (adjunto, miniatura, presencia, viewers, board-tasks, documento, informe) justo antes y después | bien | 200 antes, 404 al instante, 200 al readmitir (t26.mjs) | — | — |
| 175 | Quién ve qué | usuario borrado con sesión abierta | adjunto, viewers y comentar con la cookie vieja | bien | 401/404/«Sesión caducada» (t26.mjs) | — | — |
| 176 | Quién ve qué | ajeno y administrador · páginas /p, docs, releases y ajustes de un privado | HTML servido, buscando nombre del proyecto y títulos | bien | sin nombre ni títulos (t21.mjs) | — | — |
| 177 | Quién ve qué | ajeno · pedir acceso a un privado | pedirlo, ver a quién avisa y quién puede aprobar (admins ajenos y el propio solicitante) | bien | avisa solo a miembros; a1/a2/m3 «sin acceso» (t21.mjs) | — | — |
| 178 | Quién ve qué | dos miembros · aprobar y rechazar la misma petición a la vez | m1 aprueba y m2 rechaza en paralelo (4 veces) | fallo | las dos devuelven ok 4/4 y la persona queda dentro: quien rechaza cree haberlo impedido (t22.mjs) | baja | arreglado |
| 179 | Quién ve qué | administrador · gestionar un privado ajeno | 9 acciones de gestión sobre un privado ajeno y marcarlo en «mis proyectos» | bien | todas «sin acceso»; 0 elecciones, sigue privado (t23.mjs) | — | — |
| 180 | Quién ve qué | administrador · Logs y Administración con actividad de un privado ajeno | crear/editar tarea y etiqueta en el privado; mirar Logs, API de logs, Proyectos, Usuarios e inicio | bien | ningún título ni nombre del privado; ningún AppLog sin projectId los lleva (t23.mjs) | — | — |
| 181 | Quién ve qué | miembro · gestión de un proyecto de equipo por acción directa | nombre, límites, visibilidad, borrar, miembros, compartir fuera, plantillas, tipos generales | bien | «No tienes permiso» y proyecto intacto; columnas/tipos/plantillas del proyecto sí (según manual) (t24.mjs) | — | — |
| 182 | Quién ve qué | ajeno · notas de Documentación | mencionar a ajenos en una nota y 8 acciones sobre nota de un privado | bien | 0 avisos; todo «sin acceso»; nota intacta (t25.mjs) | — | — |
| 183 | Quién ve qué | miembro expulsado a mitad de una subida lenta | seguridad, en privado | fallo | seguridad, en privado | baja | arreglado |
| 184 | Quién ve qué | miembro con la tarea abierta · expulsado, comenta | comentario escrito y sin enviar mientras le quitan del proyecto (escritorio) | bien | «No encontrado o sin acceso» con «Copiar tu texto»; el texto sigue en la caja (u1/u3.mjs) | — | — |
| 185 | Quién ve qué | miembro con la tarea abierta · expulsado, guarda el título | título cambiado sin guardar, expulsado, «Guardar y cerrar» | bien | aviso «sin acceso» + «Copiar tu texto»; título en BD intacto (u2.mjs) | — | — |
| 186 | Quién ve qué | usuario desactivado con la tarea abierta a 375 px | escribe un comentario, le desactivan y pulsa Comentar | bien | «Sesión caducada… Iniciar sesión», 0 comentarios, borrador guardado (u4.mjs) | — | — |
| 187 | Tablero | 2 miembros / acciones mover | 1: la misma tarjeta a «En curso» y a «Hecho» a la vez (15 rondas) | bien | ambas ok, gana la 2ª (done 15/15), sin posiciones repetidas; zz_t1 #1 | — | — |
| 188 | Tablero | 2 miembros / mover vs archivar | 2: A mueve mientras B archiva (20 rondas) | bien | 18 mueve→archiva coherente (from=destino); 2 el movimiento recibe «está archivada»; zz_t1 #2 | — | — |
| 189 | Tablero | 2 miembros / mover vs borrar | 3: A mueve mientras B borra (20 rondas) | bien | tarjeta borrada, sin error al usuario (solo «no se pudo guardar el historial» por FK en el log); zz_t1 #3 | — | — |
| 190 | Tablero | 2 miembros / repetida | 4: terminar a la vez, o terminar + archivar, una tarea semanal (12 rondas) | bien | siempre n=2 (una sola siguiente); zz_t1 #4 | — | — |
| 191 | Tablero | 2 miembros / columnas | 5: B borra una columna recién creada mientras A mete una tarjeta (12 rondas) | bien | o «aún tiene tarjetas»/«datos han cambiado» o «la columna no existe»; nunca se pierde la tarjeta; zz_t1 #5 | — | — |
| 192 | Tablero | miembro / deshacer | 7: A mueve, B la mueve después, A pulsa Ctrl+Z dos veces sin confirmar | bien | conflicto «Berto cambió esta tarea después…», la tarjeta no se toca; zz_t1 #7 | — | — |
| 193 | Tablero | miembro / dos Ctrl+Z | 9: dos deshacer simultáneos (doble pulsación/2 pestañas), 8 rondas | bien | uno aplica, otro «Esa acción ya se ha deshecho»; queda en «En curso» (solo un paso); zz_t1 #9 | — | — |
| 194 | Tablero | 2 miembros / límite WIP | 12: límite 1, dos meten una tarjeta a la vez | bien | entran 2 (el límite es solo aviso, MANUAL §3.3) | — | — |
| 195 | Tablero | miembro / posiciones | 13: 200 movimientos seguidos al mismo hueco (entre A y la última insertada) | bien | 202 tarjetas, orden exacto, 0 posiciones repetidas, max 186368; zz_t1 #13 | — | — |
| 196 | Tablero | 2 miembros / borrar columnas | 14: borrar a la vez las dos últimas columnas | bien | una ok, otra «al menos una columna»; queda 1 | — | — |
| 197 | Tablero | miembro quitado / mover | 15a: con sesión abierta, lo quitan del proyecto y mueve 1 y en bloque | bien | «No encontrado o sin acceso» ambas | — | — |
| 198 | Tablero | usuario desactivado / mover | 15b: desactivado con la sesión abierta, mueve | bien | «Sesión caducada»; tarjeta sigue en su columna | — | — |
| 199 | Tablero | miembro / ids ajenos | 16: columna de otro proyecto, vecina de otro proyecto, tarea ajena en lote mixto | bien | rechaza columna/tarea ajena; lote mueve solo la propia (moved=1); vecina ajena = al final | — | — |
| 200 | Tablero | miembro / lote obsoleto | 17: mover en bloque con una borrada, una archivada, id repetido y vecinas que ya no están | bien | moved=1, la archivada sigue archivada y en su columna; deshacer devuelve la única movida | — | — |
| 201 | Tablero | miembro / límites de lote | 18: mover 0 y 501 tarjetas | bien | «Datos no válidos» y «Como mucho 500» | — | — |
| 202 | Tablero | miembro / deshacer | 20: mueve «Informe» de «En curso» a «Hecho», otra persona borra «En curso», Ctrl+Z | fallo | aviso «Deshecho: «Informe» vuelve a «En curso»» (skipped=0) pero queda en «Por hacer»; zz_t2 #20 | media | arreglado |
| 203 | Tablero | 2 miembros / columnas, deshacer | 21: A crea columna, B la renombra y la marca terminada, A pulsa Ctrl+Z | fallo | la columna se borra sin avisar de los cambios de B; zz_t2 #21 | baja | arreglado |
| 204 | Tablero | 2 miembros / columnas, deshacer | 10: A renombra columna, B la renombra después, A Ctrl+Z | fallo | se aplica sin preguntar: queda «En curso», se pierde «De Berto»; MANUAL dice que avisa; zz_t1 #10 | media | arreglado |
| 205 | Tablero | 2 miembros / columnas, deshacer | 11a: A pone límite 3, B lo cambia a 20, A Ctrl+Z | fallo | se aplica sin preguntar: wipLimit=null; zz_t1 #11 | media | arreglado |
| 206 | Tablero | 2 miembros / columnas, deshacer | 11b: A pone rol Esperando, B lo cambia a Rutinas, A Ctrl+Z | fallo | se aplica sin preguntar: rol NONE (se pierde Rutinas); zz_t1 #11 | media | arreglado |
| 207 | Tablero | 2 miembros / compartir fuera | 32: A pasa columna de Esperando a Sin rol, B la comparte y genera web, A Ctrl+Z (2 veces reproducido) | fallo | sin confirmación, columna vuelve a Esperando y el enlace de B queda revocado para siempre (revoked=true); zz_t3 #32 | alta | arreglado |
| 208 | Tablero | miembro / asignación a persona | 23: mover en bloque a columna de persona (una con responsable y fecha, otra sin), deshacer y rehacer | bien | entran con berto (fecha respetada/+3 d), deshacer devuelve ana+2027-01-10 y null, rehacer reaplica; zz_t2 #23 | — | — |
| 209 | Tablero | 2 miembros / asignación | 24: A mueve a columna de persona, B cambia responsable, A Ctrl+Z | bien | conflicto «Berto cambió esta tarea»; responsable de B intacto | — | — |
| 210 | Tablero | 2 miembros / repetida, deshacer | 25: A termina (nace copia), B edita el título de la copia, A Ctrl+Z | bien | pide confirmación, copia intacta; zz_t2 #25 | — | — |
| 211 | Tablero | 2 miembros / repetida, deshacer | 26: A termina diaria, B termina también la copia (nace la 3ª), A Ctrl+Z y confirma | fallo | borra la copia que B completó, la 3ª queda huérfana; al volver a terminar la original hay 3 tareas (serie duplicada); el diálogo no dice que se borra; zz_t2 #26 | media | arreglado |
| 212 | Tablero | 2 miembros / repetida | 27: terminar/reabrir/terminar alternando A y B (mensual 31 ene) | bien | una sola siguiente (28 feb) | — | — |
| 213 | Tablero | miembro / columnas, deshacer | 29: borrar «En curso», otro crea otra «En curso», deshacer | bien | vuelve sin error, posiciones distintas; quedan dos columnas con el mismo nombre (permitido) | — | — |
| 214 | Tablero | miembro / archivadas | 30: archivar, otro borra la columna, restaurar | bien | restaurada en la primera columna («Por hacer») | — | — |
| 215 | Tablero | 2 miembros / archivar, deshacer | 31: archivar, otro borra la columna, Ctrl+Z | bien | vuelve activa a «Por hacer» | — | — |
| 216 | Tablero | miembro / deshacer | 6: mover, otro borra la columna de origen, Ctrl+Z (origen primera columna) | bien | se aplica, la tarjeta queda en la primera que queda; ver #20 para el aviso | — | — |
| 217 | Tablero | 2 miembros / archivadas, deshacer | 8: A mueve, B archiva, A fuerza el deshacer y B restaura | mejora | confirmado el deshacer, restaurar la deja en «En curso» (archivedFromColumnId no cambia) pese a «vuelve a Por hacer»; zz_t1 #8 | baja | pendiente |
| 218 | Tablero | miembro / tablero escritorio | 41: 3 seleccionadas (2 columnas) y filtrar «alfa» | bien | quedan 1 seleccionada (la visible); al quitar filtro sigue 1: ninguna oculta se mueve; u1.mjs | — | — |
| 219 | Tablero | miembro / tablero escritorio | 42: con filtro «beta», casilla de columna y «Mover a… Cerrado» | bien | selecciona 2 visibles; BD: Cerrado=beta×2, Backlog=alfa×2 | — | — |
| 220 | Tablero | miembro / tablero ratón | 43: Escape a mitad de arrastre entre columnas | bien | BD y pintado igual que antes | — | — |
| 221 | Tablero | miembro / tablero sin red | 44: soltar con red cortada y volver | bien | tarjeta vuelve, «Sin conexión: no se ha guardado», BD sin cambios; al volver coincide | — | — |
| 222 | Tablero | miembro / tablero sin red | 45: Alt+→ sin red | bien | vuelve a su columna, BD sin cambios | — | — |
| 223 | Tablero | 2 miembros / tablero en vivo | 46: B archiva desde el detalle la tarjeta que A tiene cogida con el ratón; A suelta | bien | BD archivada, A ve «La tarea está archivada», no aparece en destino | — | — |
| 224 | Tablero | 2 miembros / tablero en vivo | 47: B borra la columna de destino mientras A arrastra; A suelta | bien | «La columna no existe», la tarjeta sigue en Backlog (pintado=BD) | — | — |
| 225 | Tablero | miembro / tablero ratón | 48: Mayús+clic en una tarjeta para seleccionar rango | mejora | abre el detalle; no selecciona rango (solo Mayús+flechas); u2.mjs | baja | arreglado (ronda 86) |
| 226 | Tablero | miembro / tablero ratón | 49: Ctrl al soltar (misma columna y otra columna) | bien | «+ Duplicar» visible; copias «A1 (copia)» justo detrás y «A2 (copia)» en destino, original intacto; u3.mjs | — | — |
| 227 | Tablero | miembro / tablero ratón | 55: con 2 seleccionadas, Ctrl+arrastrar una | bien | solo se copia la cogida (A3 (copia)); las demás quietas | — | — |
| 228 | Tablero | miembro / deshacer teclado | 50: 3 movimientos y 5 Ctrl+Z seguidos | bien | vuelven las 3 en orden exacto; «No hay nada que deshacer» después; u2.mjs | — | — |
| 229 | Tablero | miembro / deshacer teclado | 51: 3 Ctrl+Y tras deshacer | bien | rehace las 3; pintado=BD | — | — |
| 230 | Tablero | miembro / teclado | 52: 8 Alt+→ seguidos sobre una tarjeta (más que columnas) | bien | se para en «Cerrado», el foco sigue en la tarjeta, BD=pintado | — | — |
| 231 | Tablero | miembro / tablero | 53: recargar justo tras Alt+→ (petición en vuelo) | bien | BD y pintado coinciden tras recargar (movida) | — | — |
| 232 | Tablero | miembro / tablero 1500px+ | 54: títulos en árabe largo, emojis ZWJ, 200 x sin espacios, HTML | bien | sin desborde horizontal ni de tarjeta, HTML como texto, sin errores | — | — |
| 233 | Tablero | miembro / móvil 375 táctil | 56: tablero 375px con columnas y títulos largos, desborde horizontal | bien | scrollWidth=375 | — | — |
| 234 | Tablero | miembro / móvil táctil | 57: arrastrar por el asa M01 bajo M03 | bien | BD y pintado M02,M03,M01 | — | — |
| 235 | Tablero | miembro / móvil táctil | 58: deslizar sobre el cuerpo de una tarjeta (no el asa) | bien | hace scroll, no mueve ni abre | — | — |
| 236 | Tablero | miembro / móvil táctil | 59: arrastrar por el asa la 1ª de 25 hasta abajo (autodesplazamiento) y soltar bajo la última | fallo | la columna baja (scrollTop≈1500) pero al soltar en el hueco bajo la última vuelve a la posición 0; «Has soltado M01 en Backlog»; 3 alturas; u5.mjs | media | arreglado |
| 237 | Tablero | miembro / escritorio ratón | 62: en la misma columna soltar 40/200/500 px bajo la última tarjeta | fallo | orden sin cambios (debía ir al final); causa: collision devuelve la columna y onDragEnd la ignora; u6.mjs | media | arreglado |
| 238 | Tablero | miembro / escritorio ratón | 63: pasar por encima de la última (se ve el hueco al final) y bajar al vacío antes de soltar | fallo | el hueco desaparece y no se mueve; u6.mjs | baja | arreglado |
| 239 | Tablero | miembro / móvil táctil | 60: tocar las casillas de 2 tarjetas y «Mover a… En progreso» | bien | barra «2 seleccionadas», BD: X1, larga, M02, M03 (al final en orden); sin desborde | — | — |
| 240 | Tablero | miembro / escritorio ratón | 64a: soltar una tarjeta sobre la cabecera de SU columna (para ponerla primera) | fallo | orden sin cambios; misma causa que #62; u7.mjs | baja | pendiente (baja): no cambia nada, no pierde nada |
| 241 | Tablero | miembro / escritorio ratón | 64b: soltar sobre la cabecera de OTRA columna | bien | va al final de la columna (comportamiento documentado en collision.ts), BD=pintado | — | — |
| 242 | Tablero | 2 miembros / tablero en vivo | 65: B reordena la columna destino mientras A arrastra hacia ella | bien | al soltar, A, B y BD coinciden (D3,D1,D2,A2,A1) | — | — |
| 243 | Tablero | 2 miembros / tablero en vivo | 66: B mueve la misma tarjeta mientras A la tiene cogida; A suelta en otra | bien | gana A (Cerrado), sin duplicado en ninguno de los dos tableros | — | — |
| 244 | Tablero | miembro / columnas ratón | 67: arrastrar cabecera de columna, Escape, soltar, Ctrl+Z | bien | Escape no cambia; soltar reordena con aviso; Ctrl+Z devuelve el orden exacto | — | — |
| 245 | Tablero | miembro / sesión caducada | 68: borrar sesiones y Alt+→ | bien | aviso «Sesión caducada» con enlace a iniciar sesión, BD sin cambios | — | — |
| 246 | Tablero | miembro / escritorio 1000 tareas | 69: cargar proyecto en el tope (600+400) | bien | 700 ms hasta la 1ª tarjeta, 1000 en el DOM | — | — |
| 247 | Tablero | miembro / escritorio 1000 tareas | 70: buscador «número 999» | bien | 257 ms, 1 visible | — | — |
| 248 | Tablero | miembro / selección 600 | 72: seleccionar columna de 600 y «Mover a…» | bien | «Como mucho 500…», 0 movidas, selección intacta | — | — |
| 249 | Tablero | miembro / selección 400 | 73: mover 400 a la vez y Ctrl+Z | bien | 349 ms mover, 181 ms deshacer, 400 de vuelta | — | — |
| 250 | Tablero | miembro / escritorio 1000 tareas | 74: arrastrar la 1ª de 600 a otra columna | bien | 1,2 s hasta BD, 1 en Cerrado | — | — |
| 251 | Tablero | miembro / escritorio 600 en una columna | 75: desplazar al final y Alt+↑ la última | bien | BD: …598,600,599 | — | — |
| 252 | Tablero | miembro / móvil 1000 tareas | 76: cargar tablero en 375px táctil | bien | 1,2 s, scrollWidth 375, sin errores | — | — |
| 253 | Tablero | miembro / zoom 200 % (640x400 CSS) | 77: tablero a 200 % | bien | scrollWidth 640=ancho, columna y «+» usables (captura z200.png) | — | — |
| 254 | Tablero | miembro / móvil 375 en inglés | 78: seleccionar tarjeta y barra de selección | bien | textos en inglés, sin desborde (375); «Move to Siguiente s…» recortado por nombre largo de columna | — | — |
| 255 | Tablero | 2 miembros / selecciones | 79: A mueve 100 (orden normal/invertido) y B 60 solapadas a otra columna, 6 rondas | bien | sin errores, 0 posiciones duplicadas; zz_t4 | — | — |
| 256 | Tablero | 2 miembros / selecciones | 80: mover en bloque vs archivar en bloque las mismas 40, 6 rondas | bien | sin errores; 0 archivadas con archivedFromColumnId distinta de su columna | — | — |
| 257 | Tablero | miembro / deshacer en bloque | 81: deshacer mover 5 cuando otro borró 2 | mejora | vuelven 3, skipped=2, pero el aviso dice «5 tareas vuelven a su columna (parte ya no existía)» | baja | pendiente |
| 258 | Tablero | miembro / fijas de release | 82: hacer fija, arrastrar fuera, Ctrl+Z | bien | pierde marca al salir; deshacer devuelve columna y fija | — | — |
| 259 | Tablero | miembro / columna terminada con persona | 83: diaria a «Hecho» que asigna a Berto y deshacer | bien | siguiente creada en «Por hacer» con fecha +1; Ctrl+Z quita la copia (1 tarea) | — | — |
| 260 | Tarjetas | Miembro · descripción, editor con barra | Editar una letra en descripción con '# Plan' y '#### Detalle' | fallo | s1: antes <h1>/<h4>; guardado 'Plan' y 'Detalle' sin # | media | arreglado |
| 261 | Tarjetas | Miembro · descripción, editor con barra | Editar una letra con imagen enlazada [![cap](adjunto)](url) | fallo | s1: guardado ![cap](…) sin el enlace | baja | pendiente (baja) |
| 262 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con enlace por referencia [doc][1] | bien | s1: guardado [doc](https://example.com/doc), mismo enlace pintado | — | — |
| 263 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con 'List<String>' y 'Map<Integer, Cliente>' | bien | s2: se pinta igual; se guarda '&lt;String>' | — | — |
| 264 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con marcadores '<nombre del cliente>' | bien | s2: texto conservado ('&lt;nombre del cliente>') | — | — |
| 265 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con bloque XML sin valla | bien | s2: <config>/<key> conservados como &lt; | — | — |
| 266 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con '<!-- TODO no olvidar -->' visible | fallo | s2: guardado 'antes  después' | media | arreglado |
| 267 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con '<details><summary>…' | fallo | s2: desaparecen las etiquetas, queda 'Ver log ERROR 500' | media | arreglado |
| 268 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción que cita '<script>alert(1)</script>' | fallo | s2: la línea entera se borra | media | arreglado |
| 269 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con 'el campo <input type=text> falla' | fallo | s2: guardado 'el campo  falla' | media | arreglado |
| 270 | Tarjetas | Miembro · descripción, editor con barra | Editar descripción con 'Ana <ana@example.com>' | bien | s2: pasa a enlace mailto, texto conservado | — | — |
| 271 | Tarjetas | Miembro · descripción, editor con barra | Pegar texto Markdown con '<input type=text>' y un comentario HTML | fallo | s3: '- el campo  falla / - y  también' | media | arreglado |
| 272 | Tarjetas | Miembro · descripción, editor con barra | Pegar '# Acta de reunión' como texto plano | fallo | s3: se guarda 'Acta de reunión' sin título | baja | arreglado |
| 273 | Tarjetas | Miembro · descripción, editor con barra | Pegar texto plano sin Markdown con '<input>' y '<b>' | bien | s3: conservado como &lt;input, &lt;b> | — | — |
| 274 | Tarjetas | Miembro · descripción, editor con barra | Pegar HTML de Word (h1, negrita, lista MsoListParagraph) | mejora | s3: la viñeta de Word queda como párrafo '·  viñeta word' | baja | pendiente |
| 275 | Tarjetas | Miembro · descripción, editor con barra | Pegar celdas de Excel con '\|' dentro | bien | s3: tabla '\| 1 \| 2 \\| 3 \|' | — | — |
| 276 | Tarjetas | Miembro · descripción, editor con barra | Pegar HTML de Google Docs con lista y enlace con paréntesis | bien | s3: '**fuerte**' y [enlace](…/x_(1)) | — | — |
| 277 | Tarjetas | Miembro · descripción, editor con barra | Pegar HTML hostil (javascript:, onerror) | bien | s3: guardado solo 'pulsa' | — | — |
| 278 | Tarjetas | Miembro · descripción, editor con barra | Pegar tabla Markdown como texto plano | fallo | s20 x2: '\| a \| b \|' en párrafos sueltos; la vista no es tabla | media | arreglado |
| 279 | Tarjetas | Miembro · descripción, editor con barra | Pegar bloque de código con ``` como texto plano | fallo | s20 x2: guardado '\`\`\`', líneas separadas, sin bloque | media | arreglado |
| 280 | Tarjetas | Miembro · descripción, editor con barra | Pegar un log con líneas sangradas | mejora | s20: líneas en blanco añadidas entre cada línea | baja | pendiente |
| 281 | Tarjetas | Miembro · descripción, editor con barra | Ida y vuelta: tabla con \\| y negrita, ``` dentro de ```` | bien | rt.ts: idéntico | — | — |
| 282 | Tarjetas | Miembro · descripción, editor con barra | Ida y vuelta: emojis ZWJ, bandera, combinantes, RTL y U+202E | bien | rt.ts: idéntico | — | — |
| 283 | Tarjetas | Miembro · descripción, editor con barra | Ida y vuelta: enlaces con paréntesis y con título | bien | rt.ts: destino intacto | — | — |
| 284 | Tarjetas | Miembro · descripción, editor con barra | Ida y vuelta: lista con código y párrafo dentro, citas anidadas | bien | rt.ts: mismo contenido, solo cambian líneas en blanco | — | — |
| 285 | Tarjetas | Miembro · descripción, editor con barra | Ida y vuelta: '1. [ ] x', '- [] x', C++ y ++subrayado++ | bien | rt.ts: texto conservado (casillas escapadas) | — | — |
| 286 | Tarjetas | Miembro · descripción, editor con barra | Ida y vuelta: '&copy; &eacute;' escritos como entidad | mejora | rt.ts: pasan a '&amp;copy;' y se ven literales | baja | pendiente |
| 287 | Tarjetas | Miembro · descripción, editor con barra | Pegar 1 y luego 3 capturas seguidas con el cursor en una lista | bien | s7: imágenes dentro del elemento, lista conservada, adjuntos creados (idénticas en un mismo pegado se deduplican) | — | — |
| 288 | Tarjetas | Miembro · detalle de tarjeta | Pegar captura sin red | mejora | s7: toast 'Sin conexión: no se ha guardado'; la captura se pierde, sin reintento | baja | arreglado (ronda 86) |
| 289 | Tarjetas | Miembro · detalle de tarjeta | Pegar captura con la sesión caducada | bien | s7: toast con 'Iniciar sesión', 0 adjuntos | — | — |
| 290 | Tarjetas | Miembro · descripción, editor con barra | Borrar un adjunto citado en la descripción | mejora | s7: borra sin avisar y la descripción queda con la imagen rota | baja | pendiente |
| 291 | Tarjetas | Miembro · descripción, editor con barra | Deshacer (Alt+Z) el borrado del adjunto citado | bien | s7: mismo id de vuelta, imagen carga (naturalWidth 40) | — | — |
| 292 | Tarjetas | Miembro · API/lista de adjuntos | Archivo de 0 bytes | bien | 400 'El archivo está vacío.' | — | — |
| 293 | Tarjetas | Miembro · API/lista de adjuntos | Nombre de 300 caracteres | bien | 201, 120 caracteres con .pdf y descarga 200 | — | — |
| 294 | Tarjetas | Miembro · API/lista de adjuntos | Nombre de 60 familias emoji ZWJ | bien | 201, sin partir emojis, descarga 200 | — | — |
| 295 | Tarjetas | Miembro · API/lista de adjuntos | Nombre con ../ \ " ; %00 | bien | 201 '.._.._etc_pass_wd;%00.txt', disposition codificada | — | — |
| 296 | Tarjetas | Miembro · API/lista de adjuntos | Nombre con saltos de línea y tabulador | bien | 201 'a b c d.txt' | — | — |
| 297 | Tarjetas | Miembro · API/lista de adjuntos | Nombre con U+202E (fdp.exe) | bien | 201 sin el carácter de dirección | — | — |
| 298 | Tarjetas | Miembro · API/lista de adjuntos | Nombre '..' | bien | 201 como 'captura' | — | — |
| 299 | Tarjetas | Miembro · API/lista de adjuntos | Archivo sin extensión ni tipo | bien | 201 octet-stream | — | — |
| 300 | Tarjetas | Miembro · API/lista de adjuntos | SVG con script | bien | se descarga como octet-stream attachment | — | — |
| 301 | Tarjetas | Miembro · API/lista de adjuntos | SVG declarado image/png | bien | no imagen, attachment | — | — |
| 302 | Tarjetas | Miembro · API/lista de adjuntos | PNG corrupto | bien | archivo normal, attachment | — | — |
| 303 | Tarjetas | Miembro · API/lista de adjuntos | PNG con extensión .jpg | bien | imagen webp 50px | — | — |
| 304 | Tarjetas | Miembro · API/lista de adjuntos | HTML declarado image/png | bien | attachment octet-stream | — | — |
| 305 | Tarjetas | Miembro · API/lista de adjuntos | HEIC no legible | bien | archivo normal | — | — |
| 306 | Tarjetas | Miembro · API/lista de adjuntos | PNG de 20000x20000 | bien | 201 como archivo, sin tumbar el servidor | — | — |
| 307 | Tarjetas | Miembro · API/lista de adjuntos | Nombre con acentos, ’ º % # ? | bien | filename* UTF-8 correcto | — | — |
| 308 | Tarjetas | Miembro · API/lista de adjuntos | Tipo text/html y tipo con CRLF | bien | servidos como octet-stream | — | — |
| 309 | Tarjetas | Miembro · API/lista de adjuntos | Límite exacto: 1 MB con máximo 1 MB | bien | 201 | — | — |
| 310 | Tarjetas | Miembro · API/lista de adjuntos | 1 MB + 1 byte | bien | 413 con el máximo | — | — |
| 311 | Tarjetas | Miembro · API/lista de adjuntos | Tres subidas a la vez con hueco para una en el tope de la tarea | bien | 201,413,413; suma 3145728 exacta | — | — |
| 312 | Tarjetas | Miembro · detalle de tarjeta | Subir desde la interfaz con la tarea llena | bien | toast '1 archivo no se ha adjuntado… no cabe' | — | — |
| 313 | Tarjetas | Miembro · detalle 375 px | 17 adjuntos con nombres hostiles | bien | s4: ningún elemento sale de 380 px | — | — |
| 314 | Tarjetas | Miembro · detalle de tarjeta | La tarea se archiva mientras llega el archivo | fallo | s15 x2: 201 y adjunto creado en una tarjeta archivada | baja | arreglado |
| 315 | Tarjetas | Miembro · detalle de tarjeta | La tarea se borra mientras llega el archivo | bien | 404 task_gone, sin error en log | — | — |
| 316 | Tarjetas | Miembro que pierde la cuenta a mitad | seguridad, en privado | fallo | seguridad, en privado | baja | arreglado |
| 317 | Tarjetas | Miembro · detalle de tarjeta | Cerrar con Escape mientras sube (red lenta) | bien | s23: se cierra y el adjunto llega (adj 1) | — | — |
| 318 | Tarjetas | Miembro · detalle de tarjeta | 'Cerrar sin guardar' mientras sube un adjunto, sin otros cambios | fallo | s24 x2: no pregunta, se cierra y el adjunto se queda (control sin red lenta: 0) | media | arreglado |
| 319 | Tarjetas | Miembro · detalle de tarjeta | 'Cerrar sin guardar' mientras sube, habiendo cambiado la fecha | bien | s24: pregunta, fecha y adjunto revertidos | — | — |
| 320 | Tarjetas | Miembro · comentario | Mencionar a activa (dos veces), desactivada, ajena al proyecto e id inexistente | bien | un solo aviso, solo a Bea | — | — |
| 321 | Tarjetas | Miembro · comentario ajeno | Editar el comentario de otra persona | bien | 'Solo puedes editar tus comentarios.' | — | — |
| 322 | Tarjetas | Miembro · comentario ajeno | Borrar el comentario de otra persona | bien | 'Solo puedes borrar tus comentarios.' | — | — |
| 323 | Tarjetas | Miembro · respuesta | Responder a un comentario borrado que conserva respuestas | bien | 'El comentario al que respondes ya no existe.' | — | — |
| 324 | Tarjetas | Miembro · respuesta | Editar una respuesta de un hilo con raíz borrada | bien | ok | — | — |
| 325 | Tarjetas | Miembro · comentario | Comentario solo espacios | bien | 'El comentario está vacío.' | — | — |
| 326 | Tarjetas | Miembro · comentario | 10.001 caracteres | bien | rechazado 'demasiado largo' | — | — |
| 327 | Tarjetas | Miembro · comentario | Carácter nulo | bien | 'caracteres no válidos' | — | — |
| 328 | Tarjetas | Dos personas · comentarios | A borra la raíz mientras B escribe la respuesta | bien | s13: el texto de B sigue en la caja; al enviar, aviso y no se pierde | — | — |
| 329 | Tarjetas | Miembro · caja de comentario | Borrar con teclado una de tres menciones antes de enviar | bien | guarda solo los dos tokens u3, 1 aviso | — | — |
| 330 | Tarjetas | Miembro · comentario editado | Editar un comentario tras renombrar a la persona mencionada | bien | token conservado, sigue 1 aviso | — | — |
| 331 | Tarjetas | Miembro · desplegable @ | Persona desactivada en @ y en Responsable | bien | no aparece | — | — |
| 332 | Tarjetas | Miembro · descripción | Guardar la descripción otra vez con la misma mención | bien | sigue 1 aviso | — | — |
| 333 | Tarjetas | Miembro · título | Mención en el título | bien | 1 aviso a Carlos | — | — |
| 334 | Tarjetas | Miembro · comentario | Mencionarse a una misma | bien | 0 avisos | — | — |
| 335 | Tarjetas | Miembro · comentario | Borrar con mención y deshacer | bien | extracto vaciado y devuelto | — | — |
| 336 | Tarjetas | Autora cuyo comentario borró el admin | Editarlo después | bien | 'No encontrado' | — | — |
| 337 | Tarjetas | Autora cuyo comentario borró el admin | Alt+Z de la autora no lo resucita | bien | 0 filas | — | — |
| 338 | Tarjetas | Admin | Deshacer su borrado de comentario ajeno | bien | vuelve 'de bea' | — | — |
| 339 | Tarjetas | Dos pestañas · tope 500 | Dos comentarios a la vez con 499 | bien | uno entra, el otro 'máximo de 500'; 500 filas | — | — |
| 340 | Tarjetas | Miembro · reintento | El mismo envío dos veces a la vez (misma clave) | bien | 1 comentario | — | — |
| 341 | Tarjetas | Miembro · detalle de tarjeta | 100 subtareas de golpe | bien | 100 creadas | — | — |
| 342 | Tarjetas | Miembro · detalle de tarjeta | La 101 | bien | rechazada | — | — |
| 343 | Tarjetas | Miembro · detalle de tarjeta | Dos altas a la vez con 99 | bien | entra una; 100 filas | — | — |
| 344 | Tarjetas | Miembro · detalle de tarjeta | Pegar 300 líneas '- [ ]' en 'Añadir subtarea' | bien | s6: 100 en base y toast '200 no caben' | — | — |
| 345 | Tarjetas | Dos personas · subtarea | Ambas marcan la misma y la segunda deshace | bien | queda hecha (la de la primera) | — | — |
| 346 | Tarjetas | Miembro · detalle de tarjeta | Reordenar con la vecina borrada por otra | bien | 'La subtarea no existe.' | — | — |
| 347 | Tarjetas | Dos personas · subtareas | Ambas mueven una al principio a la vez | bien | posiciones únicas | — | — |
| 348 | Tarjetas | Miembro · fechas y campos | 29-02-2027 (no bisiesto) y 29-02-2028 | bien | rechazada / guardada | — | — |
| 349 | Tarjetas | Miembro · fechas y campos | Años 0001 y 9999, mes 13 | bien | rechazadas; 2999 aceptado | — | — |
| 350 | Tarjetas | Miembro · fechas y campos | Inicio posterior al límite | bien | rechazado con texto claro | — | — |
| 351 | Tarjetas | Miembro · fechas y campos | Mover el límite antes del inicio | bien | rechazado, límite intacto | — | — |
| 352 | Tarjetas | Miembro · fechas y campos | Vaciar la fecha límite | bien | null | — | — |
| 353 | Tarjetas | Miembro · fechas y campos | Coste '-1', '1234,567', '1e9', 99999999999 | bien | rechazados, base sin cambio | — | — |
| 354 | Tarjetas | Miembro · campo Coste (UI) | Escribir '1.234,56' o '1,234.56' | mejora | s6: campo se vacía; el aviso usa '9.999.999.999,99' con puntos que no admite | baja | arreglado |
| 355 | Tarjetas | Miembro · fechas y campos | Coste '1234,5' | bien | 1234.50 | — | — |
| 356 | Tarjetas | Miembro · fechas y campos | Horas 100000, -0.25, 0.001, '1,5' | bien | rechaza las tres primeras; 1.5 | — | — |
| 357 | Tarjetas | Miembro · fechas y campos | Enlace javascript:, con tabulador, data:, file:, mailto: | bien | rechazados | — | — |
| 358 | Tarjetas | Miembro · fechas y campos | Enlace '//evil.example.com', 'example.com:8080', con espacios | bien | completado con https o rechazado | — | — |
| 359 | Tarjetas | Miembro en America/Los_Angeles | Fecha 28-03-2027, recargar y ver tarjeta | bien | input y tarjeta 28 mar | — | — |
| 360 | Tarjetas | Miembro en Pacific/Kiritimati | Misma fecha | bien | 28 mar | — | — |
| 361 | Tarjetas | Miembro · repetición | Mensual día 31 desde 31-01-2027, tres vueltas | bien | 28-02, 31-03, 30-04 | — | — |
| 362 | Tarjetas | Miembro · repetición | Mensual día 29 en bisiesto y día 30 en febrero | bien | 29-02-2028 / 28-02-2027 | — | — |
| 363 | Tarjetas | Miembro · repetición | Semanal cruzando cambio de hora y diaria 28-02-2028 | bien | 05-04-2027 / 29-02-2028 | — | — |
| 364 | Tarjetas | Miembro · repetición | Terminar y archivar a la vez | bien | 1 sola siguiente | — | — |
| 365 | Tarjetas | Miembro · repetición | Terminar, reabrir y terminar | bien | 2 filas | — | — |
| 366 | Tarjetas | Miembro · repetición | Deshacer terminar | bien | 1 fila en Por hacer | — | — |
| 367 | Tarjetas | Admin · archivar/restaurar | Archivar la misma desde dos pestañas | bien | una ok, otra 'está archivada', 1 entrada de deshacer | — | — |
| 368 | Tarjetas | Admin · archivar/restaurar | Restaurar a la vez dos veces | bien | una ok, otra 'no está archivada' | — | — |
| 369 | Tarjetas | Admin · archivar/restaurar | Restaurar con la columna de origen borrada | bien | va a la primera y devuelve su nombre | — | — |
| 370 | Tarjetas | Admin · archivar/restaurar | Editar/comentar/subtarea/mover/duplicar una archivada | bien | las cinco rechazadas | — | — |
| 371 | Tarjetas | Miembro · duplicar | Título de 200, subtareas hechas, coste pagado, bloqueo | bien | copia de 208, sin marcar, campos y bloqueo, sin avisos | — | — |
| 372 | Tarjetas | Miembro · borrar | Borrar con adjunto y deshacer | bien | adjunto y tarea vuelven | — | — |
| 373 | Tarjetas | Miembro · Pegar tarea | JSON hostil (nulo, fecha imposible, javascript:) | bien | rechazado, sin cambios | — | — |
| 374 | Tarjetas | Dos personas · descripción | Guardar con versión vieja | bien | conflicto con 'Copiar tu texto'; queda la de la primera | — | — |
| 375 | Tarjetas | Dos personas · título | Cambiar título con versión vieja tras cambio de descripción | bien | conflicto avisado, no pisa | — | — |
| 376 | Tarjetas | Miembro · descripción, editor con barra | Recargar con descripción a medio escribir, abierta por clic | bien | s10: se reabre con el texto | — | — |
| 377 | Tarjetas | Miembro · descripción, editor con barra | Recargar con descripción a medio escribir, abierta por enlace ?task= | fallo | s10: editor cerrado, localStorage vaciado, base vacía | alta | arreglado |
| 378 | Tarjetas | Miembro · descripción, editor con barra | Con borrador de la tarjeta A, abrir el enlace de B (aviso/email) | fallo | s11: borrador de A borrado, A sin texto | alta | arreglado |
| 379 | Tarjetas | Miembro · descripción, editor con barra | Sesión caducada al guardar → 'Iniciar sesión' → volver | bien | s11: texto recuperado | — | — |
| 380 | Tarjetas | Miembro · móvil 375 | Subtarea con una URL normal larga | fallo | s18/s16: el detalle se desplaza en horizontal (488 > 373) y el botón borrar queda fuera | media | arreglado |
| 381 | Tarjetas | Miembro · móvil 375 | Descripción con tabla de 12 columnas | fallo | s16/s17: todo el detalle con scroll horizontal (936 > 373) | baja | arreglado |
| 382 | Tarjetas | Miembro · móvil 375 | URL, palabra, código en línea y bloque largos en descripción | bien | s17: sin desbordar (bloque con su propio scroll) | — | — |
| 383 | Tarjetas | Miembro · móvil 375 | Comentario con palabra de 150 | bien | sin desbordar | — | — |
| 384 | Tarjetas | Admin · escritorio | Guardar descripción de 199.990 caracteres (puesta por SQL) | bien | aviso de límite 20.000, base intacta | — | — |
| 385 | Releases | miembro, deployRelease | desplegar con 0 tareas | bien | zz_rel1.test.ts: error «Elige alguna tarea para la release.» | — | — |
| 386 | Releases | miembro, deployRelease | texto exactamente 200.000 y 200.001 caracteres | bien | zz_rel1.test.ts: 200000 ok; 200001 rechazado con cifra 200.001 | — | — |
| 387 | Releases | miembro, deployRelease | texto de 100.000 emojis (200.000 unidades UTF-16) | bien | zz_rel1.test.ts: aceptado, length en BD 200000 | — | — |
| 388 | Releases | miembro, deployRelease | NUL en texto y en título | bien | zz_rel1.test.ts: «El texto contiene caracteres no válidos.»; 0 releases, tareas sin cambio | — | — |
| 389 | Releases | dos a la vez | dos despliegues simultáneos del mismo conjunto de tareas | bien | zz_rel1.test.ts: uno ok, otro aviso «se ha desplegado la release 1»; 1 release, códigos una sola vez | — | — |
| 390 | Releases | dos a la vez | despliegues simultáneos de tareas distintas con el mismo número R1 | bien | zz_rel1.test.ts: el segundo 409 pidiendo R2 | — | — |
| 391 | Releases | dos a la vez | despliegues simultáneos sin número | bien | zz_rel1.test.ts: releases 1 y 2, códigos R1*/R2* correctos | — | — |
| 392 | Releases | miembro | tarea movida de columna entre generar y desplegar | bien | zz_rel1.test.ts: «se ha movido a otra columna» | — | — |
| 393 | Releases | miembro | tarea borrada entre generar y desplegar | bien | zz_rel1.test.ts: «ya no está en el tablero» | — | — |
| 394 | Releases | miembro quitado | le quitan del proyecto entre abrir el diálogo y desplegar | bien | zz_rel1.test.ts: «No encontrado o sin acceso.», 0 releases | — | — |
| 395 | Releases | miembro | desplegar una tarea bloqueada por otra sin terminar | bien | zz_rel1.test.ts: despliega (el bloqueo es informativo) | — | — |
| 396 | Releases | miembro | id de tarea repetido en la petición | bien | zz_rel1.test.ts: 1 ReleaseTask y un solo código | — | — |
| 397 | Releases | miembro | colar en taskIds una tarea de otro proyecto | bien | zz_rel1.test.ts: rechazado | — | — |
| 398 | Releases | dos personas, deshacer | Beto renombra y mueve tras el despliegue; Ana deshace | bien | zz_rel1.test.ts: pide confirmación «Beto cambió 2 de estas tareas»; al forzar vuelve todo y se quita la release | — | — |
| 399 | Releases | deshacer | columna de la release borrada antes de deshacer | bien | zz_rel1.test.ts: tareas pasan a otra columna, release quitada, sin error (van a la primera columna, «Por hacer», skipped 0) | — | — |
| 400 | Releases | deshacer | dos «Deshacer» en paralelo (doble clic) del mismo despliegue | bien | zz_rel1.test.ts: uno ok, el otro «ya se ha deshecho»; tareas en next, 0 releases | — | — |
| 401 | Releases | histórico | dos personas borran la misma release a la vez | bien | zz_rel1.test.ts: las dos ok, sin error | — | — |
| 402 | Releases | numeración | borrar R1 del histórico y mirar el número siguiente | bien | zz_rel1.test.ts: nextNumber 2 (no reutiliza), today 0 | — | — |
| 403 | Releases | rehacer | rehacer tras desplegar otra persona una R2 | bien | zz_rel1.test.ts: «Ya hay otra release con ese número», sin cambios | — | — |
| 404 | Releases | deshacer | deshacer un despliegue cuya release se borró del histórico | bien | zz_rel1.test.ts: tareas vuelven sin código, skipped=1 | — | — |
| 405 | Releases | no miembro | leer texto, borrar y contar releases de un proyecto ajeno | bien | zz_rel1.test.ts: tres «No encontrado o sin acceso»; release sigue | — | — |
| 406 | Releases | dos personas, diálogo abierto | B genera; A despliega; B despliega: aviso «vuelve a generar»; B vuelve a «Cambiar tareas», regenera y despliega otra vez (dos intentos) | fallo | s/two.mjs: B regenera y el texto sigue con R1F1; B2 y B3 dan el mismo 409 «…lleven R2»; solo se arregla cerrando el diálogo (ReleaseDialog.tsx:~140, el número se pide solo al montar) | media | arreglado |
| 407 | Releases | dos personas, diálogo abierto | cerrar y reabrir el diálogo tras el aviso | bien | s/two2.mjs: el paso 1 ya dice «R2F1» | — | — |
| 408 | Releases | admin, «Generar release» | títulos hostiles (<script>, __init__, «1.», «>», [x](javascript:), RTL+familia emoji, tabla) y vista previa | bien | s/gen.mjs: en vista previa salen literales, sin enlaces ni html; sin errores de consola | — | — |
| 409 | Releases | admin, «Generar release» | descripción con bloque ``` sin cerrar | bien | s/gen.mjs: se cierra la marca y la línea Adjuntos queda fuera del bloque | — | — |
| 410 | Releases | admin, «Generar release» | «Copiar todo» con ese texto | bien | portapapeles == textarea | — | — |
| 411 | Releases | admin, «Generar release» | fija «cada tres» en la release R1 | bien | sale desmarcada con «dentro de 2» (5 de 6 marcadas) | — | — |
| 412 | Releases | admin, «Generar release» | ZIP con informe.txt ×2 + INFORME.txt, nombre con / \ y ñ, CON.txt, nombre de 119 ñ, «..» | bien | s/gen.mjs: -2/-3, año_mes_día, ≤183 bytes, testzip None | — | — |
| 413 | Releases | admin, «Generar release» | ZIP de adjuntos con un fichero que falta en disco | mejora | botón «(8)», texto lista R1F2_desaparece.txt, el ZIP trae 7 y no hay aviso alguno de que falta uno | baja | arreglado |
| 414 | Releases | admin, página Releases | buscar «ñandu» y «NANDÚ» (título con Ñ) | bien | s/hist.mjs: 1 resultado en los dos | — | — |
| 415 | Releases | admin, página Releases | buscar comodines «%», «100_», «_lista_», «\» | bien | s/hist.mjs: literales («100_» 0 resultados, el resto 1) | — | — |
| 416 | Releases | admin, página Releases | ?limit=abc/-5/1e9, ?q=a%00b, ?q repetido | bien | las cinco 200 | — | — |
| 417 | Releases | admin, página Releases | copia al histórico de 7 adjuntos de dos tareas con nombres repetidos | bien | s/hist.mjs: 7 ReleaseAttachment R2F1_*…, attachmentsPending null | — | — |
| 418 | Releases | admin, página Releases | 3 adjuntos de 6 MB con tope de ZIP 10 MB | bien | s/zipparts2.mjs: 3 botones (1/3..3/3), paquete 1 de 6.291.576 B | — | — |
| 419 | Releases | admin, página Releases | HEAD al ZIP del histórico | bien | 405 | — | — |
| 420 | Releases | admin, página Releases | una copia borrada del disco: plan, versión vieja y paquetes | bien | plan pasa a 2 paquetes; con v vieja 409 «Los adjuntos han cambiado» (la tarjeta sigue diciendo 3 adjuntos) | — | — |
| 421 | Releases | admin, página Releases | cortar la descarga de un paquete a mitad y volver a pedirlo | bien | s/zipparts2.mjs: el segundo 200 con 6.291.576 B (hueco liberado) | — | — |
| 422 | Releases | admin, diálogo abierto | otra persona renombra el tipo «Funcionalidad»→«Novedad» entre generar y «Marcar como desplegado» (dos veces) | fallo | s/kindren.mjs: despliega sin aviso; el texto guardado dice **R4F1** y la tarjeta queda «R4N1: …» (releases.ts: se comparan kindId, no los códigos) | media | arreglado |
| 423 | Releases | admin, paso 2 con texto editado | cambiar cabecera por plantillas con «{{version}} {fecha} $& $1 $$ <!-- -->» y «$' $` \1» | bien | s/tpl.mjs: se insertan literales y «MI NOTA» se conserva | — | — |
| 424 | Releases | admin, paso 2 con texto editado | pie cuyo texto («Plantillas») coincide con el título de una tarea: ponerlo y quitarlo | bien | s/tpl.mjs: se quita el pie y la línea «R6F1 · Plantillas» queda | — | — |
| 425 | Releases | admin, paso 2 con texto editado | «Cambiar tareas» y Escape con texto editado | bien | preguntan antes; al cancelar el texto sigue | — | — |
| 426 | Releases | miembro, tipos y plantillas | miembro crea un tipo general | bien | zz_kinds.test.ts: «No tienes permiso» | — | — |
| 427 | Releases | miembro, tipos y plantillas | tipo propio duplicado en mayúsculas y con U+202E dentro | bien | zz_kinds.test.ts: «Ya existe un tipo con ese nombre» | — | — |
| 428 | Releases | miembro, tipos y plantillas | borrar tipo en uso: sin destino, destino de otro proyecto, con destino | bien | zz_kinds.test.ts: dos rechazos y el tercero ok | — | — |
| 429 | Releases | miembro, tipos y plantillas | desplegar después de que borren (y reasignen) el tipo de la tarea del diálogo | bien | zz_kinds.test.ts: 409 «ha cambiado de tipo» | — | — |
| 430 | Releases | miembro, tipos y plantillas | 24 altas de cabecera a la vez (tope 20) | bien | zz_kinds.test.ts: 20 creadas exactas | — | — |
| 431 | Releases | miembro, tipos y plantillas | borrar y mover a la vez una plantilla; editar la borrada; NUL en plantilla | bien | zz_kinds.test.ts: «No encontrado», «caracteres no válidos» | — | — |
| 432 | Releases | miembro, tipos y plantillas | ajeno al proyecto crea plantilla; pedir descripciones de una tarea de otro proyecto | bien | zz_kinds.test.ts: «No encontrado»; lista vacía | — | — |
| 433 | Releases | miembro, destino «Archivar» | recurrente semanal: desplegar, deshacer y rehacer | bien | zz_rel2.test.ts: nace una siguiente a +7 días; deshacer la quita; rehacer vuelve a 1 release y 1 siguiente | — | — |
| 434 | Releases | dos personas, deshacer | otro apunta algo en la siguiente recurrente y la autora deshace | bien | zz_rel2.test.ts: pide confirmación «Beto cambió…» | — | — |
| 435 | Releases | dos personas, deshacer | tras desplegar, otro borra A y archiva B; la autora deshace igualmente | mejora | zz_rel2.test.ts: el aviso dice «cambió 1 de estas tareas» (fueron 2: la borrada no deja historial); luego B se desarchiva, A no vuelve, skipped 1 | baja | pendiente |
| 436 | Releases | miembro | desplegar solo tareas fijas | bien | zz_rel2.test.ts: release con 1 ReleaseTask, nada se mueve, sin código | — | — |
| 437 | Releases | miembro | 501 y 999 tareas en deployRelease y en getReleaseTaskDetails | bien | zz_rel2.test.ts: «como mucho 500 tareas» | — | — |
| 438 | Releases | miembro | 500 tareas de golpe y deshacer | bien | zz_rel2.test.ts: 344 ms, 500 en prod; deshacer devuelve las 1000 a la columna, skipped 0 | — | — |
| 439 | Releases | miembro EN, 375 px, «Generate release» | columna con 1.000 tareas (una con título de 150 x) | bien | s/mob.mjs: abre en 0,9 s; botón apagado con «at most 500 tasks»; scrollWidth 375 | — | — |
| 440 | Releases | miembro EN, 375 px, paso 2 | dos tareas, descargar .md y ver «Mark as deployed» | bien | s/mob.mjs: códigos R6F1/R6F2, fichero release-…-R6-….md, botón a la vista, sin desbordes | — | — |
| 441 | Releases | miembro EN, 375 px, página Releases | abrir una release con 3 adjuntos grandes | bien | s/mob.mjs: sin desbordes, fechas en inglés | — | — |
| 442 | Exportar | admin | ida y vuelta: 7 columnas con todos los roles (rutinas con destino, espera, persona+plazo, tipo por defecto, WIP, planCount) | bien | zz_rt.test.ts (dump SQL normalizado antes/después): columns sin ninguna diferencia | — | — |
| 443 | Exportar | admin | ida y vuelta: 9 tareas con todos los campos (coste, horas 0.00, prioridad, fechas, color, enlace con <>, bloqueo, recurrencia mensual día 31, siguiente, fija cada 3, archivada con su columna) | bien | zz_rt.test.ts (dump SQL normalizado antes/después): tasks sin diferencias | — | — |
| 444 | Exportar | admin | ida y vuelta: comentarios hilados, borrado con respuesta, autor externo (authorName), editedAt, seguidores silenciados | bien | zz_rt.test.ts (dump SQL normalizado antes/después): comments/followers idénticos | — | — |
| 445 | Exportar | admin | ida y vuelta: adjunto imagen y CSV con ñ/paréntesis, referencias /api/attachments en descripción y en texto de release | bien | zz_rt.test.ts (dump SQL normalizado antes/después): attachments y releases idénticos, refs apuntan a los nuevos | — | — |
| 446 | Exportar | admin | ida y vuelta: release con tarea ya borrada (taskId null) y tipo que ya no existe | bien | zz_rt.test.ts (dump SQL normalizado antes/después): releases idénticas | — | — |
| 447 | Exportar | admin | ida y vuelta: etiquetas «urgente 🔥» y «Urgente 🔥», subtareas, tipos propios con plantillas, tipo general oculto, plantillas de cabecera con {fecha} {{x}} $1, caducidad de Compartir fuera | bien | zz_rt.test.ts (dump SQL normalizado antes/después): labels/subtasks/ownKinds/hidden/templates/shares idénticos | — | — |
| 448 | Exportar | admin | ida y vuelta: nota con mención, fijada, y documento en papelera | bien | zz_rt.test.ts (dump SQL normalizado antes/después): contenido y pinnedAt/deletedAt iguales (noteVersion vuelve a 0) | — | — |
| 449 | Exportar | admin | número retirado (R9 borrada, sin códigos en títulos) tras importar | bien | zz_rt.test.ts (dump SQL normalizado antes/después): suelo 9→4: documentado, el archivo no lleva el número retirado | — | — |
| 450 | Exportar | admin | informe semanal programado a jefe@example.com | mejora | zz_rt.test.ts (dump SQL normalizado antes/después): al importar el destinatario pasa a ser quien importa (import.ts:616) sin aviso en «Advertencias» ni en MANUAL; el informe empieza a llegar a otra persona | baja | arreglado (ronda 86) |
| 451 | Exportar | admin | importar dos veces el mismo archivo | bien | zz_rt.test.ts (dump SQL normalizado antes/después): segundo proyecto «(importado) 2», contenido igual | — | — |
| 452 | Exportar | admin | exportar lo importado y volver a importar (3ª generación) | bien | zz_rt.test.ts (dump SQL normalizado antes/después): sin nuevas diferencias salvo nombre/posición | — | — |
| 453 | Exportar | admin | persona del archivo ahora inactiva (autor de comentario, adjunto, doc, seguidor, menciones) | bien | zz_rt.test.ts (dump SQL normalizado antes/después): unmapped 1; comentario con authorName «Se Irá», mención «@Se Irá», nota en tarea archivada, no queda de miembro | — | — |
| 454 | Exportar | admin | importar como privado un archivo de proyecto de equipo | bien | zz_rt.test.ts (dump SQL normalizado antes/después): isPrivate, único miembro el importador, demás sin asignar | — | — |
| 455 | Exportar | admin | «Solo el tablero» y «Sin adjuntos» | bien | zz_rt.test.ts (dump SQL normalizado antes/después): 8 tareas (sin archivada), 0 releases/adjuntos/eventos, 1 nota; las imágenes quedan con el id de origen (documentado) | — | — |
| 456 | Exportar | admin, importar archivo manipulado | project.json truncado con huella correcta | bien | zz_tam.test.ts: «JSON no válido (project.json)», +0 proyectos/ficheros | — | — |
| 457 | Exportar | admin, importar archivo manipulado | formatVersion 2 (más nueva) | bien | zz_tam.test.ts: «versión más reciente», nada escrito | — | — |
| 458 | Exportar | admin, importar archivo manipulado | formatVersion 0 y "1" como texto | bien | zz_tam.test.ts: rechazos claros | — | — |
| 459 | Exportar | admin, importar archivo manipulado | ref de tarea repetida, columna y bloqueo inexistentes, bloqueo en círculo | bien | zz_tam.test.ts: cuatro rechazos con su ruta | — | — |
| 460 | Exportar | admin, importar archivo manipulado | número de release repetido y 1.000.001 | bien | zz_tam.test.ts: rechazados | — | — |
| 461 | Exportar | admin, importar archivo manipulado | NUL (\u0000) en título/descripción/etiqueta/release/plantilla/email del archivo | mejora | zz_tam.test.ts: error crudo de Prisma 22021 (tras copiar ficheros) en vez de «archivo no válido»; +0 proyectos y ficheros; en el nombre de adjunto se sanea | baja | arreglado |
| 462 | Exportar | admin, importar archivo manipulado | etiquetas «alfa»/«alfa » y «beta»/«beta+U+202E» (chocan al limpiar) | mejora | zz_tam.test.ts: fallo de restricción única de Prisma, sin mensaje útil ni renombrado (las de 40 caracteres sí se resuelven); +0 restos | baja | arreglado |
| 463 | Exportar | admin, importar archivo manipulado | etiqueta repetida en una tarea, seguidor repetido, dos personas con el mismo email, general oculto dos veces, repetición de sí misma | bien | zz_tam.test.ts: importa sin error de unicidad | — | — |
| 464 | Exportar | admin, importar archivo manipulado | proyecto sin columnas | bien | zz_tam.test.ts: rechazado (columns >=1) | — | — |
| 465 | Exportar | admin, importar archivo manipulado | adjunto con huella que no está / tamaño declarado 5 para 420 bytes | bien | zz_tam.test.ts: rechazo / manda el tamaño real (420) | — | — |
| 466 | Exportar | admin, importar archivo manipulado | nombre de adjunto ../../../etc/passwd y a/b\c.txt | bien | zz_tam.test.ts: guardado «.._.._.._etc_passwd» y «a_b_c.txt» | — | — |
| 467 | Exportar | admin, importar archivo manipulado | javascript: en enlace externo y en enlace de Google | bien | zz_tam.test.ts: linkUrl null, 0 enlaces, aviso en Advertencias | — | — |
| 468 | Exportar | admin, importar archivo manipulado | entradas ZIP ../evil y files/../../x, manifest repetido, fichero sin declarar, contenido distinto de la huella | bien | zz_tam.test.ts: todos rechazados, +0 | — | — |
| 469 | Exportar | admin, importar archivo manipulado | ZIP truncado a la mitad, sin EOCD, basura delante | bien | zz_tam.test.ts: «no es un ZIP válido», +0 | — | — |
| 470 | Exportar | admin, importar archivo manipulado | bytes de basura detrás del ZIP | bien | zz_tam.test.ts: importa (tolerado, contenido verificado por huellas) | — | — |
| 471 | Exportar | admin, importar archivo manipulado | disco sin espacio simulado (statfs 10 bloques) | bien | zz_tam.test.ts: 507 «No hay espacio suficiente», +0 proyectos y ficheros | — | — |
| 472 | Exportar | admin, importar archivo manipulado | tres importaciones simultáneas del mismo archivo | mejora | zz_tam.test.ts: las tres bien, pero dos quedan con el mismo nombre «(importado) 12» (freeProjectName sin candado) | baja | pendiente |
| 473 | Exportar | admin, importar CSV como proyecto | CSV con BOM, «;», CRLF, fecha 31/12/2026 | bien | s/csv.mjs: 2 tareas, etiquetas a+b, fechas 2026-12-31 y 2027-02-01 | — | — |
| 474 | Exportar | admin, importar CSV como proyecto | CSV en Latin-1 con «Peñ» al final | bien | s/csv.mjs: título «Reunión», descripción «Peñ» intactos | — | — |
| 475 | Exportar | admin, importar CSV como proyecto | CSV separado por tabuladores y en UTF-16LE con BOM | bien | prioridades high→ALTA, p0→URGENTE; «Café» | — | — |
| 476 | Exportar | admin, importar CSV como proyecto | fechas 21/03/2026, 03/21/2026 y 03/04/2026 en el mismo fichero | bien | aviso de dos formatos; 03/04 leído 3 de abril (es) | — | — |
| 477 | Exportar | admin, importar CSV como proyecto | 5.000 líneas | bien | trabajo FAILED «más de 1000 tareas activas», 0 proyectos | — | — |
| 478 | Exportar | admin, importar CSV como proyecto | solo cabecera; separador «\|»; NUL en un título | bien | «solo cabecera», «sin columna de título», «formato no reconocido» | — | — |
| 479 | Exportar | admin, importar CSV como proyecto | campo entre comillas con saltos de línea y «""» | bien | 1 tarea, descripción con comillas y líneas | — | — |
| 480 | Exportar | admin, importar CSV como proyecto | dos emails que difieren en mayúsculas y uno inexistente | bien | A y B asignadas al admin; C anota el email en la descripción | — | — |
| 481 | Exportar | admin, importar CSV como proyecto | comilla de apertura sin cerrar en la fila 2 y 300 filas después | fallo | s/csv3.mjs: trabajo DONE con 2 tareas; las 301 filas restantes quedan dentro de un título recortado; aviso solo «1 título recortado», nada de comilla sin cerrar (csv.ts parseCsv) | media | arreglado |
| 482 | Exportar | miembro, «Importar tareas» del tablero | CSV con comilla sin cerrar (4 filas) | fallo | s/csv2.mjs: ok:true, crea «Uno» y una tarea «Dos,sin cerrar,Backlog Tres,x,Backlog Cuatro,y,Backlog», sin aviso | media | arreglado |
| 483 | Exportar | miembro, «Importar tareas» del tablero | 5.000 filas; vacío; lista Markdown | bien | «como mucho 500 de una vez»; «No hay ninguna tarea que importar» | — | — |
| 484 | Exportar | miembro, «Importar tareas» del tablero | CSV con NUL en el título | bien | ok, título «AB» sin NUL | — | — |
| 485 | Exportar | dueña (no admin) de proyecto privado | adjunto cuyo fichero falta en disco: exportar desde Ajustes (1280 y 375) | fallo | s/xfer.mjs + s/expui.mjs: el diálogo anuncia «2 adjuntos», acaba «La exportación está lista» sin aviso; el archivo lleva 1 y result.missingFiles=1 queda solo en la base | media | arreglado |
| 486 | Exportar | dueña de proyecto privado | descargar su exportación; admin ajeno y otro miembro piden la misma; estimar/exportar proyecto privado ajeno | bien | s/xfer.mjs: 200 la dueña; 404 los demás | — | — |
| 487 | Exportar | dueña de proyecto privado | Range bytes=10- y rango fuera del archivo | bien | s/xfer.mjs: 206 con los mismos bytes; 416 | — | — |
| 488 | Exportar | dueña que pierde el acceso / archivo caducado | volver a pedir la descarga | bien | s/xfer.mjs: 404 y 410 «caducado» | — | — |
| 489 | Exportar | dueña (no admin) | POST de importación de un archivo | bien | s/xfer.mjs: 403 sin permiso (importar es de admin) | — | — |
| 490 | Exportar | admin | importar la exportación de una no admin con mención a otra persona | bien | s/xfer.mjs: emails ajenos en blanco, «Administrador» queda sin emparejar; 1 tarea, 1 adjunto, proyecto privado | — | — |
| 491 | Exportar | admin | subida de importación cortada a la mitad | bien | s/xfer.mjs: 0 trabajos nuevos, uploads/imports vacío (el registro muestra ECONNRESET) | — | — |
| 492 | Exportar | dueña no admin, 375 px | diálogo de exportar y resultado | bien | s/expui.mjs: scrollWidth 375, opciones y «Descargar» visibles | — | — |
| 493 | Exportar | admin, importación a mitad | matar el servidor (kill -9) en la fase «base de datos» de un proyecto de 1.000 tarjetas | bien | s/kill.mjs: sin proyecto ni tarjetas a medias; a los ~2-3 min FAILED «Interrumpido por un reinicio» y uploads/imports vacío | — | — |
| 494 | Exportar | admin, 375 px, diálogo de importar | NUL dentro de un título (huellas recalculadas) | mejora | s/impui.mjs: solo «No se pudo importar el proyecto.», sin decir por qué; 0 proyectos | baja | arreglado |
| 495 | Exportar | admin, 375 px, diálogo de importar | formatVersion 99 | bien | s/impui.mjs: «exportado con una versión más reciente»; 0 proyectos | — | — |
| 496 | Exportar | admin, 375 px, diálogo de importar | referencia a columna inexistente | bien | s/impui.mjs: mensaje con «project.json hace referencia a una columna que no existe»; 0 proyectos | — | — |
| 497 | Exportar | admin, 375 px, diálogo de importar | importar la misma exportación por segunda vez | bien | s/impui.mjs: «… (importado)», resumen con personas sin emparejar, scrollWidth 375 | — | — |
| 498 | Exportar | admin, adjunto importado manipulado | mimeType text/html en un .pizarro.zip y descarga de ese adjunto | bien | s/html.mjs: 200 con application/octet-stream, Content-Disposition attachment y nosniff | — | — |
| 499 | Exportar | admin, importar archivo manipulado | bomba de compresión: 20 MB de ceros en 23 kB, huella correcta (dos veces) | bien | s/bomb.mjs: 400 «Entrada con una compresión sospechosa», 0 proyectos | — | — |
| 500 | Avisos | admin · Integraciones→email | Email de prueba con SMTP sano (STARTTLS, 127.0.0.1) | bien | mock recibe 1 mensaje a adm1; log 'Envió un email de prueba a a***@' (smtp1.mjs) | — | — |
| 501 | Avisos | admin · Integraciones→email | Puerto cerrado (4999) | mejora | 0,4 s: 'No se pudo enviar el email de prueba. connect ECONNREFUSED 127.0.0.1:4999' — texto técnico sin indicar qué revisar | baja | arreglado |
| 502 | Avisos | admin · Integraciones→email | Servidor que no contesta (sin saludo) | mejora | 10,3 s: '…Greeting never received' (inglés crudo, sin qué hacer) | baja | arreglado |
| 503 | Avisos | admin · Integraciones→email | Conexión cortada tras RCPT | bien | 0,4 s: 'Connection closed unexpectedly', un solo intento | — | — |
| 504 | Avisos | admin · Integraciones→email | Usuario/contraseña rechazados (535) | bien | 0,1 s: 'Invalid login: 535 …'; la contraseña en claro no aparece en pantalla ni en Logs | — | — |
| 505 | Avisos | admin · Integraciones→email | Destinatario rechazado 550 frente a 450 | bien | muestra el código y motivo del servidor (550 user unknown / 450 mailbox busy), email enmascarado en Logs | — | — |
| 506 | Avisos | admin · Integraciones→email | 451 y 554 tras DATA | bien | 'Message failed: 451 …' / '554 … rejected as spam' en 0,1 s | — | — |
| 507 | Avisos | admin · Integraciones→email | Saludo 421 | bien | 'Invalid greeting. response=421 4.7.0 Try again later' (repetido dos veces en la frase) | — | — |
| 508 | Avisos | admin · Integraciones→email | Certificado autofirmado en STARTTLS | mejora | 'self-signed certificate' sin traducir ni explicar; no baja a claro (bien) | baja | arreglado |
| 509 | Avisos | admin · Integraciones→email | SSL/TLS elegido contra puerto STARTTLS | fallo | toast y Logs: '80B892DCD47F0000:error:0A00010B:SSL routines:tls_validate_record_header:wrong version number:../deps/openssl/…c:78:'; reproducido dos veces (smtp1.mjs, smtp2.mjs) | baja | arreglado |
| 510 | Avisos | admin · Integraciones→email | STARTTLS contra puerto de TLS directo | mejora | 10,1 s 'Greeting never received' — no dice que revise puerto/conexión | baja | arreglado |
| 511 | Avisos | admin · Integraciones→email | Servidor acepta el mensaje y luego cierra sin 250 | bien | mock: 1 sola copia recibida (nodemailer no reencola); UI: Connection closed unexpectedly | — | — |
| 512 | Avisos | admin · Integraciones→email | Servidor acepta y contesta 250 a los 20 s (>socketTimeout 15 s) | bien | 1 sola copia en el mock, UI 'Timeout' a los 15,1 s; sin reenvío automático | — | — |
| 513 | Avisos | miembro · detalle de tarea | Comentar con mención y SMTP sano | bien | comentario guardado en 110 ms; Notification.emailSentAt a los 190 ms | — | — |
| 514 | Avisos | miembro · detalle de tarea | Comentar con mención y SMTP que no contesta | bien | guardado en 141 ms; deliveryError 'email: Greeting never received' a los 10,5 s; 1 intento; aviso en la campana | — | — |
| 515 | Avisos | miembro · detalle de tarea | Comentar con mención y 451 transitorio | mejora | guardado 142 ms; deliveryError 451; no se reintenta nunca (el email se pierde; en la campana queda) | baja | arreglado (ronda 86) |
| 516 | Avisos | miembro · detalle de tarea | Comentar con mención y servidor que cierra tras aceptar DATA | bien | guardado 211 ms; 'Connection closed unexpectedly', sin reenvío duplicado | — | — |
| 517 | Avisos | planificador · resumen/informe | Cambio de hora de primavera (Europe/Madrid, 29-3-2026), resumen e informe a las 2 (hora inexistente) | bien | pasadas simuladas con msUntilMailPass: sale una vez el 29 a las 3h; horas 0,1,3,23 una vez al día (zz-avisos.test.ts) | — | — |
| 518 | Avisos | planificador · resumen/informe | Cambio de hora de otoño (25-10-2026), hora 2 repetida | bien | resumen e informe salen una sola vez el 25 a las 2h | — | — |
| 519 | Avisos | planificador · resumen/informe | Preferencias: casilla principal apagada, persona desactivada, todas las casillas apagadas | bien | solo 2 emails (On y Eng) de 5 candidatos; Off/Gone/Ninguna no reciben | — | — |
| 520 | Avisos | planificador · resumen/informe | Resumen con 550 solo para una persona | bien | la otra lo recibe; lastDigestAt de la rechazada queda puesto (no reintenta hasta mañana); log claro con email enmascarado | — | — |
| 521 | Avisos | planificador · resumen/informe | Resumen con 451 transitorio | bien | reserva devuelta (lastDigestAt null); no reintenta al momento; a +61 min 1 enviado | — | — |
| 522 | Avisos | planificador · resumen/informe | Informe semanal a miembro con la casilla principal de emails apagada | bien | se envía (es del proyecto, con enlace de baja propio) | — | — |
| 523 | Avisos | planificador · resumen/informe | Informe semanal a destinatario desactivado | bien | 0 emails y el horario queda enabled=false | — | — |
| 524 | Avisos | planificador · resumen/informe | Resumen sin APP_URL (con título con emoji y <b>) | bien | título escapado en HTML; enlaces a http://localhost:3000 (la pantalla de Integraciones lo advierte; ver UI) | — | — |
| 525 | Avisos | admin · servidor SMTP local con certificado autofirmado (variables SMTP_*) | SMTP_HOST=127.0.0.1 que anuncia STARTTLS con certificado no fiable | mejora | no se envía nada: 'unable to verify the first certificate' aunque el manual dice que un servidor local puede ir sin cifrar | baja | pendiente |
| 526 | Avisos | admin · Integraciones→Telegram | Guardar token cuando Telegram responde 401 | bien | 'Telegram no acepta este token. Telegram 401: Unauthorized'; no se guarda | — | — |
| 527 | Avisos | admin · Integraciones→Telegram | Guardar un token bueno con Telegram en 429 / 500 / JSON roto / corte / 30 s sin respuesta | fallo | siempre 'Telegram no acepta este token.' + 'retry after 30', '500: error', '200: error', 'fetch failed', 'operation was aborted' (actions/messaging.ts:52,114) | baja | arreglado |
| 528 | Avisos | miembro · Mi perfil→Avisos (Ana) | Conectar Telegram por sondeo: enlace t.me, /start CODE simulado | bien | UserChannel 5551 @ana_tg; la pantalla abierta pasa sola a 'Conectado como @ana_tg' | — | — |
| 529 | Avisos | miembro · comentar con Telegram conectado | Envío normal con texto hostil <b>&🚀 y enlace | bien | 1 sendMessage, HTML escapado (&lt;b&gt;&amp;🚀), comentario 127 ms | — | — |
| 530 | Avisos | miembro · comentar con Telegram conectado | 429 retry_after=3 una vez | bien | 2 llamadas, telegramSentAt puesto a 3,6 s; comentario 90 ms | — | — |
| 531 | Avisos | miembro · comentar con Telegram conectado | 429 retry_after=600 | bien | 1 llamada, deliveryError 'Telegram 429…retry after 600', sin bloquear | — | — |
| 532 | Avisos | miembro · comentar con Telegram conectado | 500 con cuerpo HTML / corte de conexión | bien | 3 intentos en 5,7 s y deliveryError; comentario ~130 ms | — | — |
| 533 | Avisos | miembro · comentar con Telegram conectado | 200 con JSON roto | mejora | 1 intento; Logs: 'Telegram 200: error' (no dice que la respuesta no se entiende) | baja | pendiente |
| 534 | Avisos | miembro · comentar con Telegram conectado | 401 token revocado al enviar y en el sondeo | bien | Administración muestra 'Telegram ha respondido con un error: Telegram 401: Unauthorized'; 1 intento | — | — |
| 535 | Avisos | miembro · comentar con Telegram conectado | 403 bot bloqueado | bien | canal borrado, log 'Telegram desconectado para Ana García: …'; Ana ve 'Conectar Telegram' | — | — |
| 536 | Avisos | admin · Logs y salida del servidor | Buscar token de Telegram y contraseña SMTP (y su base64) tras todos los fallos | bien | 0 coincidencias en AppLog (message/details) y en server.log | — | — |
| 537 | Avisos | admin · Integraciones→WhatsApp | Probar con token caducado (401 code 190) | bien | mensaje Meta + banner fijo 'Pon un token permanente (paso 2…)'; desaparece tras una prueba correcta | — | — |
| 538 | Avisos | admin · Integraciones→WhatsApp | Probar con 429 / 500 de Meta | bien | 429: 3 intentos; 500: 1 intento por plantilla (no se repite lo de pago) | — | — |
| 539 | Avisos | admin · Integraciones→WhatsApp | Probar con plantilla inexistente (132001) | bien | 'La plantilla de verificación «codigo_pizarro» (es) no existe en Meta o aún no está aprobada… Créala en WhatsApp Manager' | — | — |
| 540 | Avisos | miembro · comentar mencionando con WhatsApp | 500 / conexión cortada | bien | 1 llamada (no duplica cobro), comentario <200 ms, deliveryError | — | — |
| 541 | Avisos | miembro · comentar mencionando con WhatsApp | Meta no contesta 30 s | bien | comentario 179 ms; 'tiempo de espera agotado' a 15,8 s; 1 llamada | — | — |
| 542 | Avisos | miembro · comentar mencionando con WhatsApp | 429 persistente | bien | 3 llamadas en 5,9 s y deliveryError | — | — |
| 543 | Avisos | miembro · comentar mencionando con WhatsApp | 400 131026 (no entregable) y 401 | bien | 1 llamada, motivo de Meta en Logs | — | — |
| 544 | Avisos | miembro · comentar mencionando con WhatsApp | Token de WhatsApp y teléfono en server.log/AppLog tras los fallos | bien | 0 coincidencias | — | — |
| 545 | Avisos | Bob (EN) · Mi perfil→Avisos | Desmarcar 'Mentions in tasks' de WhatsApp y que le mencionen | bien | notifyMention=false; 0 llamadas a Meta; aviso solo en la campana | — | — |
| 546 | Avisos | admin · tarea → Nuevo Doc | Conectar Google (OAuth simulado, id_token firmado) y crear Doc sin dominio de Workspace | bien | settings?google=connected; 'Documento creado, pero no se ha compartido: solo lo ves tú' | — | — |
| 547 | Avisos | admin · tarea → Nuevo Doc | Drive 403 API sin activar | bien | '…(revisa que la API de Drive esté activada)'; 0 TaskLink; log con HTTP 403 | — | — |
| 548 | Avisos | admin · tarea → Nuevo Doc | Drive 429 / 500 con HTML | mejora | 'No se pudo crear el archivo en Google Drive.' sin decir que reintente; 1 llamada | baja | arreglado |
| 549 | Avisos | admin · tarea → Nuevo Doc | Drive 200 con JSON roto | bien | 'Google devolvió un enlace inesperado.', sin TaskLink | — | — |
| 550 | Avisos | admin · tarea → Nuevo Doc | Drive tarda 30 s / corta la conexión | fallo | a 15,3 s / 0,9 s 'Error inesperado. Inténtalo de nuevo.' (Logs: TimeoutError), no menciona Google (lib/google.ts createDriveFile) | baja | arreglado |
| 551 | Avisos | admin · tarea → Nuevo Doc | Servidor de tokens de Google 500/503 al renovar token caducado | fallo | 'Google ha rechazado la autorización. Vuelve a conectar tu cuenta.' ante una caída temporal (google.ts tokenRequest) | baja | arreglado |
| 552 | Avisos | admin · tarea → Nuevo Doc | Permiso revocado (invalid_grant) con token caducado | bien | 'Tu conexión con Google ha caducado. Vuelve a conectarla en «Mi perfil».', GoogleAccount borrada, log google.tokenRevoked | — | — |
| 553 | Avisos | admin · tarea → Nuevo Doc | Drive 401 con token aún en caché (revocado antes de caducar) | mejora | 'No se pudo crear el archivo…' dos veces; no invita a reconectar ni renueva (dura hasta 1 h) | baja | pendiente |
| 554 | Avisos | admin · salida del servidor y Logs | Buscar client secret, refresh token y access token de Google tras los fallos | bien | 0 coincidencias en server.log | — | — |
| 555 | Idiomas | admin EN · Integraciones→email | Prueba fallida con la interfaz en inglés | bien | 'The test email could not be sent. Greeting never received' (prefijo traducido) | — | — |
| 556 | Idiomas | Bob (EN) · Mi perfil→Avisos WhatsApp | Número sin prefijo, código erróneo y código con espacio | bien | 'Use the international format…', '…You have 4 attempts left.', 'Connected: +34600112233.' todo en inglés | — | — |
| 557 | Idiomas | instalación (navegador en-US) · /setup paso 1 | Código erróneo antes de elegir idioma | mejora | Paso 1 y su error salen en español; el selector solo aparece en el paso 2 (el manual lo dice) (setup.mjs, 375 px) | baja | arreglado (ronda 86) |
| 558 | Idiomas | instalación · /setup pasos 2-5 en inglés, 375 px | Texto visible y <html lang>/meta description tras elegir English; contraseña corta | mejora | Sin español visible y Continue desactivado con contraseña corta; pero <html lang=es> y meta 'Kanban ligero y generador de release notes.' siguen en español durante el asistente (setup.mjs) | baja | pendiente |
| 559 | Idiomas | instalación en inglés · datos de ejemplo | Proyecto, columnas y tareas sembradas | bien | 'Example project', Backlog/In progress/Next release/In production/Closed y tareas en inglés | — | — |
| 560 | Idiomas | admin EN · ~45 rutas a 375 px | Detector de español en texto y aria-label/title/placeholder/alt/meta, desbordes (incluye 404, proyecto inexistente, tokens malos, legales) | bien | Limpias salvo plantillas (fila aparte), opciones de dictado 'Español (…)' y texto de plantilla WhatsApp para copiar en Meta (ambos intencionados); sin scroll horizontal ni pageerror (sweep.mjs) | — | — |
| 561 | Idiomas | admin EN · Administración→Tipos y plantillas | Plantillas de proyecto incluidas, con la cuenta y la instalación en inglés | fallo | Nombres, descripciones y diálogo de edición (tipos, plantillas de descripción, subtareas) en español; reproducido dos veces (sweep.mjs, crawl.mjs, shot-375-_admin_templates.png); admin/templates/page.tsx:57 | media | arreglado |
| 562 | Idiomas | admin EN · tablero y diálogos a 1400 px | 15 botones/menús del tablero, 15 del diálogo de tarea, New user, borrar plantilla, notas, backups, logs, proyectos | bien | Sin español (crawl.mjs) | — | — |
| 563 | Idiomas | admin EN · Generate release y despliegue | Asistente de 2 pasos, despliegue, historial, fecha | bien | Inglés; 'Dec 22, 2026, 8:14 PM · Alex · 3 tasks', R1F1/R1C1, checklist en inglés | — | — |
| 564 | Idiomas | sin sesión EN · login y forgot-password | Contraseña mala y envío de recuperación | bien | Sin español (en3.mjs, em.mjs) | — | — |
| 565 | Idiomas | admin EN 375 px · New project con plantilla | Lista de plantillas y proyecto 'Trip 🚀' | bien | Diálogo y tablero en inglés (np.mjs); no comprobé los nombres en BD | — | — |
| 566 | Idiomas | admin EN · New user | Alta correcta y correo repetido en mayúsculas | bien | 'A user with that email already exists.'; sin español (em.mjs) | — | — |
| 567 | Idiomas | invitado · email de invitación y /reset | Asunto y cuerpo recibidos en el SMTP simulado; pantalla y contraseña corta | bien | 'You've been invited to Alex's Pizarro', 72 hours; pantalla limpia (em.mjs) | — | — |
| 568 | Idiomas | persona EN · email de recuperación | Cuerpo recibido | bien | 'Reset your Pizarro password', 30 minutes (em.mjs) | — | — |
| 569 | Idiomas | persona EN · emails de aviso | MENTION, ASSIGNED, COMMENT, REPLY, DUE_CHANGED a sin fecha, WAITING | bien | Los 6 en inglés, 'Mar 1, 2026 → No date', pie con baja (tests/db/zz-en.test.ts) | — | — |
| 570 | Idiomas | persona EN · resumen diario e informe semanal | Contadores (1) y (2 notices), PDF adjunto | bien | 'Your Pizarro daily summary (1)', 'Weekly report for “Proj”', PDF en inglés (zz-en.test.ts + pdftotext) | — | — |
| 571 | Idiomas | admin EN · Informe PDF del proyecto | Contenido del PDF del proyecto de ejemplo | bien | Cabeceras, tipos (Bug fix/Feature), fechas 'Jan 1, 2027 (in 10 d)', '2/3 · 67%' en inglés (rep.mjs + pdftotext) | — | — |
| 572 | Idiomas | admin EN · exportar release .md y .txt | Descarga de los dos | bien | 'Feature/Bug fix/Release checklist/Context for the AI', nombre release-2026-12-22-R1-Example_project.md (sh2.mjs) | — | — |
| 573 | Idiomas | admin EN · Logs→CSV | 50 filas buscando español | fallo | Única fila con español: 'Changed the type of “…” to “Corrección”' (ver fila de historial) | baja | arreglado |
| 574 | Idiomas | admin EN · tarea→History y Logs | Cambiar el tipo Feature→Bug fix en proyecto en inglés | fallo | 'Changed the type from “Funcionalidad” to “Corrección”' (dos aperturas; en Logs 3 tareas distintas); actions/tasks.ts:563 y :707 guardan el nombre crudo del tipo | baja | arreglado |
| 575 | Idiomas | API EN · 40 rutas GET/POST con cuerpo vacío o ids falsos | Mensajes de error y estados | bien | Errores en inglés ('Invalid data', 'Not found or no access.', 'The file could not be processed.'); POST /documents con {} da 500 en vez de 400 (api.mjs) | — | — |
| 576 | Idiomas | admin EN 375 px · Import tasks | JSON sin título, roto, [], fecha 31/02, tipo inexistente, 1 tarea | bien | '0 tasks detected · 1 can't be read', '1 task detected', 'Import 1 task', 'is not valid JSON' (imp.mjs) | — | — |
| 577 | Idiomas | admin EN · plurales 0/1/2 | 0 files, 0 members, 1 member, 1 card, 1 task, 2 tasks, 1 unread; revisión de claves con {n} | bien | Singular y plural correctos en pantalla (pl.mjs); claves de importación y de aplicar plantilla tienen rama de 1 en el código | — | — |
| 578 | Idiomas | persona ES y EN · fechas, números, porcentajes | Releases, almacenamiento, PDF | bien | ES '22 dic 2026, 20:14', '0 %'; EN 'Dec 22, 2026, 8:14 PM', '0%' (es.mjs, lib/format-size.ts usa Intl) | — | — |
| 579 | Idiomas | admin EN 375 px · tarea, nueva tarea, menú de rol, releases, almacenamiento | Recorte y salida de pantalla en inglés | bien | Capturas m-*.png revisadas: nada cortado; menú de 14 roles cabe (m375.mjs) | — | — |
| 580 | Idiomas | admin EN · Share outside y enlace público | Activar, rol de columna, Generate page, abrir sin sesión a 375 px, token alterado | bien | Página y diálogo en inglés, 'until January 21, 2027'; token alterado 'Not found' (sh6.mjs) | — | — |
| 581 | Idiomas | persona EN · baja de emails (token real) | Pantalla y confirmación | bien | 'Stop receiving these emails' → 'Done: you'll no longer receive…' a 375 px, sin español (un.mjs) | — | — |
| 582 | Idiomas | admin EN · errores en pantalla | Etiqueta repetida y sin conexión al mover columna | bien | 'A label with that name already exists.', 'Offline: not saved' (er.mjs) | — | — |
| 583 | Idiomas | admin EN · guías docs/guias/en (Telegram/WhatsApp) | Rutas de menú citadas frente a la app | fallo | La guía dice 'My profile → Notices → Notices on your phone' y '…WhatsApp notices'; la app dice 'Notifications', 'Notifications on your phone' (lab.mjs, i18n/en/mensajeria.ts:76; telegram.md:47, whatsapp.md:169) | baja | arreglado |
| 584 | Idiomas | admin EN · guías google-login/google-docs en | Ruta 'Integrations → Sign in with Google' | mejora | La tarjeta se titula '2. Google sign-in' (lab.mjs; google-login.md:22,63) | baja | pendiente |
| 585 | Idiomas | guías EN · límites | Topes Telegram 30/h, WhatsApp 10/h, pruebas 5/persona, 3/número, 10/admin | bien | Coinciden con messaging-core.ts:619,630 y actions/messaging.ts:251 | — | — |
| 586 | Compra | Cliente · web, 1280 px, español | Precio sin enlace de pago publicado | bien | web generada: «Próximamente» desactivado y nota de buena voluntad | — | — |
| 587 | Compra | Cliente · web, 375 px, español e inglés | Página de precios en móvil | bien | sin desplazamiento horizontal ni errores en los dos idiomas | — | — |
| 588 | Compra | Cliente · web con un enlace de pago ficticio | Botón «Comprar licencia» en español e inglés | bien | lleva al enlace; promete tarjeta y factura solo con enlace | — | — |
| 589 | Compra | Cliente · web, 16 páginas | Recorrer todos los enlaces internos y sus apartados | bien | 0 enlaces rotos | — | — |
| 590 | Compra | Cliente · web y licencia | Buscar a quién escribir para comprar, como dice la licencia (§10) | fallo | ninguna página de la web lleva un email de contacto y el botón está desactivado: hoy no se puede comprar | alta | decisión del dueño (enlace de pago o email) |
| 591 | Compra | Admin de una empresa · Administración → Licencia | Pulsar «Comprar licencia» con email de contacto de su instalación | fallo | abría un correo dirigido al propio comprador; ahora, el precio en getpizarro.com | alta | arreglado |
| 592 | Compra | Admin de una empresa · recordatorio de licencia | Pulsar «Comprar» en la franja | fallo | mismo destino equivocado; compra2.mjs | alta | arreglado |
| 593 | Compra | Visitante · /licencia y /presentacion | Enlace «Precio y compra en getpizarro.com» | fallo | iba a #precios y la web lo llama #precio: se quedaba arriba de la página; ahora la web no se genera si no coinciden | media | arreglado |
| 594 | Compra | Admin · Administración → Licencia | Registrar con ñ, «&», «<b>» y email mal escrito | bien | «El email no es válido.» y nada guardado; bien escrito, se registra y se ve tal cual | — | — |
| 595 | Compra | Admin · tablero | El recordatorio tras registrar la licencia | bien | deja de salir; en la propia pestaña Licencia tampoco sale | — | — |
| 596 | Compra | Admin · Administración → Licencia | Pulsar «Quitar registro» sin querer | mejora | borraba titular y factura sin preguntar; ahora pide confirmación | baja | arreglado |
| 597 | Compra | Cliente · /presentacion, 375 y 1280 px, inglés | Precio, frase de compra y soporte | bien | «€100 + VAT», «Sin soporte incluido» en web y licencia; sin desbordes | — | — |
| 598 | Revisión independiente | Usuario · tablero, rehacer | Rehacer el borrado de una tarea repetida intermedia de la serie | fallo | BD: deleteTask→deshacer→rehacer: skipped=1 y la tarea sigue (undo.ts, task.remove) | alta | arreglado |
| 599 | Revisión independiente | Usuario · tablero, selección múltiple | Rehacer un borrado en bloque con una repetida intermedia | fallo | BD: se borra la otra, la repetida queda; skipped=1 | alta | arreglado |
| 600 | Revisión independiente | Usuario · detalle de tarea | Borrador recuperado, salir antes de que cargue el detalle, volver y guardar tras cambio ajeno | fallo | Navegador: se pierde la descripción de la otra persona sin aviso; el borrador se reescribe sin base | alta | arreglado |
| 601 | Revisión independiente | Usuario · detalle de tarea | Control: borrador recuperado y guardar tras cambio ajeno (sin salida temprana) | bien | Navegador: aviso de conflicto y se conserva el texto ajeno |  | — |
| 602 | Revisión independiente | Usuario · detalle de tarea | Borrador de A y luego escribir en B (un solo hueco por proyecto) | mejora | Navegador: el de B sustituye al de A (ya pasaba antes) | media | arreglado (ronda 86) |
| 603 | Revisión independiente | Administración · copias | Dos adjuntos idénticos y se borra el primero durante la copia | fallo | syncBackup: el manifiesto queda sin ninguno, aunque el segundo sigue en disco | alta | arreglado |
| 604 | Revisión independiente | Administración · restaurar | El almacén deja de contestar con un error sin code (tiempo de espera de S3) | fallo | restoreFiles con destino simulado: no para; marca cada fichero como fallido | baja | arreglado |
| 605 | Revisión independiente | Administración · restaurar | Tests existentes de restauración y copias | bien | 10/10 BD y unitarias de backup-files |  | — |
| 606 | Revisión independiente | Usuario · tablero, deshacer | Entrada antigua sin campo left tras un cambio ajeno | mejora | BD: se aplica sin preguntar (como antes del arreglo), solo entradas anteriores a actualizar | baja | pendiente |
| 607 | Revisión independiente | Usuario · tablero, deshacer | Columna: tipo por defecto puesto a null sin entrada de deshacer (como al borrar el tipo) | mejora | BD (null simulado): dice «Otra persona ha cambiado esto» aunque fuera uno mismo | baja | pendiente |
| 608 | Revisión independiente | Usuario · tablero, deshacer | Deshacer, rehacer y deshacer columnas por la misma persona | bien | BD: sin preguntas en 9 pasos |  | — |
| 609 | Revisión independiente | Usuario · tablero, rehacer | Rehacer tras cambio ajeno en la columna | bien | BD: pide confirmación y no toca nada |  | — |
| 610 | Revisión independiente | Usuario · importar CSV | 12 variantes de comillas (dobles, a mitad de campo, multilínea, ; y tab, sin cerrar) | bien | parseCsv: solo da error con comillas abiertas sin cerrar |  | — |
| 611 | Revisión independiente | Instalador · get.sh | Caddyfile personalizado y dos actualizaciones que cambian el Caddyfile | mejora | get.sh con tarball: la segunda pisa Caddyfile.anterior y lo propio se pierde | baja | arreglado |
| 612 | Revisión independiente | Instalador · install.sh | Dominios: IP, nip.io, .lan, punto final | bien | IP rechazada; el resto se acepta |  | — |
| 613 | Revisión independiente | Instalador · install.sh | Aviso de «$»: comillas dobles, simples, $$ y \$ | bien | Avisa en dobles; calla en simples y $$; con \$ sin comillas también avisa |  | — |
| 614 | Revisión independiente | Arranque · migrador | Tests de migrador, subidas, releases y deshacer | bien | BD 93/93 en 5 ficheros (incluidos restauración); get-sh, copias e importación 100/100 |  | — |
| 615 | Revisión independiente | Usuario · release | Tipo general renombrado con el tablero abierto (sospecha, sin reproducir) | mejora | Lectura: actions/kinds.ts no publica a otros tableros; volver a generar repetiría el 409 hasta recargar | baja | arreglado |
| 616 | Repaso final | 2 miembros · tablero, deshacer repetida | A termina una semanal, B pasa la copia a «En curso», A deshace y rehace | bien | acción real en BD: deshacer pide confirmación («cambió 1 de estas tareas después»); sin confirmar, rehacer dice «No hay nada que rehacer» y no cambia nada | — | — |
| 617 | Repaso final | 2 miembros · tablero, rehacer repetida | A termina una diaria, deshace, B la termina, A rehace y confirma «Rehacer igualmente» | fallo | quedan 3 tarjetas: la de Hecho y DOS siguientes con la misma fecha (una sin recurrenceFromId), ambas diarias; el aviso no dice que se duplicará (2 de 2 veces) | media | arreglado |
| 618 | Repaso final | 2 miembros · tablero, deshacer columna terminada | A marca terminada una columna con una mensual del día 31, B la archiva, A deshace y rehace | bien | no nace ninguna copia, la tarjeta sigue archivada, la columna vuelve a no terminada | — | — |
| 619 | Repaso final | 2 miembros · tablero, deshacer en bloque | A termina 3 semanales, B borra la siguiente de una, A deshace y rehace | bien | deshacer devuelve las 3 y quita las 2 copias vivas; rehacer no resucita la serie que B borró; sin duplicados | — | — |
| 620 | Repaso final | 2 miembros · columnas, deshacer | A lleva «Hecho» al principio, B crea una columna y la coloca, A deshace y rehace | bien | deshacer devuelve «Hecho» al final y conserva la de B; rehacer la vuelve a poner primera; posiciones sin empates | — | — |
| 621 | Repaso final | 2 miembros · columnas, deshacer | A borra «En curso», la recupera, B mete una tarjeta en ella, A rehace el borrado | bien | la columna no se borra y la tarjeta de B sigue dentro | — | — |
| 622 | Repaso final | miembro · borrador de tarea nueva | columna elegida «Temporal», se borra la columna y se recarga; enlace externo mal escrito y subtarea sin añadir | bien | reabre con todo, la columna pasa a Backlog, no crea con el enlace inválido; al vaciarlo crea con descripción y subtarea | — | — |
| 623 | Repaso final | miembro · borrador de edición | título sin guardar; otra persona archiva la tarjeta, se recarga, la restaura y se vuelve a recargar | bien | archivada: no reabre ni avisa y el borrador se conserva; restaurada: reabre con el título escrito | — | — |
| 624 | Repaso final | miembro · borrador y cambio de proyecto | tarea nueva «Cada mes» día 31, cambiar a otro proyecto y volver | bien | en el otro proyecto no se abre; al volver reabre con Cada mes día 31 y se crea así | — | — |
| 625 | Repaso final | miembro · descripción, editor con barra | pegar HTML con <script> literal, tabla con «\|» y «<br>» como texto y bloque de código con ``` dentro; guardar, editar otra línea y guardar | bien | una tabla, el HTML queda como texto, valla de 4 acentos; el segundo guardado solo cambia la letra | — | — |
| 626 | Repaso final | miembro · descripción, editor con barra | títulos 2-6 como primer contenido de elementos de lista (también en lista dentro de cita): editar otra línea y guardar | fallo | la vista mostraba H2/H3/H4/H5 dentro de la lista; el editor los enseña como párrafos y al guardar quedan sin # (2 de 2); el H6 en la cita fuera de lista se conserva | media | arreglado |
| 627 | Repaso final | miembro · descripción, editor con barra | tabla y código dentro de cita, y tabla y cita con código dentro de un elemento de lista; editar otra línea y guardar | bien | misma estructura antes y después (tablas, PRE y citas en su sitio) | — | — |
| 628 | Repaso final | miembro · tablero con buscador puesto | soltar al final de una columna con tarjetas ocultas y de otra con todas ocultas; Ctrl+Z | bien | queda detrás de las ocultas en ambas; deshacer la devuelve a Backlog en su sitio | — | — |
| 629 | Repaso final | miembro · alta y detalle, coste con miles | alta «1.234,56»; en el detalle «1.234», « 12 345,6 € », «0,005», «-3», «12.345,6» y Guardar y cerrar con texto inválido | mejora | alta y 12.345,6 bien; «1.234» y «€» se rechazan con «debe ser un importe entre 0 y 9.999.999.999,99», que no dice el formato; Guardar y cerrar cierra y descarta lo inválido con solo el aviso | baja | pendiente |
| 630 | Repaso final | miembro · importar tarea por JSON | coste «1.234,56», «1,234.56», «2.000,5 €», «1.234», vacío, null, «0,00»; copiar 1234567,8 y pegarlo en otra | bien | miles bien leídos; «1.234» ambiguo no se aplica y sale en lo omitido; copiar y pegar conserva coste y horas | — | — |
| 631 | Repaso final | miembro · Generar release | dos regeneraciones («Cambiar tareas» quitando y volviendo a poner una) con un tipo propio «Mejora <rara> *ya*» y despliegue | fallo | selección, numeración M1-M2 y aviso de cambios bien; el encabezado del tipo no se escapa: «*ya*» sale en cursiva en la vista previa, el .md y la release guardada (los títulos sí se escapan) | baja | arreglado |
| 632 | Repaso final | 2 pestañas · adjunto mientras se archiva | subida retenida en la red, otra pestaña archiva la tarea, llega la subida; luego Deshacer | bien | rechaza con «La tarea está archivada. Restáurala para modificarla.», avisa del archivado, sin fila de adjunto; deshacer restaura la tarjeta | — | — |
| 633 | Repaso final | miembro · tablero 375 táctil | tarjeta con coste 9.999.999.999,99, urgente, fecha pasada y cliente de 108 caracteres sin espacios | bien | sin desborde; importe y distintivos dentro de la tarjeta, scrollWidth=375 | — | — |
| 634 | Repaso final | miembro · Generar release 375 | los dos pasos con un tipo de 48 letras sin espacios; llegar a «Marcar como desplegado» | bien | nada se sale de 375 px y el botón queda visible a y=618 de 667 | — | — |
| 635 | Repaso final | miembro · tablero 375x480 | menú «Opciones de columna» en pantalla baja, llegar a «Borrar columna» y cerrar con Escape | bien | el menú cabe (155-448 px), 8 opciones visibles, el foco vuelve al botón | — | — |
| 636 | Repaso final | miembro · selección 375x480 | seleccionar columna, «Mover a… Cerrado» con el desplegable y Deshacer desde la cabecera | bien | 2 movidas en orden, aviso dentro de la pantalla; deshacer las devuelve | — | — |
| 637 | Repaso final | miembro · teclado en el tablero | Enter sobre una tarjeta y Escape; Mayús+↓ y Alt+→ con dos seleccionadas | bien | el foco vuelve a la tarjeta; las dos pasan juntas en su orden, al final de la columna, y el foco sigue | — | — |
| 638 | Repaso final | miembro · teclado, «?» | abrir Atajos desde una tarjeta, 15 tabuladores y Escape | bien | el foco no sale del diálogo y vuelve a la tarjeta | — | — |
| 639 | Repaso final | miembro · teclado, tarea abierta | Alt+A desde el detalle abierto con Enter; dónde queda el foco, y Alt+Z | mejora | archiva y restaura bien, pero el foco cae en el documento: el siguiente Tab empieza en «Saltar al contenido» (2 de 2); no pasa a la tarjeta vecina | baja | pendiente |
| 640 | Repaso final | miembro · teclado, renombrar (F2) | Escape tras escribir, Enter con solo espacios, Enter con «» y <b> | bien | Escape y vacío no cambian nada; guarda el texto literal y el foco sigue en la tarjeta | — | — |
| 641 | Repaso final | miembro · teclado, duplicar | Alt+Mayús+D en una semanal con fecha y subtarea hecha | bien | copia detrás, sin repetición y con aviso que lo dice, subtarea sin marcar, foco en el original | — | — |
| 642 | Repaso final | miembro · Filtros 375 táctil | etiqueta de 51 letras sin espacios: abrir panel, filtrar, cambiar de columna y recargar | bien | sin desborde; los contadores de columna pasan a 0/1 y el filtro sigue tras recargar | — | — |
| 643 | Repaso final | miembro · tarea nueva y comentario 375 | crear con Ctrl+Enter desde el botón flotante, mencionar con «@Segu», Enter y Ctrl+Enter | bien | tarea creada con descripción, lista de menciones dentro de 375 px, comentario con la mención | — | — |
| 644 | Repaso final | miembro quitado · adjunto ya en caché | pide con su If-None-Match un adjunto que acababa de ver (antes 200) | bien | 404 «No encontrado», no 304 | — | — |
| 645 | Repaso final | miembro quitado · «Archivadas» abierta | lo quitan desde Ajustes mientras tiene la lista abierta y pulsa Restaurar | bien | «No encontrado o sin acceso.» y la tarea sigue archivada | — | — |
| 646 | Repaso final | miembro quitado · Generar release, paso 2 | pulsa «Marcar como desplegado» con el diálogo abierto de antes | bien | «No encontrado o sin acceso.», ninguna release; la pantalla pasa a «No tienes acceso a este proyecto» | — | — |
| 647 | Repaso final | miembro quitado · nota en Documentación abierta | sigue escribiendo tras quitarlo y pulsa «Listo» | bien | «No encontrado o sin acceso.», la nota no cambia y el texto nuevo queda en pantalla y en el borrador local | — | — |
| 648 | Repaso final | visitante · web compartida abierta | quitan del proyecto a quien generó el enlace y recarga | bien | la web sigue (el enlace es de la columna, como hasta ahora) y ofrece las mismas acciones | — | — |
| 649 | Repaso final | visitante · web compartida, enlace revocado | escribe un comentario mientras revocan el enlace y lo envía; luego se genera web nueva | bien | «Enlace no disponible», no se guarda el comentario; la dirección nueva es distinta | — | — |
| 650 | Repaso final | visitante · «Compartir fuera» apagado | pulsa «Marcar como hecha» en una web abierta antes de apagarlo en el proyecto | bien | página «Enlace caducado» y la tarea no se mueve | — | — |
| 651 | Repaso final | miembro · tarea abierta, proyecto borrado por otro | título y comentario a medias, otro borra el proyecto; Guardar y cerrar y enviar después | bien | el título ya estaba guardado antes del borrado; las acciones siguientes responden «No encontrado o sin acceso.» | — | — |
| 652 | Repaso final | admin · exportar e importar proyecto | descripción escrita con el editor (tabla con «\|», código con ``` dentro, cita con H4 y listas, HTML literal, subrayado, tachado) | bien | el texto importado es idéntico salvo el id del adjunto; el HTML pintado es el mismo | — | — |
| 653 | Repaso final | admin · exportar e importar proyecto | captura «captura ñ (1).png» pegada en la descripción | bien | id de adjunto nuevo en el enlace y la imagen carga (60 px) en original y copia | — | — |
| 654 | Repaso final | admin · exportar e importar proyecto | comentario con mención y código, subtareas hecha/sin hacer, coste 1.234,56, mensual día 31 y «bloqueada por» | bien | todo igual en la copia; bloqueo apunta a la tarea importada | — | — |
| 655 | Repaso final | admin · exportar e importar proyecto | enlace pegado en la descripción a otra tarea del mismo proyecto («…/p/<id>?task=<id>») | mejora | en la copia sigue apuntando a la tarea del proyecto original (en otra instalación no abriría nada); no lo avisa | baja | pendiente |
| 656 | Repaso final | admin · exportar e importar proyecto | tres notas de Documentación con el mismo nombre | bien | llegan las tres con su contenido y tamaño | — | — |
| 657 | Repaso final | admin · exportar «Todo el histórico» e importar | release con título «__init__ y *a* <b>», enlace con paréntesis y bloque de código | bien | release importada con contenido, número y título idénticos; tarjeta, enlace y descripción iguales | — | — |
| 658 | Repaso final | admin · exportar e importar | nota fijada con H3, tabla con «<y> \|» y bloque de código con líneas vacías dentro de lista | bien | contenido, nombre y fijado idénticos | — | — |
| 659 | Repaso final | miembro · Importar tareas, CSV | BOM, «;», cabeceras entrecomilladas, «""» y salto de línea dentro de campo, título de una sola comilla; columnas «cost» «1.234,56» y «estimatedHours» | mejora | comillas, saltos y etiquetas bien; coste y horas se descartan sin ningún aviso (el CSV no los admite) | baja | pendiente |
| 660 | Repaso final | miembro · copiar tarjetas como JSON a otro proyecto | descripción del editor con tabla, valla de 4 acentos, cita con H4, barra invertida y emoji familia; título con «» y comillas | bien | descripción y título idénticos en destino | — | — |
| 661 | Repaso final | admin EN · Plantillas de proyecto | editar una columna de la plantilla de serie «Events and travel» con «» y guardar | bien | aviso «Template updated», marca «modified» y botón Reset | — | — |
| 662 | Repaso final | admin EN · Plantillas de proyecto | «Restore built-in templates» tras borrar una, y «Reset» de otra renombrada «Casa mía» | bien | «1 template restored» y «Template reset»; vuelven los nombres ingleses | — | — |
| 663 | Repaso final | admin EN · New project | crear desde «Events and travel» después de editarla, borrarla y restaurarla | bien | 7 columnas y 7 tipos en inglés, sin el cambio antiguo ni texto en español | — | — |
| 664 | Repaso final | miembro EN · detalle, coste | escribir «1.234» en Cost | bien | aviso en inglés con formato inglés «0 and 9,999,999,999.99»; no cambia | — | — |
| 665 | Repaso final | miembro EN · tablero, deshacer | Ctrl+Z tras mover otra persona la misma tarjeta | bien | «Changes by other people… Segunda Persona changed this task afterwards. Undo anyway?», todo en inglés | — | — |
| 666 | Repaso final | miembro EN · tarea archivada por otro | enviar un comentario con el detalle abierto | bien | «The task is archived. Restore it to modify it.» | — | — |
| 667 | Repaso final | admin · Ajustes, máximo de comentarios | poner 1, comentar y enviar un segundo comentario | bien | «Esta tarea ya tiene el máximo de 1 comentario.», el texto sigue en la caja y no se guarda | — | — |
| 668 | Repaso final | admin · Ajustes, nombre de la organización | «Peña & <b>Hijos</b> "SL"» con emoji familia; mirar /login, manifest e icono | bien | sale literal en título y manifest, sin interpretar <b>; nombre bajo el icono recortado a 12 | — | — |
| 669 | Repaso final | admin · Ajustes, zona horaria | escribir «Europa/Madrid» (mal) y luego «America/Argentina/Buenos_Aires» | mejora | la mala solo deja «Guardar» apagado, sin decir por qué (2 de 2); la buena se guarda y persiste | baja | pendiente |
| 670 | Repaso final | admin · Usuarios, renombrar | renombrar a «Zoë O'Brien [QA] (x) *y*»; ver responsable, mención antigua y mencionar de nuevo | mejora | responsable y avisos bien, la mención antigua conserva el nombre de entonces; en la mención nueva se quitan los corchetes y «*y*» se pinta en cursiva (nombre muy raro) | baja | pendiente |
| 671 | Repaso final | admin · Usuarios, desactivar | desmarcar «Usuario activo» a la responsable de una tarjeta | bien | queda inactiva; la tarjeta y el detalle pasan a «Sin responsable» y ya no sale en el desplegable | — | — |
| 672 | Repaso final | miembro · teclado, Alt+D | escribir 28/02/2027 y luego 31/02/2027 en el panel de fecha y Enter | bien | la válida guarda con aviso y devuelve el foco; con la inexistente no cambia la fecha y el panel sigue abierto con el campo marcado por el navegador | — | — |
| 673 | Repaso final | miembro · teclado, Alt+M con selección | dos tarjetas marcadas con Espacio, Alt+M sobre una; Escape y Alt+M sobre otra | bien | solo cambia la tarjeta enfocada, como dicen los atajos, con «Asignada a ti»; el foco sigue | — | — |
| 674 | Repaso final | miembro · Archivadas 375 táctil | título de 120 letras sin espacios; abrir desde el menú y restaurar | bien | sin desborde; «Tarea restaurada en «Backlog»» | — | — |
| 675 | Repaso final | admin · Ajustes, Usuarios y Plantillas 375 | con nombre de organización con <b> y emoji y un usuario de nombre raro | bien | scrollWidth 375 y ningún botón o campo fuera en las tres páginas | — | — |
| 676 | Repaso final | admin · Logs, buscador | buscar «%», «_», «\», «Zoë», «zoe» y «Hijos</b>» | mejora | «%» y «_» se buscan literales (6 de 6 filas con «_»), sin error; «zoe» no encuentra «Zoë», al contrario que la búsqueda de Archivadas | baja | pendiente |
| 677 | Compilación definitiva | Miembro · editor con barra | Intro al final de un título dentro de una lista | bien | "- ## Alcance\n- nuevo\n- fin" | — | — |
| 678 | Compilación definitiva | Miembro · editor con barra | Partir por la mitad un título de lista: las dos mitades siguen siendo título | bien | "- ## Alc\n- ## ance\n- fin" | — | — |
| 679 | Compilación definitiva | Miembro · editor con barra | Sangrar con Tab un elemento bajo un título de lista | bien | "- ## Alcance\n - fin" | — | — |
| 680 | Compilación definitiva | Miembro · editor con barra | Ctrl+Z tras partir un título de lista y seguir escribiendo | bien | "- ## Alcance\n- fin!" | — | — |
| 681 | Compilación definitiva | Miembro · editor con barra | Lista numerada, cita, HTML y «<» juntos: solo cambia lo tocado | bien | "1. ### Uno\n2. dos!\n\n> - # Cita\n\n&lt;b>texto&lt;/b> y a < b" | — | — |
| 682 | Compilación definitiva | Admin · Licencia | «Quitar registro» pregunta con el nombre del titular; Cancelar lo conserva | bien | ¿Quitar el registro de la licencia? Se borran el titular (Empresa de prueba), la factura y el email anotados, y los administradores volverán a ver el recordatorio. Cancelar Quitar registro | — | — |
| 683 | Compilación definitiva | Admin · Licencia | Confirmar quita el registro y vuelve el formulario vacío | bien |  | — | — |
| 684 | Compilación definitiva | Miembro · dirección a mano | Entrar en Administración → Licencia y → Copias | bien | sin contenido de administración | — | — |
| 685 | Compilación definitiva | Miembro · API | Pedir tarjetas con ids inventados, vacíos y 5.000 seguidos | bien | ningún 5xx | — | — |
| 686 | Compilación definitiva | Miembro · detalle, 375 px | Título de lista de 136 letras sin espacios y tabla ancha | bien | sin desplazamiento de la página; elementos desbordados 7 | — | — |
| 687 | Compilación definitiva | Dos personas · la misma tarea abierta | A cambia el título: B lo ve sin recargar | bien | De A | — | — |
| 688 | Compilación definitiva | Dos personas · deshacer | A deshace su título cuando B ya lo cambió: pregunta y no lo pisa solo | bien | título: De B; Cambios de otras personas Segunda Persona cambió esta tarea después. ¿Deshacer igualmente? Cancelar Deshacer igualmente | — | — |
| 689 | Compilación definitiva | Todos · consola del navegador | Errores de JavaScript en todo el recorrido | bien | solo el 400 que responde el servidor a los ids inventados de la comprobación anterior | — | — |
| 690 | Documentación | dos miembros · subir documentos | 6 subidas simultáneas (3 y 3) con 198 documentos y tope 200, mismo nombre | bien | 201×2, 413×4 con «ya tiene el máximo de 200»; 200 filas y 2 ficheros en disco | — | — |
| 691 | Documentación | miembro · subir documento | nombre de 380 unidades con emojis ZWJ y tildes + .pdf, y corte justo en un par sustituto | bien | 119-120 caracteres, conserva .pdf/.md, sin sustituto suelto; Content-Disposition descodifica igual | — | — |
| 692 | Documentación | miembro · subir documento | sin extensión: «Acta» con tipo application/pdf y «Makefile» text/x-makefile | bien | PDF y se descarga «Acta.pdf»; Makefile OTHER | — | — |
| 693 | Documentación | miembro · subir documento | 0 bytes, solo espacios y solo el BOM de UTF-8 | bien | 400 «El archivo está vacío.»; 201 TEXT los otros dos | — | — |
| 694 | Documentación | miembro · límite por archivo | 1 MB exacto y 1 MB + 1 byte con máximo 1 MB en Documentación | bien | 201 (1048576 en disco) y 413 | — | — |
| 695 | Documentación | dos miembros y admin · cuota del proyecto | 1 MB con 1.000.000 B en la papelera: +48.577, +48.576 y +1 byte | bien | 413, 201, 413; suma exacta 1048576; el admin recibe el enlace a Ajustes | — | — |
| 696 | Documentación | miembro · subida lenta | proyecto borrado con el cuerpo a medias | bien | 404 project_gone, sin fichero | — | — |
| 697 | Documentación | miembro expulsado · subida lenta | expulsado con el cuerpo a medias (documento) | bien | 404 y sin fila | — | — |
| 698 | Documentación | miembro · subida lenta | la cuota baja con el cuerpo a medias, y conexión cortada a 100 KB | bien | 413 quota_project; corte: 0 ficheros nuevos y ningún error en Logs | — | — |
| 699 | Documentación | miembro · PNG/JPEG muy altos (captura de página entera) | 1000×18000 y 1400×18200 (18-25 MP, por debajo de 30 MP) como documento y como adjunto; 1000×16383 de control | fallo | 18000 px de alto: kind OTHER / isImage false, sin vista previa ni miniatura; 16383: IMAGE. Límite de WebP | baja | arreglado |
| 700 | Documentación | miembro · imágenes con metadatos raros | JPEG con EXIF orientación 6 y GPS, CMYK, PNG gris 16 bits, GIF animado, GIF 1×1 | bien | 400×800 ya girada, sin EXIF; las demás IMAGE; el animado queda en su primer fotograma | — | — |
| 701 | Documentación | miembro · adjuntos y documentos grandes | Range bytes=0-99, bytes=N- e If-Range en vídeo de 3 MB y PDF de 2 MB | mejora | siempre 200 con el fichero entero y sin Accept-Ranges: una descarga cortada no se reanuda (la exportación sí) | baja | decisión |
| 702 | Documentación | miembro, ajeno y anónimo · ETag de documentos | If-None-Match con W/, lista, * y distinto; con ?download=1; fichero que falta en disco | bien | 304/304/304/200; descarga siempre 200; ajeno 404, anónimo 401; falta: 404 y no 304 | — | — |
| 703 | Documentación | miembro · HEAD y descargas cortadas | 40 HEAD con ?download=1 y 30 GET abortados tras el primer trozo | bien | 0 descargas anotadas por HEAD y 0 descriptores abiertos en /proc | — | — |
| 704 | Documentación | miembro · visor de texto y CSV | cp1252 con € y —, UTF-16 LE/BE, UTF-16 con byte impar, BOM en JSON, ANSI, CR solo | bien | texto idéntico al original en el visor; el NUL pasa a «sin vista previa» | — | — |
| 705 | Documentación | miembro · visor de texto | «ñ» partida justo en el corte de la muestra (65535/65536), 1 MB exacto y 1 MB + 1 | bien | se ve FINAL y la ñ; 1048576 se ve, 1048577 «demasiado grande» | — | — |
| 706 | Documentación | miembro · visor de texto | UTF-8 de 80 KB con un solo byte suelto 0xF1 al final | mejora | todo el fichero se ve «vÃ¡lido Ã±»; un registro cortado por la mitad basta para ello | baja | decisión |
| 707 | Documentación | miembro · visor + «Nueva tarea» al lado | imagen con corchetes en el nombre, adjuntar el documento, crear en otra columna y volver a abrir | bien | tarea en cd3, enlace sin corchetes, adjunto «plano [v1] (final).webp» de 192 B; la 2ª apertura propone cd3 | — | — |
| 708 | Documentación | miembro · visor + «Nueva tarea» al lado | con título y subtarea escritos, pulsar la X del visor o «Enviar a la papelera» | fallo | se cierran los dos diálogos sin preguntar; 0 diálogos, 0 borradores en localStorage | media | arreglado |
| 709 | Documentación | miembro · visor + «Varias tareas» al lado | tres líneas escritas y X del visor | fallo | se cierra todo sin confirmar y se pierde lo escrito | media | arreglado |
| 710 | Documentación | dos miembros · visor + «Nueva tarea» | m2 borra la columna propuesta con el diálogo ya abierto | mejora | «La columna no existe.» en cada intento y la borrada sigue en la lista (en el tablero se cambia sola); al reabrir propone Entrada | baja | decisión |
| 711 | Documentación | miembro · visor + «Nueva tarea» | la última columna pasa a «Compartir fuera» entre dos aperturas | bien | antes cdy, después propone cd1 aunque lastColumnId siga en cdy | — | — |
| 712 | Documentación | miembro · visor + «Varias tareas» | tres líneas con una vacía y un emoji ZWJ, columna de la última tarea | bien | 3 tareas en cd2, la propuesta | — | — |
| 713 | Documentación | miembro · visor + «Nueva tarea» | adjuntar documento de 2 MB y cambiar a un proyecto con 1 MB por archivo | mejora | el archivo sigue en la lista sin aviso; se crea la tarea sin él y solo entonces sale el 413 | baja | arreglado |
| 714 | Documentación | miembro expulsado · visor abierto | quitado del proyecto y pulsa «Nueva tarea» | bien | no abre: «No encontrado o sin acceso.» | — | — |
| 715 | Documentación | móvil 375 px · Compartir → Pizarro | 2 archivos y un texto con emoji ZWJ y URL; Docs equipo → Privado → Docs → Privado y crear | bien | columnas cd2/cp2/cd2 según la última tarea de cada proyecto; tarea en Privado con los 2 adjuntos; bandeja vacía | — | — |
| 716 | Documentación | móvil · Compartir → Pizarro | vídeo de 2 MB; el proyecto propuesto admite 1 MB y el otro 20: elegir el otro | fallo | el archivo se quita al abrir («pesa 1,9 MB, máx. 1 MB») y no vuelve al pasar a Privado (20 MB): 0 archivos, dos veces | baja | arreglado |
| 717 | Documentación | móvil sin sesión · Compartir → Pizarro | foto de 400 KB con texto; después, iniciar sesión | fallo | «No ha llegado nada que compartir.»: se pierden foto y texto sin decir por qué; con 3 KB sí avisa | baja | arreglado |
| 718 | Documentación | móvil · Compartir → Pizarro | 12 archivos en un envío | bien | 10 adjuntos y aviso «2 no se han incluido» | — | — |
| 719 | Documentación | móvil · Compartir → Pizarro | nombres ../../etc/pass:wd y dos IMG_1.jpg que no son imagen | bien | «.._.._etc_pass_wd» y los dos IMG_1.jpg conservados | — | — |
| 720 | Documentación | móvil · Compartir → Pizarro | texto con Markdown, <b>, listas, #etiqueta, ruta de Windows y URL con paréntesis y * | bien | la descripción guardada es el mismo texto (con CRLF del multipart) | — | — |
| 721 | Documentación | móvil · Compartir → Pizarro | 4 envíos sin usar (tope 3) y uno con 31 minutos | bien | el más antiguo y el caducado dicen «ya no está disponible»; la carpeta caducada se borra | — | — |
| 722 | Documentación | móvil · /api/share | 21 MB, solo un fichero vacío, 23 envíos en un minuto, sin Sec-Fetch y cross-site | bien | too_big, empty, rate; 403 y 403 | — | — |
| 723 | Documentación | persona sin proyectos · Compartir → Pizarro | archivo y texto | bien | «Todavía no tienes acceso a ningún proyecto.» | — | — |
| 724 | Documentación | miembro · visor + «Nueva tarea» sin red | primera apertura sin red, y segunda con las opciones ya pedidas; adjuntar y crear sin red y repetir con red | bien | 1ª: aviso y no abre; 2ª: abre, «Sin conexión…» al adjuntar y al crear, título conservado; con red, 1 sola tarea y el visor sigue | — | — |
| 725 | Documentación | miembro · visor + «Nueva tarea» | doble clic en el «+» de al lado | bien | un solo diálogo a la derecha (2 en total) | — | — |
| 726 | Documentación | dos miembros · visor | m2 manda a la papelera el documento y m1 pulsa «Fijar» con una tarea a medias | bien | «No encontrado o sin acceso.»; los dos diálogos siguen y no se pierde el título | — | — |
| 727 | Documentación | miembro · subir 4 archivos y pasar al Tablero | uno de más de 1 MB y uno vacío entre dos buenos; y solo el que falla | fallo | en el Tablero solo sale «2 documentos subidos» (o nada si solo falla): los rechazados no se dicen en ningún sitio | baja | arreglado |
| 728 | Documentación | miembro · recargar con subidas en marcha | 4 archivos en cola y F5 a los 200 ms | mejora | sin aviso del navegador; 0 de 4 subidos y la lista de pendientes desaparece | baja | decisión |
| 729 | Documentación | miembro · subir sin red en Documentación | un archivo con la red cortada | mejora | «No se pudo subir el archivo.», sin decir que no hay conexión ni botón de reintentar (los adjuntos sí dicen «Sin conexión») | baja | decisión |
| 730 | Documentación | miembro · nota con cambios de hace un segundo + «Nueva tarea» | escribir «versión DOS» y pulsar «Adjuntar» antes del autoguardado | fallo | el adjunto lleva «versión uno»; la nota guardada, «versión DOS» | baja | arreglado |
| 731 | Documentación | miembro · nota | cerrar el visor con Escape 0 s después de escribir un emoji ZWJ | bien | guardada la versión TRES con el emoji, v3 | — | — |
| 732 | Documentación | dos miembros · nota | m1 la renombra «A mano / v2.» mientras m2 cambia la primera línea | bien | queda «A mano _ v2»; noteAutoName false y el guardado de m2 no la renombra | — | — |
| 733 | Documentación | dos miembros · nota en conflicto y en la papelera | «Quedarme con la mía» con la nota ya en la papelera; restaurar y abrir | bien | aviso, borrador local con base 5 y, al restaurar, recupera y guarda «cuerpo m1» | — | — |
| 734 | Documentación | miembro · buscador de Documentación | nota con las tildes descompuestas (NFD, pegada desde un Mac) y otra igual en NFC; 9 palabras en las dos formas | fallo | «reunión», «reunion», «muñoz», «camion»… no encuentran la nota NFD; los nombres sí | baja | arreglado |
| 735 | Documentación | miembro · buscador de Documentación | %, _, \\ruta, 7x000, ß, İ, NFD en nombres, 300 letras y comillas SQL | bien | comodines literales («7x000» y «'; drop» nada, «50%» Precios), «ano nuevo» encuentra el nombre NFD | — | — |
| 736 | Documentación | miembro · buscador con una nota abierta | buscar «comité», quitar esa palabra de la nota y cerrar | mejora | la nota sigue en los resultados hasta tocar el buscador | baja | decisión |
| 737 | Documentación | dos miembros · Notas generales | fijan tres notas alternándose; papelera de la del medio y Deshacer | bien | orden Precios, Ruso, Actas; vuelve a su sitio y el foco pasa a la siguiente | — | — |
| 738 | Documentación | miembro · visor HTML | enlaces a un nombre NFD, a uno repetido, a uno en la papelera, a //host y java\\nscript:; meta refresh, @import, ontoggle y formulario | bien | NFD→su id con #x, repetido→el más nuevo, papelera→apagado; 0 peticiones a example.com, ontoggle no corre | — | — |
| 739 | Documentación | miembro · visor HTML | página en Shift_JIS declarada en <meta> | bien | se lee 日本語 | — | — |
| 740 | Documentación | miembro · visor Markdown | guía .md con [otra](otra.md), [x](./otra.md#a) e ![foto](foto.png), los tres en la misma Documentación | mejora | el enlace abre /p/pdoc/otra.md «La página no existe» y la imagen queda en «[imagen: foto]»; en un HTML los mismos enlaces sí funcionan | baja | decisión |
| 741 | Documentación | miembro · detalle, dos capturas sin red | pegar dos, cerrar el detalle con Escape y volver la red | bien | reintento solo, «2 capturas adjuntadas», 2 adjuntos sin repetir | — | — |
| 742 | Documentación | dos miembros · captura retenida | la tarea se borra, o se expulsa a la persona, antes de volver la red | bien | «No encontrado o sin acceso.» una vez, sin bucle; 0 adjuntos | — | — |
| 743 | Documentación | miembro · pegar PDF y captura juntos sin red | pegado mixto | mejora | la captura se retiene y sube sola; el PDF se pierde con el mismo «Sin conexión», sin decir cuál | baja | decisión |
| 744 | Documentación | miembro · captura cuya respuesta se pierde | el servidor la guarda y la conexión se corta antes de contestar | bien | 2 envíos con la misma clave, 1 adjunto | — | — |
| 745 | Documentación | miembro · captura retenida | la cuota se llena antes de volver la red | bien | 413 con el aviso de cuota y 0 adjuntos | — | — |
| 746 | Documentación | dos miembros · disco lleno | 4 subidas de 2 MB a la vez (2 documentos y 2 adjuntos) con 5 MB libres en un tmpfs | bien | 201×2, 507×2 disk_full; 2 filas y 2 ficheros, ningún .tmp | — | — |
| 747 | Documentación | móvil y miembro · disco lleno | Compartir → Pizarro de 2 MB, archivo de 6 MB y nota con 1,2 MB libres | bien | error=failed sin restos en shared/; 507 antes de leer; la nota se guarda; Administración avisa «quedan 1,2 MB» | — | — |
| 748 | Documentación | dos miembros · cuota total del servidor 1 MB | 4×400 KB a la vez: documentos y adjuntos en dos proyectos (uno privado), dos tandas | bien | 201×2 y 413×2 quota_total; suma 800.000 B las dos veces; Administración dice que la fija la variable | — | — |
| 749 | Documentación | miembro · nota en el límite | 200.001 unidades con emoji al final y 200.000 exactas | bien | «supera el máximo de 200.000»; con 200.000 guarda 200.002 B, 199.999 caracteres | — | — |
| 750 | Documentación | dos miembros · papelera de Documentación | m2 restaura (o borra) el mismo documento que m1 aún tiene en pantalla: en la lista, en «Ver» y en el visor | mejora | «No encontrado o sin acceso.» y la fila o el visor viejos siguen ahí hasta recargar; parece que se ha perdido el acceso | baja | decisión |
| 751 | Documentación | dos miembros · Deshacer | m1 envía a la papelera, m2 lo borra definitivamente, m1 pulsa Deshacer | bien | aviso de no encontrado; sin fila y sin fichero | — | — |
| 752 | Documentación | miembro · tope de 200 documentos | restaurar uno con 200, soltar un archivo sobre la página con los botones apagados | bien | «ya tiene el máximo…» en los dos casos y sigue en la papelera | — | — |
| 753 | Documentación | admin · Ajustes → Vaciar la papelera de documentación | con la confirmación abierta entra otro documento; y otra vez, sale uno restaurado | bien | «El contenido ha cambiado; revisa y confirma de nuevo» y no borra nada; la 2ª borra 1 (98 KB) y conserva el restaurado con su fichero | — | — |
| 754 | Documentación | admin y miembro · Los 20 ficheros más grandes | borrar un documento que el miembro tiene abierto con «Nueva tarea» al lado, y adjuntarlo | bien | «No se pudo descargar el documento.»; los dos diálogos siguen | — | — |
| 755 | Documentación | admin · Administración → Almacenamiento | 3 MB de adjunto, 0,7 MB de documentos, papelera y un proyecto privado ajeno | bien | 2,9 MB, 1,5 MB, 98 KB; el ajeno sale como «Proyecto privado» sin nombre | — | — |
| 756 | Documentación | admin · Ajustes → cuota del proyecto | 0, 1.5, 10000001, 1e3 y vacío | bien | «Guardar» apagado en los inválidos; 1e3 guarda 1000 | — | — |
| 757 | Documentación | admin · Compartir → Pizarro | último proyecto visitado fuera de su lista; se borra antes de crear; elegir otro y crear | bien | propone «Segunda» (última columna); aviso, conserva título y archivo; creada en el otro con 1 adjunto | — | — |
| 758 | Documentación | móvil 375 px · «Nueva tarea o captura» desde el visor | Archivo y Cámara con Chrome Android 131, 130 e iOS; dos archivos | bien | accept octet-stream / vacío / vacío; cámara image/* con capture=environment; botones de 56 px; sin desborde; 2 archivos en cada uno | — | — |
| 759 | Documentación | miembro · tablero, pareja detalle + «Nueva tarea» | cerrar el de la izquierda con el derecho a medias | bien | queda el derecho con «derecha a medias» (en Documentación se pierde) | — | — |
| 760 | Documentación | miembro · Google simulado | token caducado, renovación, segunda creación y dos creaciones a la vez | bien | renueva y guarda el token; 4 enlaces SHARED | — | — |
| 761 | Documentación | miembro · Google simulado | 401 con el token aún sin caducar (permiso retirado en Google), dos intentos | fallo | «No se pudo crear el archivo en Google Drive.» las dos veces; ni renueva ni pide reconectar, la conexión sigue | baja | arreglado |
| 762 | Documentación | miembro · Google simulado | 403, invalid_grant, 200 sin JSON y red caída | bien | mensaje propio en cada caso; invalid_grant borra la conexión y pide conectar; ningún enlace a medias | — | — |
| 763 | Cuentas y accesos | 2 administradores · Tipos generales | cada uno borra uno distinto de los dos últimos, sin tareas, con la lista abierta | fallo | quedan 0 generales; el proyecto nuevo nace con 0 tipos y crear tarea da «El tipo de tarea no existe.» y navegador b1b | media | arreglado |
| 764 | Cuentas y accesos | administrador · Ajustes, tipos del proyecto | ocultar los 3 generales y borrar el único tipo propio | fallo | «Tipo borrado», quedan 0 tipos; en el tablero «Crear tarea» da «No encontrado o sin acceso.» | media | arreglado |
| 765 | Cuentas y accesos | 2 administradores · campos opcionales y columnas | apagar Coste a la vez que otro pone rol Presupuesto (12 veces) | fallo | 3 de 12 y 2 de 12: columna Presupuesto con Coste apagado, los dos «ok» | baja | arreglado |
| 766 | Cuentas y accesos | 2 administradores · Ajustes, General | B cambia el nombre; A, con la página abierta, guarda la descripción | fallo | vuelve el nombre viejo, los dos «Proyecto actualizado» | media | arreglado |
| 767 | Cuentas y accesos | administrador · Proyectos en los que trabajo | mismo envío dos veces a la vez, y formulario viejo tras añadir otro admin un proyecto | fallo | una petición da «Los datos han cambiado…» y se pierde el proyecto añadido (quedan 0 y 2, falta 1) | baja | arreglado |
| 768 | Cuentas y accesos | miembro que asciende a administrador | con una petición de acceso pendiente | fallo | la petición sigue (filas 1, insignia 1) aunque ya ve el proyecto | baja | arreglado |
| 769 | Cuentas y accesos | administrador · pasar proyecto a privado | persona de columna que pierde el acceso; crear tarea en esa columna | bien | la columna conserva la persona pero la tarea nueva no se le asigna | — | — |
| 770 | Cuentas y accesos | cuenta · contraseña | seguridad, en privado | fallo | seguridad, en privado | alta | arreglado |
| 771 | Cuentas y accesos | cuenta forzada a cambiar clave | elegir la nueva a la vez que otro admin la desactiva (0/100/200/300 ms) | bien | cuenta inactiva; al reactivarla la sesión no vive | — | — |
| 772 | Cuentas y accesos | administrador · Usuarios | forzar cambio de contraseña de una cuenta desactivada y usar el enlace | fallo | responde ok y da un enlace; al usarlo «El enlace no es válido o ha caducado.» | baja | arreglado |
| 773 | Cuentas y accesos | persona con dos pasos · códigos de recuperación | regenerarlos en dos pestañas a la vez (25 veces) | fallo | 24 de 25 dejan más de 10 códigos válidos (20) | baja | arreglado |
| 774 | Cuentas y accesos | 2 administradores · invitación | generar a la vez el enlace de la misma persona (10 veces) | fallo | 2 enlaces vivos en 9 de 10 y en 10 de 10 | baja | arreglado |
| 775 | Cuentas y accesos | 2 administradores · Usuarios | alta a la vez del mismo email con mayúsculas y espacio; invitación doble a proyecto | mejora | 1 cuenta y 1 miembro; al segundo le sale «Los datos han cambiado…» y no «Ya existe un usuario con ese email.» | baja | arreglado |
| 776 | Cuentas y accesos | administrador e invitado | borrar la cuenta mientras acepta la invitación (0/50/120/200 ms) | bien | existe=0 en las 4 | — | — |
| 777 | Cuentas y accesos | miembro y administrador · privado de dos | uno sale a la vez que desactivan al otro (8 veces) | mejora | 8 de 8 sin nadie activo; en fila pasa igual (salir y luego desactivar), sin aviso | baja | decisión |
| 778 | Cuentas y accesos | 2 administradores · Usuarios | quitar el rol a uno a la vez que otro le marca un proyecto (12 veces) | bien | 8-9 quedan con la elección guardada, pero ve 0 proyectos | — | — |
| 779 | Cuentas y accesos | acceso · inicio de sesión | seguridad, en privado | fallo | seguridad, en privado | alta | arreglado |
| 780 | Cuentas y accesos | acceso · segundo paso | seguridad, en privado | fallo | seguridad, en privado | media | arreglado |
| 781 | Cuentas y accesos | 2 miembros · columnas | mismo papel único en dos columnas a la vez (NEXT_RELEASE e IN_PRODUCTION, 12 veces cada uno) | bien | 0 duplicados; el segundo recibe error | — | — |
| 782 | Cuentas y accesos | miembro · etiquetas | «Café» en NFC, en NFD y con U+200B | fallo | se crean las tres, idénticas a la vista | baja | arreglado |
| 783 | Cuentas y accesos | 2 miembros · etiquetas | renombrar a una existente; dos renombrados y dos altas a la vez con el mismo nombre | bien | «Ya existe una etiqueta con ese nombre.»; queda 1 | — | — |
| 784 | Cuentas y accesos | miembro · etiquetas (1300 y 375 px) | Editar, escribir otro nombre, Cancelar, volver a Editar y Guardar | fallo | sale el texto descartado y al guardar la etiqueta «Buena» pasa a «Descartado» | baja | arreglado |
| 785 | Cuentas y accesos | miembro · etiquetas | editar una que otro borró y crear una ya fuera del proyecto, con la página abierta | bien | «No encontrado o sin acceso.» en las dos, 0 filas | — | — |
| 786 | Cuentas y accesos | administrador · borrar proyecto | nombre guardado en NFD («Campaña otoño» de macOS) y se teclea normal | fallo | «El nombre no coincide.»; con el NFD exacto, ok | baja | arreglado |
| 787 | Cuentas y accesos | 2 administradores · textos legales | guardar a la vez con la misma versión (10 veces) | fallo | 10 de 10 los dos «guardado»; se pierde o se mezcla uno | baja | arreglado |
| 788 | Cuentas y accesos | 2 administradores · ajustes de la instalación | guardar a la vez nombre, idioma y zona con la misma versión (10 veces) | fallo | 10 de 10 los dos «guardado», queda uno | baja | arreglado |
| 789 | Cuentas y accesos | 2 administradores · ajustes de la instalación | uno guarda y el otro después con la página vieja | bien | al segundo «Otra persona ha cambiado esto…», su texto sigue escrito y queda «Org de A» | — | — |
| 790 | Cuentas y accesos | 2 administradores · licencia | registrar licencia a la vez que se declara uso personal (15 veces) | fallo | 15 de 15 quedan los dos estados, que se excluyen | baja | arreglado |
| 791 | Cuentas y accesos | 2 administradores · plantillas de proyecto | guardar tras restablecerla otro, guardar una borrada y crear proyecto con ella | bien | «Otra persona ha cambiado esto…», «No encontrado o sin acceso.», «La plantilla ya no existe.» | — | — |
| 792 | Cuentas y accesos | 2 administradores · plantillas de proyecto | recuperar las de serie a la vez | bien | 1 restaurada, 1 copia | — | — |
| 793 | Cuentas y accesos | 2 administradores · Tipos generales | B escribe la descripción; A, con el formulario viejo, cambia el color | fallo | la descripción vuelve a «v1», sin aviso | media | arreglado |
| 794 | Cuentas y accesos | 2 administradores · Tipos generales | borrado cruzado: cada uno borra uno pasando sus tareas al otro | bien | uno ok, otro error; la tarea sigue y queda 1 tipo | — | — |
| 795 | Cuentas y accesos | 2 miembros · plantillas de release del proyecto | A renombra con el formulario viejo tras cambiar B el contenido | fallo | el contenido vuelve a «c» | baja | arreglado |
| 796 | Cuentas y accesos | 2 miembros · plantillas de release del proyecto | mover dos a la vez | bien | posiciones 1024/2048/3072 sin repetir | — | — |
| 797 | Cuentas y accesos | persona · segundo paso | mismo código de recuperación y mismo código de la app en dos ventanas a la vez (6 y 6) | bien | 1 sesión en las 12 | — | — |
| 798 | Cuentas y accesos | persona · alta de la app de autenticación | dos pestañas con QR distintos: confirmar la primera y luego la segunda | bien | primera «Código incorrecto o caducado.», segunda ok | — | — |
| 799 | Cuentas y accesos | 2 personas · cambio de email | confirman a la vez la misma dirección nueva (6 veces) | fallo | 1 ok; al otro «Recarga e inténtalo de nuevo», pero su enlace ya está gastado | baja | arreglado |
| 800 | Cuentas y accesos | persona y administrador · cambio de email | confirma el suyo a la vez que el admin le pone otro (6 veces) | fallo | los dos «ok» y queda el de la persona 6 de 6 | baja | arreglado |
| 801 | Cuentas y accesos | administrador · cambio de email | cambiarlo con un enlace de confirmación pendiente y usar luego el enlace | bien | «El enlace no es válido o ha caducado.» | — | — |
| 802 | Cuentas y accesos | persona · acceso con Google (simulado) | dos cuentas de Google con el mismo email a la vez; email cambiado en Google; email que ahora es de otra cuenta | bien | entra solo una (sub s1); luego siempre en su propia cuenta | — | — |
| 803 | Cuentas y accesos | administrador · acceso con Google (simulado) | desactivar, desvincular, volver a entrar y permitir | bien | null, relink_blocked y entra tras permitir | — | — |
| 804 | Cuentas y accesos | persona · restablecer contraseña | mismo enlace en dos ventanas a la vez con claves distintas (6 veces) | bien | vale una y es la guardada; la otra «El enlace no es válido…» | — | — |
| 805 | Cuentas y accesos | administrador y miembro · borrar proyecto | borrar a la vez que otro crea una tarea (8) y borrar dos veces a la vez (5) | bien | 0 tareas sueltas; el segundo recibe error | — | — |
| 806 | Cuentas y accesos | 2 administradores · borrar proyecto | confirmar con el nombre que tenía antes de que otro lo cambiara | bien | «El nombre no coincide.» | — | — |
| 807 | Cuentas y accesos | 2 administradores · pasar a privado | a la vez, un admin que pierde el acceso se asigna una tarea (12 veces) | fallo | 8, 7 y 7 de 12: asignada a quien ya no ve el proyecto | media | arreglado |
| 808 | Cuentas y accesos | 2 administradores · pasar a privado | a la vez otro aprueba una petición de acceso (12 veces) | bien | 12 de 12 la persona entra y no quedan peticiones | — | — |
| 809 | Cuentas y accesos | administrador y miembro · Miembros | quitar a alguien a la vez que otro le asigna una tarea (12 veces) | fallo | 6 y 5 de 12: asignada a quien ya no está | media | arreglado |
| 810 | Cuentas y accesos | miembro · límite de tarjetas de columna | 0, 1, 999, 1000, -1, 1,5, NaN, vacío y texto | bien | solo 1, 999 y vacío; el resto con mensaje | — | — |
| 811 | Cuentas y accesos | administrador · límites de adjuntos | 0, 1 000 000, 1,5, NaN | bien | «El mínimo es 1 MB.», «El máximo es 100 MB.», «Tamaño no válido.» | — | — |
| 812 | Cuentas y accesos | administrador y miembro · campos opcionales | apagar los cinco con datos, editar el coste con el detalle abierto, duplicar y volver a encender | bien | «El campo «coste» no está activado…»; 1234,56 y «Peña & Hijos» se conservan | — | — |
| 813 | Cuentas y accesos | 2 administradores · campos opcionales | A enciende Coste; B, con la página vieja, enciende Prioridad | fallo | queda solo Prioridad, los dos «Proyecto actualizado» | media | arreglado |
| 814 | Cuentas y accesos | 2 personas · entregables | una mueve la fecha en el calendario; otra corrige el nombre con el formulario viejo | fallo | la fecha vuelve de 15-04 a 01-03 | media | arreglado |
| 815 | Cuentas y accesos | 2 administradores | uno quita el rol al otro a la vez que ese lo desactiva o lo borra (4 y 4) | bien | siempre queda 1; «Debe quedar al menos un administrador activo.» | — | — |
| 816 | Cuentas y accesos | administrador · Usuarios | quitar el rol y borrar a la persona de una columna con plazo de 3 días | bien | la tarea nueva sale sin responsable ni fecha | — | — |
| 817 | Cuentas y accesos | administrador y miembro | borrar una cuenta a la vez que otro le asigna su tarea, con un comentario suyo | bien | responsable y creador vacíos, 1 comentario | — | — |
| 818 | Cuentas y accesos | administrador · nuevo usuario | nombres «Pizarro» con U+200B y con і cirílica, U+202E, vacío invisible, 81 letras, emoji; 7 emails raros | bien | reservado, obligatorio y máximo 80; emails malos «Email no válido.» | — | — |
| 819 | Cuentas y accesos | administrador degradado · Nuevo usuario y Ajustes | le quitan el rol con el formulario abierto y lo envía | bien | «No tienes permiso para esta acción.», 0 cambios, lo escrito sigue | — | — |
| 820 | Cuentas y accesos | administrador · Nuevo usuario | le cierran la sesión con el formulario escrito | bien | «Sesión caducada» con «Iniciar sesión» y el texto sigue | — | — |
| 821 | Cuentas y accesos | persona · formularios | Enter mantenido y doble clic en Nuevo proyecto, Entregable, Usuario, Etiqueta y Tipo | bien | 1 fila en cada uno | — | — |
| 822 | Cuentas y accesos | administrador · Logs, CSV | usuario «=HYPERLINK(…)», proyecto «+1+1\|@SUM(A1)» y etiqueta «=cmd\|…» | bien | celdas con apóstrofo delante, 0 peligrosas; miembro 403 | — | — |
| 823 | Cuentas y accesos | administrador · Logs, filtros a mano | 30 de febrero, periodo al revés, cursor malo, NUL y texto de 3000 | bien | página 200 sin error; CSV 400 con fechas malas | — | — |
| 824 | Cuentas y accesos | anónimo · acceso | 8 fallos alternando mayúsculas en el email y luego la buena | bien | bloqueo al 7.º, la buena también; otra cuenta desde la misma conexión entra | — | — |
| 825 | Cuentas y accesos | persona · cambiar contraseña | 19 emojis (76 bytes) y 18 (72), enlace anterior y confirmar en dos ventanas a la vez | bien | 76 rechazada; el enlace viejo no vale; vale 1 de 2; entra con los 18 | — | — |
| 826 | Cuentas y accesos | persona · cambiar email | pedirlo con mayúsculas, abrir el enlace con la cuenta desactivada y confirmar en dos ventanas | bien | guardado en minúsculas; desactivada «Enlace no válido»; segunda ventana avisa | — | — |
| 827 | Cuentas y accesos | persona · avisos por email | dos ventanas: apaga menciones en una y enciende asignaciones en la vieja | fallo | vuelven a encenderse las menciones (false→true) sin aviso | baja | arreglado |
| 828 | Cuentas y accesos | persona · sesiones | cerrar las demás y guardar el perfil en la cerrada | bien | queda 1; la otra «Sesión caducada» y el texto sigue | — | — |
| 829 | Cuentas y accesos | 2 administradores · aviso de versión nueva | uno lo oculta; el otro recarga; un miembro mira | bien | 1 y 1, luego 0; miembro 0 | — | — |
| 830 | Cuentas y accesos | administrador · proyecto que otro pasa a privado | guarda el nombre con los ajustes abiertos; recarga; Administración → Proyectos | bien | «No encontrado o sin acceso.», «No tienes acceso», no sale en la lista | — | — |
| 831 | Calendario y fechas | 2 admins · Ajustes → Entregables y Calendario | A tiene Ajustes abierto con la fecha vieja; B mueve el entregable al 20-02 en el calendario; A guarda solo nombre/descripción | fallo | queda 10-01-2027: el cambio de B se pierde sin aviso (updateDeliverable manda siempre los 3 campos; fechas1 test 1, 2 pasadas) | media | arreglado |
| 832 | Calendario y fechas | admin · entregable borrado y deshacer | A pasa una tarea de D1 a D2; B borra D1; A deshace y rehace | bien | deshacer deja deliverableId null sin error; rehacer vuelve a D2 (fechas1 test 4) | — | — |
| 833 | Calendario y fechas | admin · campo Fecha de inicio desactivado | tarea 10→15 ene; se desactiva el campo; mover límite al 5 ene; reactivar el campo; límite 6 ene; renombrar | bien | con el campo oculto se guarda 05; al reactivarlo «La fecha de inicio no puede ser posterior…» y renombrar sigue funcionando (fechas1 test 3) | — | — |
| 834 | Calendario y fechas | admin · columna Esperando, deshacer | tarea que lleva 10 días esperando y ya avisada: moverla por error a Hecho y Ctrl+Z | fallo | vuelve con columnEnteredAt = ahora (0 días) y waitingNotifiedAt null: la tarjeta deja de decir «10 días» y a los 3 días manda otro recordatorio (fechas1 test 5, 2 pasadas) | media | arreglado |
| 835 | Calendario y fechas | admin · columna Esperando, borrar y deshacer | borrar una tarea que lleva 10 días esperando y Ctrl+Z | fallo | la espera vuelve a 0 días (misma causa: columnEnteredAt no está en la instantánea; fechas1 5d) | baja | arreglado |
| 836 | Calendario y fechas | admin · columna Esperando, archivar y deshacer | archivar una tarea que lleva 10 días esperando y Ctrl+Z | bien | columnEnteredAt conserva los 10 días (fechas1 5c) | — | — |
| 837 | Calendario y fechas | planificador · informe semanal | 3 pasadas simultáneas el lunes 08:01 de Madrid; otra a las 11:01; cambiar a domingo (6 días) y luego a martes (2 días) | bien | envía 0+0+1, 1 solo email; 11:01 → 0; domingo → 1; martes → 0 (fechas1 test 6) | — | — |
| 838 | Calendario y fechas | planificador · resumen diario | tarea terminada y vuelta a «Por hacer» a mano antes del envío | fallo | sale en «Tareas completadas» aunque está pendiente (gatherDigest mira solo el evento done; fechas1 test 7, 2 pasadas) | baja | arreglado |
| 839 | Calendario y fechas | planificador · resumen diario | cambiar la zona de la instalación de Los Ángeles a Kiritimati (y al revés) justo después de enviar | bien | 1, 0, 0, 0 envíos: no se repite el mismo día (fechas1 test 8) | — | — |
| 840 | Calendario y fechas | admin · columna Asignación a persona | plazo máximo de 365 días al entrar una tarea sin fecha | bien | 23-12-2026 → 23-12-2027 (fechas1 test 9) | — | — |
| 841 | Calendario y fechas | planificador · Esperando + terminada | marcar terminada una columna Esperando con una tarea de 40 días, pasada, desmarcar, 2 pasadas y plazo 365 | bien | 0, 1, 0, 0 recordatorios (fechas1 test 10) | — | — |
| 842 | Calendario y fechas | miembro · suscripción .ics | títulos con 20 emojis ZWJ, RTL con marca de control, TAB, NEL, U+2028, BEL y descripción con END:VEVENT/BEGIN:VEVENT; proyecto «Obra; «Ático», \ 🏗️» | bien | 29 VEVENT bien formados, 0 líneas de más de 75 octetos, 0 saltos sueltos, sin carácter roto, todo escapado | — | — |
| 843 | Calendario y fechas | miembro · suscripción .ics | límites de la ventana: hoy−60, −61, +365, +366; rango de 9 meses; Nochevieja | bien | salen −60 y +365, no −61 ni +366; DTEND 1-3-2027 y 1-1-2027 (exclusivo) | — | — |
| 844 | Calendario y fechas | miembro · suscripción .ics | mensual día 30 y día 31 desde enero, semanal vencida hace 10 días y diaria vencida hace 400 | bien | día 30: 28-feb, 30-mar… sueltos con UID propio; día 31: BYMONTHDAY=-1 desde 28-feb; las vencidas empiezan después de hoy | — | — |
| 845 | Calendario y fechas | programa de calendario · suscripción .ics | HEAD al enlace válido (lo hacen algunos clientes y comprobadores antes de suscribir) | fallo | 401 «No autorizado» con curl -I y fetch; GET da 200. proxy.ts:51 solo deja pasar GET | baja | arreglado |
| 846 | Calendario y fechas | programa de calendario · suscripción .ics | If-None-Match con lista y W/, «*» y otro; ?x=1; .ICS; doble barra | bien | 304, 304, 200; 200; 401; 308 | — | — |
| 847 | Calendario y fechas | programa de calendario · .ics, instalación en América | tarea diaria vencida editada por la tarde (19:55 en LA; 19:30 en NY) y consulta al día siguiente | fallo | DTSTART pasa del 13 al 14 (y del 24 al 25) con el mismo DTSTAMP y SEQUENCE: Outlook y Apple no mueven el evento; calendar-feed.ts:200 compara con la medianoche UTC, no la de la zona | media | arreglado |
| 848 | Calendario y fechas | programa de calendario · .ics, instalación en Tokio | tarea repetida vencida renombrada a las 07:05 hora local | fallo | cambia SUMMARY con el mismo DTSTAMP (26T00:00Z, en el futuro) y SEQUENCE: misma causa, al este de UTC | baja | arreglado |
| 849 | Calendario y fechas | miembro · Calendario, Deshacer | mover la fecha en el calendario, corregir el título de la misma tarea en otra pestaña y pulsar «Deshacer» del calendario | fallo | deshace el título (vuelve al viejo) y la fecha se queda en 13-01: undoLast(proyecto, tarea) en vez de undoEntry(id) | media | arreglado |
| 850 | Calendario y fechas | miembro · Calendario en portátil con otra zona | navegador en Kiritimati (+14) y en Los Ángeles (−8), instalación en Madrid: día marcado como hoy, vencidas y arrastre a otro día y a otro año | bien | «hoy» 23-12 en los dos; vence hoy no sale vencida; soltar en 31-12 y 2-1-2027 guarda esas fechas | — | — |
| 851 | Calendario y fechas | miembro · Calendario, entregable | Escape a mitad del arrastre de una franja de entregable | bien | la fecha sigue en 18-12 y no se abre nada | — | — |
| 852 | Calendario y fechas | miembro · Calendario, rango | arrastrar el borde derecho de 14→16 dic hasta el 11, por delante del inicio | bien | se queda en 14→14, nunca invertido | — | — |
| 853 | Calendario y fechas | miembro · Calendario, teclado | tarea con inicio = fin: Alt+↓ y Ctrl+Z | bien | 21→21 y vuelve a 14→14, mueve las dos fechas | — | — |
| 854 | Calendario y fechas | miembro · Calendario, filtros | persona + ocultar terminadas, pasar a enero y pulsar «Hoy» | bien | la URL conserva project, person y hideDone; solo 1 tarea y ninguna franja ajena | — | — |
| 855 | Calendario y fechas | miembro · Calendario, filtros | enlace guardado con person de alguien desactivado que aún tiene una tarea ese mes | bien | se ignora el filtro: «Cualquier persona» y salen las 5 tareas, sin página vacía | — | — |
| 856 | Calendario y fechas | miembro · Calendario, mes límite | /calendar?month=2100-12 (último mes que admite) y 2000-01 | fallo | diciembre de 2100 pinta solo 7 días (29-11 a 5-12) y faltan del 6 al 31: monthGrid usa shiftMonth, que se queda en 2100-12; enero de 2000 sale entero con 42 | baja | arreglado |
| 857 | Calendario y fechas | miembro en inglés · Calendario | domingo primero; Alt+← sobre una tarea del domingo 27 (pasa a la fila anterior) | bien | cuadrícula 29-11→2-1, 35 días, sin palabras en español; queda en sábado 26 en base y pantalla | — | — |
| 858 | Calendario y fechas | miembro · Calendario | otra persona archiva o borra la tarea mientras se está arrastrando | bien | avisos «La tarea está archivada…» y «No encontrado o sin acceso.»; el chip vuelve al 28-12 y la base no cambia | — | — |
| 859 | Calendario y fechas | miembro · Calendario, teclado | Alt+→ en el último día visible (3-1) y Ctrl+Z | bien | guarda 4-1, el foco pasa a «Mes siguiente» y Ctrl+Z devuelve el 3-1 | — | — |
| 860 | Calendario y fechas | miembro · Calendario | día con 9 tareas más una previsión y semana con 6 rangos iguales | bien | «+8 más» abre una lista con las 9; 4 franjas y «+2 tareas con rango más» | — | — |
| 861 | Calendario y fechas | miembro · Calendario | previsión en febrero de una mensual del día 31 | bien | sale solo el 28-2-2027 | — | — |
| 862 | Calendario y fechas | miembro en el móvil · Calendario | 390x844 con una tarea que se repite (previsiones) y tareas ya hechas antes de hoy: abrir /calendar sin tocar nada; o pulsar «Ir a hoy» con vencidas | fallo | la cabecera con el menú desaparece (header −56..0) y quedan 56 px en blanco abajo; sigue igual al subir del todo y al cambiar de mes; sin repeticiones no pasa | alta | arreglado |
| 863 | Calendario y fechas | miembro en el móvil · Mis tareas | 390 px, navegador en Kiritimati, 32 tareas: ayer, hoy, +7, +8, sin fecha, terminada de ayer; pulsar «Sin fecha» del resumen | bien | Vencidas 1, Hoy 1, Próximos 7 días 2, Más adelante 26, Sin fecha 2; la terminada no sale; el ancla baja a 2397 px con la cabecera a la vista | — | — |
| 864 | Calendario y fechas | miembro · Calendario y Mis tareas abiertos en Nochevieja | navegadores en Madrid y Nueva York, reloj del servidor y del navegador de 23:59:20 a 00:00 de Madrid sin tocar nada | bien | el calendario pasa solo a Enero de 2027 con hoy = 1-1 y la de Nochevieja vencida; Mis tareas la pasa de Hoy a Vencidas | — | — |
| 865 | Calendario y fechas | miembro en inglés · PDF de la semana por persona | dos miembros distintos con el mismo nombre visible («Segunda Persona») | fallo | sale una sola sección «Segunda Persona (3)» con las tareas de los dos: buildWeekPlan agrupa por nombre | baja | arreglado |
| 866 | Calendario y fechas | miembro · PDF de la semana por día | tareas del lunes, domingo, lunes siguiente, domingo anterior y sin fecha | bien | «Semana del 21 al 27 dic»: lunes 21 y domingo 27 dentro; 20 y 28 en «Otras fechas»; 1 sin fecha | — | — |
| 867 | Calendario y fechas | miembro ES y EN · Generar plan de una columna de persona | ayer, hoy, domingo 27, lunes 28 y 3-3-2027 | bien | ES: Vencidas/Hoy/Esta semana/Este mes/Más adelante, 1 en cada; EN (semana domingo-sábado): el 27 pasa a «This month» | — | — |
| 868 | Calendario y fechas | miembro · PDF de lista consolidada | subtarea de 300 letras, «<b>», y quitar el rol de la columna después | bien | 200 con las 3 subtareas y el texto partido; sin rol da 404 | — | — |
| 869 | Calendario y fechas | dos miembros ES y EN · Programa del curso | sesión que cruza el año, 29-2-2028, solo inicio y sin fecha; guardar los dos | bien | fechas correctas («martes, 29 de febrero de 2028»), «Programa – 2026-12-23_v1» y «Program – 2026-12-23_v2» | — | — |
| 870 | Calendario y fechas | miembro · PDF de semana, plan y programa en Nochevieja | instalación en Los Ángeles, 21:00 del 31-12 (ya 1-1 en UTC) | bien | «Semana del 28 dic al 3 ene», Hoy = 31-12, «Esta semana» = 3-1-2027 y programa «2026-12-31_v1» | — | — |
| 871 | Calendario y fechas | planificador real · resumen diario, zona con media hora | instalación en Asia/Kolkata arrancada a las 07:59:35 locales, resumen a las 8 | bien | sale 1 resumen a las 08:00:36 con vencidas 28-2 y «vencen hoy» 1-3; la de mañana no sale | — | — |
| 872 | Calendario y fechas | planificador real · reinicio | parar tras el resumen y arrancar a las 08:28:50 con el informe semanal pendiente | bien | 1 informe con PDF a las 08:29:51 y ningún segundo resumen | — | — |
| 873 | Calendario y fechas | planificador real · dos pasadas seguidas | arrancar a las 08:59:20: pasada del minuto (09:00:21) y la de la hora en punto (09:01:00) | bien | las dos corren (JobRun) y la bandeja sigue con 3 correos: sin repetidos | — | — |
| 874 | Calendario y fechas | planificador real · informe semanal sin autor | horario con createdById vacío | bien | no se envía, el horario queda desactivado y sale report.scheduleDisabled en Logs | — | — |
| 875 | Calendario y fechas | responsable · aviso de cambio de fecha, deshacer | el responsable ya recibió «10-03 → 20-03»; quien lo cambió pulsa Ctrl+Z | mejora | la fecha vuelve al 10-03 y no llega ningún aviso: el responsable se queda con el 20-03 (fechas2 11a) | baja | decisión |
| 876 | Calendario y fechas | responsable · avisos de fecha agrupados | ida y vuelta en 5 min; dos cambios con dos pasadas a la vez; terminada antes; fecha vaciada | bien | 0 avisos; 1 solo «10-03>25-03»; 0; 1 «10-03>» (fechas2 11b-e) | — | — |
| 877 | Calendario y fechas | 2 miembros · entregables | borrar el mismo a la vez; crear con 29-2-2027, año 0 y 29-2-2028 | bien | uno ok y el otro «Los datos han cambiado mientras tanto…»; «Fecha no válida.» ×2 y 2028 vale (fechas2 12) | — | — |
| 878 | Calendario y fechas | miembro · repetición con rango y entregable | semanal de 6 días a tiempo con entregable que vence hoy; semanal vencida 20 días con entregable vencido; diaria adelantada | bien | 25→30 dic conserva entregable; 21→24 dic sin entregable; 27 dic (fechas2 13) | — | — |
| 879 | Calendario y fechas | miembro · Rutinas con destino «Asignación a persona» | semanal sin fecha, plazo de la columna 5 días, dos vueltas | bien | nace en el destino, asignada a la persona, 30-12 y luego 6-1-2027: manda la regla de repetición (fechas2 14) | — | — |
| 880 | Calendario y fechas | planificador · Esperando y cambio de hora | entra el viernes 26-3-2027 10:00, plazo 3, pasadas antes y después del cambio y 12 días más tarde | bien | 1, 0, 0, 0 recordatorios (días naturales; fechas2 15) | — | — |
| 881 | Calendario y fechas | miembro · duplicar | mensual día 31 vencida | bien | copia con 31-1-2026 y sin repetición, no crea dos series (fechas2 16) | — | — |
| 882 | Calendario y fechas | miembro · tablero, navegador en Tokio | 23:30 del 31-12 en Madrid: tarjeta que vence el 31, Alt+D y «Próximo lunes» | bien | la del 31 dice «Hoy» (no vencida) y se guarda 4-1-2027 | — | — |
| 883 | Calendario y fechas | admin y miembro EN · Ajustes → Instalación | cambiar la zona de Madrid a Tokio a las 23:30 del 31-12 con otra persona en Mis tareas | bien | al recargar, data-tz Asia/Tokyo: la del 31 pasa de Today a Overdue y la del 1 a Today; el calendario abre Enero 2027 con hoy = 1-1 | — | — |
| 884 | Calendario y fechas | miembro · repetición en bisiesto | reloj del servidor en 28-2-2028 23:30 de Madrid: diaria, semanal vencida 20 días y mensual sin fecha | bien | 29-2-2028, 26→29 feb y 28-3-2028 (fechas2 con reloj) | — | — |
| 885 | Calendario y fechas | admin · columna Asignación a persona, Nochevieja | plazo 365 creando la tarea a las 00:30 del 1-1-2027 de Madrid (aún 31-12 en UTC) | bien | 2028-01-01: cuenta desde el día local (fechas1 9 con reloj) | — | — |
| 886 | Calendario y fechas | miembro · suscripción .ics | «Solo las mías», regenerar por la interfaz y pedir el enlace viejo | bien | sale mi tarea y el entregable donde tengo una; ni la ajena ni la de nadie; el viejo da 200 con 0 eventos | — | — |
| 887 | Calendario y fechas | programa de calendario · suscripción .ics | renombrar la columna de una tarea (la descripción del evento lleva «Columna: …») | fallo | cambia DESCRIPTION y el ETag pero SEQUENCE y DTSTAMP siguen en 1796083200 / 20261201T000000Z; Outlook/Apple pueden quedarse con el nombre viejo | baja | arreglado |
| 888 | Calendario y fechas | miembro · Calendario, ocultar terminadas | entregable con su única tarea terminada | bien | sin la casilla sale «1/1 · Completado»; con ella solo queda el de 0/1 | — | — |
| 889 | Calendario y fechas | miembro · Mis tareas con el portátil dormido | página abierta, salto de 72 h de golpe | bien | 1 sola petición al despertar; «Próximos 7 días 2» pasa a «Hoy 2» | — | — |
| 890 | Calendario y fechas | miembro · Calendario con 1.050 tareas en el mes | escritorio y 375 px | bien | carga en 0,4 s, «+148 más» por día y aviso «se muestran solo las primeras. Filtra…» | — | — |
| 891 | Tablero y tareas | miembro · vista Lista | ordenar por las 7 columnas asc/desc con acentos (árbol/Árbol), número (9/10), emoji, sin fecha/persona/prioridad y con vencida | bien | : vacíos siempre al final también en desc; 9 antes que 10; aria-sort coincide | — | — |
| 892 | Tablero y tareas | 2 miembros · vista Lista en vivo | B renombra «tarea 10»→«zz última» mientras A tiene el orden título desc y el foco en otra fila | bien | : pasa a primera sin recargar y el foco de A sigue en «árbol» | — | — |
| 893 | Tablero y tareas | miembro · vista Lista, teclado y ratón | abrir con Enter y con clic en la celda Columna (fuera del botón), cerrar con Escape | bien | : foco vuelve al botón de la fila en los dos casos; la dirección vuelve a ?vista=lista | — | — |
| 894 | Tablero y tareas | miembro · dirección ?vista= | vista=lista&task=ID, vista=LISTA&vista=lista repetido, vista=tablero, sin parámetro | bien | : abre lista+tarea y al cerrar queda ?vista=lista; valor raro = tablero | — | — |
| 895 | Tablero y tareas | miembro · tablero→lista | con 1 seleccionada pasar a lista y pulsar Alt+→, F2, Alt+D, Alt+M, Mayús+↓ sobre la fila | bien | : la barra desaparece, columna y responsable sin tocar en la base | — | — |
| 896 | Tablero y tareas | miembro · filtro por etiqueta + Mayús+clic | a1..a6 con filtro x1 (visibles a1,a3,a5): casilla en a1 y Mayús+clic en a5 | bien | : 3 seleccionadas, ninguna oculta | — | — |
| 897 | Tablero y tareas | 2 miembros · filtro + selección en lote | B quita la etiqueta a una seleccionada por A; A pulsa Archivar | bien | : pasa de 3 a 2 y solo se archivan a1 y a5 | — | — |
| 898 | Tablero y tareas | miembro · deshacer/rehacer lote con filtro puesto | Alt+Z, Alt+Mayús+Z, Alt+Z tras archivar 2 filtradas | bien | : vuelven en su sitio (orden a1..a6 en la base) | — | — |
| 899 | Tablero y tareas | miembro · filtro guardado en el navegador | borrar la etiqueta por la que se filtraba y volver a abrir | bien | : se ven las 6 y el botón dice «Filtros» sin contador | — | — |
| 900 | Tablero y tareas | miembro · filtros combinados | Vencidas (con una vencida en columna terminada), + Esta semana, cliente ACME, buscar «ségunda   PERSONA» | bien | : la de «Hecho» no cuenta como vencida; la búsqueda da a3; Escape la limpia | — | — |
| 901 | Tablero y tareas | miembro · JSON de tarea, etiquetas | copiar una tarea con «#urgente», «Aña», «a, b», «C#» (existen también «Ana») y pegarla en otra del mismo proyecto; exportar e importar | fallo | pega «urgente» (etiqueta nueva creada) y «Ana» en vez de «Aña»; sin aviso (notices []). 2 de 2 | baja | arreglado |
| 902 | Tablero y tareas | miembro · JSON de tarea, subtareas | subtareas «- guion delante», «[ ] corchetes», «[x] corchetes equis», «* asterisco», «1. uno» copiadas y pegadas | fallo | pierden el prefijo: «guion delante», «corchetes», «asterisco»; «[x]» no marca hecha. 2 de 2 | baja | arreglado |
| 903 | Tablero y tareas | miembro · JSON de tarea, columnas | columnas «Revision» y «Revisión»; pegar en B (en «Revisión») el JSON de A (también en «Revisión») | fallo | B acaba en «Revision», otra columna. 2 de 2 | baja | arreglado |
| 904 | Tablero y tareas | miembro · exportar e importar, extremos | mensual día 31 sin fecha, coste 9999999.99 pagado, 0 h estimadas, 9999.99 reales, cliente con comillas | bien | los siete campos iguales tras la ida y vuelta, notices [] | — | — |
| 905 | Tablero y tareas | persona de fuera · comentar | 2000 «汉» y 1900 «ह» (dentro del máximo de 2000), 2000 «ñ», 1000 emojis, 1950 con comillas tipográficas | fallo | «汉» y «ह» → m=invalid y no se guardan; los otros sí (4 guardados). 3 de 3 | media | arreglado |
| 906 | Tablero y tareas | admin · Compartir fuera, enlace caducado | cambiar la caducidad a la vez que se pulsa «Generar web» (candado sobre ColumnShare) | fallo | generar devuelve dirección nueva, pero queda revocada y da 404. 3 de 3 con candado; 1 de 60 sin él | baja | arreglado |
| 907 | Tablero y tareas | 2 miembros · fijas | A saca la tarea de la columna de release y B la marca fija antes de que termine (orden forzado) | fallo | las dos acciones ok; queda evergreen=true en «En curso». 2 de 2 forzado; 0, 1 y 3 de 40 sin forzar | media | arreglado |
| 908 | Tablero y tareas | 2 miembros · fija perdida en columna normal, vista | abrir el tablero con una tarea evergreen en una columna sin rol | fallo | la tarjeta no se dibuja en el tablero (0) ni al buscarla; el contador dice 1 de 2; solo sale en la lista | media | arreglado |
| 909 | Tablero y tareas | 3 personas · bloqueos | A→B, B→C y C→A a la vez, 50 rondas | bien | 0 ciclos completos y nunca las tres ok (0 de 50) | — | — |
| 910 | Tablero y tareas | 2 miembros · archivar en lote y deshacer | archivar 6 mientras otra persona borra una de ellas; deshacer | mejora | 5 archivadas y vuelven las 5 (skipped 1), pero la respuesta y el texto de deshacer dicen 6 | baja | decisión |
| 911 | Tablero y tareas | 2 miembros · Importar tareas | A elige la columna E1; B la borra con el diálogo abierto; A importa | fallo | el selector enseña «La de cada tarea», la previa sin columna («→» vacío) y «La columna no existe.» en cada intento hasta volver a elegir | baja | arreglado |
| 912 | Tablero y tareas | 2 miembros · Varias tareas | A elige E3; B la borra; el selector pasa a enseñar «Backlog»; A crea dos veces | fallo | «La columna no existe.» las dos veces, 0 creadas, aunque se ve «Backlog» elegida | baja | arreglado |
| 913 | Tablero y tareas | 2 miembros · Nueva tarea | A abre «Nueva tarea» en E2; B borra E2 | bien | avisa «La columna elegida ya no existe. La tarea se creará en «Backlog»» y crea tres@Backlog | — | — |
| 914 | Tablero y tareas | persona de fuera · 375 px, comentar | 2500 «汉» tecleados (el cuadro corta a 2000) y 1900 enviados | fallo | «No se ha podido guardar: revisa los datos.», cuadro vacío y 0 comentarios en BD: el texto se pierde | media | arreglado |
| 915 | Tablero y tareas | persona de fuera · doble clic y HTML | doble clic en Comentar con «<script>», «**negrita**» y una @; Ana con la tarea abierta | bien | 1 sola fila en BD, aparece en vivo en el detalle con la negrita y sin ejecutar nada | — | — |
| 916 | Tablero y tareas | miembro · móvil 375 táctil, botón atrás | entra con la última columna guardada («Revisar»), abre r1 y pulsa atrás | fallo | vuelve a «Backlog» (b1) en vez de «Revisar» (r1, r2). 2 de 2 | media | arreglado |
| 917 | Tablero y tareas | 2 miembros · móvil 375 | B borra la columna vacía que A está viendo en el móvil | bien | pasa a la primera con tarjetas (u1), ancho 375 sin desborde | — | — |
| 918 | Tablero y tareas | 2 miembros · detalle abierto | B mueve con Alt+← la tarea que A tiene abierta y A cambia luego la columna desde su selector | bien | el selector de A pasa solo a «Curso»; al elegir «Backlog», BD = Backlog | — | — |
| 919 | Tablero y tareas | miembro · móvil 375, cerrar con la X y con Escape | misma entrada con columna guardada «Revisar», abrir r1 y cerrarla sin usar atrás | fallo | con X y con Escape también salta a «Backlog» (misma causa: el cierre hace history.back) | media | arreglado |
| 920 | Tablero y tareas | miembro · detalle sin red | comentar sin red, que otra persona cambie el título, volver y reintentar con Ctrl+Intro | bien | 0 en BD y texto conservado; al volver, título «b1 cambiada» sin recargar; reintento → 1 comentario | — | — |
| 921 | Tablero y tareas | miembro · plan para IA, revisar | descripción con «```» y «~~~» sin cerrar, «## Falsa cabecera», <script> y una subtarea «- [x] sub ``` rara» | bien | las tareas 2 y 3 y la sección «Entrega» salen fuera del bloque de código; el script se ve como texto | — | — |
| 922 | Tablero y tareas | miembro · plan para IA, fijas | columna con planCount 2, una fija cada 3 y otra cada 2 | bien | marcada solo la de cada 3 («ahora»); la de cada 2 «en el siguiente»; «Generar con 3 tareas» | — | — |
| 923 | Tablero y tareas | 2 miembros · plan para IA, guardar | B saca una tarea de la columna con el plan ya revisado y A hace doble clic en «Guardar en Documentación» | bien | el texto revisado no cambia, 1 solo documento _v1 y planCount pasa de 2 a 3 | — | — |
| 924 | Tablero y tareas | 2 miembros · «viendo esta tarea» | A en 2 pestañas y B en 2 pestañas con la misma tarea; B cierra una y luego la otra | bien | A nunca se ve a sí misma; «Segunda Persona también tiene abierta esta tarea.» una vez, sigue al cerrar una y se quita al cerrar las dos | — | — |
| 925 | Tablero y tareas | miembro · dos pestañas propias | archivar con Alt+A en una la tarea abierta en la otra y deshacer desde la otra | bien | aviso «Has archivado esta tarea desde otra pestaña», diálogo cerrado; Alt+Z desde la otra la recupera en las dos | — | — |
| 926 | Tablero y tareas | 2 miembros · tablero sin nada abierto, corte de red | B mueve una tarjeta y la conexión de A cae 120 ms después (proxy TCP propio, navigator.onLine = true) | fallo | el tablero se sustituye por la página de error del navegador (chrome-error://, 0 tarjetas). 2 de 2; control sin cambio ajeno: sigue el tablero | media | arreglado |
| 927 | Tablero y tareas | 2 miembros · «Varias tareas» a medias, corte de red | mismo corte con dos líneas escritas en el diálogo | fallo | página de error; al volver la red el tablero recarga sin diálogo y sin el texto (perdido) | media | arreglado |
| 928 | Tablero y tareas | 2 miembros · «Nueva tarea» a medias, corte de red | mismo corte con título escrito | bien | también cae a la página de error, pero al volver el diálogo se abre con «nueva a medias» (borrador) | — | — |
| 929 | Tablero y tareas | 2 miembros · tarea abierta con comentario a medias, corte de red | mismo corte con ?task= abierto, 3 veces | bien | el tablero y el texto siguen (la dirección lleva #task= y no recarga); vuelve solo | — | — |
| 930 | Tablero y tareas | 2 miembros · sin red y vuelta | A sin red mientras B mueve beta tres veces y renombra alfa | bien | al volver, 4,1 s: Backlog [alfa con red], Curso [beta], igual que la BD | — | — |
| 931 | Tablero y tareas | 2 miembros · límite de tarjetas en vivo | límite 2; B mete 3 de una en una y duplica otra; A mira con búsqueda puesta | bien | 1/2, 2/2, 3/2 «Límite superado», 4/2; con la búsqueda el contador sigue contando todas | — | — |
| 932 | Tablero y tareas | miembro quitado y devuelto · comentario a medias | lo quitan del proyecto por BD, envía, lo devuelven y reintenta | bien | «No encontrado o sin acceso.», 0 en BD y el texto sigue; al reintentar se guarda una vez | — | — |
| 933 | Tablero y tareas | 2 miembros · Archivadas | 130 archivadas: buscar «100%», «CAFE_», «_», solo espacios; «Ver más»; restaurar una que ya restauró otra persona | bien | 1, 1, 1 y 100 resultados (% y _ literales, sin tildes); 130 sin repetir; «La tarea no está archivada.» y se quita de la lista | — | — |
| 934 | Tablero y tareas | miembro · Archivadas, teclado | restaurar con Intro sobre «Restaurar «vieja 1»» | mejora | el foco queda en BODY: la siguiente tabulación no sigue en la lista | baja | decisión |
| 935 | Tablero y tareas | miembro · Importar tareas, JSON raro | «nivel», columna «hecho» en minúsculas, subtareas [objeto, 7, null], responsable inexistente, coste «-5», «titulo», y un objeto sin nada | bien | 2 importadas; J1 en «Hecho» con 2 subtareas; aviso con coste, responsable y «tarea 3: no es una tarea» | — | — |
| 936 | Tablero y tareas | miembro · Importar tareas, texto con dos JSON | frase, bloque ```json y otro JSON con «dueDate: mañana» | bien | K1 y K2 creadas; avisa «K2»: fecha límite | — | — |
| 937 | Tablero y tareas | miembro · Importar tareas, CSV con los nombres del JSON | cabecera title;column;labels;priority;dueDate con 31/12/2026 | mejora | reconoce title, column, labels y priority, pero «dueDate» se ignora sin aviso y la fecha se pierde (con «Fecha límite» sí entra) | baja | decisión |
| 938 | Tablero y tareas | 2 personas · Lista consolidada abierta a la vez | B marca «leche»; A, con la misma lista delante, la ve sin marcar y la marca también | fallo | a los 2,5 s la lista de A sigue con leche sin marcar (la tarjeta de detrás ya dice 1/3); al marcarla, la tarjeta de A pasa a 2/3 con una sola hecha en BD. 2 de 2 | media | arreglado |
| 939 | Tablero y tareas | miembro · Revisión con requisitos | sacar con Alt+→ una con la subtarea «falta <b>uno</b>» sin marcar y cancelar | bien | «Falta 1 subtarea: falta <b>uno</b>» como texto; al cancelar sigue [R1,R2] y el foco vuelve a la tarjeta | — | — |
| 940 | Tablero y tareas | miembro · borradores de comentario por tarea | «para T1» en T1, abrir T2 y escribir «para T2», volver a cada una | bien | T2 no enseña lo de T1; al volver, cada tarea con su texto (2 claves de borrador) | — | — |
| 941 | Tablero y tareas | 2 miembros · deshacer un lote | A mueve l1, l2, l3 con Alt+→; B mueve l2 a «Hecho»; A deshace y confirma | bien | pregunta «Segunda Persona cambió 1 de estas tareas después»; vuelve a [l1,l2,l3,l4] en BD y en las dos pantallas | — | — |
| 942 | Tablero y tareas | miembro · adjunto con la respuesta perdida | proxy HTTP propio: el servidor guarda n.txt (201) y corta antes de contestar | bien | reintenta solo con la misma clave (201, 201): 1 adjunto en BD y en pantalla; elegirlo de nuevo a mano crea otro, con otra clave | — | — |
| 943 | Tablero y tareas | miembro · vista Lista 375 táctil | título de 100 letras y una vencida | bien | ancho 375 = 375, «Orden: Columna, ascendente», vencida con «(Plazo vencido)», 0 botones sin nombre | — | — |
| 944 | Tablero y tareas | 2 miembros · bloqueos en vivo | B termina, reabre, archiva y deshace la tarea que bloquea a otra que A tiene a la vista | bien | «Bloqueada por: previa» desaparece, vuelve, desaparece y vuelve en la tarjeta de A sin recargar | — | — |
| 945 | Tablero y tareas | 2 miembros · seguimiento | doble clic en «Dejar de seguir», un clic más y que B comente | bien | tras el doble clic queda como estaba; con «Seguir» (silenciada), 0 avisos a Ana y el comentario se ve en vivo | — | — |
| 946 | Tablero y tareas | 2 miembros EN · vista Lista | ordenar por Priority y que el proyecto deje de tener ese campo; recargar | bien | «Sorted by Priority, ascending» con aria-sort, 0 palabras en español; sin el campo, 6 columnas y «Sorted by Column, ascending» | — | — |
| 947 | Tablero y tareas | 2 miembros · panel de fijas | A lo tiene desplegado con dos; B quita «fija A» desde el detalle; A busca «fija B» | bien | en vivo queda 1 fila y «fija A» pasa a tarjeta normal; la búsqueda encuentra la fija en el panel | — | — |
| 948 | Tablero y tareas | lector de pantalla · tablero con panel de fijas | controles visibles sin nombre, ids repetidos y aria-controls/labelledby/describedby que no apuntan a nada | bien | 0, 0 y 0 | — | — |
| 949 | Tablero y tareas | miembro · exportar selección e importar en otro proyecto | marcar e3, e1, e4, e2 de dos columnas (etiqueta «rara, "coma"», bloqueo e2→e1, bloque de código) y doble clic en Importar | bien | archivo y destino en orden e1..e4, 4 tareas y no 8, etiqueta y bloqueo conservados; avisa «Curso» (no existe) | — | — |
| 950 | Tablero y tareas | miembro · dos pestañas propias, misma tarea | «desde una» a medias en la 1 y enviar «desde dos» en la 2 | bien | la caja de la 1 conserva «desde una» y ve el otro en vivo; al enviar, los dos en BD y en orden | — | — |
