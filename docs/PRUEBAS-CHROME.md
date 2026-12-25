# Prompts para Claude in Chrome

Desde la ronda 66 los ejecuta Claude Code en el PC del propietario con Claude in Chrome (ver docs/handoff/LOCAL.md); antes,
el propietario los pegaba en Claude in Chrome.

Pruebas que se hacen con Claude in Chrome en el navegador del propietario (Cloudflare, Railway, la web). Cada prompt va en
su propia tarea. Cuando hay informe, se apunta aquí lo que ya está hecho y se actualizan los prompts que sigan pendientes.

Lo aprendido en las pruebas (sirve para todos los prompts):

- Claude in Chrome no puede abrir ventanas de incógnito, redimensionar la ventana a 390 px ni arrastrar tarjetas (el
  arrastre simulado no las mueve: se mueven cambiando «Columna» en el detalle). Lo que necesite eso lo hace el propietario.
- «Recordar este dispositivo 14 días» solo sale en el paso del código de verificación en dos pasos, no en la pantalla de
  email y contraseña (la sesión ya dura 14 días desde el último uso sin marcar nada).
- Sin email configurado, «Nuevo usuario» no pide contraseña: al crear la cuenta muestra el enlace de invitación (72 h)
  para pasárselo; si se pierde, «Generar enlace de invitación nuevo» en la fila del usuario («Invitación pendiente»).
- Si se olvida la contraseña del administrador de prueba: en Railway, proyecto de prueba, servicio de Pizarro, pestaña
  *Console*, `node dist/reset-link.mjs <email>` (genera un enlace de un solo uso y queda en Logs como `auth.resetLinkCli`).
- La instalación de prueba tiene `APP_URL` puesta y su dominio de Railway se llama parecido al de la real: comprobar
  siempre el nombre del proyecto de Railway antes de tocar nada.
- Railway: las líneas de la comprobación de salud («Starting Healthcheck», «Retry window: 10m0s», «Healthcheck
  succeeded!») salen en **Build Logs**, no en Deploy Logs; *Healthcheck Timeout* aparece al rellenar *Healthcheck Path*;
  con un volumen no se pueden subir las réplicas.
- `/forgot-password` redirige al tablero si hay sesión abierta: para verlo hay que cerrar sesión (y luego entra el
  propietario, que tiene la contraseña).
- Los PDF de Pizarro se descargan (desde la v1.68) o se abren en una pestaña; su texto va con fuentes incrustadas y no
  se lee con read_page. Lo que funciona (así lo hizo el informe de la v1.68): interceptar el Blob de la descarga con
  javascript_tool (por ejemplo, envolviendo `URL.createObjectURL` antes de pulsar el botón) y leer su texto o su
  tamaño; si no, por captura.
- Los tooltips nativos (atributo `title`, al pasar el ratón) no salen en las capturas: se leen con read_page.
- Para ver en *Logs* el apagado en inglés hace falta un apagado nuevo: reiniciar el servicio de Pizarro de la
  instalación de prueba (Railway, *Restart*); los apagados de versiones anteriores siguen en español.
- Railway, margen del apagado: el ajuste del panel está en *Settings → Deploy → Teardown*. Al activarlo propone
  *Draining* 0 y *Overlap* 0; el valor nuevo hay que confirmarlo con el ✓ del campo antes de pulsar «Deploy» (si no,
  no se guarda). Lo que recomienda la guía es la variable `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15` en *Variables* del
  servicio de Pizarro: da el mismo margen y Pizarro la lee para esperar hasta 10 s. *Overlap* siempre en 0.
- La extensión no siempre puede leer lo que se descarga (un PDF, un CSV, un ZIP, un adjunto): lo que funciona es
  interceptar el Blob antes de pulsar el botón (con javascript_tool, envolviendo `URL.createObjectURL`) y leer su texto
  o su tamaño. Si la descarga es un enlace normal, sin Blob (el CSV de Logs, un adjunto), basta con apuntar el nombre
  del fichero o pedir al propietario que lo abra.
- Railway: `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` también funciona como variable compartida del proyecto (*Shared
  Variables*) si en *Variables* del servicio de Pizarro se pone
  `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=${{shared.RAILWAY_DEPLOYMENT_DRAINING_SECONDS}}` (una compartida sola no llega al
  servicio).

Estado tras la ronda 70 (v1.73.1):

- Hecho: revisión de Cloudflare y R2 (ronda 60), instalación desde cero en Railway con la web (ronda 60), copias en R2 y
  primera regla de bloqueo (ronda 61), pruebas en real de la v1.64/v1.65 y auditoría como usuario (ronda 62),
  `feedback@getpizarro.com`, regla `adjuntos-pizarro`, comprobación de salud y pruebas de la v1.66.0 (ronda 63), pruebas
  en real y auditoría como usuario de la v1.67.0 y registro DMARC `_dmarc` con `p=none` (ronda 64) y, en la ronda 66:
  - pruebas en real de la v1.68.0 y la v1.69.0 en la instalación de prueba: bien en general (lo que falló o confundía
    se arregló en la v1.70.0);
  - informes DMARC: activado DMARC Management de Cloudflare en getpizarro.com, con `rua` de Cloudflare y `p=none`; sigue
    habiendo un solo registro `_dmarc` y Email Routing está en «Enabled»;
  - auditoría como usuario de la v1.69.0 (sus propuestas entraron en la v1.70.0);
  - margen del apagado en Railway comprobado en la instalación de prueba.
- Tras la ronda 67, el propietario pasó los prompts 1 (pruebas en real de la v1.70.0 y la v1.71.0) y 2 (auditoría como
  usuario de la v1.71.0); lo que salió entró en la v1.72.0.
- Ronda 68: en la nube, sin Claude in Chrome; no se pasó ninguno.
- Tras la ronda 68 (sesión local, 25-26 nov) se pasaron los prompts 1, 2 y 3 sobre la v1.72.0; el informe completo
  se resumió en `docs/handoff/HISTORIA.md` (ronda 69; el anexo con el informe entero se retiró en la ronda 74 y sigue en
  el historial de git). Lo que falló o confundía entró en la v1.73.0 (ronda 69). Quedaron para el propietario, a mano:
  la web de «Compartir fuera» en una ventana privada y en el móvil; «Esta semana» vacía con la ventana muy ancha; dos
  avisos con «Deshacer» seguidos (el primero se apaga; pasar el ratón y Tab+Intro sobre el segundo); y pegar una imagen
  de verdad con Ctrl+V en una descripción.
- Lo aprendido en esa sesión: los avisos de mover tarjetas **no llevan «Deshacer» por diseño** (solo los de asignación
  lo llevan; para lo demás está la flecha ↶ y Ctrl/Cmd+Z), y en «Casa y familia» **todos los tipos tienen plantilla** de
  descripción: para probar el cambio de tipo que quita la plantilla hace falta un proyecto con un tipo sin ella.
- Ronda 70 (v1.73.1): sesión local; una vuelta en Claude in Chrome sobre la instalación local (no la de Railway) sin hallazgos
  nuevos. Los prompts siguen sin pasarse en la instalación de prueba: el 1 cubre ya la v1.73.0 y la v1.73.1 (pasos 21-25).
