# Suites e2e: qué prueba cada una y cómo se lanza

Detalle de cada suite de `e2e/`, en el mismo orden y con los mismos títulos que la tabla de [`e2e/README.md`](README.md).
Los requisitos, la tabla con las comprobaciones y el tiempo de cada suite, cómo lanzarlas todas o solo las afectadas y las
reglas para una suite nueva están en `e2e/README.md`: **las cifras solo se apuntan allí** (no aquí). Esta página se lee
solo cuando se toca o se lanza una suite concreta.

## Generales

### QA (9 escenarios)

```sh
DBURL=$(grep ^DATABASE_URL .env | cut -d'"' -f2 | sed 's#/[^/]*$#/pz_qa#')
cd e2e/qa && BASE=http://localhost:3231 DATABASE_URL=$DBURL APP_DIR=$PWD/../.. node run-all.mjs
# solo algunos escenarios: --only=1,4,7   ·   sin reiniciar la base: --no-reset
```

`run-all.mjs` crea (o vacía) la base de `DATABASE_URL` (aquí `pz_qa`), aplica migraciones y arranca su propio servidor
en el puerto de `BASE`, que para al terminar: no debe haber otro servidor escuchando ahí.

Con la máquina cargada: `QA_CPU_THROTTLE=4` (o 6) frena la CPU de las páginas que abren las suites
(`Emulation.setCPUThrottlingRate` de CDP; vale para todas las que usan `L.session`). Así salen las comprobaciones que no
esperan al estado que miran. Reglas de las suites: lo que la app pinta al responder el servidor (el tablero tras deshacer,
el diálogo que se cierra al archivar, la copia de un duplicado) y lo que escribe al final de la acción (el historial de la
tarea, `TaskEvent`) se comprueban con `L.eqEventually` / `L.checkEventually`, no justo después de ver el cambio en la BD;
lo optimista (arrastrar, Alt+flechas) puede comprobarse al momento. Recargar y navegar con `L.reload` / `L.goto`: si la
respuesta de una acción llega justo al empezar la recarga, Chromium la cancela (`net::ERR_ABORTED; maybe frame was
detached?`, o ningún error y la página que no llega a pedirse) y se repite.

### Instalación desde cero

Base vacía (la borra y la crea: solo nombres `pz_*`, distinta de la de la QA) y su propio `npm start` sin `SEED_ADMIN_*`,
con el buzón de pruebas, en el puerto de `BASE` (debe estar libre). Comprueba que `npm start` hace las tareas de arranque
(código de `/setup` en la terminal, `system.boot`, plantillas, historial de versiones), el asistente (cambiar de idioma
en el paso 2 no lo reinicia; el acceso sale en el idioma elegido), el segundo paso obligatorio del admin con un solo
«Atrás», *Administración → Ajustes → Instalación*, el aviso de que el reloj del servidor ha dado un salto, el email de prueba, invitar en otro idioma y «Reenviar invitación»,
el idioma al pasar de `/reset` al acceso, cambiar de idioma en «Mi perfil» sin desmontar la página y el detalle de una
tarea sin Google. Anota los avisos de Node del servidor con `e2e/warn-hook.mjs` y falla si aparece el de pg
«client is already executing a query».

```sh
cd e2e && BASE=http://localhost:3232 DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pz_install APP_DIR=$PWD/.. node install-e2e.mjs
```

## Tablero

### Tablero

Con la base `pz_qa` preparada por la suite y un servidor arrancado (`DATABASE_URL=$DBURL PORT=3231 npm start`). La
parte `fecha` prueba la fecha límite de la tarjeta (Alt+D): escrita con el teclado, Intro y el clic fuera guardan y
Escape no; y (caza de bugs rv8) «Mañana» o «Sin fecha» cuando la tarea ya tenía esa fecha solo cierra el panel, sin
línea en Logs ni paso de deshacer (un solo Ctrl+Z vuelve a la fecha de antes).

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-e2e.mjs
```

### Cabecera y atajos (caza de bugs 48a)

La cabecera del tablero no se sale de la pantalla con nombres cortos y largos (1920 a 390 px), Alt+Mayús+N con un
diálogo abierto, Alt+N antes de hidratar, presencia al abrir el tablero, contador del título en caracteres visibles,
aviso 99+ en móvil, ayuda de atajos y borrar un proyecto con espacios dobles. Desde la ronda 57 también: en escritorio
un solo selector de proyecto (el de la barra lateral; el título del tablero ya no despliega nada) y ningún «Informe PDF»
en la cabecera, los botones de solo icono a 4 px (8 px con texto) sin perder la zona de toque, el selector de la barra
superior en el móvil y «Nueva tarea» con el último tipo usado preseleccionado (también tras recargar). Misma base y
servidor:

Ronda 60 (`tipos`): crear un proyecto de «Casa y familia» abre su tablero con la descripción copiada; el «+» trae la
plantilla del tipo; cambiar de tipo no acumula descripción ni subtareas y conserva lo escrito («<prefijo> <título>»),
también en el detalle con la descripción a medio editar; el editor de plantillas dice «Tipos generales que se usan».
Ronda 83: en el editor de plantillas, sin cambios «Cancelar» cierra sin preguntar; con cambios, Escape, un clic fuera,
Atrás y «Cancelar» preguntan «Cambios sin guardar» («Seguir editando» conserva lo escrito y la página; «Descartar
cambios» cierra sin guardar); una «Nueva plantilla» con la columna 3 en blanco no se guarda, avisa «Falta el nombre de la
columna 3.» y deja ese campo marcado (`aria-invalid`) y con el foco, hasta que se escribe. Caza de bugs rv7: el plazo de
una columna «Asignación a persona» en 400 o vacío no se guarda (el formulario va con `noValidate`): avisa «El plazo de la
columna 1 debe estar entre 1 y 365 días.» y lleva el foco al campo; en Ajustes → Tablero, «Nuevo tipo» con algo escrito:
Atrás pregunta «Cambios sin guardar» y, tras «Seguir editando», el siguiente Atrás vuelve a preguntar sin salir de la
página (dos veces), y lo escrito sigue. Caza de bugs rv8: con cambios en el editor de plantillas, recargar o cerrar la
pestaña avisa (`beforeunload`); sin cambios, no.

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-cabecera-e2e.mjs
```

### Mover con el teclado varias veces seguidas (caza de bugs 51b)

En un tablero con 250 tarjetas: dos Alt+↑ seguidos suben la tarjeta dos puestos, y con las acciones del servidor medio
segundo más lentas (red lenta, `page.route`), Alt+→ y Alt+← seguidos la dejan al final de su columna y ahí sigue cuando
llega la respuesta del primero (antes esa respuesta le ponía la posición de la otra columna y el Alt+↑ siguiente la subía
dos puestos o no hacía nada); el foco sigue en la tarjeta. Tres rondas (`ROUNDS`). También (R75) el panel de fijas:
con el foco de teclado en la parte que abre la tarea, el anillo rodea la fila entera (chips incluidos) y no solo el
título; el Tab siguiente va al interruptor de cadencia («Cada tres»), y Enter sigue abriendo la tarea. Con un
filtro puesto, Alt+↑ salta de una vez las tarjetas ocultas (ronda 86). Al archivar desde el detalle, el foco va a la
tarjeta de al lado (ronda 93). Ronda 94 (`PART=perdido`): una letra sobre «Mover a…» no mueve la tarea, y el foco no se
pierde al generar una release, con la sesión caducada, en el calendario, en dos pasos ni al apagarse un botón al guardar.
Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-teclado-e2e.mjs   # PART=atajos,foco,fijas,perdido · QA_CPU_THROTTLE=4
```

### Arrastrar una selección

Con varias tarjetas seleccionadas, arrastrar una de ellas lleva todas: el montón con la insignia del número, las demás
atenuadas en su sitio, el hueco de destino «N tarjetas irán aquí» y los avisos del lector de pantalla («Has cogido 3
tarjetas…», «Has soltado 3 tarjetas en…»). Al soltar van seguidas y en orden de tablero, con un solo paso de deshacer, y
la selección se mantiene. Escape cancela; una sin seleccionar se mueve sola; Ctrl al soltar copia solo la cogida;
dentro de su columna y entre dos tarjetas de otra; Alt+flechas sobre una seleccionada mueve todas; la otra persona lo ve
por el canal en vivo; la columna de revisión pide confirmación; con el dedo (asa, 390 px) y en modo oscuro. También
(R75) Mayús+↓/↑ en una tarjeta enfocada: marca la de partida y la siguiente, mueve el foco, al volver desmarca la que deja
(solo si la marcó el rango; lo que ya estaba seleccionado se respeta), en el borde de la columna no hace nada, no mueve
tarjetas, se anuncia en `aria-keyshortcuts` y el recuento de la barra es una región en vivo. Con la tecla mantenida
(pulsaciones seguidas sin pausa y la CPU 4× más lenta) no pierde pasos: 6 × Mayús+↓ marcan 7 tarjetas y 6 × Mayús+↑
vuelven al ancla (antes el foco pasaba dos fotogramas después y las pulsaciones de en medio empezaban otro rango).
Mayús+clic marca el tramo desde la última marcada, se acorta con otro Mayús+clic y no abre la tarea (ronda 86). Misma base y
servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-seleccion-e2e.mjs   # PART=drag,cancel,single,copy,same,keys,range,live,review,touch,dark
```

### Panel de tareas fijas: scroll, copias con Ctrl y arrastres de ida y vuelta (ronda 55)