- Pendientes, en este orden: 1 (pruebas en real de la v1.73.0 y la v1.73.1, con lo que el propietario tiene que hacer a mano),
  2 (auditoría como usuario de la v1.73.1), 3 (primeros informes DMARC; solo mirar) y 4 (WhatsApp en la instalación
  real, con el propietario delante). Antes del 1, el propietario lanza **Actions → Release** de la v1.73.1 (lleva también la
  v1.73.0, que quedó pendiente) y se comprueba en Railway que la instalación de prueba despliega la v1.73.1 desde `stable`.
- Pendiente para el propietario (Claude in Chrome no puede), ya incluido en el prompt 1: ventana privada y móvil sobre la
  web de «Compartir fuera» (la columna «Fontanero» de «Casa R69» o una nueva), Ctrl+V real de una captura en la
  descripción (y pegar con el foco en el título y arrastrar un archivo), dos avisos de asignación seguidos (el primero se
  apaga, ratón encima, Tab+Intro), el menú «PDF de la semana» en una pantalla muy ancha y el acceso con verificación en
  dos pasos.
- Lo creado en la instalación de prueba por esas sesiones (no se ha borrado nada; preguntar antes): proyecto «Casa R69»
  y, en «Proyecto de prueba», la columna «Proveedor», Persona Prueba como miembro y la etiqueta «informes».

Estado tras la ronda 80 (v1.82.1, sesión en la nube, 4 de diciembre):

- Los prompts 1 y 2 siguen sin pasarse en la instalación de prueba de Railway. El 1 llega ya hasta la v1.82.1 (pasos 0-64:
  rechazar y volver a pedir acceso, nombres invisibles, buscar en Archivadas, `#task=` cambiado a mano y comillas en
  inglés son los pasos 60-64).
- La siguiente sesión es **local, con Claude in Chrome**: primero se comprueba que la instalación de prueba despliega la
  v1.82.1 desde `stable` (paso 0), después el prompt 1 entero y, si queda tiempo, el 2 sobre la v1.82.1. El 3 (DMARC) es
  solo mirar; el 4 (WhatsApp en la real) solo con el propietario delante.
- Lo que el prompt pide al propietario (ventana privada, móvil, Ctrl+V de una imagen, pantalla muy ancha, segunda cuenta)
  se le pide en el momento y se apunta lo que diga.

Estado tras la ronda 81 (sesión local con Claude in Chrome, 4 de diciembre):

- Paso 0 bien (la instalación de prueba despliega la v1.82.1 desde `stable`) y prompt 1 pasado en la instalación de
  prueba salvo lo que hace el propietario a mano (ventana privada, móvil, Ctrl+V de una imagen, pantalla muy ancha,
  segunda cuenta como Persona Prueba: pasos 6, 7, 9, 11 estrecho, 19, 20, 25, 29, 34, 47 campana, 56, 59 y 60) y el 41
  (Mac). Lo que falló se arregló en la ronda 81: «Descartar cambios» de Mi perfil/Ajustes → Plantillas no cambiaba de
  pestaña (16), la confirmación de pasar a privado decía «tú (…, y tú)» (46), la exportación contaba las notas como
  adjuntos (53), el historial de la tarea enseñaba la fecha en ISO («2026-12-06»), «Subidos 0 de 0» al crear una tarea
  sin archivos y «Releases» en el menú de Mi perfil/Mis tareas aunque el último proyecto no las use (27/64).
- Lo aprendido: los avisos con «Deshacer» duran unos 10 s; las acciones desde la web de «Compartir fuera» van a la pila
  de deshacer de quien tiene asignada la tarea o de quien generó la web (la flecha ↶ las deshace primero); para ver
  «Cambios de otras personas… ¿Deshacer igualmente?» hace falta un cambio de un campo (la fecha), no un comentario;
  la tarjeta «Avisos en este dispositivo» solo enseña el interruptor si la cuenta no tiene dispositivos registrados.
- Lo creado en la instalación de prueba (no se ha borrado nada; preguntar antes): proyectos «R81 equipo» y «R81 casa»
  (privado, de «Casa y familia»: tareas «Tarea uno/dos R81» y «👨‍👩‍👧 Familia», dos archivadas, nota «Herramientas R81»
  con una imagen); en «Proyecto de prueba», la etiqueta «r81», la columna «Pintor R81», la tarea «Revisar la bomba R81»
  y una nota con una mención a Persona Prueba; «Revisar la caldera» con fecha límite el 6 dic; en «Casa R69», fecha de
  inicio el 1 dic en «La cisterna…»; tope de WhatsApp en 5.

Estado tras la ronda 82 (sesión local con Claude in Chrome, 6 de diciembre):

- La instalación de prueba despliega la v1.83.0 desde `stable`. De `docs/PRUEBAS.md` §32 se pasaron en ella 1, 5, 6, 7
  (escritorio), 11, 12 y 13; el clic fuera del selector de fecha de la tarjeta (Alt+D) no guardaba y se corrigió en la
  v1.83.1. Una vuelta de auditoría (calendario, Mis tareas, Avisos, Copias, Logs, Historial de versiones, Mi perfil)
  encontró tres cosas más, corregidas también: el aviso de un comentario de fuera deshecho decía «Alguien ha
  comentado…», la explicación de la verificación en dos pasos de los miembros decía que con Google no se pide, y la
  prueba de restauración sin destino externo decía «Ficheros comprobados en los destinos: 0, y 0…».
- Sin correo ni Google configurados en la instalación de prueba no se pueden probar el resumen diario ni el acceso con
  Google (§32, pasos 9 y 10).
- Lo creado en la instalación de prueba (no se ha borrado nada más; preguntar antes): en «Proyecto de prueba», la tarea
  «R4F1: Tarea para release R82» y la release R4; «Revisar el termo» con fecha límite el 23 dic. El tipo «Tipo R82» se
  creó y se borró como parte de la prueba.

Estado tras la ronda 95 (v1.88.1; sesión en la nube, sin Claude in Chrome, 25 de diciembre):

- **Para la próxima sesión local**, por este orden: los prompts 5 (dirección de contacto) y 6 (Stripe), con el propietario delante;
  comprobar que la instalación de prueba despliega la v1.88.1 desde `stable`; y pasar en ella `docs/PRUEBAS.md` §44, antes que lo de abajo.
- **A mano, el propietario:** §44, paso 6, con un teléfono de verdad.

Estado tras la ronda 94 (v1.88.0; sesión en la nube, sin Claude in Chrome, 25 de diciembre):

- **Para la próxima sesión local**: comprobar que la instalación de prueba despliega la v1.88.0 desde `stable` y pasar en ella
  `docs/PRUEBAS.md` §43, antes que lo de abajo.
  Después, lo que la caza por papeles no pudo comprobar en la nube: la lista «Sin probar» de `docs/bugs/mapa.md`.
- **A mano, el propietario:** §43, paso 1, con un teléfono de verdad.

Estado tras la ronda 93 (v1.87.0; sesión en la nube, sin Claude in Chrome, 24 de diciembre):

- **Para la próxima sesión local**: comprobar que la instalación de prueba despliega la v1.87.0 desde `stable` y pasar en ella
  `docs/PRUEBAS.md` §42, con dos cuentas, antes que lo de abajo.
- **A mano, el propietario:** §42, pasos 9 y 17, con un teléfono de verdad.

Estado tras la ronda 92 (v1.86.1; sesión en la nube, sin Claude in Chrome, 24 de diciembre):

- **Para la próxima sesión local**: pasar en la instalación de prueba
  `docs/PRUEBAS.md` §41, antes que lo de abajo.
- **A mano, el propietario:** §41, pasos 6 a 9, con un teléfono de verdad.

Estado tras las rondas 88 a 91 (v1.86.0; sesión en la nube, sin Claude in Chrome, 23 de diciembre):

- **Para la próxima sesión local**: pasar en la instalación de prueba
  `docs/PRUEBAS.md` §37 a §40, antes que lo de la v1.85.0 de abajo (la dirección de contacto, prompt 5, sigue igual).
- **A mano, el propietario:** §40, paso 6 (copiar con formato en Safari, en un Mac o un iPhone), y los que piden cortar la red.

Estado tras las rondas 85 a 87 (v1.85.0; sesión en la nube, sin Claude in Chrome, 23 de diciembre):

- **Para la próxima sesión local**, en este orden:
  1. Que la instalación de prueba despliega la última versión desde `stable`.
  2. La dirección de contacto: prompt 5 de este fichero, con el propietario delante.
  3. En la instalación de prueba, `docs/PRUEBAS.md` §36 (los pasos 9 y 10, mejor en la local: `docs/handoff/LOCAL.md`) y después
     §35 y lo que quede de §32-§34.
- **Con Claude in Chrome** (§36): 1, 2, 3, 5, 7, 8, 9, 10, 11 y 12.
- **A mano, el propietario** (Claude in Chrome no pega imágenes del portapapeles, no abre once ventanas a la vista ni corta la
  red del equipo): 4 (once ventanas), 6 (captura pegada con la red cortada) y 13 a 15 (teléfono Android). Mayús+clic y Alt+flechas también merecen una
  pasada con ratón y teclado reales: Playwright los pasa, pero no enseña si el navegador marca texto de la página.

Estado tras la ronda 84 (sesión en la nube, sin Claude in Chrome, 10 de diciembre; ronda «R75» del propietario):

- No se pasó ningún prompt. En la próxima sesión local: comprobar que la instalación de prueba despliega la v1.84.0 desde
  `stable` y pasar `docs/PRUEBAS.md` §35 (Mayús+flechas, release con la descripción antes de los adjuntos y títulos con
  `<…>`, clic a la derecha y soltar archivos en la descripción, plantillas con cambios, Documentación con `?doc=`), con
  arrastres reales del escritorio, que Playwright solo simula; además de lo que quede de §32-§34.

Estado tras la ronda 83 (sesión en la nube, sin Claude in Chrome, 6 de diciembre):

- No se pasó ningún prompt. El salto de *Ajustes del proyecto → Tipos de tarea* visto en la ronda 82 se reprodujo con
  Playwright: pasaba al abrir la pestaña con otro nombre en la dirección (`?tab=board`, `?tab=tipos`) y se corrigió en la
  v1.83.2. En la próxima sesión local: comprobar que la instalación de prueba despliega la v1.83.2 desde `stable` y
  pasar `docs/PRUEBAS.md` §34 (abrir `…/settings?tab=board`, crear un tipo y que la página no se mueva; Logs con
  descripciones en vez de «OK», también en inglés), además de lo que quede de §32 y §33.

## 1. Pruebas en real de la v1.73.0 a la v1.82.1 (instalación de prueba)

Los puntos con ventana privada, Ctrl+V de una imagen de verdad, una ventana muy ancha o el móvil los hace el
propietario: el prompt le pide que los haga y apunta lo que le diga.