Con cinco tarjetas en la columna de la release, abrir «Siempre en la release» ya no hace aparecer la barra de scroll en
la lista (a 1280 × 720 y 1500 × 900: antes el hueco del final, que no hace falta con el panel debajo, era lo único que no
cabía). En el móvil a 390 px el hueco se queda aunque las tarjetas quepan (la barra de selección y los botones flotantes
tapan el final de la lista): con una tarjeta seleccionada, plegado y abierto, al bajar del todo la última queda por encima
de la barra de selección. Con 30 tarjetas sí hay scroll y la última queda entera por encima del panel. Arrastrar con
Ctrl una tarjeta y soltarla en el panel crea la copia fija en ese panel (no al final de la lista), al momento (optimista) y
con una sola entrada de deshacer; igual en «Siempre en el plan» de una columna de plan para IA, y una fija «cada dos»
copiada en su propio panel da otra fija «cada dos»; sin Ctrl la tarea se mueve como siempre, y Ctrl+Z deshace los dos
pasos. Por último, seis arrastres con Ctrl de ida y vuelta por la frontera entre la lista (120 tarjetas, con scroll
automático) y el panel abierto, soltando Ctrl a mitad, con tarjetas de otra columna y con fijas del propio panel: ni
«Algo ha fallado» (error #185 de React) ni errores, los dibujos de React encadenados (contados con el gancho de las
herramientas de desarrollo) se quedan lejos del corte de 50, todas las copias son fijas, y una fija que ya pasó por la
lista se puede volver a arrastrar (antes dnd-kit perdía su registro). Con el teclado, Espacio coge una fija del panel y
Escape, o Espacio sobre su panel, la deja con el foco en su fila (también después de pasar con el ratón por la lista y
volver, cuando la fila se vuelve a montar). Con las acciones de servidor retrasadas 2,5 s, la copia provisional de un
arrastre con Ctrl va marcada (aria-busy) y ni los atajos (Alt+M, F2, Alt+↑, Espacio, Alt+Mayús+D) ni otra tarjeta soltada
encima mandan su id al servidor; al responder no quedan tarjetas fantasma. Y (caza de bugs 51a) una tarea fija
arrastrada del panel «Siempre en el plan» de una columna al de otra (o desde «Siempre en la release») pasa allí como fija y
se deshace con Ctrl+Z; soltada en su propio panel, no cambia. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-fijas-e2e.mjs   # PART=scroll,copia,vaiven,foco,provisional,planes
```

### Canal en vivo, presencia, filtros, móvil y capas (ronda 56)

El canal en vivo del tablero manda un evento `ping` con nombre (antes un comentario que el navegador no ve) en menos de
30 s, el saludo lleva el id del canal y el estado completo de la presencia llega al conectar; con el canal abierto el
tablero no pide `/presence` ni repite el aviso de la tarea abierta (las reglas de la recarga de respaldo, 15 min con el
canal sano y 2 sin él, están en `tests/focus-refresh.test.ts`). Con dos personas: B aparece en la cabecera de A en unos
segundos, la tarjeta de A muestra que B tiene abierta la tarea, los dos detalles se avisan y al cerrar B el aviso de A
desaparece al momento; sin acceso al proyecto el canal responde 404. El panel de filtros no se mueve al marcar un tipo
(1500 y 1100 px) y el segundo clic cae dentro. Con una búsqueda sin resultados las columnas dicen «Ninguna tarjeta
coincide», el tablero avisa con «Limpiar filtros» (que la quita) y «Generar release» con un filtro avisa de cuántas tareas
ocultas incluye. A 390 px: la lupa da el foco al campo al primer toque, la búsqueda salta a la columna con resultados
(elegida a mano una sin resultados, se queda), sin columna recordada se abre la primera con tarjetas, las pestañas llevan
degradado por el lado en que quedan más, la columna nueva se muestra al crearla y al volver se abre la última vista.
Con el detalle de una tarea abierto no hay botones flotantes del tablero ni nada tapa los del diálogo (390 y 900 px); en
escritorio, las copias flotantes de «Deshacer» y «Nueva tarea» (fuera del `inert` del modal) deshacen sin cerrar la tarea
y abren la segunda al lado; y en *Documentación*, en el móvil, «Nueva tarea» y «Varias
tareas» van en el pie de la hoja. CLS al cargar el tablero en el móvil táctil por debajo de 0,02 (con el asa a la vista;
en escritorio no se ve). Alt+P abre el selector de proyectos con el foco en el buscador sin escribir la letra, y la rueda
sobre el detalle no desplaza la columna de detrás. Con axe (escritorio y 390 px, una tarjeta seleccionada y el panel de
fijas abierto): sin controles anidados (la casilla «Seleccionar», el asa y el enlace externo de la tarjeta ya no son
botones ni enlaces; la cadencia de una fija va fuera de la parte con rol de botón), sin `aria-hidden` enfocables ni
botones sin nombre, el nombre de la cadencia empieza por su texto visible y el recuento de tarjetas se anuncia en un solo
sitio. Misma base y servidor:

Desde la ronda 60 (`PART=parche`): mover, editar y archivar desde otra sesión piden solo esas tarjetas a `/board-tasks`
sin recargar el tablero entero (la selección y la búsqueda siguen) y renombrar una columna sí lo recarga; en `cls`, una
columna de 180 tarjetas llega con 50 o menos en el HTML, después todas, sin CLS, y la búsqueda encuentra la última.

Desde la ronda 65 (`PART=capas`, escritorio de 1440 × 1300 para que el panel de la pareja no tape el botón de la
cabecera): la copia flotante de «Nueva tarea» dice lo mismo que el botón («Nueva tarea») y, con la pareja abierta, se ve
entera (opaca y sin nada encima); con la confirmación de descartar encima no se ve. El botón de informar del pie del menú
tiene su copia encima del fondo, en el mismo sitio, y abre el informe sin cerrar la tarea (solo con una build oficial,
como en `interfaz-auditoria-e2e.mjs`; si no, una nota); a 390 y 900 px no hay copia.
Desde la ronda 72, «Varias tareas» también tiene su copia (en su sitio, con el mismo texto): abre «Varias tareas» al lado
y, con la pareja abierta, lleva `aria-disabled` y el `title` «Ya hay dos tareas abiertas» y no abre nada.
Desde la ronda 86 (`PART=tope`): con diez canales abiertos por la misma persona, el tablero avisa una vez de que hay
demasiados y, al cerrar uno, vuelve a estar en vivo solo.
Desde la ronda 89: `juntos` (en el móvil, cerrar una tarea deja la columna recordada; dos personas con la misma «Lista
consolidada» abierta; borrar la columna elegida en «Varias tareas» pasa a otra y lo dice) y `corte` (la red cae justo tras
el aviso de un cambio ajeno: la página y lo escrito siguen).
Desde la ronda 93 (`avisado`): asignar una tarea avisa a los 20 s y el contador de la otra persona sube sin recargar; deshacerlo
antes no avisa, y deshacerlo después retira el aviso sin leer y baja el contador.
Desde la ronda 93, `subtareas`: con la misma tarea abierta por dos personas, lo que una hace en las subtareas le llega a la
otra al momento (y al volver de tener la pestaña oculta), sin tocar la que está escribiendo o renombrando ni el foco, y
«Cerrar sin guardar» no pregunta por lo ajeno.
Y `acceso`: a quien le quitan el acceso con el tablero abierto (o le borran el proyecto) se le dice, deja de ver el tablero,
puede copiar lo escrito y no se sondea más; un 502, un 404 ajeno, un corte o un «no» sin confirmar no lo provocan. Lo mismo en
Releases, Ajustes, Documentación y Calendario, y sin aviso para quien sale por su cuenta.
Desde la ronda 94, `avisos`: el contador de «Avisos» sube con cualquier aviso en el escritorio y en el móvil, y baja en uno
al leerlo en el otro.

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-vivo-e2e.mjs   # PART=ping,presencia,tope,filtros,vacio,lupa,parche,movil,capas,cls,altp,rueda,axe,juntos,corte,avisado,avisos,subtareas,acceso
```

### Compartir con Pizarro (ronda 57)

El manifiesto declara `share_target` (POST multipart a `/api/share`). El envío tal como lo manda el navegador al
compartir desde otra app (`Sec-Fetch-Site: none`, con título, texto, enlace y un archivo) responde 303 a `/share?id=…`,
que abre «Nueva tarea» en el último proyecto usado con el título, el texto y el enlace en la descripción y el archivo;
un formulario de la propia app con una imagen también llega, y descartar vuelve al tablero. «Crear tarea» crea la tarea
con su adjunto, vuelve al tablero y lo compartido deja de estar en el servidor (404). Un formulario de otra web
(cross-site, servido con `page.route`) recibe 403 sin crear nada. Sin sesión, el envío va al acceso y, al entrar, «Nueva
tarea» trae el título y avisa de que el archivo no se guardó. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-compartir-e2e.mjs
```

### Columna «Asignación a persona» (ronda 64)

En un proyecto privado propio con tres personas (lo crea y lo borra la suite, con sus personas, `asig64_*`):

- `rol`: menú «⋯» → *Rol de la columna* → *Asignación a persona*, persona y «Vence en 5 días»; la cabecera los muestra y
  el submenú marca la opción. Con tres personas el diálogo ofrece «Añadir personas al proyecto», que abre en otra pestaña *Ajustes del
  proyecto → General* en los miembros (`#members`, a la vista) y el diálogo sigue abierto; con cuatro ya no.
- `entrar`: con el «+» de la columna la nota de «Nueva tarea» dice persona y plazo y la tarea nace de esa persona,
  venciendo hoy + 5; cambiando «Columna» en el detalle, con «Mover a…» de la selección y con Alt+→, la tarea pasa a la
  persona y conserva su fecha; Ctrl+Z la devuelve con su responsable y su fecha anteriores.
- `cambiar`: cambiar solo el plazo no pregunta ni toca las tarjetas; cambiar la persona pide confirmación con cuántas
  tarjetas cambian («Las 2 tarjetas…») y las reasigna.
- `fallo` (ronda 93): el diálogo no se cierra hasta que se guarda; si el servidor lo rechaza (la persona elegida ya no está
  en el proyecto) sigue abierto con la persona y el plazo elegidos y el motivo dentro, y desde ahí se repite.
- `plan`: «Descargar plan (PDF)» (antes «Generar plan»), bajo la cabecera, descarga el PDF sin salir del tablero
  (`plan-…pdf`, `Content-Disposition: attachment`) y avisa «Plan de <persona> descargado»; con la respuesta retrasada
  (`page.route`) el botón queda ocupado (aria-busy, sin aria-disabled, «Generando PDF…») y otro clic no pide otro PDF;
  con un 429 simulado sale el aviso «Has pedido muchos PDF seguidos…». El texto (`pdftotext`) va por vencimiento (Vencidas,
  Hoy, Más adelante, Sin fecha), con lo rellenado de la descripción sin los apartados vacíos, las etiquetas y el aviso de
  la tarjeta de otra persona.
- `tipo`: «Tipo por defecto…» del menú: el «+» de la columna lo preselecciona; con «Ninguno» vuelve el último usado.
- `quitar`: «Sin rol» quita persona, plazo y «Descargar plan (PDF)»; las tarjetas conservan su responsable y su fecha.
- `movil`: a 390 px (nombre largo) la cabecera, el botón y el diálogo caben, sin scroll horizontal.
- `en`: cabecera, menú, diálogo, nota de «New task» y PDF en inglés.

Misma base y servidor (necesita `pdftotext`):
Ronda 91: «Destino de la siguiente aparición» de una columna (`PART=rutinas`). Ronda 93: ese diálogo y «Tipo por defecto»
no se cierran hasta que se guarda.

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-asignacion-e2e.mjs   # PART=rol,entrar,cambiar,fallo,plan,tipo,rutinas,quitar,movil,en
```

### Columna «Compartir fuera» (ronda 68)

Una columna cuyas tareas se publican en una página sin cuenta (`/x/<token>`) para alguien de fuera. Crea su proyecto
privado (`fuera68_*`) con una columna «Proveedor F68», otra «Hecho» terminada, dos tareas y un adjunto de texto (su fichero
en `UPLOAD_DIR`, que el script comparte con el servidor; por defecto `../uploads`); la segunda persona de las pruebas
también es del proyecto. Pone al administrador de las pruebas como ADMIN mientras dura, ya con la sesión abierta (si
iniciase sesión como administrador pasaría por la verificación en dos pasos), y lo devuelve a MEMBER al final.

- `activar`: apagada, el submenú «Rol de la columna» no la ofrece; *Ajustes del proyecto → Tablero → Permitir columnas
  «Compartir fuera»* la enciende.
- `rol`: «Rol de la columna › Compartir fuera» deja la fila en la base y el pie con «Generar web», el aviso corto de lo que se publica
  y la caducidad («Caduca tras 1 mes sin uso»), que rota «1 mes → 3 meses → 7 días → 1 mes» (y se guarda); la marca de la cabecera dice «sin generar».
- `generar`: el diálogo enseña la dirección `/x/<token>` (con `data-pz-no-capture`), «Enviar por email» es un `mailto:`
  con la dirección, dice hasta cuándo vale; en la base, la huella y el token cifrado (`v2.…`, nunca en claro). La marca
  pasa a activo y el botón a «Actualizar web», que vuelve a enseñar la misma dirección; la segunda persona del proyecto
  también la ve con el botón «Link» (nombre accesible «Link: enlace de la web»). Ningún registro lleva el token.
- `fuera`: en otro contexto sin sesión, la página responde con `X-Robots-Tag`, `Referrer-Policy: no-referrer` y
  `Cache-Control: no-store`, sin `<script>`; enseña solo las tareas publicadas. «Marcar como hecha» la lleva a «Hecho»
  y el tablero abierto la ve sin recargar; Ctrl+Z en la app la devuelve. Cambiar la fecha y comentar (firmado
  «Proveedor F68 (fuera)», también en el historial); los registros de lo de fuera llevan «/x/…» y ninguno el token; el
  adjunto se descarga con su nombre y uno ajeno da 404. Una tabla de seis columnas en la descripción (ronda 83), a 375 px en
  claro y en oscuro: celdas con borde y relleno, cabeceras a la izquierda, y la tabla se desplaza en horizontal sin que la
  página se ensanche.
- `nuevo`: sin el token cifrado (como tras cambiar la clave sin rotarla), el botón «Link» explica que no puede
  enseñar la dirección; «Crear un enlace nuevo» pide confirmación y da otra dirección; la anterior responde 410.
- `revocar`: el botón «Link» → «Revocar enlace» (con confirmación): la dirección responde 410 con «Esta lista de
  tareas ya no está disponible…» y la marca dice «Enlace revocado por <nombre>…».
- `apagar`: apagarla en Ajustes (confirmando si hay enlaces) quita el pie y la opción del submenú.


Ronda 91: el día en que caduca el enlace, en la zona horaria de la app (`PART=zona`). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node tablero-fuera-e2e.mjs   # PART=activar,rol,generar,fuera,nuevo,zona,revocar,apagar
```

## Detalle de la tarea

### Comentarios a la vez, red lenta, dos pestañas y release renombrada (caza de bugs 48c)

Tres personas comentan a la vez la misma tarea en varias rondas (todas ven todos los comentarios, en orden y sin «Ver
anteriores»), editar el propio comentario en el móvil (el botón dice «Editar»; un admin no edita el ajeno pero sí lo
borra; la mención nueva avisa una sola vez, la otra persona ve «(editado)» en vivo, queda en el historial y se deshace;
ronda 57), el editor de la descripción con red lenta (CDP, y el trozo del editor retrasado 6 s: lo tecleado antes y
durante su llegada no se pierde), dos pestañas de la misma persona guardando la descripción (la segunda, que la escribía a
la vez, recibe el aviso; una sola pestaña guardando seguido no) y una release cuyo texto se generó antes de renombrar una tarea.
Ronda 93, `borrador`: la subtarea a medio escribir y el comentario en edición vuelven al recargar y se borran al guardar,
cancelar o descartar; si el comentario ha cambiado entretanto se elige («Quedarme con la mía» / «Usar la otra»), si se ha
borrado se puede copiar lo escrito, y otra persona en el mismo navegador no ve nada. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node detalle-comentarios-e2e.mjs   # PART=comments,edit,borrador,desc,tabs,rel
```

### Editar en el detalle: tipo, foco, conflicto, avisos e imágenes en la descripción (rondas 67 y 68)

Un cambio de tipo sin conexión no se guarda y el selector, el título y la descripción vuelven a los de antes (con red sí se
guarda); tras «Guardar descripción» el foco queda en la descripción guardada, la sección no se mueve e Intro la vuelve a
editar; al volver a la pestaña (otra pestaña delante y el foco devuelto sin elemento de origen) la descripción no se abre
sola; con la descripción a medio escribir, un cambio de tipo que choca con el título que otra persona acaba de cambiar
(su canal en vivo cortado para que no lo vea) avisa del conflicto y deja lo escrito en el editor, que luego se guarda; si
la otra persona cambió también la descripción, se avisa junto a los botones y al guardar choca sin pisarla, con «Copiar tu
texto»; el aviso del cambio de tipo dice «plantilla de la descripción aplicada» o «quitada» (y nada con una descripción
escrita por la persona) y su «Deshacer» nombra la tarea sin el prefijo del tipo; una imagen pegada (`ClipboardEvent`
sintético con un `File`) o soltada en la descripción en edición se adjunta y se inserta donde está el cursor (editor con
barra y Markdown), y fuera del editor solo se adjunta; arrastrar un archivo que solo se adjunta (un ZIP, o cualquiera en
«Nueva tarea») sobre la descripción saca «Suelta para adjuntar» sin la línea de soltar en el texto, que sí sale al arrastrar
texto o una imagen sobre la descripción en edición del detalle («Suelta para insertar en la descripción»; ronda 83); un clic
en el hueco a la derecha de una línea, hasta el borde (elemento de lista, línea partida, párrafo, cita; con el editor
abierto o con doble clic en la vista de lectura), deja el cursor al final de esa línea, y arrastrar desde el margen sigue
seleccionando (ronda 83); con la subida retenida (`page.route`), «Guardar descripción» y
cerrar con «Descartar cambios» no guarda nada al llegar la imagen, «Cancelar» y volver a abrir no hereda la subida ni la
deja cerrar el editor nuevo, y el «Guardar» del pie espera a la imagen y la guarda en el texto; y el pie dice «Deshacer
todo» a 1500 y 2100 px. Ronda 86: cada tarea conserva su borrador (`PART=borrador`) y una captura pegada sin red se
reintenta sin duplicarse (`PART=captura`).
Ronda 92: Ctrl+Intro no toca lo seleccionado ni las tablas (`PART=ctrlintro`), el foco en las subtareas y al descartar
(`PART=teclado`), y recargar con «Nueva tarea» al lado (`PART=allado`).
Ronda 91: la lista de «@» en los dos editores, que sigue al texto y se cierra al salir (`PART=arroba`), y el buscador de
«Bloqueada por», con las terminadas detrás (`PART=bloqueo`).
Ronda 94: la fecha tecleada con el año en dos cifras o a medias (`PART=fecha`); un doble clic que abre un diálogo no lo cierra
ni acepta su pregunta (`PART=doble`); lo escrito con los botones de la barra se ve con ese formato en la tarea guardada, sin
marcas a la vista (`PART=formato`); y, con el teclado, la flecha abre los desplegables sin elegir y el foco no se pierde en la
barra de selección ni en los comentarios (`PART=focos`). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node detalle-edicion-e2e.mjs   # PART=tipo,foco,pestana,conflicto,aviso,imagen,soltar,clic,lenta,captura,pie,borrador,literal,pegado,ancho,arroba,bloqueo,ctrlintro,teclado,allado,fecha,doble,focos,formato
```


## Copias de tareas

### Copias con adjuntos y release con barra de formato

Duplicar una tarea con una imagen y un archivo (botón del detalle, Ctrl al soltar en otra columna, Alt+Mayús+D y en el
móvil a 390 px): la copia tiene sus propios adjuntos (ids nuevos, mismo contenido y miniatura), el documento de Google
enlazado y las subtareas sin marcar; borrar el adjunto de la original no toca el de la copia; deshacer y rehacer la
copia; con la cuota del proyecto justa se copian los que caben y se avisa del resto. Duplicar una tarea que se repite
(Ctrl al soltar, Alt+Mayús+D y el botón del detalle): la copia nace sin repetición y el aviso lo dice. Release con la preferencia «Con
barra de formato»: editor con barra sin Editar / Vista previa; sin tocar nada, Copiar todo, .md y .txt dan lo mismo que
con Markdown; al editar solo cambia lo editado; cambiar el pie o quitar la cabecera con el texto ya editado; negrita de
la barra; desplegar guarda lo editado; release de 300 tareas (tiempo de carga, por tecla frente a un campo de texto y
Copiar todo) y el móvil a 390 px. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node copias-adjuntos-e2e.mjs   # PART=dup,drag,keys,quota,mdup,rel,big,mrel
```

### Copia con imagen, sin red y «Repetir» en un borrador (caza de bugs 49)

La copia de una tarea (Ctrl al soltar en otra columna) con una imagen en la descripción (`![…](/api/attachments/…)`)
apunta a su propio adjunto y se sigue viendo tras borrar el de la original; mover una tarea en el calendario sin red
vuelve a su día con «Sin conexión: no se ha guardado» y con red se guarda; sin red, el interruptor «Borrar los borradores
al cerrar sesión» de *Mi perfil* vuelve a como estaba y «Borrar release» no se queda ocupado; en *Nueva tarea* recuperada
de un borrador, el día de «Repetir» sigue a la fecha límite si no se eligió a mano. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node copias-imagen-sin-red-e2e.mjs   # PART=dupimg,cal,drafts,reldel,repdraft
```

## Pegar, importar y exportar

### Pegar