```text
Quiero que compruebes en real las novedades de Pizarro desde la v1.73.0 hasta la v1.82.1 y me des un informe. Usa la instalación de PRUEBA (proyecto `pizarro-prueba-instalacion` de Railway, administrador `admin-prueba@example.com`); no toques la real. Si no recuerdas la contraseña, para y pídeme que entre yo. Si algo no coincide con lo que te describo, para y pregúntame. Antes de cualquier paso que cueste dinero, para y pregúntame. No copies claves, enlaces de «Compartir fuera» ni datos personales en el informe. Las descargas (PDF, CSV, ZIP) léelas interceptando el Blob con javascript_tool; si no hay Blob, apunta el nombre del fichero. Los textos que salen al pasar el ratón, con read_page. No puedes arrastrar, abrir ventanas privadas, cambiar el tamaño de la ventana ni pegar una imagen de verdad: esos pasos me los pides a mí, esperas a que te diga «listo» y apuntas lo que te cuente.

0. El número de versión del pie del menú (bajo tu nombre) debe decir v1.82.1; pulsarlo abre «Historial de versiones», que ya no está en el menú. Si no: en Railway, servicio de Pizarro, comprueba que la rama sea `stable` y pulsa «Deploy»; espera a que termine.
1. Compartir fuera, el pie: en «Proyecto de prueba», activa «Compartir fuera» (Ajustes del proyecto → Tablero) si hace falta y prepara una columna con tres tareas: una con una imagen en la descripción y con un apartado vacío de plantilla (una etiqueta en negrita de la plantilla sin nada debajo), otra con un adjunto que sea una imagen y un comentario, y otra asignada a «Persona Prueba». Rol de la columna › «Compartir fuera». Con la columna sin generar, el pie dice «Se publica todo el contenido de las tareas.» (lee con read_page su descripción al pasar el ratón), hay un botón «Generar web» y la caducidad es un botón con un reloj, «Caduca tras 1 mes sin uso»: púlsalo tres veces (3 meses, 7 días, 1 mes). Pulsa «Generar web»: el botón «Link» sale con el mismo color que «Actualizar web» y su nombre accesible es «Link: enlace de la web»; «Actualizar web» y «Link» caben en una línea.
2. Compartir fuera, el diálogo: tras generar, el diálogo «Web de «…»» dice «Se han publicado 3 tareas.», enseña la dirección destacada (un clic la copia), y debajo «Copiar», «Abrir» (se abre en otra pestaña), «Enviar por email», qué puede hacer quien tenga el enlace, hasta cuándo vale como línea secundaria y «Revocar enlace» apartado del resto. Cierra el diálogo. Lee con read_page el globo de la cabecera: «Compartir fuera: Enlace activo hasta el …».
3. Compartir fuera, la página: con «Abrir», en la pestaña nueva comprueba: arriba, «Compartida por <nombre de pila del administrador> desde Pizarro»; las tres tareas con descripción, la imagen de la descripción como bloque (no pegada al texto), subtareas, adjuntos y comentarios; el adjunto que es imagen con su miniatura (pulsarla abre la imagen en otra pestaña sin descargarla; pulsar el nombre la descarga: apunta el nombre); sin el apartado vacío de la plantilla; y al pie «Este enlace deja de funcionar si nadie lo usa hasta el …». Apunta si se ve algo del proyecto que no sean esas tareas.
4. Compartir fuera, desde la página: «Marcar como hecha» en la tarea de Persona Prueba, «Cambiar fecha» en otra y un comentario con una @mención en la tercera. El mensaje de cada acción («Tarea marcada como hecha.», «Fecha cambiada.», «Comentario publicado.») sale en la tarjeta de esa tarea y la página no salta a otra parte. Vuelve a la pestaña del tablero SIN recargar: la tarea hecha está arriba de la columna terminada y la fecha ha cambiado; el historial y el comentario van firmados «<columna> (fuera)» y la mención sale como texto. En Administración → Logs (busca «shareOut»): las descargas y aperturas de la web también llevan «<columna> (fuera)», y ninguna línea lleva la dirección completa, solo «/x/…».
5. Compartir fuera, cambios sin publicar y columna vacía: saca una tarea de la columna y crea otra nueva en ella: el pie muestra en ámbar «Hay cambios sin publicar: pulsa «Actualizar web»». Recarga la pestaña de la página: sigue la que sacaste y no sale la nueva. Pulsa «Actualizar web» (la dirección no cambia): el aviso ámbar desaparece y la página tiene ya la nueva. Marca una tarea como hecha desde la página: el pie NO debe avisar de cambios sin publicar. Después saca todas las tareas de la columna: «Actualizar web» sigue activo y la web queda sin tareas. Con otra columna «Compartir fuera» vacía y sin enlace generado, «Generar web» está apagado y debajo dice «No hay tareas en «…»».
6. Compartir fuera, revocar y quién: pídeme que entre como Persona Prueba (miembro, no administradora; en otro navegador, lo hago yo) y revoque el enlace desde el botón «Link» → «Revocar enlace». Cuando diga «listo», en tu tablero el globo dice «Compartir fuera: Enlace revocado por Persona Prueba el …», y lo mismo el pie y el diálogo. Recarga la página de fuera: «Esta lista de tareas ya no está disponible. Contacta con la persona que te ha dado el enlace.» (un enlace caducado, en cambio, sigue diciendo «ha caducado»). Pulsa «Generar web» otra vez (enlace nuevo): el «revocado por» desaparece. Apaga la función en Ajustes («Hay 1 enlace activo: dejará de funcionar al momento. ¿Apagarlo?») y confirma.
7. Compartir fuera, ventana privada y móvil (lo hago yo): con la web de otra columna activa (la de «Fontanero» de «Casa R69» o una nueva), pídeme que abra la dirección en una ventana privada y en el móvil, que marque una tarea, cambie una fecha y comente, y que te diga si todo se lee bien, sin desplazamiento lateral. Pídeme también que, como Persona Prueba, pulse «Link» y te diga solo si ve la misma dirección.
8. Informe PDF del proyecto (con un enlace activo): en la cabecera, «Compartidas fuera: «…» (enlace activo, caduca el …)», y la columna «· compartida fuera». No debe salir la dirección.
9. Imagen como bloque en la descripción (Ctrl+V lo hago yo): abre una tarea con un párrafo de varias palabras, pulsa «Editar» en la descripción, deja el cursor en medio del texto y pídeme que pegue una captura con Ctrl+V dentro de la caja. Debe salir «Subiendo imagen…» junto a los botones del editor y la imagen quedar en su propio párrafo: el texto se parte en dos (lo de antes arriba, lo de después abajo) y el cursor queda debajo de la imagen; también sale en «Capturas y adjuntos». Pídeme otra pegada con el foco en el título: solo se adjunta. Arrastrar un archivo sobre la descripción en edición (lo hago yo) dice «Suelta para insertar en la descripción». Una imagen pegada antes de la v1.73 en esa u otra tarea se sigue viendo igual. En el modo Markdown (Mi perfil → Edición de descripciones) la imagen se inserta en el cursor, sin partir.
10. Plan para IA y Release con imágenes: en «Proyecto de prueba», genera un plan de trabajo para IA con una tarea con la imagen pegada (la del paso 9) y un adjunto: en el paso 2 la imagen sale en su propia línea como «imagen `adjuntos/…/….webp`» (en una fila de tabla, una cita o una lista se queda en línea, con un espacio). Cierra sin guardar. En «Siguiente salto a producción» (con una tarea con imagen en la descripción y un adjunto), «Generar release» → paso 2: «Descargar .md» y «Descargar adjuntos (N)»; en el .md (léelo por el Blob) la imagen va en su línea y apunta al fichero del ZIP (algo como `R3F1_nombre.webp`), no a «/api/attachments/…». Sin adjuntos en el ZIP, «[imagen: nombre]». «Copiar todo» y el histórico siguen con el enlace interno.
11. Guardar y cerrar: el botón del pie del detalle dice «Guardar y cerrar» con la ventana a su ancho normal (apunta window.innerWidth) y su descripción explica que guarda lo que estás editando y cierra; pídeme que estreche la ventana (lo hago yo): pasa a «Guardar». Alt+S hace lo mismo. Con el título a medio escribir, «Guardar y cerrar» guarda el título y cierra.
12. Aviso ámbar en vivo con dos pestañas de la misma persona: abre la misma tarea en dos pestañas. En la A, edita la descripción sin guardar. En la B, cambia la descripción y guarda. En la A debe salir, sin guardar nada, el aviso ámbar «La descripción guardada ha cambiado mientras escribías…»; lo que escribiste sigue en el editor. Si guardas así, el aviso del conflicto ofrece «Copiar tu texto». Cancela la edición al terminar.
13. Deshacer: borra la descripción de una tarea («Descripción borrada» con «Deshacer»), cambia después su color y pulsa el «Deshacer» del aviso de la descripción: sale «Solo se puede deshacer el último cambio: usa la flecha ↶ de arriba.» como aviso informativo (neutro, no rojo) y desaparece solo a los 10 segundos aproximadamente. Deshaz con la flecha ↶ lo necesario. Después, con una acción de fuera reciente (hecha desde la página de «Compartir fuera» en el paso 4) y otra tuya posterior, pulsa el «Deshacer» del aviso de tu acción: debe deshacerla sin error (el aviso ya no falla porque lo último de la pila venga de fuera).
14. Avisos de mover y de asignación: con «Mover a…» de dos tarjetas a una columna normal sale «2 tareas movidas…» SIN «Deshacer» (es por diseño: se deshace con la flecha ↶ o Ctrl+Z, que da «Deshecho: 2 tareas vuelven a su columna»). En un proyecto con columnas «Asignación a persona», manda dos tareas una tras otra con «Mover a…» a la columna de una persona: cada aviso dice «Asignada a <persona>» con «Deshacer»; el del primero se apaga al llegar el segundo. El caso de tener el ratón encima, o de pulsar con Tab e Intro (el foco vuelve a donde estaba), lo hago yo si la extensión no llega a tiempo.
15. Nueva tarea y el tipo: en un proyecto con varios tipos y sin tipo por defecto en la columna «Pendiente», pulsa «+» de esa columna: el tipo marcado es el último que usaste (o el primero) y el título empieza vacío, sin su prefijo; escribe «Arreglar la persiana» y el título se queda así. Elige tú un tipo con título automático (por ejemplo «Obra»): ahora sí pone su prefijo («Obra: Arreglar la persiana»). Fija «Tipo por defecto…» en una columna a un tipo con prefijo y pulsa su «+»: sale con el prefijo. Cancela sin crear.
16. Mi perfil → Plantillas (`/settings?tab=plantillas`): cambia el texto de una cabecera sin guardar y pulsa otra pestaña: aviso «Cambios sin guardar»; «Descartar cambios» descarta, cambia de pestaña y el navegador ya no avisa al salir. Repite en Ajustes del proyecto → Plantillas.
17. Miembros: en Ajustes del proyecto → General de un proyecto de equipo, añade a un usuario con la invitación pendiente, comprueba que el recuadro del enlace de invitación aparece con su fecha, y pulsa «Quitar» a esa persona: el recuadro de su invitación desaparece. La nota de debajo dice dónde está el botón del enlace de invitación. Vuelve a añadir a quien quitaste si hacía falta.
18. Errata «Respuesta»: crea una tarea con el tipo «Respuesta»: la descripción empieza por «Respondo a las preguntas y lo que necesitas de mí:» (con tilde). Si el tipo estaba personalizado, en Ajustes → Tipos el texto de serie ya no dice «de mi».
19. Menú «PDF de la semana» (lo hago yo): con la ventana maximizada en una pantalla muy ancha, el menú se abre justo debajo de su botón, sin salir de lado a lado.
20. Verificación en dos pasos (lo hago yo en parte): cierra sesión y pídeme que entre con la contraseña; en la pantalla del código, «Reenviar código» y «Volver a iniciar sesión» deben ir centrados y subrayados. Pídeme que entre del todo.

21. Varias tareas pregunta al cerrar (v1.73.1): en «Proyecto de prueba», abre «Varias tareas», escribe dos líneas y ciérralo con Esc: debe preguntar antes de descartar (con «Cancelar» y «Descartar»); «Cancelar» conserva el texto. Con el cuadro vacío, Esc lo cierra sin preguntar.
22. Ctrl+Z con una sola recarga (v1.73.1): con el tablero abierto, mueve una tarjeta cambiando «Columna» en su detalle, cierra el detalle y pulsa Ctrl+Z. Con read_network_requests cuenta las cargas del tablero tras el Ctrl+Z: debe ser una, no dos. Pulsa Ctrl+Shift+Z (rehacer) y comprueba lo mismo. Con una tarea asignada a otra persona (por ejemplo «Proveedor»), cambia tú su fecha y después cámbiala desde la web de «Compartir fuera» (un comentario no basta). Deshaz con la flecha ↶ hasta llegar a tu cambio: la acción de fuera se deshace primero («Deshecho: <columna> (fuera): cambió la fecha…») y, si queda un cambio de fuera posterior al tuyo, sale «Cambios de otras personas: … ¿Deshacer igualmente?».
23. Etiquetas desde el detalle (v1.73.1): abre una tarea en dos pestañas; en la A añade la etiqueta «informes» y en la B (sin recargar) otra distinta, y guarda las dos. Recarga: la tarea debe tener las dos etiquetas, no solo la última.
24. Mis tareas, «Columna:» (v1.73.1): en «Mis tareas asignadas», la pastilla de la columna de cada tarea dice «Columna: <nombre>» (léelo con read_page) y no parece una persona. En el calendario, una tarea vencida enseña su raya roja con la explicación al pasar el ratón.
25. Móvil (lo hago yo, v1.73.1): en el iPhone (o un móvil táctil), tocar el título, un campo de «Nueva tarea» y el buscador no amplía la página; la web de «Compartir fuera» con una tarea con una tabla o un bloque de código largo no se sale de la pantalla; el título del detalle no encoge al editarlo. Apunta lo que diga.
26. Quien crea es miembro (v1.74.0): crea un proyecto de equipo nuevo en blanco («R74 equipo»): en Ajustes del proyecto → Miembros sales tú (con la marca «admin»), no «Sin miembros».
27. Releases solo donde se usan (v1.74.0): crea un proyecto privado con la plantilla «Casa y familia»: en el menú lateral no sale «Releases» y, al seleccionar dos tarjetas, la barra no ofrece «Release con selección». En «Proyecto de prueba» (con «Siguiente salto a producción») salen las dos cosas. En el proyecto de casa, pon a una columna el rol «Siguiente salto a producción»: «Releases» aparece en el menú sin recargar; quítale el rol y desaparece.
28. Bienvenida y columna nueva (v1.74.0): en el proyecto de casa recién creado, la tarjeta de bienvenida encima de las columnas tiene «Organizar por personas: una columna para cada una»; púlsalo: se abre el mismo diálogo que desde «Añadir columna» (cancélalo). Con «Añadir columna» crea «R74 nueva»: queda justo antes de «Hecho», no al final. Ctrl+Z la quita y las demás vuelven a su sitio.
29. Avisos de lo borrado (v1.74.0): pídeme que, como Persona Prueba, te mencione en un comentario de una tarea; cuando diga «listo», borra esa tarea y pulsa el aviso en «Avisos»: se marca leído y sale «Esa tarea ya no existe.».
30. Importar tareas (v1.74.0): en el tablero, «Importar», pega un JSON de una tarea y pulsa Esc: pregunta «Hay tareas sin importar. ¿Descartarlas?» (con «Cancelar» y «Descartar»); «Cancelar» lo conserva; con el cuadro vacío, Esc cierra sin preguntar.
31. Web de fuera (v1.74.0): con una web activa, en una tarea con fecha de inicio, el calendario de «Cambiar fecha» no deja elegir un día anterior (lee el atributo `min` con read_page); pulsa «Cambiar fecha» sin cambiarla: «La fecha no ha cambiado.» y el historial de la tarea no anota nada. Pulsa la miniatura de una imagen: se abre en otra pestaña; en Logs sale «Vista de «…» desde la web de «Compartir fuera»».
32. Release .md (v1.74.0): con una tarea con una imagen en la descripción y ese único adjunto, «Generar release» → «Descargar .md» (por el Blob): la imagen sale en su línea apuntando al ZIP y no hay línea «Adjuntos:» en esa tarea.
33. Prueba de restauración (v1.74.0): en Administración → Copias de seguridad, si hay prueba mensual, apunta lo que dice (normalmente «restaurada de verdad»; «Sin espacio para restaurar entera…» solo si falta disco).
34. Aviso de enlace revocado (v1.75.0): genera tú la web de una columna «Compartir fuera» y pídeme que, como Persona Prueba, revoque el enlace. Cuando diga «listo», en tu campana sale «Persona Prueba ha revocado el enlace de la web de «…»» y, al pulsarlo, abre el tablero. Revócalo tú después de generar otro: no te llega aviso.
35. Imágenes de la web de fuera (v1.75.0): en la página pública, pulsar una imagen de la descripción la abre en otra pestaña (no la descarga); en Logs, «Vista de «…»».
36. «Varias tareas» con una tarea abierta (v1.75.0): con la ventana ancha (≥1024 px), abre una tarea: «Nueva tarea» y «Varias tareas» se ven nítidos encima del fondo; pulsa «Varias tareas»: se abre «Crear varias tareas» al lado. Con las dos abiertas, su descripción dice «Ya hay dos tareas abiertas».
37. «Casa y familia» (v1.75.0): crea un proyecto con esa plantilla: sus etiquetas son «Toda la familia» y «Urgente» (sin «Persona 1/2»).
38. Generar release y plan (v1.75.0): en «Generar release», el botón «Generar» tarda un instante en activarse (espera al número) y las notas empiezan por «R<n>». En «Generar plan de trabajo», igual, y al cambiar la cabecera no salen dos.
39. Tope de WhatsApp (v1.75.1): en Administración → Integraciones → 3, junto a WhatsApp está «Tope de avisos al día» (vacío = 200) y, si WhatsApp está activo, el estado dice «Hoy: N de M avisos». Pon 0: da error; pon 5 y guarda: se conserva.
40. Selección grande (v1.75.1): no hace falta llegar a 500; comprueba solo que mover, archivar y borrar varias tarjetas seleccionadas siguen funcionando y se deshacen con Ctrl+Z.
41. Mac (v1.75.1, solo si usas Mac): en la barra de formato de una descripción, el globo de Negrita dice «(⌘B)»; en la ayuda de atajos («?»), «Espacio» sale en español.
42. Notas (v1.76.0): en Documentación, «Nueva nota»: escribe un título (lápiz) y unas líneas con negrita y una lista; espera a «Guardado», cierra y vuelve a abrirla: está todo. Pega una captura dentro: se ve en la nota y sale también en la lista como imagen.
43. Notas generales (v1.76.0): en el menú ⋯ de la nota, «Fijar en «Notas generales»»: sube a una sección propia arriba; desde el visor, «Quitar de «Notas generales»» la devuelve.
44. Dos pestañas (v1.76.0): abre la misma nota en dos pestañas, escribe en una, espera a «Guardado» y escribe en la otra: sale «Esta nota ha cambiado en otra pestaña o por otra persona…»; prueba «Ver la otra versión» y «Quedarme con la mía».
45. Buscar y papelera (v1.76.0): el buscador de Documentación encuentra la nota por una palabra de su texto (sin tildes también); mándala a la papelera y restáurala.
46. Importar y privado (v1.76.0): en el tablero, Importar → pega «hola» y cierra: pregunta «¿Descartar el texto?». En Ajustes de un proyecto de equipo de prueba, pásalo a privado: la confirmación nombra a quienes conservan el acceso (no lo confirmes si no es de prueba).
47. Menciones en notas (v1.77.0): en una nota escribe @ y elige a Persona Prueba; pídeme que mire su campana: «… te ha mencionado en la nota «…»» y al pulsarlo se abre la nota. En Mi perfil → Avisos, la casilla «Menciones en tareas y notas» de «Avisos por email» cubre también las notas (desde la v1.79 ya no hay una opción aparte).
48. Título automático (v1.77.0): «Nueva nota» y escribe una primera línea: el nombre de la nota pasa a ser esa línea en el visor y en la lista; renómbrala con el lápiz y cambia la primera línea: el nombre ya no cambia.
49. Avisos en el dispositivo (v1.78.0): en Mi perfil → Avisos está «Avisos en este dispositivo» con su interruptor (o, si el navegador no lo admite o el permiso está bloqueado, la explicación). No aceptes permisos ni actives nada: solo describe lo que ves.
50. Avisos por email (v1.79.0): en Mi perfil → Avisos, «Avisos por email» tiene la casilla «Recibir avisos por email»; desmárcala y comprueba que se ocultan las opciones (no guardes); márcala: «Emails de administración de Pizarro», «Emails sobre proyectos» con cuatro casillas cortas y «Frecuencia de los emails» (Al momento / Resumen diario, con la hora). Describe si algo se entiende mal.
51. Avisos en el dispositivo (v1.79.0): el texto es solo «Notificaciones del navegador o del móvil»; sin dispositivos registrados solo sale el interruptor «Recibir avisos en este dispositivo» (las casillas, «Guardar» y «Probar» aparecen al activarlo en algún dispositivo). No actives nada.
52. Pestaña Avisos (v1.79.1): en Mi perfil → Avisos, «Avisos por email» (y «Avisos en este dispositivo» si hay algún dispositivo registrado) listan las cuatro casillas en el mismo orden («Menciones en tareas y notas», «Tareas que me asignan», «Cambios de fecha límite y recordatorios», «Comentarios y respuestas en tareas que sigo») y su botón dice «Guardar»; la ayuda de «Probar» sale en la misma fila. No guardes nada.
53. Exportar sin adjuntos (v1.79.1): en Ajustes del proyecto → Exportar proyecto, la opción «Sin adjuntos» avisa de que tampoco se incluyen las imágenes de descripciones, comentarios, releases y notas. Cierra sin exportar.
54. Borrar varias (v1.79.1): en un proyecto de prueba, selecciona dos tarjetas creadas por ti y bórralas; Ctrl+Z las devuelve.
55. URL por tarea (v1.80.0): abre una tarea y pulsa «Copiar enlace» (bajo «Seguir»): sale «Enlace copiado»; pega el enlace en otra pestaña: se abre el tablero con esa tarea; ciérrala: la dirección pierde el «#task=…».
56. Pedir acceso (v1.80.0): pídeme que, como Persona Prueba (sin acceso a un proyecto privado tuyo de prueba), abra el enlace de una de sus tareas y pulse «Pedir acceso». Cuando diga «listo», recarga: junto a «Avisos» hay un bocadillo ámbar con «1»; en Avisos, «Peticiones de acceso» → «Aprobar». Pídeme que recargue el enlace: entra con la tarea abierta.
57. Cerrar sin guardar (v1.80.0): en el detalle de una tarea de prueba cambia el título; el botón del pie dice «No guardar» o «Cerrar sin guardar»; púlsalo: pregunta «¿Cerrar sin guardar?»; confirma: el título vuelve a ser el de antes.
58. Tarea en la dirección (v1.81.0): abre una tarea: la dirección termina en «#task=…»; recarga: sigue abierta; Atrás la cierra y Adelante la reabre.
59. Avisos de peticiones (v1.81.0): con el punto 56, al pedir acceso Persona Prueba, en tu campana sale «Persona Prueba pide acceso a «…»»; al pulsarlo se abre Avisos; tras aprobar, el aviso desaparece.
60. Rechazar y volver a pedir (v1.82.0): con el punto 56, esta vez pulsa «Rechazar»: la petición y el bocadillo desaparecen. Pídeme que, como Persona Prueba, recargue el enlace y pulse otra vez «Pedir acceso»: el botón vuelve a estar disponible. Recarga tú: la petición vuelve a «Avisos», pero en tu campana NO sale un aviso nuevo. Pídeme que pulse «Pedir acceso» tres veces más seguidas: la última dice «Demasiadas peticiones. Espera un rato antes de pedir otra vez.».
61. Nombres invisibles (v1.82.0): en un proyecto de prueba, crea una etiqueta y una columna cuyo nombre sea solo «⠀» (braille vacío; cópialo de aquí) o «ㅤ»: sale que el nombre es obligatorio. Haz lo mismo con el título de una tarea nueva. Un título normal con emojis compuestos («👨‍👩‍👧 Familia») se guarda igual.
62. Buscar en Archivadas (v1.82.0): en Archivadas (`?archivadas=1`; «R81 casa» tiene dos archivadas), busca una palabra rara de una tarea archivada antigua y una palabra que tengan muchas: las dos responden enseguida y en orden (la más reciente primero).
63. Cambiar la tarea en la dirección (v1.82.1): abre una tarea; cambia en la barra de direcciones el final «#task=…» por el de otra tarea del mismo tablero y pulsa Intro: se abre esa otra.
64. Comillas en inglés (v1.82.1): con la interfaz en inglés, los avisos y el historial de versiones usan “…”, nunca «…».

Informe en español: para cada punto, «bien», «mal» o «no se pudo», con el texto exacto de los avisos y, si algo falla, una captura descrita. Al final, lo que te haya parecido confuso. No borres nada de lo creado: pregúntame.
```