Imágenes pegadas en *Nueva tarea*, en el detalle y en el tablero (una sola vez, sin avisos, con el foco en cualquier
sitio), tablas pegadas desde Word, Google Docs, una web o una hoja de cálculo, y listas de Word (ronda 93). Misma base y servidor que el tablero:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node pegar-e2e.mjs
```

### Copiar y pegar una tarea como JSON (rondas 53 y 54)

Con el detalle de una tarea abierto, Ctrl+C sin texto seleccionado copia la tarea entera como JSON (formato
«pizarro.task», `src/lib/task-json.ts`; del responsable van su id y su nombre, nunca el email; la suite lee el
portapapeles con los permisos `clipboard-read` y `clipboard-write` de Playwright) y el indicador de la cabecera dice
«Tarea copiada»; con texto seleccionado (en el título o en la página) copia ese texto. Ctrl+V fuera de un campo de texto
escribe en la tarea abierta la del portapapeles (título, descripción, fecha, responsable, campos opcionales, enlace,
columna, etiquetas, subtareas y dependencia), con una sola entrada de deshacer: Ctrl+Z la devuelve entera (y borra la
etiqueta que creó), Ctrl+Mayús+Z la vuelve a pegar y «Cancelar» también la descarta. Ctrl+V es estricto: solo con
exactamente un JSON de tarea con su marcador; un JSON roto, sin marcador, en un bloque ```json, con texto alrededor, en
una lista o dos seguidas no hacen nada. Dentro de un campo el JSON se pega como texto y, con la descripción sin guardar,
pegar la tarea pregunta antes. Los botones «Copiar tarea» e «Importar tarea» (desde el portapapeles, tolerante con lo
que escribe una IA, con aviso si hay varias tareas o ninguna; desde un fichero .txt; con el teclado; sin permiso para
leer el portapapeles, cuadro para pegarlo a mano; en el móvil, juntos en un botón «⋯» «Más opciones de la tarea» que cabe en la
cabecera y deja sitio al título, también con el teclado), la barra de progreso de las subtareas solo con alguna y los
textos en inglés. Misma
base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node importar-json-detalle-e2e.mjs   # PART=copiar,pegar,texto,invalido,menu,ingles
```

### Importar y exportar tareas en JSON (ronda 54)

En la cabecera del tablero, junto a «Varias tareas», «Importar» abre el diálogo de importar (cargado aparte): pegar en el
cuadro, «Desde el portapapeles», «Desde un fichero» (.json, .csv, .txt) o arrastrar el fichero encima; vista previa con la
columna a la que irá cada tarea y sus avisos, las que no se pueden leer y «Columna de destino» (la de cada tarea o una
para todas). Se importan con un solo deshacer (que borra también las etiquetas creadas), historial en cada tarea,
dependencias por título dentro del lote y hacia las que ya había, y responsable por id. Ctrl+V en el tablero con un JSON
de tareas exacto abre el diálogo con el texto (con texto alrededor, no). Un fichero de más de 2 MB (300 tareas con eñes,
€ y emojis) se importa por la ruta `/api/projects/[id]/import-tasks` (las acciones admiten 1 MB); sin red, con la sesión
caducada o con un 413 de un proxy por delante, el aviso de siempre. Con tarjetas marcadas el botón pasa a
«Exportar (N)»: «Descargar .json» (nombre `tareas-<proyecto>-<fecha>.json`, sin emails) y «Copiar»; lo descargado se
vuelve a importar con la dependencia hacia la copia nueva. «Nueva tarea»: «Copiar tarea» e «Importar tarea» van en la
cabecera junto a la X, como en el detalle (en el móvil, juntos en «⋯»); «Copiar tarea» copia lo escrito, «Importar
tarea» rellena el formulario (pregunta antes de sustituir y avisa de lo que no admite), desde un fichero y con Ctrl+V
estricto fuera de un campo. Ctrl+V de una tarea copiada (de otra instalación, con Markdown largo, tipo «Respuesta» y
columna del proyecto) la importa entera con el foco en el título vacío, en cada selector, en un tipo, en un botón, en la
fecha, en una zona vacía o en una caja con el formulario sin tocar; con algo escrito pregunta, y en otra caja se pega como
texto; varias tareas avisan; desde el «+» de una columna manda la del JSON si existe (si no, la de la columna). Etiquetas
(solo las del proyecto), color y enlace al crear, al importar (aviso de las etiquetas que no existen) y al copiar; con el
selector de proyecto se quedan las etiquetas que existen en el otro. En el móvil (390 px): «Crear varias tareas» con JSON pegado ofrece importarlas, el diálogo
cabe, la barra de selección tiene «Exportar»; en «Nueva tarea», zona de toque de 40 px en los chips de tipo, el «+» de
subtareas y las muestras de color, y la flecha propia de los desplegables a 6 px del borde. En inglés y en modo oscuro. De otros Kanban (`PART=otros`): un tablero de
Trello por «Desde un fichero» («Formato detectado: Trello (tablero)», avisos de la archivada y del comentario, lista →
columna por nombre o la primera, checklist → subtareas, etiqueta nueva, responsable por nombre), un CSV de Jira guardado
en Windows-1252 (eñes bien leídas, dos columnas «Labels» juntas, referencia en la descripción), un CSV de Asana con la
línea «sep=;» de Excel (la tarea completada no se importa y la fecha de una subtarea se pierde: las dos cosas se avisan
en la vista previa) y una tarjeta de Trello pegada en «Nueva tarea». Con la respuesta del servidor perdida (`PART=retry`: `route.fetch()` y luego `route.abort()`),
reintentar «Importar» crea la tarea una sola vez (clave de reintento; una sola fila y una sola tarjeta, también tras
recargar).
Ronda 91: «Varias tareas» en otro proyecto, con fallo de carga y con la columna borrada (`PART=varias`), y el progreso
de exportar sin conexión y con la sesión caducada (`PART=progreso`). Ronda 94: lo que no entra al importar se queda en el
diálogo para leerlo con calma (`PART=avisos`). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node importar-exportar-e2e.mjs   # PART=importar,exportar,nueva,pegar,extras,movil,ingles,oscuro,otros,retry,varias,progreso,avisos
```

## Calendario

### Tareas que se repiten

«Repetir» en *Nueva tarea* (junto a la fecha límite; el día sigue a la fecha mientras no se elija a mano; se guarda al
crear), las apariciones futuras previstas en el calendario (tenues, con borde discontinuo e icono de repetir, abren la
tarea original; ninguna hoy ni antes, ni de una tarea repetida sin fecha límite; un mes dos años después), la serie con
`RRULE` en la suscripción `.ics`, y lo mismo a 390 px. Desde la ronda 89 (`undo`), «Deshacer» del calendario no toca otro
cambio posterior y la cabecera del móvil sigue a la vista; desde la ronda 94, Ctrl+Z deshace varios cambios uno a uno, dice cuándo no
quedan y se salta el de una tarea borrada.
Desde la ronda 93, `suelta`: soltar una barra de varios días (tarea o entregable) fuera de la cuadrícula no la mueve, con el
ratón y con el dedo.
Y `borrada`: mover algo que otra persona ha borrado lo quita de la vista y deja el foco en lo de al lado.
Y `volver`: Mis tareas, Calendario y Releases se ponen al día al volver a la pestaña, como mucho una vez por minuto, sin
moverse de sitio, sin perder lo escrito y nunca con un diálogo abierto. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node calendario-repetir-e2e.mjs   # PART=new,cal,ics,mobile,undo,suelta,borrada,volver,tope
```

## Releases

### Release grande, «+» flotante con el programa lleno y panel de fijas en el móvil (caza de bugs 51c)

Con más de 500 tareas marcadas, «Generar release» se desactiva con su motivo, también en inglés (antes salía el error de
zod en inglés, «Too big: expected array…»); con más de 200 tareas con adjuntos lo hacen «Marcar como desplegado» y
«Descargar adjuntos», y al quitar una se puede seguir. Con un texto de más de 200.000 caracteres (12 tareas con
descripciones de 18.600), «Marcar como desplegado» se desactiva y dice por qué con la cifra («La release tiene 223.825
caracteres y en el histórico caben como mucho 200.000…», también al pasar el ratón), mientras «Copiar todo» y el .md
siguen; con el editor con barra (el de serie), recortar el texto (Ctrl+A y escribir) vuelve a encenderlo y quita el aviso, y
deshacerlo lo apaga otra vez; con 6 tareas vuelve a poderse; antes de abrir ese editor pregunta si
recortarla o elegir menos tareas (ronda 86) (R75; antes solo fallaba al desplegar con «El contenido es demasiado largo.»). En el móvil, con la columna «Programa del curso» a 100 sesiones el
«+» flotante se ve desactivado, como el de la cabecera, y al tocarlo dice por qué sin abrir «Nueva tarea»; en otra columna
o al bajar de 100 vuelve a abrirla. Y el «+» flotante y «Crear varias tareas» ya no tapan la barra «Siempre en la release»
/ «Siempre en el plan» ni las filas del panel abierto (a 390 y 360 px), mientras que una columna sin panel sigue llegando
hasta abajo y en tableta las columnas miden lo mismo. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node releases-grandes-e2e.mjs   # PART=release,adjuntos,largo,flotante,panel
```

## Plan de trabajo para IA

### Plan de trabajo para IA y botones de las columnas especiales (ronda 51)

Un proyecto propio con una columna de cada rol especial: todas muestran su botón de acción (*Generar release*, *Generar
plan de trabajo*, *Publicar programa (PDF)*, *PDF de la semana*, *Ver lista*…) con el mismo aspecto en claro, en oscuro y
en el móvil. En la columna «Plan de trabajo para IA»: el panel «Siempre en el plan», el diálogo en dos pasos (las fijas
con su cadencia, cabecera y pie de serie para Claude Code), el texto generado (contexto, tareas en orden con tipo,
prioridad, etiquetas, fechas, dependencia, subtareas, enlaces y adjuntos), *Copiar todo*, `.md` y `.txt` con su nombre,
quitar el pie, cerrar con cambios, *Guardar en Documentación* («Plan de trabajo – fecha_v1.md», con el texto editado y
*Abrir Documentación*), la versión siguiente moviendo las tareas a otra columna (las fijas no), las plantillas de la
persona y del proyecto, el editor con barra, añadir y quitar fijas, el rol en el menú (se repite y, al quitarlo, sus fijas
pasan a normales), las plantillas en *Mi perfil* y en los ajustes del proyecto, «Curso o charla» con tarjetas de ejemplo y
todo en inglés a 390 px en modo oscuro (versión siguiente a una importada). `PART=retry`: *Guardar en Documentación* con
la respuesta perdida y reintentado deja un solo documento `_v1` (sin subir la versión ni el plan de la columna); si al
guardar no se pueden mover las tareas por falta de red, un solo aviso («El plan se ha guardado en Documentación como…,
pero sin conexión no se han podido mover las tareas…»), sin «no se ha guardado». Borra su proyecto al terminar. Misma
base y servidor:
Ronda 91: la columna de destino que se borra con el diálogo abierto y a quién se asignan las tareas movidas
(`PART=destino`).

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plan-ia-e2e.mjs   # PART=buttons,plan,move,tpl,rich,fixed,role,settings,curso,en,retry,destino
```

### Plan de trabajo: adjuntos, ritmo por columna, columnas vacías y enlaces del pie (ronda 52)

El paso 2 del plan ofrece «Descargar adjuntos (n)»: un ZIP con los adjuntos de las tareas del plan, en una carpeta por tarea
(`adjuntos/03-titulo-de-la-tarea/plano.webp`; con la app en inglés, `attachments/03-task-title/…`, parte `en`), por la misma ruta, con los mismos topes y permisos que el de la release; el
texto cita cada adjunto por su ruta en el ZIP (también la imagen pegada en la descripción) y por su enlace a Pizarro, y a
Documentación solo va el .md. Las tareas fijas «cada dos» o «cada tres» cuentan los planes guardados en su columna (no los
del proyecto), mientras el `_vN` del documento sigue siendo del proyecto. «Publicar programa», «Ver lista»,
«Resumen de presupuesto» y «PDF de la semana» se desactivan sin tarjetas (en el botón y en el menú de la columna; la lista,
sin subtareas, también); el botón enseña el motivo debajo («No hay tarjetas en «Semana»») y es su descripción accesible. Con el texto del paso 2 cambiado,
un enlace del pie («tus plantillas») pide confirmar como cerrar. Necesita que el servidor y el script compartan `UPLOAD_DIR`
(por defecto `../uploads`, donde escribe los ficheros de los adjuntos). Borra su proyecto al terminar. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plan-ia-zip-e2e.mjs   # PART=zip,en,ritmo,vacias,salir
```

### Plan de trabajo para IA: Markdown, título y límite (caza de bugs 51a; plan largo, R75)

El plan generado con descripciones raras: un bloque de código sin cerrar se cierra tras su última línea (antes se tragaba
las tareas siguientes y el pie), ``` dentro de un bloque de ```` queda tal cual, un título setext («Notas» subrayado con
---) pasa a ##### y se conservan los saltos de línea forzados y las tablas; a 390 px el título de «Generar plan de
trabajo» y de «Generar release» conserva el icono y recorta el paso con «…»; y con más de 500 tareas marcadas «Generar»
se desactiva con su motivo. Con un plan de más de 200.000 caracteres (12 tareas largas) y el editor con barra,
«Guardar en Documentación» se apaga con la cifra, recortar el texto lo enciende y deshacerlo lo apaga (R75). `escapar`
(caza de bugs rv8): títulos de tarea y de subtarea con `<Select>`, `__init__`, `*args`, `` `npm ci` `` o `->` van escapados
en el plan y en la release (`\<Select>`, `\_\_init\_\_`…) y se leen tal cual en la vista previa, en el editor con barra (sin
perder `<Select>` ni salir en negrita) y en el histórico; abrir la release con el editor con barra y no tocar nada da en
«Copiar todo» y en lo desplegado el mismo Markdown que con el campo de texto. Las fijas arrastradas entre los paneles de dos planes están en `tablero-fijas-e2e.mjs`
(`PART=planes`). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plan-ia-markdown-e2e.mjs   # PART=markdown,titulo,limite,largo,escapar
```

## Plantillas y programa del curso

### Aplicar plantilla a un proyecto existente (rondas 50 y 51, caza de bugs 50a)

En un proyecto privado propio (lo crea y lo borra la suite), *Ajustes del proyecto → Tablero → Aplicar plantilla*:
«Añadir lo que falte» enseña antes qué columnas, tipos y etiquetas se añadirán, no toca lo que hay y «Deshacer el cambio
de plantilla» lo quita; «Cambiar a esta plantilla» propone el emparejamiento (por nombre y rol; una columna con tareas
sin pareja se conserva, una vacía se propone quitar; una con tareas no tiene «Quitar»), el resumen cuenta las tareas que
se mueven y lo que se añade o se quita, al aplicar no se pierde ninguna tarea y otra persona con el tablero abierto ve
las columnas nuevas sin recargar (y el deshacer, igual); en un proyecto de equipo un miembro sin rol de admin no ve la
sección; a 390 px el asistente cabe (partes `add`, `replace`, `perm`, `mobile`).

Segunda vuelta (partes `estilo`, `fijas`, `generales`, `limite`): en el paso 1, el nombre de cada plantilla elegida
(generales y de la instalación, con «Curso o charla») tiene contraste suficiente (≥ 4,5) sobre su fondo en modo oscuro y
en claro, con un control que comprueba que el estilo antiguo sí fallaba; las tarjetas de opción elegidas de *Mi perfil →
Preferencias* también se leen en oscuro; el resumen de «Cambiar a esta plantilla» dice «3 tareas fijas pasarán a ser
normales» (con sus títulos) solo si su columna deja de ser la de release; «Añadir lo que falte» dice antes y en el
resumen que vuelve a mostrar el tipo general oculto que usa la plantilla, lo muestra y el deshacer lo vuelve a ocultar;
y tras 5 cambios de plantilla en un proyecto en 10 minutos, el sexto avisa («Este proyecto ya ha cambiado de plantilla 5
veces…») y no cambia nada. La sesión de administrador se abre como miembro y pasa a admin (como en el tablero).

Caza de bugs 50a (partes `paso2`, `en`, `archivada`): en el paso 2 de «Cambiar a esta plantilla», un tipo general sin
tareas que la plantilla oculta dice «Ocultar (la plantilla no lo usa)» y uno oculto con tareas, «Conservar (volverá a
verse)», igual que el resumen del paso 3 (en español y en inglés, a 390 px y en modo oscuro); y una tarea archivada de
una columna que el cambio une a otra sale en «Archivadas» como de esa columna y vuelve a ella al recuperarla.

Ronda 93 (parte `guardar`): en *Administración → Plantillas*, guardar una plantilla creada desde un proyecto con 32 tipos
dice «Sobran 2 tipos propios: hay 32 y caben 30.»; con un tipo o una etiqueta repetidos dice cuál, con el foco en su
nombre; corregida, se guarda. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plantillas-aplicar-e2e.mjs
# PART=add,replace,perm,mobile,estilo,fijas,generales,limite,paso2,en,archivada,guardar
```

Límite de «Aplicar plantilla» (en la memoria del servidor): 5 cambios (aplicar o deshacer) por proyecto cada 10 minutos
y 20 por persona y hora. La suite crea un proyecto con id nuevo en cada escenario, así que se puede repetir seguida con
el mismo servidor; el administrador gasta 8 cambios por pasada (`add` 2, `replace` 2, `generales` 2, `paso2` 1,
`archivada` 1) y la segunda persona, 5 (`limite`). Si tras más de dos pasadas en una hora una falla con «Ya has aplicado
o deshecho 20 plantillas…», reinicia el servidor.

### Plantilla «Curso o charla» y «Publicar programa (PDF)»

Crea un proyecto con la plantilla desde *Nuevo proyecto* (la sesión se abre como miembro y pasa a admin, como en el
tablero), comprueba sus columnas (con «Programa», rol *Programa del curso*), tipos y campo *Fecha de inicio*; crea dos
sesiones con el tipo «Sesión» (título y descripción automáticos, fecha y responsable) y otra de varios días con Markdown;
publica el programa con el responsable, lo descarga y comprueba su texto con `pdftotext` (orden, fechas, rango, Markdown
pintado, sin la archivada), la copia «Programa – fecha_v1.pdf» (versión 1) en Documentación y «Abrir Documentación»; la vista previa no
guarda; el PDF en inglés sin guardar; con la Documentación llena (200 documentos) se descarga igual y avisa; y el rol en el
menú de la columna con su icono y su explicación (se puede repetir y quitar). Borra su proyecto al terminar. Necesita
`pdftotext` (poppler-utils). Genera cuatro PDF con la misma persona: el límite es de cinco por minuto, así que entre dos
pasadas seguidas espera un minuto. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plantillas-curso-e2e.mjs   # PART=tpl,pdf,en,full,role
```

### «Programa del curso»: versiones del PDF y tope de 100 sesiones (ronda 51)

Versiones: cada «Publicar» con la casilla de Documentación marcada guarda «Programa – fecha_vN.pdf» como documento nuevo
(no sustituye al anterior); el diálogo dice «(versión N del programa)»; borrada para siempre la 2, la siguiente es la 3;
sin guardar no gasta número; si la respuesta de la segunda se corta (la red se simula con `page.route`), el diálogo dice
«Sin conexión…» y «Publicar» otra vez manda la misma `X-Pizarro-Request-Key` y dice la versión 2, sin guardar una 3 (caza
de bugs rv7). Tope: el contador de la columna dice «99/100»; se crea la 100 con «+», que queda desactivado
con su motivo; arrastrar una tarjeta de otra columna y «Mover a…» a la columna llena avisan («La columna «Programa» admite
como mucho 100 sesiones.») y no mueven nada; con 103 por datos antiguos, el diálogo avisa antes y después de publicar y la
vista previa lleva `X-Pizarro-Program-Omitted: 3`; el rol no se da a una columna con 101 tarjetas; y los textos en inglés a
390 px. Crea y borra su propio proyecto privado. Genera cinco PDF con el admin y tres con la segunda persona (límite: cinco
por minuto y persona): después de `plantillas-curso-e2e.mjs` (cuatro con el admin), espera un minuto (`scripts/e2e-all.sh` arranca un servidor por suite, así que no hace falta). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node plantillas-programa-e2e.mjs   # PART=version,limite,pdf,rol,en
```

## Documentación y formatos del material

### Formatos del material de un curso (ronda 50)

«Generar release» con el texto del paso 2 cambiado pide confirmación al cerrar con Escape, la X o el clic fuera
(«Seguir editando» conserva lo escrito; varias pulsaciones no apilan preguntas; «Descartar cambios» cierra), en los dos
modos del editor; sin cambios, o tras cambiar solo el pie, cierra directo, igual que «Cancelar» en el paso 1. Con la
barra de formato, los párrafos vacíos salen como una línea en blanco (sin `&nbsp;` ni líneas en blanco repetidas) en
Copiar todo, .md, .txt y lo guardado al desplegar; lo no tocado, idéntico. El historial copia y descarga sin `&nbsp;`
una release antigua que lo traía, y «Copiar descripción» tampoco lo deja. Google Slides en la tarjeta (enlace con su
icono, «Nuevo Slides», aviso sin cuenta conectada, `@slides` y `@google` en los dos editores, móvil a 390 px y «Mi
perfil»). Documentación y adjuntos con `.md`, `.pdf`, `.html`, `.docx` y `.pptx`: el HTML se ve en un marco aislado
(sin scripts, origen opaco, sin red ni acceso a la página o al almacenamiento de la app), su dirección lo sirve como
texto plano y como adjunto al descargarlo; un `.html` con `<script>` (y `onerror`, `javascript:`, `<iframe>`, meta
refresh) no ejecuta nada en el origen de la app. La parte `slides` necesita el servidor con Google configurado (valores
de prueba, no llama a Google): arráncalo con `GOOGLE_CLIENT_ID=r50 GOOGLE_CLIENT_SECRET=r50`. Misma base:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node documentacion-formatos-e2e.mjs   # PART=relclose,nbsp,slides,html
```