## 2. Auditoría como usuario de la v1.73.0 (instalación de prueba)

Lo mismo que la auditoría de la v1.72.0, con lo nuevo de «Compartir fuera» (diálogo, pie, quién revocó) y de las imágenes.

```text
Quiero que uses Pizarro como lo haría una persona nueva en su trabajo y me des un informe de todo lo que confunda, falle o se pueda mejorar. Trabaja en una pestaña nueva y, si algo no coincide con lo que te describo, para y pregúntame.

Dónde: la instalación de PRUEBA en Railway (proyecto `pizarro-prueba-instalacion`, administrador `admin-prueba@example.com`). No toques la real. Antes de cualquier paso que cueste dinero, para y pregúntame. No pongas en tu informe claves, contraseñas, enlaces de «Compartir fuera» ni datos personales. Lo que necesite una ventana privada, el móvil o arrastrar me lo pides a mí.

0. En Historial de versiones, comprueba que es la v1.73.0 (si no: Railway, servicio de Pizarro, rama `stable`, «Deploy»).
1. Compartir fuera, como una familia con un fontanero: en un proyecto «Casa y familia», activa «Compartir fuera» (Ajustes del proyecto → Tablero), crea una columna «Fontanero» con ese rol y dos o tres tareas con fotos y notas, genera la web y ábrela en otra pestaña como si fueras el fontanero: márcalas, cambia una fecha, comenta. ¿Se entiende el diálogo (la dirección, «Copiar», «Abrir», «Enviar por email»), el pie corto, el botón «Link» y la caducidad? ¿Se entiende qué se publica, cuánto dura el enlace y qué pasa al actualizar o revocar (y quién lo revocó)? ¿El aviso «Hay cambios sin publicar» llega cuando lo necesitas? ¿Se entiende la página sin saber qué es Pizarro, con «Compartida por …» arriba y las miniaturas de las fotos?
2. Crea tareas de varios tipos (también con «Varias tareas»), cambia de tipo en el detalle con y sin la descripción a medias, usa «Cerrar sin guardar», pega una imagen en la descripción (Ctrl+V lo hago yo) y escribe texto antes y después de ella, enlaza tareas con «Bloqueada por» y navega con «Bloquea a» y «← Volver». ¿Se entiende «Guardar y cerrar»?
3. Mi perfil: cambia el orden de los proyectos y edita una plantilla sin guardar antes de cambiar de pestaña. ¿Se entiende cada opción?
4. Calendario (con varios proyectos y entregables), Mis tareas y Avisos: ¿se entiende qué tienes pendiente y para cuándo? ¿Se entiende la leyenda?
5. Releases y plan de trabajo para IA en el proyecto «Proyecto de prueba» (con imágenes y adjuntos en las descripciones): ¿el texto descargado se entiende y las imágenes se encuentran en el ZIP?
6. Administración: Usuarios, Proyectos (miembros y administradores que no lo son), Tipos y plantillas (las «De serie»), Copias de seguridad (¿se entiende sin saber de servidores?), Logs (periodo personalizado, CSV y las líneas de «Compartir fuera»).
7. Historial de versiones: el buscador y el enlace de una versión.
8. Cuenta lo que no entiendas sin ayuda y lo que te sobre.

Informe en español, ordenado de más a menos grave: para cada punto, la pantalla, qué hiciste, qué esperabas, qué pasó (texto exacto) y una propuesta. Separa: fallos, cosas confusas, ideas para simplificar y lo que te ha gustado. No borres nada: pregúntame.
```

## 3. Primeros informes DMARC de getpizarro.com (solo mirar, a las 24-48 h)

```text
Hace uno o dos días se activó DMARC Management de Cloudflare en getpizarro.com (registro `_dmarc` con `p=none` y `rua` de Cloudflare). Quiero saber qué dicen los primeros informes. Trabaja en una pestaña nueva y NO cambies nada (ni DNS, ni DMARC, ni Email Routing). Si te pide pagar o algo no coincide, para y pregúntame.

1. Panel de Cloudflare → getpizarro.com → Email → DMARC Management. Apunta el periodo que cubren los informes y si ya ha llegado alguno (si no hay ninguno, dilo y para).
2. Para cada fuente que envía correo con el dominio getpizarro.com (nombre del proveedor o servicio, no direcciones IP sueltas si se puede evitar): cuántos mensajes, si pasan SPF, si pasan DKIM y si pasan DMARC (alineados).
3. Señala las fuentes que no reconozcas o que fallen SPF o DKIM, y di qué crees que son (por ejemplo, reenvíos de Email Routing), sin tocar nada.
4. Comprueba que en DNS → Records sigue habiendo un solo registro `_dmarc` con `p=none`.

Informe en español: una tabla con fuente, mensajes, SPF, DKIM y DMARC, y debajo lo que convendría revisar antes de pasar a `p=quarantine` (solo como propuesta).
```