### Enlaces y codificaciones de los HTML de Documentación (ronda 52, cazas de bugs 50b y 52)

Dos HTML de la misma Documentación enlazados entre sí (`./Tema2.HTML#apartado`, `tema%20tres.html`): el enlace abre el otro
documento en el visor de la app (pestaña nueva, el marco sigue sin permisos) y lleva al apartado; la vuelta funciona igual;
un enlace a un fichero que no está, o que solo existe en otro proyecto (aunque se llame igual), queda desactivado con su
title y no abre nada; un documento en la papelera no se enlaza. Ficheros HTML, texto y Markdown en Latin-1, Windows-1252
(con o sin `<meta charset>`), UTF-16 LE/BE y UTF-8 con BOM que se ven con tildes y ñ, con la descarga tal cual. Un enlace
al propio documento por su nombre («indice.html#abajo» dentro de indice.html, o «./INDICE.HTML») se desplaza dentro del
marco (antes abría una pestaña nueva con el mismo documento en cada clic); un enlace sin ruta («», «?v=2#abajo») es el
propio documento y no sale desactivado; «a%20%20b.html» encuentra «a b.html» (los espacios seguidos se juntan al subir) y
un nombre con tildes descompuestas (NFD, el de macOS) encuentra el suyo. Un binario que empieza por FF FE o FE FF (el BOM
de UTF-16) se sube como fichero para descargar y no como texto, el UTF-16 de verdad se sigue viendo y un HTML con
`<meta charset="unicode">` sin BOM se ve con sus tildes. Y un documento con índice: «Ir al tema 2» (`#tema-2`), «#» y un
enlace interno dentro de un SVG se desplazan dentro del marco aislado, que sigue en el documento (antes cargaba en el
marco la página de la app y quedaba un error), y lo que se pinta no lleva `ping`. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node documentacion-enlaces-e2e.mjs   # PART=enlaces,codificacion,propio,binario,indice,tareas
```

### Notas de Documentación

`e2e/documentacion-notas-e2e.mjs` (v1.76). «Nueva nota» abre una «Nota sin título» en modo edición con el foco en el
texto; lo escrito se guarda solo al dejar de escribir (el indicador dice «Guardado» y el texto está en la fila, sin
fichero); toma como título su primera línea sin marcas («Acta semanal»), en el visor y en la lista sin recargar (v1.77), y
el lápiz del visor le cambia el título, tras lo cual cambiar la primera línea ya no lo cambia. Mencionar con @ a la segunda
persona le deja un solo aviso en la campana aunque se siga escribiendo («… te ha mencionado en la nota «…»», con el texto
de la mención), y al pulsarlo se abre la nota en Documentación. Tras recargar se ve pintada, y lo escrito justo antes de cerrar el visor
también llega. «Fijar en «Notas generales»» (menú ⋯) la sube a esa sección y el botón del visor la quita. El buscador la
encuentra por una palabra de su texto sin tildes ni mayúsculas («CANCION» → «Canción») y no por otra. Dos pestañas
editando a la vez: la segunda recibe «Esta nota ha cambiado en otra pestaña o por otra persona…» (con el foco), ve la versión de la otra y «Quedarme con la
mía» guarda la suya sin pisar nada antes. Con el editor con barra (modo visual) también se guarda. Enviarla a la papelera
desde ⋯ la quita de la lista; en la papelera se ve su texto y se restaura. `enlace` (ronda 83): la nota abierta con
`?doc=` se cierra con Escape y la dirección pierde el `?doc=` (sigue en la Documentación y al recargar no se reabre);
abierta luego desde la lista, la dirección no lo lleva; con Atrás se cierra igual, sin salir de la página; un `?doc=` que
no existe avisa «Ese documento ya no está en la Documentación» y también se quita. Caza de bugs rv8: abierta desde un
aviso de la campana (sin recargar) y cerrada con Atrás, otro Atrás vuelve a Avisos, Adelante a la lista sin `?doc=` y otro
Adelante vuelve a abrir la nota con su `?doc=` (la dirección y el visor coinciden; recargar enseña lo mismo). Ronda 94: en `buscar`,
la nota a la que se le quita la palabra buscada deja de salir; y `titulo`: la nota abierta coge el nombre que le ponga otra persona al
volver a la pestaña, sin pisar el que se esté escribiendo. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node documentacion-notas-e2e.mjs   # PART=mencion,recargar,listo,archivos,enlace,fijar,buscar,titulo,conflicto,visual,papelera (crear va siempre)
```

## Cuentas

### Borrar mi cuenta

*Mi perfil → Cuenta → Borrar mi cuenta*: el único administrador ve el botón desactivado y el motivo; el diálogo pide
contraseña y la palabra BORRAR y avisa, con su lista, de que el proyecto privado propio pasa a ser de equipo (casilla
«Borrar también…» sin marcar); con la contraseña incorrecta no se borra; al borrar se va al acceso con el aviso, se
cierran sus dos sesiones, el proyecto queda de equipo y sin miembros (anotado en el registro) y lo que creó queda como
«Usuario eliminado». En móvil (390 px) activa la verificación en dos pasos desde el perfil y borra con el código de la
app (el diálogo cabe en la pantalla). Quien entra con Google sin contraseña conocida pulsa «Entro con Google y no conozco
mi contraseña», confirma solo con el código de su app y borra también sus dos proyectos privados. *Administración →
Usuarios → Borrar*: el aviso (sin el nombre del proyecto), sin marcar pasa a ser de equipo y marcando se borra. Crea sus
propias personas (`r49_*`). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node cuentas-borrar-e2e.mjs   # PART=block,desk,mobile,google,admin
```

### Lo que queda al borrar una cuenta (ronda 51)

*Volver a entrar con Google* para borrar la cuenta (en español y en inglés a 390 px): el diálogo avisa de que Google
pedirá la contraseña; el enlace lleva a Google con `prompt=login` y `max_age=0` (sin seguir la redirección) y la cookie del
acceso lleva la hora de inicio y la marca de la baja; la vuelta sin contraseña nueva se simula con `?delete=google_stale`
(la comprobación de `auth_time` con un id_token firmado está en test:db): «Google no te ha pedido la contraseña…», sin
quedar confirmada. *Iniciar sesión con Google* sigue con `prompt=select_account`. Al borrarse una cuenta con un proyecto
privado, los dos administradores activos reciben un aviso cada uno (el proyecto borrado con la casilla, ninguno): en la
campana, en español y en inglés, y al pulsarlo se abre el proyecto con su selector, su navegación y su título; en el
móvil, el menú del título lo marca «Not in your projects» y lo añade a su lista. Un administrador que abre un proyecto de
equipo que no está en su lista por enlace (ya en el HTML) o desde *Proyectos existentes* (navegación de la app) lo ve en
el selector marcado «No está en tus proyectos», con la navegación del proyecto; «Añadir a mis proyectos» lo añade (y
solo ese); en el calendario deja de mostrarse. Un miembro sin acceso recibe 404 y no lo ve. Crea sus propias personas y
proyectos (`r51c_*`). Al final (caza de bugs 50b), *Borrar mi cuenta* de quien entra con Google en un servidor sin envío
de emails: «Entro con Google y no conozco mi contraseña» explica solo «Confírmalo volviendo a entrar con Google.» (sin
hablar de un código por email ni pedirlo), en español y en inglés a 390 px en modo oscuro; el enlace lleva a Google con la
marca de la baja (sin seguir la redirección); la vuelta de Google se simula en la base, como en test:db; se borra la
cuenta y su proyecto privado pasa a ser de equipo, y un administrador lo ve en *Proyectos* y *Administración → Proyectos*
y lo abre. Misma base; servidor con Google configurado (valores de prueba, no llama a Google) y **sin** email:
`GOOGLE_CLIENT_ID=r50 GOOGLE_CLIENT_SECRET=r50`, sin `MAIL_OUTBOX_DIR` ni SMTP.

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node cuentas-borrar-restos-e2e.mjs   # PART=google,notice,outside,member,googleonly
```

### Miembros de un proyecto: administradores como miembros e invitaciones (ronda 59)

*Ajustes del proyecto → General*: «Añadir miembro…» ofrece a otro administrador; al añadirlo sale en la lista con la marca
«admin», queda como miembro y con el proyecto elegido, y el recuadro del enlace muestra el del tablero (`APP_URL/p/<id>`), que
«Copiar enlace» deja en el portapapeles; quitarlo de los miembros pregunta antes (al cancelar, el foco vuelve al botón;
ronda 93) y le conserva la elección. *Administración → Proyectos*:
«Añadir miembro…» también ofrece administradores, que salen como miembros (con la marca) y no como botón «elegido / no
elegido». «Invitar por email» (servidor sin email): crea la cuenta como invitación ya dentro del proyecto, con el nombre
sacado del email, y el recuadro da el enlace de invitación para pasarlo a mano; la persona lo abre en otro navegador,
elige su contraseña, «Iniciar sesión» lleva `?next=/p/<id>` y entra directamente en el tablero. Un miembro (no admin) de
un privado añade miembros pero no ve «Invitar por email». A 390 px el recuadro del enlace cabe sin desbordar. Crea sus
propios proyectos y la persona invitada (`inv59_*`). Misma base y servidor que `tablero-e2e` (sin email):

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node cuentas-invitar-e2e.mjs   # PART=assign,admin,invite,member,mobile
```

### Una URL por tarea y pedir acceso a un proyecto (ronda 77)

- `url`: el enlace con `?task=<id>` abre el tablero con la tarea y la dirección suma `#task=<id>` (el fragmento no cambia la
  clave del segmento de la página; cambiar la búsqueda sí, y Next volvía a montar el tablero en cada refresco); cerrarla
  quita los dos. Abrir una tarea desde el tablero pone `#task=<id>` (conservando `?vista=`); «Atrás» cierra el detalle y lo
  quita, «Adelante» lo reabre, recargar con el fragmento reabre la tarea y un fragmento de una tarea que no está da el aviso
  de siempre. Con la tarea abierta y el título cambiado, otra persona cambia otra tarjeta en vivo: el detalle sigue abierto,
  lo escrito sigue ahí y el fragmento también. «Copiar enlace» sigue copiando `?task=` (también el de la tarea abierta desde
  «Bloqueada por», cuya dirección lleva el fragmento de la nueva; permisos de portapapeles de Playwright).
- `hash`: sin sesión, el login conserva `#task=<id>` y al entrar vuelve a la tarea abierta; con sesión y sin acceso,
  «Pedir acceso» apunta en la petición la tarea del fragmento.
- `ctrl`: Ctrl+clic en una tarjeta abre una pestaña nueva con la tarea abierta y no abre el diálogo en la actual.
- `noaccess`: una persona sin acceso abre el enlace de una tarea de un proyecto privado: «No tienes acceso a este
  proyecto», sin el nombre del proyecto ni en el HTML ni en el título; «Pedir acceso» deja «Ya has pedido acceso…» (también
  tras recargar, y con la tarea del enlace en la petición); un proyecto que no existe da la página «No encontrado».
- `approve`: el miembro ve el bocadillo junto a «Avisos» con «1» y la sección «Peticiones de acceso» en Avisos; «Aprobar»
  hace miembro a la persona, borra la petición y quita el bocadillo; ella recarga el enlace y entra con la tarea abierta, y desde Avisos (sin recargar) el aviso «… te ha dado acceso…» abre la tarea.
- `typed` (v1.82): `#task=` cambiado a mano en la dirección (como escribirlo en la barra): sin tarea abierta abre la del fragmento; con otra abierta pasa a esa; Esc la cierra sin reabrirse; una que no está avisa.
- `reject`: una tercera persona (creada y quitada en el escenario: el tope es de 3 peticiones por hora) pide acceso y se rechaza: la petición queda rechazada con su fecha, sus avisos desaparecen, no es miembro y vuelve a ver «Pedir acceso»; al pedir otra vez queda pendiente en «Avisos» sin avisar de nuevo (v1.82).
- `retry`: crear una tarea con la respuesta del servidor perdida (`route.fetch()` y luego `route.abort()`) y reintentar
  deja una sola tarjeta y una sola fila (la clave de reintento), también tras recargar.

Crea su propio proyecto privado (`acc77_proj`) y usa la segunda persona de QA como quien pide acceso. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node cuentas-acceso-e2e.mjs   # PART=url,hash,typed,ctrl,noaccess,approve,reject,retry
```

## Interfaz y textos

### Carga de proyecto y «Adjuntos y límites» (ronda 49)

El indicador de carga de las páginas de proyecto (respuestas lentas simuladas: desde la ronda 51, el esqueleto del
tablero, con cuatro columnas con su cabecera, aparece pasados ~200 ms, la región viva dice «Cargando…», ocupa el hueco de
la página sin mover la barra lateral, Releases y Documentación tienen el suyo, y con movimiento reducido no brilla) y los botones de limpieza de *Ajustes del proyecto → Adjuntos y límites*: desactivados y
con la tarjeta atenuada sin nada que borrar (también según el filtro de antigüedad), activos con ficheros, y la nota «i».
Crea y borra su propio proyecto privado. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-carga-e2e.mjs   # PART=load,storage
```

### Esqueletos de carga, icono de la app, HTML sin `<link>` y copias con segundos (ronda 51)

- `skeleton`: al ir al tablero con la respuesta lenta, su esqueleto (cuatro columnas con la forma de su cabecera, la
  cabecera del tablero, brillo; huesos claros en claro y oscuros en oscuro); Releases, Documentación y Ajustes con el
  suyo; en una carga rápida no llega a verse; en móvil, una sola columna, la barra de pestañas y nada se sale.
- `icon`: *Administración → Ajustes → Icono de la app*: el color elegido llega al manifiesto (pedido sin sesión), al
  favicon, al apple-touch-icon y a la pantalla de acceso; los PNG miden lo que dicen y son del color del tema; el nombre
  bajo el icono es el de la organización. Deja la instalación como estaba.
- `html`: un HTML con `dns-prefetch`, `preconnect`, `prefetch`, `prerender`, `modulepreload`, `preload`, hoja de estilo e
  icono (también en mayúsculas, en el cuerpo y dentro de un SVG) se ve sin ningún `<link>` y sin pedir nada a esas
  direcciones.
- `backups`: con un `status.json` de prueba, el aviso de reducción dice la hora de las copias con segundos y sus nombres;
  si llega otra copia (del mismo minuto) antes de confirmar, dice cuál era y cuál es. Necesita el servidor con
  `BACKUP_KEY` (y `BACKUP_PAUSE=1`); sin ella se salta con una nota. Deja el `status.json` que hubiera.

Crea y borra su propio proyecto privado. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-esqueletos-e2e.mjs   # PART=skeleton,icon,html,backups
```

### Detalle de tarea al instante, flechas en opciones e iconos de la raíz (ronda 52)

- `optimista`: con las acciones del servidor 3 s más lentas, archivar y borrar desde el detalle cierran el diálogo y quitan
  la tarjeta al momento (el servidor termina después; Deshacer la devuelve); sin red (`setOffline`) la tarjeta vuelve a su
  sitio, sale «Sin conexión» y nada se guarda.
- `columna`: dos cambios de columna seguidos desde el detalle con respuestas lentas: la tarjeta queda en la última (turnos por
  tarjeta, como Alt+flechas).
- `flechas`: «Icono de la app» (Administración) y «Tema de color» (Mi perfil): una sola parada de Tab, flechas en las cuatro
  direcciones (eligen y guardan), vuelta de extremo a extremo, Inicio y Fin; también el selector de idioma. En el icono, con
  las flechas se guarda una sola vez al parar (~300 ms), o antes si el foco sale del grupo o se navega a otra pantalla; un
  clic guarda en el acto (se cuenta por las líneas `settings.saveAppIcon` del registro, que tarda unos segundos en escribirse).
- `iconos`: `/favicon.ico`, `/apple-touch-icon.png`, `/icon.png` y `/icon.svg` en el color de la instalación (azul sin
  ajuste), con caché corta, ETag y 304 con `If-None-Match`; nombre corto del manifiesto y título de iPhone de 12 caracteres como mucho. La caché de ajustes
  del servidor dura 30 s, así que esta parte puede tardar unos segundos en cada cambio.

Restaura lo que toca (rol, tema, icono y nombre de la organización). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-detalle-iconos-e2e.mjs   # PART=optimista,columna,flechas,iconos
```

### Textos breves, notas «i» y botones sin efecto (ronda 49)

Fuera de *Ajustes del proyecto*: en *Administración → Usuarios* la descripción es de una línea y el «por qué» sale en la
nota «i» (se abre al pulsar y se cierra con Escape); una nota dentro de un diálogo (borrar un usuario) se cierra con Escape
sin cerrar el diálogo. Botones desactivados cuando no harían nada: «Limpiar» en *Logs* sin filtros, «Guardar» las cuotas
de *Ajustes → Almacenamiento*, «Guardar» el nombre y «Guardar» de los avisos por email de *Mi perfil* sin cambios, «Cambiar contraseña» sin
rellenar, «Partir del texto por defecto» con ese texto ya puesto y «Todas»/«Ninguna» al generar una release. La nota cabe
a 390 px. *Ajustes* e *Integraciones* son dos pestañas (ronda 57): el email, Google y Telegram/WhatsApp solo están en
`/admin/integrations` (la redirección de las anclas antiguas de Ajustes se retiró en la ronda 68). *Mi perfil → Avisos*
muestra «Avisos en este dispositivo» (push, v1.78) con su interruptor o, sin permiso, con la explicación. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-textos-e2e.mjs   # PART=admin,profile,release,traductor
```

### Auditoría de escritorio y móvil (ronda 56)

`interfaz-auditoria-e2e.mjs`. **hyd**: recorre las páginas principales (tablero, detalle con `?task=`, releases, documentación, las
pestañas de Ajustes del proyecto y de Mi perfil, Mis tareas, calendario, avisos, historial y todas las de Administración)
como administrador, en escritorio y a 393 px, con el navegador en Europe/Madrid y es-ES o en America/New_York y en-US (el
servidor, en UTC), y con un proxy delante que cambia cada email del HTML por un enlace «[email protected]» (lo que hace la
«Email Address Obfuscation» de Cloudflare): falla con cualquier error de hidratación de React (#418 y compañía). También
el acceso y las páginas legales sin sesión. **tabs**: `?tab=plantillas` y `?tab=Board` llevan a su pestaña (la dirección
pasa al id en el cliente, y `?tab=board#labels` conserva el ancla; después, crear un tipo no sube ni recarga la página), una desconocida abre la primera con un aviso y una de gestión, para quien no gestiona, dice por qué; igual
en Mi perfil. **informe**: un miembro ve las personas por su nombre, ni el email de otra ni el externo entero (sale
enmascarado) y sin «Otra dirección…»; guarda eligiendo a otra persona y un administrador pone una dirección externa.
**cal**: «1 vencida de antes de este mes» con su enlace; una vencida del mes lleva el mismo rojo que «Mis tareas»; a
393 px, con vencidas de antes el aviso queda a la vista y «Ir a hoy» deja hoy arriba; sin ellas, el mes actual se abre
con hoy arriba. **mis**: «1 tarea»/«2 tareas en todos tus proyectos.», una tarea roja de
«Más adelante» sin marca de vencida (su color, en un punto) y la vencida con el borde rojo; sin filtros, una línea de resumen
con un enlace a cada grupo con tareas, `?filter=overdue` redirige a `/my-tasks` y, a 390 px, el enlace baja hasta su grupo sin
desbordar. **hist**: Historial de versiones con las 10 últimas (anota el peso del HTML y del payload RSC), «Ver más» trae
el resto y lleva el foco a la primera nueva, el buscador encuentra la más antigua, `#vX.Y.Z` de una antigua baja hasta
ella y, a 390 px, sin desbordar; desde la ronda 72 no hay entrada «Historial de versiones» en el menú lateral y se llega
pulsando la versión del pie («Historial de versiones (vX.Y.Z)»), también desde el menú del móvil (en **movil**). **movil**: en Usuarios a
393 px el nombre y el email tienen sitio, las acciones están en «⋯» (y abren su diálogo) y en el escritorio siguen los
iconos; en las pestañas de Administración, el indicador de que hay más a la derecha (y a la izquierda al final); el pie
del menú lateral se ve entero. **tema**: con el sistema claro y Pizarro oscuro, theme-color oscuro, y cambia al momento
al elegir otro tema. **a11y**: «Ver como lista» con aria-pressed y el mismo nombre; «Avisos» dice cuántos hay sin leer;
con «Nueva tarea» abierta el resto queda inert (fuera del árbol de accesibilidad de Chromium) salvo los avisos
emergentes, con la confirmación de descartar encima también «Nueva tarea», y al cerrarla vuelve con el foco dentro; axe
sin botones ni enlaces sin nombre; «Abrir menú» con aria-expanded.

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-auditoria-e2e.mjs   # PART=feedback,hyd,tabs,informe,cal,mis,hist,movil,tema,a11y
```

### Móvil y ayudas (ronda 92)

`interfaz-movil-e2e.mjs`. **lista**: con 40 tareas vencidas, la vista «Lista» se desplaza sola, sin que la página baje con ella, a 390 y
1280 px. **toque**: ningún punto del «+» de una columna, ni de *Archivar*, *Duplicar* y *Borrar* en el detalle, activa al botón de al
lado; el asa y la casilla de cada subtarea, *Editar*, *Responder* y *Borrar* de un comentario y el *Historial* responden en 40 px de alto
sin pisarse, a 390 y 320 px, y con ratón las filas no crecen. **atras**: «atrás» cierra el desplegable abierto (opciones de columna,
filtros, calendario, el menú de una tarea) y se queda en la página; cerrarlo de otra forma, girar, recargar o un cambio en vivo no dejan
entradas de más; elegir otro proyecto o un filtro del calendario navega; la lista de «@» no toca el historial, y con ratón «atrás» cambia
de página. **flotantes**: al cerrar «Nueva tarea» el foco vuelve al «+»; un segundo toque seguido no abre otra; deslizar de lado no hace
el «atrás» del navegador. **teclado**: con la zona visible encogida, los avisos salen por encima (iOS) y el pie de una nota se recoge
(Android); los campos miden 16 px también en horizontal. **letra**: al 150 % el título no se aplasta y el detalle no se sale. **girar**:
un menú abierto se cierra si su botón deja de verse. **estrecho**: los textos de la barra de selección (844 y 1280 px, en español y en
inglés), de Novedades, de «Proyectos existentes» y, con nombres de 60 letras sin espacios, de *Ajustes → Tablero* (320 px) caben.
**cabecera** (ronda 94): el margen del sistema (muesca) no corta la cabecera ni el menú. **visor** (ronda 94): en la imagen ampliada, deslizar el dedo pasa de una a otra; un roce, un gesto vertical o dos dedos, no. **lector**: el tablero tiene un solo título de página, también en el
móvil, y cada casilla de una descripción se llama como su línea. **version**: el aviso de versión nueva se puede quitar. **acceso**: tras un
fallo el foco va a la contraseña, y «Recuperar contraseña» anuncia el resultado. **contraste**: con `forced-colors`, lo elegido y los
colores se distinguen.

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node interfaz-movil-e2e.mjs   # PART=lista,flotantes,visor,toque,atras,teclado,cabecera,letra,girar,estrecho,lector,version,acceso,contraste
```

## Accesibilidad

### Arreglos pequeños de la caza 52 (segunda tanda)

«Reintentar» tras un ZIP de adjuntos cambiado a mitad de descarga vuelve a poner «Descargar adjuntos» desactivado y con el
indicador de carga. Un enlace `?doc=` a un documento de la papelera avisa «Ese documento está en la papelera» y uno
inexistente (o de otro proyecto, sin revelar nada) «Ese documento ya no está en la Documentación». Los botones de las
columnas especiales sin tarjetas (y sus opciones de menú) usan `aria-disabled` y, al tocarlos, muestran su motivo como
aviso. Cada opción de «Cómo se envían los emails» se nombra por su título (`aria-labelledby`) y su descripción va en
`aria-describedby`. Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3276 DATABASE_URL=$DBURL node accesibilidad-columnas-e2e.mjs   # PART=zip,doc,columnas,mail
```

### Arreglos de la caza 54

En el histórico de releases, la descripción de cada tarea (y la línea de adjuntos) va en su párrafo debajo del punto, y
una release guardada con el texto antiguo se sigue viendo; el título es un `<h2>` con el botón dentro (la cabecera entera
sigue abriéndola) y, sin portapapeles, «No se pudo copiar» sale como error. En el móvil, «Archivadas» del menú lateral lo
cierra. En el calendario, «Proyectos» y «Responsable» se llaman «Proyectos: <lo elegido>» (axe sin
`label-content-name-mismatch`) y al cerrar «+N más» con Escape o «Cerrar» el foco vuelve al botón que lo abrió (con clic
fuera, no). En «Aplicar plantilla», el rol de la columna de destino va tras « · ». Un enlace de un HTML a
`guia.md#instalacion-rapida` (o con tildes) abre el Markdown en ese apartado. Y borrar va en un menú «⋯» (`PART=borrar`):
en el histórico, «Más acciones de la release R<n>» al final de la fila de Copiar/.md/.txt con «Borrar adjuntos» (solo si
hay adjuntos) y «Borrar release», cada uno con su confirmación; en la Documentación, «Más acciones de «<nombre>»» por
documento con «Descargar» y «Enviar a la papelera»; con teclado (Intro, ↓, Escape devuelve el foco) y a 390 px (el
botón y el menú caben aunque el nombre sea largo; al enviar a la papelera el foco pasa al otro documento). Misma base y
servidor:

Y (ronda 60, `PART=resaltar`) lo buscado en Releases sale resaltado (303 marcas en una release de 300 tareas en menos de
3 s, tildes y mayúsculas originales, enlaces y código intactos, adjuntos y línea de datos, contraste en claro y oscuro,
«Copiar» sin marcas).

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node accesibilidad-releases-e2e.mjs   # PART=release,menu,cal,plantilla,md,borrar,resaltar
```

## Red, sin conexión y formularios

### Formularios sin red, IP del cliente y páginas legales (ronda 49)

Crear un usuario en *Administración → Usuarios* y guardar *Mi perfil* sin red (`context.setOffline`): sale «Sin conexión:
no se ha guardado» y el aviso fijo, nunca «Algo ha fallado», y lo escrito sigue en el formulario; al volver la red se
guarda. Deshacer «Enviar a la papelera» de un documento sin red. Con el servidor sin `TRUST_PROXY` (`npm start` o `next
start`), unas cabeceras `X-Real-IP` / `X-Forwarded-For` inventadas no llegan a la sesión ni al registro. Privacidad,
condiciones y licencia llegan pintadas sin JavaScript. Desde la ronda 90: `reintento` (la respuesta de un alta se pierde y
al repetir no se crea dos veces) y `ajustes` (guardar una etiqueta no pisa el color que puso otra persona, el foco al
editar y borrar con el teclado, y la pregunta «Cambios sin guardar» en entregables, en *General* y en *Mi perfil*). Desde la
ronda 93: `descartar` («Nuevo usuario» con datos escritos pregunta al cerrar con Escape, fuera, la X o Cancelar; vacío, no) y
`choque` (dos administradores cambian la misma descripción del proyecto: el aviso, «Quedarme con la mía» y «Usar la otra»).
Desde la ronda 94: `recargar` (lo guardado con la respuesta perdida no se duplica tampoco tras recargar) y `temprano` (enviar un
formulario antes de que cargue el JavaScript no lo recarga ni borra lo escrito). Desde la ronda 95: `administradores` (el espacio
de un proyecto, el icono de la app y borrar un tipo de tarea cuando otra persona acaba de cambiar lo mismo). Misma base y servidor:

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node red-formularios-e2e.mjs   # PART=admin,descartar,profile,docs,ip,legal,reintento,recargar,ajustes,choque,administradores,temprano
```

### Sin conexión, pestañas y tareas que desaparecen (caza de bugs 48b)

Sin red y con el servidor caído la página no se cambia por la de error del navegador y lo escrito se conserva (avisos
«Sin conexión» y «Conexión recuperada»); 8 pestañas por HTTP/1.1 (se simula cuál está delante: las ocultas cierran su
canal en vivo); la tarea abierta que otra persona borra o archiva (aviso con su nombre, «Copiar tu texto», no se reabre
al deshacer); cerrar el detalle tras un guardado fallido del título; «Nueva tarea» con la columna borrada; `?task=` al
cerrar y enlaces a tareas que no están; sin red, los diálogos cargados aparte (Archivadas, Varias tareas, Generar
release) esperan a la red sin recargar la página y, ya precargados, se abren sin red; el detalle, su historial y
Archivadas abiertos sin red se cargan al volver; conflictos del texto campo a campo (otra persona cambia la descripción:
el título se guarda y el detalle muestra la descripción nueva; el mismo campo sí es un conflicto); el foco tras Escape
en la descripción y el nombre accesible de los campos del detalle; y (caza de bugs 52) archivar o borrar desde el detalle
sin red con la descripción a medio escribir: la tarjeta vuelve y, al abrirla otra vez, lo escrito sigue ahí y se puede
guardar (antes se perdía). Partes sueltas con `PART=lazy,detail,borrador,…` (ver la cabecera del script). Misma base y servidor (por HTTP, sin TLS). Es la que más inicios de sesión hace: lánzala con el
servidor recién arrancado.
Desde la ronda 90 (`PART=subidas`): lo que se adjunta sin red sube solo al volver, un documento que falló se reintenta y
recargar con archivos en cola pregunta.
Desde la ronda 94: `envuelo` (la red cae con la página ya pedida: se espera y se repite), `atras` («Atrás» del navegador trae
la lista al día) y `version` (al actualizarse el servidor con algo a medio escribir, no se recarga hasta terminar).

```sh
cd e2e && BASE=http://localhost:3231 DATABASE_URL=$DBURL node red-sin-conexion-e2e.mjs
```