## 4. WhatsApp en la instalación real (contigo delante)

Se hace con el propietario delante: Claude in Chrome guía y rellena; el propietario entra en sus cuentas, pega el token y
autoriza cada paso que pueda costar dinero. Empieza con el **número de prueba de Meta** (gratis, hasta 5 destinatarios
verificados); el número propio y el método de pago, solo si el propietario lo decide después.

```text
Quiero dejar funcionando los avisos de Pizarro por WhatsApp en mi instalación REAL, siguiendo la guía de Pizarro «Avisos por WhatsApp» (en la web de Pizarro, Guías → WhatsApp, o docs/guias/whatsapp.md del repositorio pla87/pizarro). Estoy delante: trabaja en una pestaña nueva y ve paso a paso. Reglas: (1) Antes de cualquier paso que cueste dinero (añadir un método de pago, un número propio, pulsar «Probar» en Pizarro o enviar un código), para y pregúntame. (2) NO copies, leas en voz alta ni pongas en tu informe el token de Meta, mi número de teléfono ni datos personales: el token lo genero y lo pego yo. (3) Si algo no coincide con la guía (nombres de menús de Meta, pasos nuevos), para, descríbeme lo que ves y pregúntame. (4) No toques nada de Pizarro fuera de Administración → Integraciones → WhatsApp y Mi perfil → Avisos.

1. Meta Business (business.facebook.com): comprueba si ya tengo un portfolio empresarial. Si no, dime qué pide para crearlo y espera a que yo lo rellene.
2. Meta for Developers (developers.facebook.com → Mis apps): comprueba si ya hay una app con el producto WhatsApp. Si no, créala con el caso de uso «Conectar con clientes a través de WhatsApp», asociada a mi portfolio, y añade el producto WhatsApp.
3. WhatsApp → Configuración de la API: usaremos el NÚMERO DE PRUEBA de Meta. Apunta (para ti, sin ponerlo en el informe) el «Phone number ID». En el campo «Para», pídeme que añada y verifique mi móvil (lo hago yo).
4. Token permanente: guíame en business.facebook.com/settings → Usuarios del sistema → Añadir (nombre «pizarro», rol Administrador) → Asignar activos (la app y la cuenta de WhatsApp, control total) → Generar nuevo token (caducidad «Nunca», permisos whatsapp_business_messaging y whatsapp_business_management). Cuando salga el token, PARA: lo copio yo.
5. Plantillas (WhatsApp Manager → Plantillas de mensajes): crea «aviso_pizarro» (Utilidad, Predeterminado, idioma Español «es») con el cuerpo EXACTO de la guía (paso 5, con sus saltos de línea) y los ejemplos de las variables de la guía (en {{3}} usa una dirección de ejemplo, no la mía real). Crea «codigo_pizarro» (Autenticación, «Copiar código», mismo idioma, caducidad 15 minutos). Envía las dos y dime su estado; si alguna no está «Aprobada», espera y vuelve a mirar cada pocos minutos (hasta 30 min) antes de seguir.
6. Pizarro → Administración → Integraciones → 3. Avisos por Telegram y WhatsApp → WhatsApp: rellena el Phone number ID, plantilla «aviso_pizarro», idioma exactamente el aprobado («es» o el que muestre Meta), plantilla de verificación «codigo_pizarro». En «Token de acceso», PARA y déjame pegarlo. Pulsa Guardar y después Activar. Apunta el texto exacto de lo que muestra (sin el token).
7. Prueba: pregúntame antes. Si te digo que sí, escribe en «Probar» el número que yo te diga (lo escribo yo si prefieres) y pulsa una sola vez. Deben llegar dos WhatsApp («Mensaje de prueba de Pizarro…» y el código 123456). Apunta lo que dice Pizarro y, si falla, el código de error de Meta y qué dice la guía («Problemas frecuentes»).
8. Mi perfil → Avisos → Avisos en el móvil → WhatsApp: guíame para poner mi número, marcar el consentimiento y «Guardar y enviar código» (pregúntame antes de pulsar). Yo te digo el código de 6 cifras o lo escribo yo; pulsa Confirmar. Deja marcadas solo menciones y asignaciones.
9. Aviso real: en un proyecto de prueba de mi instalación, crea una tarea «Prueba WhatsApp» y asígnamela (o pídeme que me mencione otra persona). Pregúntame si me ha llegado el WhatsApp y cuánto ha tardado. Abre el enlace del mensaje: debe abrir esa tarea.
10. Administración → Logs: busca las líneas de WhatsApp de hoy (envíos, fallos) y apunta lo que dicen (el teléfono sale enmascarado; no copies el token si apareciera).

Informe en español: para cada paso, «hecho», «falló» o «pendiente», con los textos exactos de Meta y de Pizarro (sin token ni teléfono), el estado de las dos plantillas y lo que te haya parecido confuso o distinto de la guía (para corregirla). No borres nada.
```

## 5. Dirección de contacto hello@getpizarro.com (contigo delante)

El correo de getpizarro.com lo recibe Cloudflare Email Routing, que ya reenvía `feedback@getpizarro.com`. Un alias en Google Workspace
solo recibiría correo si el dominio estuviera dado de alta allí y sus registros MX apuntaran a Google: cambiarlos rompería
`feedback@`. Por eso se mira antes de crear nada. El buzón de destino no se escribe en el repositorio.

```text
Quiero que hello@getpizarro.com llegue a mi buzón de trabajo. Trabaja en una pestaña nueva. No cambies los registros MX ni SPF, no borres reglas y no pagues nada; si algo no coincide, para y pregúntame.

1. Cloudflare → getpizarro.com → Email → Email Routing: comprueba que está activo y apunta las direcciones que ya existen y a qué buzón van (dímelo a mí, no lo escribas en ningún fichero). En DNS → Records, mira si los MX son de Cloudflare o de Google.
2. admin.google.com → Cuenta → Dominios → Gestionar dominios: mira si getpizarro.com figura como dominio o alias de dominio. En Directorio → Usuarios → mi usuario → Alias de correo, mira si ya hay algún alias de getpizarro.com.
3. Si ya existe una dirección general que sirva para clientes (info@, contacto@, hola@…), dímelo y pregúntame si usamos esa. feedback@ no sirve: recibe los informes de error.
4. Si no la hay y los MX son de Cloudflare: Email Routing → Routing rules → Create address: hello → Send to an email → el mismo buzón que feedback@. Si los MX son de Google y el dominio está en Workspace: añade hello@getpizarro.com como alias de mi usuario.
5. Pídeme que envíe un correo a hello@getpizarro.com desde una cuenta que no sea ese buzón. Comprueba que llega y que feedback@ sigue funcionando.
6. Para contestar con esa dirección como remitente hace falta algo más (en Gmail, «Enviar como», con un servidor de salida): dime qué opciones hay, sin configurarlo.
```

Después, en Claude Code: `SALES_EMAIL = "hello@getpizarro.com"` en `src/lib/product.ts`, comprobar la web generada y fusionar.

## 6. Stripe y el enlace de pago (contigo delante)

La guía completa, con el porqué de cada opción, es `docs/VENTA.md` (§1 a §5). Aquí, el orden de la sesión. Antes de empezar conviene tener
la respuesta del gestor a las preguntas de «Antes de empezar» de esa guía: sin ella se puede dejar todo hecho en modo de prueba, pero no
publicar el enlace real.

```text
Quiero vender la licencia de Pizarro (100 € + IVA, pago único por servidor) con un enlace de pago de Stripe, siguiendo docs/VENTA.md del repositorio pla87/pizarro. Estoy delante: trabaja en una pestaña nueva y ve paso a paso. Reglas: (1) Los datos de mi identidad, mi NIF, mi dirección, la cuenta bancaria, las contraseñas y los códigos los escribo yo: cuando toque, para y dímelo. (2) No abras la sección de claves de API ni copies ninguna clave: para esto no hacen falta. (3) Todo primero en modo de prueba. Antes de activar pagos reales, de aceptar condiciones o de contratar algo que cueste dinero (Stripe Tax cobra por uso), para, dime cuánto cuesta y pregúntame. (4) Si un menú no coincide con la guía, para, dime lo que ves y pregúntame. (5) No escribas mis datos en ningún fichero ni en el informe.

1. dashboard.stripe.com: mira si ya hay cuenta, a nombre de quién está y si los pagos están activados. Dime solo «sí» o «no» de cada cosa.
2. En modo de prueba, crea el producto «Licencia comercial Pizarro»: 100 €, pago único, euros, comportamiento fiscal EXCLUSIVO (VENTA.md §2).
3. IVA (VENTA.md §3): pregúntame si uso Stripe Tax o la tasa manual del 21 % exclusiva, según lo que me haya dicho el gestor. Configura la que diga.
4. Crea el Payment Link (VENTA.md §4): cantidad fija 1, impuestos, factura después del pago, dirección de facturación, nombre de empresa y NIF/IVA (opcional para quien compra), y el mensaje de confirmación de la guía.
5. Compra de prueba con la tarjeta 4242 4242 4242 4242, un nombre inventado y un email @example.com. Comprueba en Pagos y en Facturas: 121 € en total, 100 € de base y 21 € de IVA, y que la factura lleva mis datos de emisor (dime si falta alguno, sin copiarlos). Repite con una dirección de otro país de la UE y dime qué IVA pone.
6. Para. Enséñame el resumen y pregúntame si pasamos a modo real. Si digo que sí: repite el producto, el IVA y el enlace en modo real, con las mismas opciones, y dame la dirección https://buy.stripe.com/… No hagas ninguna compra real.
7. Abre la dirección real en otra pestaña sin pagar: debe decir 100 € más IVA, pedir los datos de empresa y no enseñar «modo de prueba» ni ningún dato personal mío que no quiera (el nombre comercial y el email de soporte se cambian en Configuración → Datos públicos).
```

Después, en Claude Code: `BUY_URL = "https://buy.stripe.com/…"` (la del modo real, nunca la de prueba, que empieza por
`https://buy.stripe.com/test_`) en `src/lib/product.ts`, comprobar la web generada (`node scripts/build-site.mjs`: el botón
pasa de «Próximamente» a «Comprar licencia», en los dos idiomas) y publicar versión, porque el botón de la app también la usa.

**Antes de poner el enlace real, dos textos que hoy no están y que decide el propietario con su gestor o abogado:**

- **Aviso legal de getpizarro.com.** Una web que vende tiene que decir quién vende (nombre o razón social, NIF, dirección y email de
  contacto; Ley 34/2002, art. 10). La web solo tiene la licencia. Son datos personales: se ponen cuando el propietario los dé y diga dónde,
  nunca antes.
- **Qué pasa si alguien quiere devolver la licencia** (plazo y cómo pedirlo). `LICENSE.md` no dice nada de devoluciones.
