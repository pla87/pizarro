# Guardas técnicas (anexo del traspaso)

Anexo de `docs/HANDOFF.md` §4: lo que no hay que romper en cada parte de la app, con las guardas añadidas en cada ronda
(marcadas «(Ronda N)»). Se lee la sección del tema que toque la ronda, no entero; al repartir trabajo, copia al brief del
agente la sección de su tema. Las comprobaciones (comandos) y las reglas imprescindibles en una línea siguen en el núcleo.
Una guarda nueva va a su tema, con «(Ronda N)».

## Índice

1. [Tablero](#tablero)
2. [Navegador e interfaz](#navegador-e-interfaz)
3. [Logs](#logs)
4. [Migraciones y enums](#migraciones-y-enums)
5. [Base de datos](#base-de-datos)
6. [PDF y descargas](#pdf-y-descargas)
7. [Subidas y Compartir](#subidas-y-compartir)
8. [Importar y exportar](#importar-y-exportar)
9. [i18n](#i18n)
10. [Fechas y zona horaria](#fechas-y-zona-horaria)
11. [Servidor, arranque y red](#servidor-arranque-y-red)
12. [Seguridad y límites](#seguridad-y-límites)
13. [Emails y mensajería](#emails-y-mensajería)
14. [Tareas de fondo y copias](#tareas-de-fondo-y-copias)
15. [Plantillas y tipos](#plantillas-y-tipos)
16. [Deshacer](#deshacer)
17. [Pruebas y código sin uso](#pruebas-y-código-sin-uso)
18. [e2e](#e2e)
19. [Entorno](#entorno)
20. [Compartir fuera](#compartir-fuera)

## Tablero

- Tablero con cientos o miles de tarjetas (`Board.tsx`, `TaskCard.tsx`, `nearCards.ts`): solo las tarjetas a la vista
  de su columna o a menos de 300 px llevan `useSortable` (`SortableBinding`, que no pinta nada y pone transform,
  transición y `data-dragging` en el nodo); las demás se pintan igual pero no se apuntan a dnd-kit y llevan
  `content-visibility: auto`. Al pulsar una aún no apuntada se apunta en el acto (`flushSync`). El desplazamiento va en
  `translate()` 2D y solo si no es cero (`translate3d` en todas creaba una capa por tarjeta). `DndContext` y las columnas
  van en un `useMemo` (`dndBoard`) con manejadores estables: cada dibujo de `DndContext` hace que React recorra todas
  las tarjetas, así que no debe volver a dibujarse al escribir en el buscador ni al abrir un diálogo. No leas
  `useDndContext` en las tarjetas ni pases a `DndContext` props nuevas en cada dibujo. El texto del buscador de cada
  tarea se normaliza una vez por versión (`taskSearchText`, `filters.ts`). Medida de referencia (Chromium con la CPU
  ×4, 300 tarjetas en una columna): de 1,8 s a 0,3 s en tareas largas por arrastre.
  Arrastrar una tarjeta seleccionada con otras (reglas puras en `groupDrag.ts`) no añade nada a dnd-kit: solo se arrastra
  la cogida; el montón es el overlay, y el atenuado de las demás y el texto del hueco son CSS (`data-group-drag` y
  `--group-drop-label` en la raíz, `globals.css`), sin volver a dibujar ninguna tarjeta. Al soltar, `moveTasks(ids,
  columna, { prevId, nextId })` las coloca seguidas (`placeBlockInColumn`, `task-positions.ts`), un solo deshacer.
- Copia provisional del tablero (Ctrl al soltar): id con `PENDING_COPY_PREFIX` (`groupDrag.ts`). Nunca debe llegar al
  servidor: las vecinas se calculan con `withoutPendingCopies`/`realPlacement`, y TaskCard, `cardActions` y la fila del
  panel de fijas la ignoran. Una acción nueva sobre tarjetas debe saltarla.
- Tarjetas del tablero: las 15 primeras de cada columna no llevan `content-visibility` (evita el salto al cargar) y el asa
  táctil se pinta siempre y se muestra con `pointer-coarse:`; la casilla, el asa y el enlace externo son `<span>` (la
  tarjeta es un `role=button` con `aria-pressed`).
- Presencia (ronda 56): `src/lib/presence.ts`, en memoria y por proceso. El canal en vivo manda `event: ping` cada 25 s
  y `presence` (JSON calculado una vez por proyecto) al cambiar; el detalle anuncia la tarea con
  `/api/tasks/[id]/viewers?stream=…&open=…` (con `stream`, `open` es obligatorio: sin él, 400; sin canal va sin
  parámetros y cada aviso vale 150 s). Sin canal sano (más de 60 s sin mensajes) se vuelve al sondeo de respaldo y
  se reabre el canal. Las revocaciones cortan el canal en el mismo proceso; la comprobación de acceso del canal es cada
  5 min. Una ruta de larga duración nueva debe comprobar `req.signal.aborted` antes de registrar nada.
- Tablero en vivo por tarjeta (ronda 60, `src/components/board/livePatch.ts`): el canal manda `taskIds` (hasta 50) y
  `full`; para las acciones de `PATCHABLE_ACTIONS` el navegador pide solo esas tarjetas a `GET
  /api/projects/<id>/board-tasks?ids=…` (mismo permiso que el tablero, 15 s de tiempo máximo) y las aplica
  (`applyTaskPatch`; si algo no cuadra, recarga entera). **Una acción nueva solo entra en `PATCHABLE_ACTIONS` si anota cada
  tarjeta que toca (`noteTask`/`noteTasks`) y llama a `needOwnRefresh()` si toca algo más** (columnas, etiquetas,
  posiciones de otras). Una recarga entera que llega tras un parche conserva las tarjetas parcheadas después de pedirla
  (`withPatchedTasks`, `patchedSince`); deshacer recarga por la del tablero (`boardRefreshFor`, `undo-context.ts`).
- Datos del tablero: `packBoardTask`/`unpackBoardTask` (`src/lib/board-task-wire.ts`) omiten y restauran los campos por
  defecto (`BOARD_TASK_DEFAULTS`); un campo nuevo de `BoardTask` necesita su valor por defecto ahí. El servidor pinta 50
  tarjetas por columna (`deferredCards.ts`) y el resto llega en tandas de 200 con el hueco reservado; búsqueda, filtros,
  recuentos y teclado trabajan con las listas de ids, no con lo pintado.
- (Ronda 63) Columna «Asignación a persona» (`src/lib/column-assign*.ts`): una columna con `assigneeId` (o `assignDueDays`) y rol
  `NONE`. La regla al entrar una tarjeta está en un solo sitio (`columnAssignment`/`assignOnEnter`/`finishAssignOnEnter`)
  y usa la columna que devuelve `assertColumnRoom` (`column-capacity.ts`), leída con el candado: **una vía nueva por la
  que una tarea entre en una columna debe pasar por ahí** (crear, mover, importar, duplicar, recuperar, repeticiones,
  aplicar plantilla). Con columnas normales no gasta consultas (`tests/db/assign-column.test.ts` lo cuenta).
- (Ronda 64) Orden de columnas: siempre con `COLUMN_ORDER` (`[{position},{id}]`, `task-positions.ts`); tras deshacer una columna,
  `resolveColumnPositionTies` renumera si hay empate. Mover, crear, borrar y aplicar plantilla toman `columnsLockName`.
- (Ronda 66) Arrastre de cabeceras: ids `colmove:<id>` (`COLUMN_DRAG_PREFIX`), colisión propia (`columnDragCollision`) y
  `placeColumn(columnId, overColumnId)`: se manda la columna de destino, nunca un índice (con cambios simultáneos acaba
  junto a la que se veía), y su deshacer guarda solo las columnas que cambian. Durante un arrastre de tarjetas, leer
  `dragItemsNow` (ref), no el estado del dibujo anterior (una tarjeta rápida se quedaba en una columna intermedia).
- (Ronda 66) Lo que entra en una columna «Asignación a persona» enseña `showAssignedNotice` (assignNotice.ts) con
  «Deshacer»: `moveTask`/`moveTasks` devuelven `undo`. Una vía nueva de mover tarjetas, igual.
- (Ronda 67) «Organizar por personas»: las personas son `projectPeopleWhere` (`access.ts`; miembros y, en uno de equipo, los
  administradores con `AdminProjectPick`), no `projectUsersWhere` (que sigue dando a todos los administradores para el
  selector de responsable y lo demás). El diálogo cuenta con `project.peopleIds`, que la página del tablero calcula con
  la misma función (una consulta, solo en proyectos de equipo de «Casa y familia»): lo que ve y lo que crea
  `createPersonColumns` deben coincidir.
- (Ronda 70) Etiquetas desde el detalle: se manda el cambio (`addLabelIds`/`removeLabelIds`), no la lista final, y se
  aplica con la fila de la tarea bloqueada; no mezclarlo con `labelIds` (lo pisaría la etiqueta de otra persona).
- (Ronda 70) `moveTasks` (`src/actions/tasks.ts`) vuelve a leer las archivadas después de bloquear las filas y solo mueve
  las que siguen sin archivar (el aviso cuenta las que se movieron de verdad).
- (Ronda 70) Tablero en vivo: `uncoveredChanges` (`remoteChange.ts`) descarta los avisos anteriores a la última recarga
  completa (`refreshAt` en `Board.tsx`, `performance.now()`); sin eso, Ctrl+Z recargaba dos veces (su aviso `undo.*` llega
  sin `cid`, como uno ajeno). Cada aviso lleva `at` al llegar; sin `at` cuenta como no cubierto.
- (Ronda 71) Topes por enlace: además de 300 descargas o vistas por hora, 2 GB servidos por hora (`SHARE_LIMITS.bytes`,
  `reserveShareBytes`, clave `share-out:bytes:`: reserva el fichero entero y, si la descarga se corta, devuelve lo no leído),
  contando todas las variantes (descarga, `?inline=1`, `thumb` y `open`) con el tamaño real servido; HEAD no cuenta y lo que no cabe se devuelve al contador. `?inline=open` (la miniatura que
  abre la imagen) cuenta como una descarga y va a Logs como `shareOut.view`. «Cambiar fecha» sin cambio devuelve `same`
  (sin historial, deshacer ni aviso); antes del inicio, `early`.
- (Ronda 71) «Releases» del menú y «Release con selección»: solo con una columna NEXT_RELEASE o alguna release
  (`releaseNav.ts`; el tablero lo apunta con sus columnas en vivo y el layout da el dato inicial; sin dato, se enseña).
- (Ronda 71) «Añadir columna» va antes de la primera columna terminada (`personColumnSlots`, como «Organizar por
  personas»); devuelve `moved` y el deshacer devuelve esas posiciones. Sin columna terminada, al final sin renumerar.
- (Ronda 72) Aviso `SHARE_REVOKED`: solo en la revocación manual (`revokeShareLink`, `updateMany` con `revokedAt: null`:
  dos a la vez dan un aviso) y si quien revoca no es quien generó y esa persona sigue activa y ve el proyecto. Extracto
  «quien␞columna» (`shareRevokedExcerpt`); en el email la columna va escapada (`notificationHeadline` recibe `column`).
  Imágenes de la descripción de la web de fuera: enlazan a `?inline=open` (cuenta como vista) salvo dentro de otro enlace.
  Una descarga contada que no se sirve (404 o tope de bytes) devuelve su cupo (`releaseShareDownload`).
- (Ronda 72) «Releases» del menú: `releaseUse` (`src/lib/release-nav.ts`, `cache()`) lo comparten el layout y el tablero;
  el layout lo lanza en paralelo solo con un id válido; `useServerReleaseNav` apunta en el cliente lo que trae el layout
  tras un `router.refresh()`. «Generar release» y «Generar plan de trabajo» no se activan hasta tener el número de release
  y las plantillas (`data-release-number`, `data-plan-setup`).
- (Ronda 73) El `ping` del canal en vivo lleva `{ at, boot, seq }` (como el saludo): con la posición al día, la recarga de
  respaldo y la de volver a la ventana pasan a una de seguridad cada hora (`LIVE_CHECKED_REFRESH_MS`); si el ping muestra un
  aviso perdido, se recarga en el acto (`missedByPing`). Un cambio que no pase por `publishChange` no lo ve el número: solo
  lo recoge esa recarga de cada hora. Un ping antiguo (solo la hora) deja los plazos de antes.
- (Ronda 76) Toda vía que borra tareas (`deleteTask`, `deleteTasks`, deshacer, recurrentes al restaurar, `purgeProject`) toma `lockTaskRowsForDelete` en la misma transacción que el DELETE: sin él, borrar a la vez que otra persona mueve puede dar 40P01.
- (Ronda 77) **No** poner `?task=` en la dirección al abrir una tarea: con `replaceUrlKeepingState` Next adopta la búsqueda nueva y la clave del segmento de la página cambia, así que el siguiente `router.refresh()` (cualquier cambio en vivo) vuelve a montar el `Board` entero (se cierra la tarea y se pierde lo escrito; lo detectaron tablero-vivo CAPAS y tablero BH1). Si se quiere la tarea en la barra, probar con el fragmento (`#`), que no cambia la clave. Crear tarea y comentar aceptan `clientRequestId` (uuid, `src/lib/retry-key.ts`): un reintento con la misma clave devuelve la fila de la primera vez sin aviso ni deshacer nuevos; ninguna copia de filas (deshacer, duplicar, importar) debe arrastrar esa columna única. (Ronda 84) También el plan para IA y el programa del curso (`ProjectDocument.clientRequestId`, cabecera `X-Pizarro-Request-Key` en la ruta del programa) e Importar tareas (`<clave>:<i>` en `Task.clientRequestId`); los contadores del plan suben dentro de la transacción del alta.
- (Ronda 78) La tarea abierta va en el fragmento `#task=<id>` (`setTaskHash` en `Board.tsx`), puesto tras la entrada del diálogo en el historial; nunca cambiar la búsqueda con la tarea abierta (un `?task=` de enlace se quita solo al cerrar); `initialTaskId` solo vale si la dirección aún lleva ese `?task=`; Adelante reabre solo si la entrada lleva `pzModals` y no se cerró una hace menos de 400 ms (heurísticas: si cambia `useBackToClose`, revisar estos efectos); `safeNextPath` y el login conservan `#task=<id>`. Lo vigila `e2e/cuentas-acceso-e2e.mjs` (partes `url` y `hash`).
- (Ronda 79) Toda escritura masiva de posiciones de una columna (`rebalanceColumn`, `deleteColumn`, deshacer `column.remove`) toma antes `lockColumnTaskRows` (filas por id, `FOR NO KEY UPDATE`): el `UPDATE … ROW_NUMBER` bloquea en el orden del plan y se cruzaba con `lockTaskRows` (40P01). Subtareas: lecturas con `orderBy [position, id]` y `reorderSubtask` con `lockTaskRow`.
- (Ronda 80) Las posiciones de las archivadas no cuentan: `rebalanceColumn` renumera solo las activas (y bloquea solo sus filas), los huecos de `placeInColumn`/`placeBlockInColumn` y los empates de `resolvePositionTies` miran solo activas. Una archivada puede compartir posición con una activa; al recuperarla va al final. No vuelvas a meter las archivadas en esas consultas (con miles, renumerar era lento) sin cambiar las tres a la vez.
- (Ronda 80) `#task=` escrito a mano en la barra: se detecta por el `popstate` con `state` null (las entradas de Next y de los diálogos siempre llevan estado) seguido de `hashchange`; la tarea se lee de `e.newURL` porque el diálogo abierto se cierra (lo toma por un «Atrás») y quita el fragmento antes.
- (Ronda 86) Alt+↑/↓ busca la vecina entre `visibleIds` (el filtro) y envía las vecinas reales de la lista completa (`stepWithin`,
  `keyboardBlock`). `selectionRange` (Board.tsx) es el mismo para Mayús+flechas, Mayús+clic (`rangeTo`) y la casilla, que pone el
  ancla: quien marque tarjetas por otra vía no la mueve.
- (Ronda 89) La columna del móvil va en la entrada del historial (`pzColumn`), también la recordada: cerrar una tarea hace
  `history.back()` y `onPop` pone la que diga la entrada; sin ella salta a la primera.
- (Ronda 89) Un `fetch` del tablero que falla por la red llama a `reportOffline()` **antes** de refrescar: el canal en vivo que lo
  provocó da el servidor por bueno 3 s y `router.refresh()` acababa en la página de error del navegador.
- (Ronda 90) Tarea, subtarea, comentario, adjunto o enlace: `lockActiveTask(tx, id)` dentro de la transacción, no solo
  `assertNotArchived` al empezar. Orden de candados: proyecto, columnas, `lockBlocking`, tareas, personas; quien quita el acceso a
  alguien bloquea antes sus tareas (`lockTasksAssigned`). Lo que se cambia en una columna pasa por `lockColumnAsRead`.
- (Ronda 91) Etiquetas: en un proyecto no puede haber dos que solo cambien en mayúsculas. Se comparan con `labelKey`
  (`name-spaces.ts`), se dan de alta o se renombran con el proyecto bloqueado y `assertLabelNameFree` (`caps.ts`), y al importar o
  pegar se usa la que ya hay. Los proyectos de antes pueden tener dos: no se juntan solas.
- (Ronda 91) Toda escritura del nombre de una columna llama a `touchProject` en su misma transacción: el calendario suscrito dice
  la columna.
- (Ronda 91) Tras guardar un movimiento o un archivado, la siguiente aparición se pide con `spawnNext`, nunca con
  `spawnRecurrences` a pelo: un fallo ahí no puede dar por fallido lo que ya está guardado.
- (Ronda 91) Toda forma de mover tarjetas pasa por `moveTurns` (`Board.tsx`): la respuesta de un movimiento no pisa otro posterior
  de la misma tarjeta. Archivar desde el detalle pregunta antes con `confirmLeave` si hay algo sin guardar.
- (Ronda 91) Las opciones del proyecto al crear tareas y la columna que ya no existe van en `useProjectForm` y `useLostColumn`,
  para «Nueva tarea» y «Varias tareas».
- (Ronda 91) Los días que se enseñan en el tablero usan `formatDate`, en la zona horaria de la app.
- (Ronda 92) Mover, archivar o borrar tarjetas por lotes bloquea primero las columnas (`lockColumns`) y después las tarjetas en
  orden de id; al borrar, `lockTaskRowsForDelete` bloquea también las que dependen de ellas. Quitar a una persona, hacer privado o
  borrar un proyecto sigue el mismo orden: proyecto, columnas, tarjetas, personas.
- (Ronda 93) Las subtareas del detalle se releen con el canal en vivo (`useLiveSubtasks`): todo cambio de la lista pasa por el `track` que
  devuelve, que es lo que evita pisar lo que se está haciendo. Una acción nueva que toque subtareas entra en `touchesSubtasks`
  (`remoteChange.ts`), y una lectura nueva del detalle, en `UNLOGGED_READS` y `READ_ACTIONS`.
- (Ronda 93) Un diálogo o apartado del tablero con texto sin guardar lo declara con `useTypedText`: es lo que se ofrece copiar a quien
  pierde el acceso al proyecto con el tablero abierto (`useLostAccess`).
- (Ronda 93) Borradores de `draft-storage.ts`: el comentario nuevo y el que se edita caducan a las 24 h y se borran siempre al cerrar
  sesión; la subtarea nueva, como el título. Un borrador recuperado no se lleva el foco.

## Navegador e interfaz

- Lo que llega al navegador no debe importar `zod` (unos 85 KB): las constantes y tipos que usa un componente de cliente
  van en un módulo `*-core.ts` sin zod (`changelog-core.ts`, `project-templates-core.ts`); los tipos derivados de un
  esquema se importan con `import type`.
- Acciones de servidor dentro de una transición: `useActionTransition()` (`src/components/useActionTransition.ts`) en
  lugar de `useTransition()`. Si la acción lanza (sin red, servidor caído, versión nueva) muestra «Sin conexión: no se ha
  guardado» o el aviso que toque (en un aviso emergente o, con `onError`, en el formulario) en vez de la pantalla «Algo ha
  fallado». Una llamada suelta (`await accion()` fuera de una transición) lleva `.catch((e) => actionThrowResult(e, t))`;
  `actionThrowMessage` ya activa el aviso fijo de sin conexión. Prueba: `e2e/red-formularios-e2e.mjs`.
- Capas sobre un diálogo (ronda 56): con un `Modal` abierto, `inertBackground` deja `inert` todo lo que cuelga de
  `<body>` salvo las regiones `aria-live`, lo marcado con `data-pz-layer` y los otros modales de la pareja. Un botón
  portado que deba seguir usable encima del diálogo (Deshacer/Rehacer, la copia flotante de «Nueva tarea», la del botón
  de informar del pie del menú —ronda 65, con `useAnyModalOpen` de `Modal.tsx` y `data-pz-no-capture`—, el
  `<input type=file>` de importar) lleva `data-pz-layer=""`; si no, el clic lo atraviesa y cierra el diálogo.
- Ahorro de datos: con `navigator.connection.saveData` (`saveDataOn()`, `src/lib/connection.ts`) no se precarga nada por
  adelantado (diálogos del tablero en reposo, `HoverPrefetchLink`, el detalle adelantado al hacer clic). Una precarga
  nueva debe mirarlo. Los `Link` de Next con su precarga normal no lo miran (Next solo lo hace en el router de `pages/`).
- (Ronda 67) Precarga y esqueletos: una página de proyecto solo enseña SU `loading.tsx` si se precargó antes de pulsar;
  si no, Next enseña el de más arriba (el del tablero, en `p/[projectId]/loading.tsx`). `HoverPrefetchLink` precarga
  también cuando cambia su `href` con el ratón ya encima o con el foco (al cambiar de proyecto en el selector, el
  puntero puede quedar sobre «Releases» de la barra lateral sin otro `mouseenter`). Prueba: `e2e/interfaz-carga-e2e.mjs`.
- Emails en el HTML: con `EmailSafe` (y `rehypeEmailSafe` en Markdown), para que un proxy que reescribe emails no provoque
  errores de hidratación.
- Administración (ronda 57): *Ajustes* (`/admin/settings`) e *Integraciones* (`/admin/integrations`: email, Google,
  Telegram y WhatsApp). Las anclas antiguas de *Ajustes* (`#avisos-email`, `#acceso-google`, `#mensajeria`) ya no
  redirigen (se retiró `MovedSectionRedirect` en la ronda 68). Las guías de `docs/guias/` y los textos de la app dicen
  «Administración → Integraciones».
- Menús: `MenuSub` (`src/components/ui/Menu.tsx`) es el submenú accesible (se abre dentro del mismo panel; → o Intro,
  ← o Escape). Lo usa el rol de la columna.
- Aviso de cambio simultáneo (`src/lib/edit-conflict*.ts`, `EditConflictNotice.tsx`): versión por valor de las claves de
  `AppState` y `updatedAt` en plantillas; `runAction` devuelve el `code` del `AppError`.
- (Ronda 62) URL sin recargar: `replaceUrlKeepingState` (`src/lib/replace-url.ts`), nunca `history.replaceState(window.history.state…)`
  (Next vuelve a escribir la dirección vieja en el siguiente refresco).
- (Ronda 83) Cambiar la **búsqueda** de la dirección (`?tab=`…) fuera del enrutador deja a Next con la página guardada
  para la búsqueda vieja: el siguiente `router.refresh()` la vuelve a montar arriba del todo y, si un modal retira a la vez
  su entrada del historial, recarga el documento. Para corregir parámetros que cambian lo que pinta el servidor, `router.replace(url,
  { scroll: false })` (`CanonicalTabParam`); `replaceUrlKeepingState` solo para lo que no cambia la página (y ver la
  guarda de `?task=` de la ronda 77).
- (Ronda 62) Modales que se abren al cerrarse otro: `useBackToClose` espera a que no haya «atrás» silenciosos pendientes
  (`whenNoSilentPops`) antes de apilar su entrada; si no, Atrás salía de la página.
- (Ronda 68) Detalle: `reload()` no vuelve a montar el editor de la descripción si tiene cambios propios (lo escrito no se
  pierde en un conflicto); `reload(true)` solo cuando la persona ya aceptó descartar lo escrito («Pegar tarea», «Deshacer
  todo»). Un campo que quiera tratar un pegado o un soltado de archivos usa `claimPaste`/`claimDrop` (`pasteFiles.ts`) y
  solo si el evento va a su propia caja; las subidas que acaban con el editor cerrado no guardan ni cierran nada.
- (Ronda 68) Avisos: uno nuevo con «Deshacer» anula el de los anteriores (`placeToast`, salvo `independent`); la pila no se
  cierra ni se recorta con el ratón encima o con el foco del teclado dentro; los que se sustituyen en su sitio llevan `group`.
  Los paneles de menú en portal nunca llevan `w-full`/`w-screen` (`tests/menus.test.ts`).
- (Ronda 69) Avisos: existe el tipo `info` en `Toast.tsx` (neutro, 6 s, sin `role="alert"`); `show` convierte en `info` el
  error «Solo se puede deshacer el último cambio…». Los avisos de mover no llevan «Deshacer» por diseño.
- (Ronda 69) Imágenes en el editor: pegar o soltar una imagen pasa por `insertImageBlocks` (`src/lib/editor-extensions.ts`),
  que la deja en su propio párrafo y parte el texto si el cursor estaba en medio; el nodo `markdownImage` sigue siendo
  inline (lo guardado antes se ve igual) y el modo Markdown no cambia.
- (Ronda 84) Editor con barra: StarterKit va con `dropcursor: false` y la línea de soltar la pone `AttachAwareDropcursor`
  (`RichTextEditor.tsx`), que no sale al arrastrar archivos salvo imágenes en un campo que las inserta (`imageDrops`, que
  `DescriptionField` pasa si hay `onFiles`). Sustituye en la instancia el método `dragover` de la vista de
  `prosemirror-dropcursor`: al actualizarlo, comprobar que sigue llamándose así (`detalle-edicion-e2e`, parte `soltar`).
  `handleClick` (`clickPastLineEnd`) lleva al final de la línea el clic en el margen derecho del editor (parte `clic`).
- (Ronda 70) Móvil: `globals.css` fuerza 16 px en inputs, selects, textareas y editor (`max-width: 639px` y `pointer:
  coarse`) para que iOS no haga zoom. Va fuera de las capas de Tailwind, así que gana a `text-sm`/`text-xs`: no poner
  `text-sm` esperando que se aplique en móvil. Excluye lo que ya mide 16 px o más (`text-base`, `text-lg`, `text-xl`…), como
  el título del detalle. Tabletas y móviles en horizontal quedan fuera (opcional pendiente).

- (Ronda 75) El menú del móvil usa `useBackToClose` (Atrás lo cierra). Un enlace del menú lo cierra a la vez que navega:
  pasa `keepEntry` (ref a true antes de cerrar) para que el cierre no haga el «atrás» silencioso, que llegaba antes que el
  router y anulaba la navegación (lo detectaron `accesibilidad-releases-e2e` e `interfaz-auditoria-e2e`). Cualquier
  panel nuevo con `useBackToClose` que se cierre al pulsar un enlace necesita lo mismo.
- (Ronda 86) Los borradores de tareas en edición van uno por tarea (`editDraftKey`, `draft-storage.ts`); al montar el tablero solo
  se reabre el último (`latestEditDraft`), y `adoptOldEditDraft` pasa el único de antes al sitio de su tarea. El editor de mientras
  se carga el detalle no lo toca, y sin detalle se reescribe con su `base` (si no, guardarlo pisa sin avisar).
- (Ronda 89) Formularios de ajustes: se manda solo lo cambiado (`changedFields`) y la acción guarda solo lo recibido (`onlySent`: los
  valores por defecto de zod no cuentan como enviados). Las casillas en grupo mandan también lo que se veía (`mergeToggles`). Mandar el
  formulario entero devuelve a su valor viejo lo que otra persona haya cambiado.
- (Ronda 89) «Nueva tarea» junto al visor de Documentación lo monta la página (`DocsManager`), no el visor: al cerrarlo se perdía lo
  escrito. Antes de adjuntar una nota abierta se llama a `flushNote`.
- (Ronda 90) Todo lo que da de alta algo manda clave de reintento: `retryKeys()` en el formulario y `once: requestKey` en `runAction`
  (`src/lib/once.ts`). Un formulario que puede reabrirse antes de que llegue la respuesta lleva su propia sesión: la de un guardado
  anterior no cierra el que se acaba de abrir.
- (Ronda 90) Lo escrito sin guardar: `useUnsavedChangesGuard` (enlaces, recargar) o `trackDraft` (además, no recargar por versión
  nueva). Al borrar una fila con el teclado, `keepFocusNear(botón)`.
- (Ronda 91) Lo que pasa del límite en un editor no se corta (`.slice`): `TooLongNotice` con el recuento y «Guardar» apagado.
- (Ronda 91) Los botones de copiar usan `copyText`, que avisa si no puede y devuelve el foco a donde estaba.
- (Ronda 91) La lista de «@» vive solo en `SuggestionsList.tsx` y `mention-options.ts`, para los dos editores.
- (Ronda 91) Un aviso fijo fuera de `Modal` lleva `aria-live` o `data-pz-layer`: sin eso queda inerte bajo un diálogo.
- (Ronda 91) Un botón que se usa seguido con el teclado lleva `aria-disabled` mientras trabaja, no `disabled`, que pierde el foco.
- (Ronda 91) Un dato que se lee del HTML pegado y no se ve en pantalla se valida al leerlo (`parseHTML`) o se escapa al escribir
  el Markdown.
- (Ronda 91) Las opciones de Mi perfil que se guardan al pulsar usan `useChoice`; lo que sigue al servidor, `useServerState`,
  `useToggleDraft` o `useDraft`. `retry.done()` solo cuando lo creado ha salido bien.
- (Ronda 91) Si se rechaza un guardado y su campo ya está cerrado, `toastTypedNotSaved` («Copiar tu texto»). Una lista que no
  carga dice su error con «Reintentar», nunca «No hay…».
- (Ronda 91) «Cambios sin guardar» de un diálogo: `useConfirmDiscard`. Anchos de pantalla: `useMediaQuery`.
- (Ronda 92) Una acción de teclado que quita su propio botón lleva el foco a donde toque con `focusWhenGone` (`ui/keep-focus.ts`),
  y una que se repite al mantener la tecla mira `event.repeat`: mantener Intro restauraba toda la lista de Archivadas.
- (Ronda 92) En el editor visual, Ctrl+Intro se atiende en `handleKeyDown` antes que ProseMirror: si no, sustituye lo seleccionado
  por un salto de línea. Tras pegar una tabla, el cursor queda detrás, no con la tabla seleccionada.
- (Ronda 92) Teclado en pantalla: `--keyboard-inset` (`ui/keyboardInset.ts`) sube los avisos por encima en iOS, y `data-pz-short`
  en `Modal` recoge lo prescindible del pie con poca altura. Un aviso fijo nuevo suma esa variable a su `bottom`.
- (Ronda 92) Los botones flotantes del móvil no se desmontan al abrir un diálogo (se ocultan): así el foco vuelve a ellos, y no
  responden hasta 400 ms después, para que un doble toque en «Crear» no abra otra tarea.
- (Ronda 92) Zonas de toque de 40 px: dos iconos hermanos ya se reparten el hueco; si no son hermanos, su contenedor lleva
  `data-tight-icons` (`globals.css`).
- (Ronda 92) Contraste alto (`forced-colors`): lo elegido se marca con algo más que el fondo, y las muestras de color llevan
  `forced-color-adjust: none`.
- (Ronda 92) Los caracteres de un texto con límite se cuentan con `isTooLong` y `charCount` (`char-count.ts`), como el servidor:
  un emoji es uno.
- (Ronda 92) Dentro de `overflow-auto`, un texto `sr-only` necesita un antecesor `relative`: si no, alarga la página entera por
  debajo de la lista.
- (Ronda 93) «Otra persona ha guardado otra cosa en el mismo campo»: el formulario manda la huella (`textHash`) del valor de partida, el
  servidor la compara con la fila bloqueada y no guarda nada si no coincide, y la pantalla enseña `VersionChoiceNotice` (quedarse con
  la propia, usar la otra o copiar). `useTextDraft` guarda esa base. Así van *Ajustes → General* y la edición de un comentario.
- (Ronda 93) Una página sin canal en vivo lleva `<FocusRefresh />` para ponerse al día al volver a su pestaña. (Ronda 94) No refresca con
  un diálogo abierto salvo con `withDialog` (Documentación): quien lo ponga tiene que copiar al diálogo solo lo que cambie en la lista
  (`listed` en `DocViewer`) y no pisar lo que se está escribiendo.
- (Ronda 94) `--notice-base` (globals.css) es la altura desde la que se apilan los avisos en el móvil: con un diálogo abierto y poca
  altura (teclado en pantalla) baja a 4.75rem para no tapar el campo Título. Un aviso nuevo se coloca con esa variable, no con un número.
- (Ronda 94) Editor con barra: una imagen no admite la marca de enlace. `imageLink` guarda el enlace en el atributo `raw` de la imagen, y
  `pastedImageRaw` solo lo acepta de un pegado si es exactamente una imagen o una imagen con enlace https. No ampliar esos patrones.
- (Ronda 94) Las entidades con nombre («&copy;») se leen en `namedEntityAt`; `lt`, `gt`, `amp` y `quot` no están ahí a propósito: tienen su
  propio trato en `normalizeEditorMarkdown`.
- (Ronda 94) `Lightbox`: pasar de imagen con el dedo necesita `touch-pinch-zoom` en el fondo (sin él, deslizar a la derecha es el «atrás»
  del navegador). Con la vista ampliada (`visualViewport.scale`) se quita, para que un dedo la recorra.
- (Ronda 94) `CalendarView` guarda los cambios hechos allí en `changes` (10, como el tablero). Un fallo pasajero (`RETRY_UNDO`) deja el
  cambio en la pila; cualquier otro lo quita, para que no tape a los anteriores.
- (Ronda 93) Una página que enseña un proyecto y no es el tablero lleva `<AccessWatch projects={…} />` (canal `api/access-events`, uno por
  pestaña a la vista, aparte de los del tablero: ni cuenta como presencia ni ocupa sus huecos). Una acción con la que la propia persona deja
  de ver el proyecto (borrarlo, salir) va dentro de `whileLeaving`, para que no le salga el aviso.
- (Ronda 93) Quitar a alguien de un proyecto pregunta siempre con `confirmRemoveMember`, la misma pregunta en Ajustes y en Administración.

## Logs

- (Ronda 62) Mensajes de Logs traducibles: `logEvent({ label })` guarda la plantilla `{k, p}` en `details.$msg` (`LOG_LABEL_KEY`,
  `src/lib/log-message.ts`) y el mensaje en español para buscar. Todo `logEvent` nuevo va con `label` (sin `message`):
  los datos en `p`, los motivos y errores como plantilla anidada (`logText`/`logError` de `log.ts`, que se traducen si
  están en el diccionario) y las listas con `andList` («título y tipo»). `tests/log-message.test.ts` falla con un
  `logEvent` sin plantilla (excepción: comentario `// log-sin-plantilla: motivo`) o con un texto sin traducción.
- (Ronda 63) Logs: **todo `logEvent` lleva `label`** (plantilla `{k, p}` traducible; `logText`/`logError` para motivos y errores) y
  las filas escritas a mano llevan `LOG_LABEL_KEY`; `tests/log-message.test.ts` falla si no (excepción con el comentario
  `// log-sin-plantilla: motivo`). Listas con `andList` (`undo-label.ts`).
- (Ronda 64) Logs: `log-legacy.ts` traduce al leer las filas antiguas sin plantilla; `es-text.ts` (`esText`) monta los errores
  con datos que luego se traducen; `client-error-origin.ts` descarta rechazos de promesas sin pila de `/_next/`.
- Calendario suscrito (`/api/calendar/<token>.ics`): el registro está muestreado (`feedLogDue`,
  `src/lib/calendar-feed-core.ts`): la primera consulta de cada enlace e IP y luego una cada 6 h; los enlaces no válidos,
  una por IP cada 6 h; el exceso de ritmo, uno por hora; los errores, siempre.
- (Ronda 83) Toda acción que cambia algo llama a `describeAction` también en sus caminos cortos (reintento con
  `clientRequestId`, «ya estaba hecho»): si no, Logs enseña «OK». Las que solo leen van en `READ_ACTIONS` (`log-query.ts`).
  Los mensajes de cuenta (restablecer, cambio de email) no llevan la dirección ni dicen si la cuenta existe.
- (Ronda 84) También la petición que pierde la carrera de una clave de reintento (`isRetryKeyConflict` → `return winner`,
  en `src/lib/retry-key-conflict.ts`) describe «Envío repetido…»; una acción que al final no cambia nada (mover a la misma
  columna, la misma fecha) vuelve sin escribir, sin deshacer ni publicar (`skipPublish`) y lo dice. Las lecturas que hace un
  diálogo al abrirse van además en `UNLOGGED_READS` (`action.ts`). `isRowId` exige texto: `RegExp.test` convertía `null`.
- (Ronda 79) Una acción de alguien de fuera del proyecto (pedir acceso) llama a `noteProject(id, isPrivate)` y `noteOutsider()`: el registro queda oculto si es privado, sin presencia (`noPresence`, que también viaja en el `LogEvent` de `logAction`) y sin refrescar tableros (`noPublish`).
- (Ronda 91) Un valor de los detalles que es un texto de la aplicación va como `{ k: "…" }`, para que se traduzca al leerlo; los
  nombres propios, tal cual.

## Migraciones y enums

- **Enums nuevos (ronda 61):** Prisma 7 falla al leer una fila con un valor de enum que no conoce (`Value 'X' not found
  in enum`). Un valor nuevo que la app ESCRIBE (p. ej. `NotificationType.REPORT_UNSUBSCRIBED`) rompe la lectura en la
  versión anterior si se vuelve atrás: añádelo en una versión y empieza a escribirlo en la siguiente (expandir y contraer).
- Migraciones y P3009 (`scripts/migrate.mjs`): una migración posterior a `20261126100000` que falla se marca como
  revertida y se reintenta una vez solo si `transactionProblem` la da por buena (entera entre `BEGIN;`/`COMMIT;`, sin otra
  sentencia de control de transacción ni `CONCURRENTLY` en medio).
- (Histórico, retirado en la v1.81) Migrador de la imagen Docker (`scripts/migrator-deps.mjs`, etapa `migrator` del `Dockerfile`): el `package-lock.json`
  del migrador sale del del proyecto (solo `prisma` y lo que necesita) y se instala con `npm ci`; después se poda lo que
  `migrate deploy` no lee (Studio, `prisma dev`/PGlite, compiladores de consultas…; lista `UNUSED`, medida con un gancho
  de módulos y `strace`). El `Dockerfile` comprueba tras podar que `prisma --version` y `prisma migrate diff` funcionan:
  si una versión nueva de Prisma necesita algo podado, falla la construcción, no el arranque. 257 → 109 MB sin comprimir.
- (Ronda 64) Roles de columna retirados (`RETIRED_COLUMN_ROLES`, `SELECTABLE_COLUMN_ROLES`, `liveColumnRole` en `constants.ts`):
  *Agenda* y *Entrega al cliente* ya no se ofrecen y todo lo que entra (validación, importar, plantillas, deshacer) los
  lee como `NONE`. **Fase 2 (hecha en la v1.69, `20261130100000`):** los valores ya no están en el
  enum; `INPUT_COLUMN_ROLES` + `liveColumnRole` convierten el texto que entra (ZIP/JSON de la v1.67, plantillas,
  deshacer y su instantánea). La v1.68 funciona sobre esta base; con la v1.67 fallan elegir esos roles y crear proyectos
  con «Casa y familia» o «Eventos y viajes».
- (Ronda 67) Arranque: `scripts/migrate.mjs` no lanza `prisma migrate deploy` si `_prisma_migrations` tiene todas las
  migraciones de la carpeta terminadas, sin revertir y con el mismo checksum (sha256 del `migration.sql`), y ninguna a
  medias (`migrationsUpToDate`). Ante cualquier duda (pendiente, fallida, otro checksum, tabla ausente, error al leer,
  `?schema=` distinto de `public`) se lanza Prisma como antes. Si Prisma cambia cómo calcula el checksum, lo detecta
  `tests/db/start-migrate.test.ts`.
- (Ronda 71) Quitar una columna en desuso son dos versiones aunque ya no se use: primero sale del esquema (el cliente nuevo
  deja de leerla en las consultas sin `select`), y el `DROP COLUMN` va en la versión siguiente. La v1.73 aún lee
  `ColumnShare.generatedByName` (consultas sin `select` en `actions/share-out.ts`) y la vacía en `user-delete.ts`: la v1.74
  la quitó del esquema y la v1.75 la borra (`20261206100000`). Lo mismo con un valor de enum: `SHARE_REVOKED` existe desde
  la v1.74 y lo escribe la v1.75 (`revokeShareLink`).
- (Ronda 72) Prisma 7 no pone LIMIT a un `take` anidado: lee todas las filas hijas y recorta en memoria. Para listas que
  pueden ser largas (comentarios), consulta aparte de primer nivel con `take` (`getTaskDetail`) o SQL con
  `ROW_NUMBER() OVER (PARTITION BY …)` para un tope por padre (`latestComments` en `share-out.ts`).
- (Ronda 77) Migrador propio (`applyNative`): bloqueo 72707369 (`LOCK_PRISMA_MIGRATE` en `advisory-locks.ts`, `PRISMA_MIGRATE_KEY` en el script), `SET search_path TO public`, una consulta por fichero, fila sin `finished_at` y `logs` si falla. Hecho en la v1.81: sin la CLI de Prisma en la imagen (el migrador crea la base si no existe; P3009 con SQL, INSTALL §8.1), columna `User.noteMentionEmail` borrada y `ACCESS_REQUEST` escrito (a quien pidió, con `excerpt` «approved»).

## Base de datos

- Aviso de pg «DeprecationWarning: Calling client.query() when the client is already executing a query»: pg 8.23 lo
  da cuando un mismo `pg.Client` recibe una tercera consulta con otras dos en curso (en pg 9 será un error). Buscado con
  `NODE_OPTIONS=--trace-deprecation` y con `e2e/warn-hook.mjs` (anota cada aviso de Node con su pila en `WARN_LOG`) en:
  `npm start` y `node dist/boot.mjs` sobre una base vacía y sobre una ya instalada, `prisma migrate deploy` con y sin
  migraciones pendientes, la primera pasada de las tareas de fondo (copia cifrada con `BACKUP_KEY` incluida), el asistente
  completo y las suites QA, tablero e instalación. No sale en ningún caso: ni la app ni Prisma (`@prisma/adapter-pg` usa
  el pool, y en las transacciones interactivas no hay `Promise.all` sobre `tx`; `PgSql` de las copias encadena sus
  consultas). El que se veía venía del arnés de las pruebas (`L.q` en paralelo en `e2e/qa/lib.mjs`, ya en fila desde la
  caza de bugs anterior). `e2e/install-e2e.mjs` arranca el servidor con `warn-hook.mjs` y falla si vuelve a aparecer.
  Para localizarlo en otro proceso: `WARN_LOG=/ruta/avisos.log NODE_OPTIONS="--import file://$PWD/e2e/warn-hook.mjs"`.
  Ojo con código nuevo que use un `pg.Client` propio (`pg-connect.ts`): sus consultas, en fila.
  Excepción hallada después: Prisma 7 sí provoca este aviso con relaciones anidadas dentro de `$transaction` (p. ej.
  `buildProjectExport`). No subas `pg` a la 9 sin revisarlo antes: allí será un error.
- Pool de PostgreSQL (`src/lib/db.ts`): tope de 20 s para conseguir una conexión (`DATABASE_CONNECT_TIMEOUT_MS`; antes
  esperaba sin límite) y `DATABASE_POOL_SIZE` validado (`src/lib/db-pool.ts`: un valor raro avisa y usa 10). El pool
  (`LoggedPool`, subclase de `pg.Pool` que se pasa a `PrismaPg` con `disposeExternalPool`) anota «[db] No se puede
  conectar con PostgreSQL (servidor, base): motivo» como mucho cada 30 s.
- Otra copia en la misma base (`src/lib/instance-lock*.ts`): `pg_try_advisory_lock(LOCK_INSTANCE)` en una conexión propia
  (`application_name` `pizarro-instance:<id>`), aviso tras 2 min; con PgBouncer no se comprueba.
- Releases: la búsqueda usa `search_fold()` (función SQL IMMUTABLE de la migración `20261127103000`, mismas letras que
  `search-accents.ts`) con índices trigram si `pg_trgm` se pudo crear; `wipeDatabase` la borra y la migración la recrea.
- Fechas en SQL propio: nada de `NOW()`/`CURRENT_TIMESTAMP` sobre columnas `timestamp(3)` (quedan en la hora de la
  sesión); pasa `${new Date()}` o usa `CURRENT_TIMESTAMP AT TIME ZONE 'UTC'` (`tests/db/db-timezone.test.ts`).
- (Ronda 70) `@default(now())` de Prisma lo pone la app, no la base: para comparar con `createdAt` usa `Date.now()`, nunca
  `now()` de SQL (la ventana de 30 s del comentario repetido de «Compartir fuera» va con el reloj de la app).
- (Ronda 86) `AppLog_search_idx` cubre todas las columnas del texto buscado en Logs: es un OR, y si `logWhere` mira otra que no esté
  en el índice, PostgreSQL deja de usarlo (lo comprueba `tests/db/log-filters.test.ts`).
- (Ronda 86) Búsqueda en Archivadas: los títulos con menciones se comparan en JavaScript (`mentionTitleMatches`), con el nombre
  guardado y con el actual; las consultas los apartan con `NOT LIKE '%](user:%'`, que también aprovecha `Task_title_fold_idx`.
- (Ronda 89) Todo lo que cambia la contraseña, el email, los dos pasos o los enlaces de una cuenta toma antes su candado
  (`src/lib/user-lock.ts`) y vuelve a leer lo comprobado dentro de la transacción. `createSession` recibe la prueba de lo que se
  verificó y puede devolver `false`.
- (Ronda 89) Asignar a alguien: `assertAssignable(…, tx)` dentro de la transacción (bloquea el proyecto en `FOR SHARE`; quitar el acceso
  lo bloquea para escribir). Ajustes guardados en `AppState` por varias claves: `inTurn(nombre, …)`.
- (Ronda 90) Una conexión abierta que deja de contestar se cierra sola (`closeWhenSilent`, `src/lib/db-pool.ts`): el aviso va con
  `stream.on("timeout")`, porque `setTimeout(ms, fn)` solo salta una vez. Una espera legítima más larga que ese plazo la cortaría.
- (Ronda 91) Orden de candados: `lockColumns` siempre antes que la persona (`lockAssignable`). Toda alta o cambio de tipo repite
  `assertKindsInProject(…, tx)` (`kind-lock.ts`) dentro de la transacción.
- (Ronda 91) `ProjectDocument.updatedAt` es la fecha del texto de la nota: las demás escrituras (renombrar, fijar, papelera) pasan
  `updatedAt: doc.updatedAt`.
- (Ronda 92) Buscar un email o un nombre sin distinguir mayúsculas: siempre `sameText()` y, dentro de una búsqueda,
  `likeLiteral()` (`src/lib/same-text.ts`). `mode: "insensitive"` de Prisma trata `_` y `%` como comodines; una prueba busca usos
  sueltos.

## PDF y descargas

- (Ronda 84) Release y plan para IA: los títulos pasan por `escapeInlineMarkdown` (`release.ts`), que deja tal cual `->`,
  `x < 3`, `snake_case`, menciones, URLs y emails; los bloques de código se siguen con una sola regla (`fenceTracker` de
  `form-sections.ts`: «```js» no cierra) y el que queda abierto se cierra con la sangría de su apertura. La
  descripción va antes que la línea «Adjuntos:» (`withoutCitedAttachments` lee los dos órdenes). El tope del histórico
  (`RELEASE_CONTENT_MAX`) se avisa en el diálogo; con el editor con barra se recuenta al dejar de escribir (`DraftText.length`).
- PDF largos (ronda 58, `src/lib/pdf-chunks.ts`): más de ~20 páginas se maquetan en tramos de varios `<Page>` cortados donde
  el documento entero saltaría de página (lee `_INTERNAL__LAYOUT__DATA_` de `onRender`, interno de @react-pdf 4.9.0; sin
  él, se trocea por estimación). El worker usa una sola raíz de React (`renderDoc`), de uno en uno. Si cambias la versión
  de @react-pdf, pasa `tests/report-pages.test.ts` y `tests/report-pages-iguales.test.ts`.
- (Ronda 64) PDF de columna (plan por persona, semana, lista consolidada): se descargan con `columnDownload.ts` (un clic a la vez,
  `busy` en `ColumnActionButton` sin `aria-disabled`) y sus rutas responden `attachment`. Un PDF de columna nuevo, igual.
- Descargas ZIP (ronda 56): las envía el propio navegador. El histórico usa `?part=&v=`; «Generar release» y el plan piden
  un vale (`POST …/release-attachments?plan=1`; `src/lib/zip-ticket.ts`, en memoria, por persona y proyecto), cada
  paquete se baja con `GET ?ticket=&part=&v=` y la página consulta su estado. Un POST sin `?plan=1` responde 400 (el
  envío del ZIP en la respuesta del POST, de antes de la v1.60, ya no existe), y un paquete sin `?part=` o sin `?v=`
  también (`zipPartRequired`; desde la ronda 59 no hay «primer paquete sin número» ni enlaces sin token). El `Content-Length` lo pone
  `src/lib/response-length.ts` (instalado en `instrumentation.ts`) a partir de la cabecera interna
  `x-pz-content-length`, porque Next lo quita. Un paquete solo cuenta como descargado si llega entero.
- (Ronda 63) Memoria: nunca `--max-old-space-size` en `NODE_OPTIONS` (anula el `resourceLimits` del worker de PDF): ni en Compose ni
  en `render.yaml`; Node ajusta su montón al límite del contenedor.
- (Ronda 90) Informe PDF: los totales salen de la base (`report.ts`), nunca de las filas leídas, que tienen tope; el avance no llega a
  100% si falta algo (`progressPct`), y las personas se agrupan por id, no por nombre.
- (Ronda 91) Cabecera y nombre al descargar un archivo subido, con una sola función cada uno: `contentDisposition`, `attachmentDownloadName`,
  `captureName`.
- (Ronda 91) `markdownToPlain` no lleva expresiones `^\s*X` con la marca obligatoria; cada expresión nueva entra en
  `tests/ics-redos.test.ts`.
- (Ronda 91) Los ZIP por paquetes se envían con `zipPartResponse` (`release-zip.ts`), que reserva y suelta el hueco; la ruta que
  solo descarga el PDF de una columna, con `columnPdfRoute`, con el texto de Logs escrito entero en cada ruta.
- (Ronda 91) `pdfPlacedRuns` (`tests/pdf-runs.ts`) da el sitio de cada texto del PDF, para probar que nada se sale de la hoja. Una
  fila de tabla solo se parte entre páginas si es más alta que `PDF_ROW_WRAP_UNITS`.
- (Ronda 94) Un fichero guardado que se descarga pasa por `rangedDownload` (`lib/http-range.ts`): `Accept-Ranges`, 206 con `Range` y 416,
  con el ETag en `If-Range`. Lo que se genera al vuelo (ZIP, PDF) y la copia de un solo uso no se reanudan.

## Subidas y Compartir

- Subidas (ronda 55): `acquireUploadSlot(userId, waitMs, { declaredBytes })` reparte los 3 huecos del servidor; con más
  de una persona activa (`user-activity.ts`, en memoria, la anota `querySessionUser`) cada una tiene uno. Las rutas de
  subida envuelven su `POST` con `withUploadCapHeader` (cabecera `X-Pizarro-Upload-Per-User`) y el navegador ajusta la cola
  (`uploadCap`, `uploadGate` y `runQueue({ limit })` en `upload-queue.ts`). Una ruta de subida nueva debe hacer lo mismo.
- (Ronda 87) Proyecto y columna que propone «Compartir → Pizarro»: salen del servidor (`ProjectVisit.visitedAt` y
  `lastColumnId`, `src/lib/project-visit.ts`), no de la cookie `tablon_last_project`, que es de cada navegador y solo desempata
  por debajo de 30 s. Toda acción nueva que cree tareas a mano llama a `noteTaskCreated`. `lastColumnId` no tiene clave ajena:
  `lastTaskColumn` comprueba que siga en el proyecto y descarta las de «Compartir fuera». Los administradores pueden venir de un
  proyecto fuera de su lista (`outside` en `ShareTarget`). (Ronda 88) También en Documentación, junto al visor
  (`useDocTaskDialogs`), que pide las opciones en cada apertura: guardadas, la columna se quedaba vieja al crear una tarea.
- (Ronda 87) «Archivo» y «Cámara» salen siempre de `FileButtons`. Todo `<input type="file">` sin límite de tipos lleva
  `onClick={openFilesDirectly}` (`src/lib/file-picker.ts`): sin `accept`, Chrome de Android pregunta antes con qué app, cámara
  incluida. El tipo genérico solo desde la 131: antes restringía lo que se podía elegir.
- «Compartir → Pizarro» (ronda 57): el manifiesto declara `share_target` (POST multipart a `/api/share`, fuera del proxy
  como las demás subidas). La ruta solo guarda lo compartido en `UPLOAD_DIR/shared/<usuario>/<envío>/`
  (`src/lib/share-inbox.ts`: 30 min, 3 envíos por persona, fuera de las copias, limpieza en el mantenimiento
  `sharedFiles`) y redirige a `/share`, que abre «Nueva tarea» (`ShareTarget.tsx`, con `stubBoard`). CSRF: el navegador
  manda el envío como navegación suya (`Sec-Fetch-Site: none`, sin `Origin`); `shareRequestAllowed` rechaza `cross-site`,
  `same-site`, un `Origin` ajeno y la ausencia de ambas cabeceras, y guardar no tiene efectos: la tarea y sus adjuntos solo
  se crean al pulsar «Crear tarea», por las rutas de siempre. Sin sesión no se guarda ningún archivo (solo los textos, en
  la dirección de vuelta del acceso).

- (Ronda 69) Imágenes en el plan para IA y la Release: siempre en su propia línea, salvo en filas de tabla, citas y listas,
  donde se quedan en línea con un espacio (`src/lib/ai-plan.ts`, `src/lib/release.ts`). En las descargas .md y .txt de la
  Release apuntan al fichero del ZIP (`R3F1_nombre.webp`), o «[imagen: nombre]» sin ZIP; «Copiar todo» y el histórico
  conservan los enlaces internos.
- (Ronda 79) En el `catch` final de una ruta de subida, `clientGone(req, err)` → 499 sin log: solo si `req.signal` está abortada o el error es `BodyCutError` (lo lanza `readBodyLimited` al cortarse la lectura). Un ECONNRESET posterior puede ser de la base y se registra.
- (Ronda 85) Una subida puede tardar minutos: el acceso (`assertStillAllowed`) y que la tarea no esté archivada
  (`createAttachmentWithinLimit`) se vuelven a mirar con el archivo ya entero.
- (Ronda 86) Una captura pegada sin red espera en memoria (`heldUploads.ts`) y se reenvía con la misma `X-Pizarro-Request-Key`
  (`TaskAttachment.clientRequestId`, única), para no crear dos adjuntos si la primera sí llegó.
- (Ronda 91) Si una subida falla como si no hubiera red, `unreadableFileMessage` antes de decir «Sin conexión»: una carpeta
  soltada o un archivo borrado fallan igual en Chrome.

## Importar y exportar

- Importar y exportar tareas en JSON: formato y lectura en `src/lib/task-json.ts` (`pizarro.task` / `pizarro.tasks`,
  `parseTasksText` lineal, `strictJsonFormat` para Ctrl+V), resolución de nombres común a pegar e importar en
  `src/lib/task-json-resolve.ts`, importación en `src/lib/task-import.ts` servida por la ruta
  `POST /api/projects/[projectId]/import-tasks` (fuera del proxy, con su propio tope: las acciones de servidor admiten
  1 MB, `next.config.ts`). Ningún `route.ts` importa `src/actions` (`tests/route-handlers.test.ts`): Next reenviaba las
  llamadas a la acción a la ruta. Deshacer usa `label.remove`/`label.restore` para las etiquetas creadas.
- Importar tareas de otros Kanban: `src/lib/foreign-import/tasks.ts` detecta por contenido Trello (tablero, tarjeta,
  lista), Jira (JSON de la API y CSV), GitHub Issues, Asana (JSON y CSV) y CSV genéricos (reutiliza `parseTrello` y
  `parseCsvRows` de la importación de proyectos) y devuelve el mismo `TaskJsonInput` que el JSON propio: tipos, columnas
  por nombre, etiquetas, topes, permisos y deshacer son los de siempre. Lo llama `parseTasksText`.
- Exportar un proyecto (`project-export/export.ts`): `readSnapshot` lee en una transacción corta y `assembleExport` hace
  huellas, ficheros y ZIP fuera. No vuelvas a leer ficheros dentro de la transacción
  (`tests/db/project-export.test.ts` lo comprueba con `LOCK TABLE "Task"`).
- (Ronda 73, v1.76) Notas de Documentación: un `ProjectDocument` con `noteContent` no nulo es una nota (MARKDOWN, sin
  fichero en `UPLOAD_DIR/documents/`; `size` = bytes del texto, cuenta en la cuota). Todo lo que lea el fichero de un
  documento mira antes `noteContent` (la ruta `/api/documents/[id]` sirve el texto; exportar lo mete en el ZIP como un
  fichero más con `note: true` y las refs de menciones y de `/api/documents/<ref>`; importar lo devuelve a la fila). Borrar
  y purgar llaman a `removeDocumentFiles`, que no falla sin fichero. Guardar va por `saveNoteRow` con la versión que
  conocía el editor (`noteVersion`, nunca `updatedAt`, que cambian también renombrar o fijar); `documents.saveNote` no se
  registra cuando sale bien ni avisa a las pestañas del tablero (`UNLOGGED_READS`, `UNPUBLISHED_ACTIONS`).
- (Ronda 70) Exportar lleva las imágenes del histórico de releases y el import reescribe sus referencias. Un tipo propio
  con el nombre de un tipo general entra como «Nombre (2)» (aviso) y las columnas y tareas que lo usaban lo conservan;
  una columna con el tipo por defecto renombrado queda con el tipo del proyecto.
- (Ronda 76) `createExportJob` rechaza con `tooBigForJson()` si la estimación supera `MAX_ESTIMATED_JSON_BYTES` (64 MB × 1,25) antes de leer nada. `fitImportLimits` recorta las plantillas de cabecera/pie a 20 por tipo y nombres de 60; `releaseSchema.number` ≤ 1.000.000.
- (Ronda 85) `parseCsv` tolera unas comillas sin cerrar (la detección de formato lee solo el principio); quien lee todas las
  filas pasa `openQuoteText(t)` para dar el error con la línea.
- (Ronda 89) Nombres de un JSON de tarea → ids: siempre `sameNamed`/`labelNamed` (`src/lib/closest-name.ts`), primero el nombre exacto
  y luego sin mayúsculas ni tildes, igual en el navegador y en el servidor.
- (Ronda 90) Las subtareas de un CSV se unen a su fila (`parentRows`), no al título. El HTML se quita solo fuera del código
  (`stripHtmlOutsideCode`). Lo que sepa de bloques de código usa `fenceTracker()` (`src/lib/form-sections.ts`), que entiende los de
  dentro de una lista: comparar con «```» a mano se traga lo que sigue. Una referencia a un documento en un texto se reescribe
  también en las releases.
- (Ronda 91) Los nombres de prioridad están en una sola tabla, `priorityByName` (`task-fields.ts`), para CSV y JSON. Qué columna
  cuenta como terminada lo decide `isDoneName` (`foreign-import/text.ts`).
- (Ronda 91) El progreso de exportar o importar se sigue con `pollJob`, que dice si no hay conexión o caducó la sesión: no
  escribir otro sondeo.
- (Ronda 91) La descripción de Jira en formato ADF tiene un tope de 100.000 caracteres por nodo: la sangría de las listas la
  multiplicaba.
- (Ronda 93) `project.json` y `manifest.json` van comprimidos en el archivo de un proyecto (`deflatedEntry`), salvo que se compriman tanto
  que `zip-read.ts` los tomaría por una bomba (`ZIP_MAX_RATIO`). En las pruebas se leen con `zipContent`.
- (Ronda 93) CSV: las filas ya terminadas de Asana y Linear se apartan en `withoutCompleted` y las de Jira en `jiraUnresolved`, con
  `dropDone`; al crear un proyecto entran todas y se avisa.
- (Ronda 94) Un texto que viaja en un proyecto exportado pasa por `fixRefs` y, al importar, por `withRefs`: adjuntos, documentos y los
  enlaces de la app a documentos y tareas (`remapAppLinks`). Un campo de texto nuevo, también. Un enlace a otro proyecto no se toca.

## i18n

- (Ronda 93) CSV: importes y horas se leen con `foreign-import/numbers.ts` (el signo de los decimales se decide una vez por columna,
  `decimalMark`). Un dato nuevo de una fila que una subtarea no guarde se añade a `SUBTASK_LOSES`, para que se diga.
- `npm run i18n:unused` (solo informa): traducciones sin uso, repetidas o que solo usan las pruebas. Antes de
  borrar una, comprueba que no puede venir del historial de las tareas (un año), del deshacer (7 días) ni de los
  errores de exportar/importar, que se traducen al leerlos. Las que se conservan por eso van bajo el comentario
  «Textos guardados por versiones anteriores».
- Idioma en el cliente (`src/i18n/client.tsx`): `I18nProvider` pinta siempre el mismo `I18nContext.Provider` y solo
  cambia `value`; el diccionario de inglés llega con `use()` (y `next/dynamic` solo para la precarga en el HTML). No
  vuelvas a envolver los hijos en un componente distinto según el idioma: React desmontaba la página entera al cambiar
  (el asistente volvía al paso 1). El layout raíz no se repinta en la navegación de cliente: un enlace de una pantalla
  sin sesión que puede ir en otro idioma (`/reset`, `/confirm`, `/login/verify`, `/setup` → `/login`) es un `<a href>`
  con recarga completa, no un `Link`.
- (Ronda 80) En inglés, comillas “…”, nunca «…», también en el bloque `en` de `changelog.json` (lo comprueba `tests/i18n.test.ts`).
- (Ronda 86) `/setup` toma el idioma de `Accept-Language` (`setupLocale`) a través de `AUTH_LINK_HEADER`, que solo pone el proxy.

## Fechas y zona horaria

- Zona horaria: `appTimeZone()` (`src/lib/format.ts`) ignora una `APP_TIMEZONE` (o una zona guardada, o `data-tz`) que
  Intl no acepte, con un aviso en el log; `envTimeZone()` es la variable solo si vale (lo que fija la zona en `/setup` y
  Ajustes) y el diagnóstico la marca `invalid`.
- «Hoy» a medianoche fuera del tablero: `useMidnightRefresh(today, refresh)` / `<MidnightRefresh today>`
  (`src/components/useMidnightRefresh.ts`, regla pura `midnightStep` en `dates.ts`), en el Calendario y Mis tareas.
- (Ronda 89) `.ics`: lo que se ve en un evento (fecha, título, columna) solo puede cambiar si sube `SEQUENCE`. Por eso renombrar una
  columna toca `Project.updatedAt` y las series vencidas cuentan desde la medianoche de la zona de la app.
- (Ronda 90) Hay zonas sin medianoche algunos días (Santiago, Azores): el inicio del día se busca, no se calcula restando horas.

## Servidor, arranque y red

- Apagado ordenado (`src/lib/shutdown.ts`): al recibir la señal, `/api/health` responde `503` (`shutting_down`),
  se cierran los canales en vivo y se espera hasta 5 s a las peticiones en curso (subidas incluidas) y a los
  emails. Una ruta nueva de larga duración debe contar como petición en curso; lo que no termine queda en
  `system.shutdown`. Con Telegram en modo sondeo, al apagarse confirma a Telegram los mensajes ya procesados.
- `npm start` fuera de Docker (`scripts/start-local.mjs`): carga el `.env` y `scripts/server.env`, convierte en
  absolutas las rutas de datos relativas (`UPLOAD_DIR`, `MAIL_OUTBOX_DIR`, `BACKUP_EXTERNAL_DIR`; lógica en
  `scripts/local-paths.mjs`, probada en `tests/local-paths.test.ts`) y después carga `.next/standalone/server.js`.
  Sin eso, una ruta relativa acababa dentro de `.next/standalone/` y cada compilación la borraba. `postbuild.mjs`
  quita del standalone las subidas, las copias y los `.env` que Next copiaba allí. El contenedor no usa este script
  (`scripts/start.sh`). El script `start` no lleva `exec` (cmd.exe no lo entiende y en Windows `npm start` no
  arrancaba): al parar npm, el `sh -c` de npm muere con el SIGTERM sin pasarlo a node, y `scripts/parent-watch.mjs`
  detecta que ha desaparecido el proceso padre (también si npm muere de golpe) y lanza el apagado ordenado en ~1 s
  (solo si lo arrancó npm). Pruebas: `tests/start-signals.test.ts` (arranca `npm start` de verdad con un servidor de
  prueba, lo para con SIGTERM al pid de npm y comprueba que no queda huérfano).
  (Ronda 69) Antes de cargar `server.js`, `start-local.mjs` lanza `node dist/boot.mjs` en un proceso hijo aparte
  (`process.execPath`, sin shell, mismo entorno) y espera a que termine con código 0: las mismas tareas de arranque que
  el contenedor (`system.boot`, historial de versiones, seed, código de `/setup` en la terminal y plantillas de serie), y
  su memoria (~170 MB) se libera al acabar. Sin `dist/boot.mjs`, o si el hijo falla (código distinto de 0), no arranca.
  Con SIGTERM (o el apagado de `parent-watch`) mientras corre, mata al hijo y sale con 143.
  `boot.ts` se ejecuta solo cuando se lanza directamente (`node dist/boot.mjs`); al terminar desconecta su cliente
  de Prisma (la limpieza de `globalThis` se retiró en la ronda 71). `start.sh` y `start-local.mjs` fijan
  `PIZARRO_LAUNCHER` (`docker` / `npm`) para que el paso 1 de `/setup` diga dónde mirar el código
  (`setupCodeSource`, `src/lib/setup-core.ts`; Railway se detecta por sus variables). Recorrido completo desde cero:
  `e2e/install-e2e.mjs`.
- IP del cliente: una sola función, `clientIp` / `clientIpOrNull` (`src/lib/request.ts`, regla pura en
  `src/lib/client-ip.ts`), para los límites de intentos, el registro y las sesiones. `X-Real-IP` / `X-Forwarded-For` solo
  cuentan con `TRUST_PROXY` (sin definir: sí en Docker, `PIZARRO_LAUNCHER=docker`, y en Railway; no con `npm start`,
  `next start` ni `node server.js` a mano). Sin proxy de confianza vale la dirección de la conexión: Next no la da a las
  rutas, así que `src/lib/peer-ip.ts` (instalado en `instrumentation.ts`) la escribe en la cabecera interna
  `x-pz-peer-ip` de cada petición, sustituyendo la que mande el cliente. `tests/client-ip.test.ts` falla si otro módulo
  lee esas cabeceras. `npm run test:db` fija `TRUST_PROXY=1` (las pruebas ponen la IP con `X-Real-IP`).
- (Ronda 62) IP del cliente en Render/Fly.io: `platformIpHeader()` (`CF-Connecting-IP` / `Fly-Client-IP`) solo si existen
  `RENDER`/`RENDER_SERVICE_ID` o `FLY_APP_NAME`/`FLY_MACHINE_ID`; `resolveAppUrl()` deduce `APP_URL` también de
  `RENDER_EXTERNAL_URL` y `FLY_APP_NAME`. `tests/cloud-platforms.test.ts` comprueba `render.yaml` y `deploy/fly.toml`
  contra el Dockerfile y que no vuelva `railway.json`.
- `APP_URL` (ronda 60): siempre con `resolveAppUrl()` (`src/lib/app-url.ts`; sin la variable, `https://` +
  `RAILWAY_PUBLIC_DOMAIN`), también en scripts (`reset-link`, `doctor`, `boot`). No leas `process.env.APP_URL` directamente.
- (Ronda 63) Ids de la URL: `isRowId` (`src/lib/row-id.ts`, sin zod) antes de tocar la base; mal formados → 404.
- Cachés en memoria con tope: `memo` y `boundedMemo` (`src/lib/memo.ts`, en `globalThis`). `boundedMemo` barre lo
  caducado al leer (como mucho una vez por plazo) y admite un tope de bytes (`maxBytes` + `sizeOf`). El calendario suscrito
  guarda 60 s el .ics (en bytes UTF-8) y su ETag por enlace (`cachedFeedIcs`, `FEED_CACHE_MAX` = 200,
  `FEED_CACHE_MAX_BYTES` = 64 MB) pero comprueba el token en cada petición; `revokeProject`/`revokeUser` la vacían
  (`clearBoundedMemo(FEED_CACHE_NAME)`) y la ruta manda `max-age` = lo que le queda en la memoria (≤ 60 s): un cambio se
  ve como mucho al minuto. `/api/health` guarda 3 s su resultado y el apagado responde 503 antes de mirar la caché.
- (Ronda 66) Apagado: `shutdownGraceMs()` solo espera más de 5 s si `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` lo permite
  (nunca más de lo que concede la plataforma). Un envío nuevo en `after()` va con `trackInFlight`. Una reserva de envío
  periódico se devuelve si llega un apagado antes de empezar a enviar (`pendingReports` en periodic-mail.ts).
- (Ronda 66) Orden de los proyectos: `ProjectVisit` se escribe con `after()` y como mucho una vez cada 5 min por persona y
  proyecto (al cambiar de proyecto, enseguida, como mucho cada 30 s); la preferencia viaja en la sesión (`projectOrder`).
- (Ronda 70) El Dockerfile ya no copia `static` ni `public`: los mete `scripts/postbuild.mjs` dentro de `standalone`
  (copiarlos otra vez costaba ~1,2 MB por imagen); `tests/docker-build.test.ts` lo vigila.
- (Ronda 70) El canal en vivo (`/api/projects/[projectId]/events`) comprueba el acceso SIN la caché de acceso (decisión):
  una vía que no la vaciase dejaría ver cambios hasta 5 min. Es una consulta barata y solo al abrir el canal.
- (Ronda 79) `runAction`: 40P01/40001 → «Los datos han cambiado…», clase 22 de PostgreSQL → aviso claro (no «Error inesperado»), leídos con `pgErrorCodes` (`log-clean.ts`). Tras un error inesperado con proyecto, publica `full` para que las demás pestañas se pongan al día. `validTimeZone` exige nombre (no «+01:00»: PostgreSQL lo lee al revés que Intl); toda zona de `timeZoneOptions` debe existir en `pg_timezone_names` (prueba en `db-timezone`).
- (Ronda 86) El tope de canales en vivo responde 200 con el evento `busy` y `retry: 60000`, no un 429: `EventSource` no deja ver el
  código ni las cabeceras de un error.
- (Ronda 90) Las rutas de `/x/` contestan 503 con su propia página si la base no responde (`shareDownHtml`): esa página no puede
  consultar la base, ni para el idioma.
- (Ronda 91) Si falla la lectura de un ajuste que está en memoria, vale el último valor conocido: vaciarlo antes de leer paraba el
  bot de Telegram hasta reiniciar.
- (Ronda 91) Los apartados del diagnóstico que leen la base usan `dbSection` (con plazo).
- (Ronda 92) Un interruptor de entorno se lee con `envFlag` y un texto con `envText` (`src/lib/env-flag.ts`), nunca comparando con
  `"true"`. Si es una variable nueva, va en `FLAGS` de `doctor-core.ts`, que avisa de las que no se entienden.
- (Ronda 92) `APP_URL` se arregla una vez, al arrancar (`applyAppUrlFallback`, `normalizeAppUrl`): el resto del código puede leer
  `process.env.APP_URL`. Lo que corra sin ese arranque usa `resolveAppUrl()`.
- (Ronda 92) Las comprobaciones de arranque de `scripts/start.sh` (contenedor) y `scripts/start-local.mjs` (`npm start`) van a la
  par: secretos, `DATABASE_URL` (`databaseUrlProblem`, en `migrate.mjs`) y `UPLOAD_DIR`.

## Seguridad y límites

- Informar de un error (`src/lib/feedback*.ts`, `src/components/feedback/`, `POST /api/feedback`): solo en builds oficiales;
  sus límites van en el mapa de seguridad del limitador (`SECURITY_KEY_PREFIXES`); la captura (`modern-screenshot`, cargada
  al pulsar) excluye lo marcado con `data-pz-no-capture`: **un secreto nuevo que se muestre en pantalla (código, enlace con
  token) debe llevar ese atributo**.
- (Ronda 64) Limitador: los topes de lo que cuesta dinero o molesta a terceros (`whatsapp:`, `messaging:`, `mail:test:`,
  `notify:`) van en el mapa de seguridad. Un tope nuevo de ese tipo, igual.
- (Ronda 67) Más prefijos en el mapa de seguridad: `project-invite:`, `resend-invite:`, `project-added-mail:`,
  `report-schedule:`, `telegram:link:`, `telegram:reply:` y `2fa:send-user:` (`reset:` ya lo cubría). Un tope contra el envío
  masivo no debe poder usarse para bloquear a nadie: «¿Olvidaste tu contraseña?» deja salir siempre el primer email del día
  a cada dirección y los pedidos desde un dispositivo conocido (`knownDeviceCheck`, leído en la petición); solo los
  repetidos desde navegadores desconocidos cuentan (5 al día por dirección, 100 al día en total, `reset:repeat-day`). Los
  códigos de 2FA por email, 10/h por persona solo desde navegadores desconocidos, y la pantalla de verificación dice si el
  tope impidió enviarlo (`emailCodeStatus`).
- (Ronda 76) `Permissions-Policy`: `camera=()` (nada usa `getUserMedia`; «Hacer foto» es `<input capture>`), pero `microphone=(self)`: el dictado por voz lo necesita. Notas: `createNote` 30/min, `saveNote` 240/min, `searchNotes` 60/min por persona, con código `rate_limited`, que `NoteEditor` reintenta solo a los 15 s (copia antes al borrador local).
- (Ronda 77) Peticiones de acceso: `resolvable` filtra por `visibleProjectsWhere` y excluye las propias; `NoProjectAccess` no lee nada del proyecto salvo que existe (ni nombre ni metadatos). `requestProjectAccess` 3/h por persona (`access-request:` en el mapa de seguridad). Rechazar conserva la fila con `rejectedAt` (no es pendiente: `approvableRequestsWhere`, `resolvable` y `NoProjectAccess` la ignoran); pedir de nuevo antes de 24 h del rechazo no avisa y borra `rejectedAt`.
- (Ronda 91) Volver a la entrada, siempre con `loginUrl(next, error)` (la ruta, de `x-pz-path`). Comparar secretos, con
  `equalConstantTime`; el origen, con `originMatches`; si un enlace de fuera está vivo, con `isLiveShare`.
- (Ronda 91) Un campo cifrado nuevo se añade a `ENCRYPTED_FIELDS`: de ahí salen el cambio de clave y la comprobación al restaurar.
- (Ronda 92) Una ruta que recibe un fichero o un texto largo vuelve a mirar la cuenta y el acceso al terminar de recibir
  (`assertStillAllowed`, `src/lib/access.ts`), y un trabajo en cola, al hacerlo y al listarlo.

## Emails y mensajería

- Baja de emails (`src/lib/unsubscribe*.ts`, rutas `/unsubscribe/<token>` y `/api/unsubscribe/<token>`): token HMAC con
  `TOKEN_SECRET` (etiqueta propia), el GET nunca da de baja, `List-Unsubscribe` solo con https. `/unsubscribe/` está en
  `SECRET_PATH_PREFIXES` y en `redactPath` (el token no llega a los logs): una ruta nueva con token en la URL, igual.
- (Ronda 62) Correo caído: `periodic-mail.ts` corta la pasada solo por errores del envío (`sending`) y aparta una hora a quien falló
  (`failureMemory`, igual que los informes).
- Telegram y WhatsApp: los dos están implementados y se configuran en *Administración → Integraciones → Avisos por
  Telegram y WhatsApp* (las variables `WHATSAPP_*` solo rellenan lo que no se guarde allí; guías en `docs/guias/`;
  manual §3.9, §3.16 y §4.7b). Telegram es gratis. La única decisión pendiente del propietario es de coste: si activa
  WhatsApp en su instalación (Meta cobra cada aviso entregado con plantilla, ver `docs/guias/whatsapp.md`).
  - Código: `src/lib/messaging-core.ts` (lógica pura: textos, topes de 30/h por Telegram y 10/h por WhatsApp por
    persona, clasificación de errores), `src/lib/messaging-config.ts` (Ajustes en `AppState`, tokens cifrados con
    `ENCRYPTION_KEY`; `rotate-keys` los cubre), `src/lib/telegram.ts`, `src/lib/whatsapp.ts`, `src/lib/notify.ts`
    (envío tras responder) y `src/actions/messaging.ts`. Datos: `UserChannel` (canal, dirección, código de WhatsApp,
    qué avisos) y `TelegramLinkCode`; las preferencias de WhatsApp ya no están en `User`.
  - Telegram: webhook `APP_URL/api/telegram/webhook` (fuera del proxy de sesión, con el secreto en
    `X-Telegram-Bot-Api-Secret-Token`) si `APP_URL` es https pública; si no, sondeo con `getUpdates`, que solo vale
    con una instancia. El arranque reintenta con espera creciente (hasta 5 min) si Telegram o la base no responden.
  - WhatsApp: plantilla de utilidad `aviso_pizarro` (3 variables); la antigua `mencion_pizarro` (4 variables) solo
    envía menciones. Guardar la configuración no activa el envío (hay que pulsar *Activar*). Un fallo que Meta pudo
    haber enviado (5xx, corte, tiempo agotado) no se reintenta, para no cobrar dos veces. Cada número se confirma con
    un código de 6 cifras (15 min, 5 intentos; 5 mensajes al día por persona y 3 por número), que va en la plantilla
    de autenticación `codigo_pizarro` (Meta lo exige para códigos de un solo uso; ajustes `whatsapp.codeTemplate*` en
    `AppState`, con traducción inglesa opcional). *Probar* envía las dos plantillas. Si Meta rechaza la de verificación,
    Ajustes lo marca en rojo y nadie puede conectar un número nuevo hasta crearla (guía de WhatsApp, paso 6).
  - (Ronda 73) Tope DIARIO de avisos por WhatsApp para toda la instalación (`src/lib/whatsapp-quota.ts`): 200 por
    defecto, `whatsapp.dailyLimit` en `AppState` (Integraciones, junto al resto de WhatsApp). Día natural en la zona de
    la instalación (la clave `whatsapp:day:<día>` va en el mapa de seguridad); al arrancar se rellena con los
    `whatsappSentAt` de hoy, para que un reinicio no regale otro cupo. Al llegar: no sale por WhatsApp (los demás canales
    sí), una línea `notify.whatsappDailyLimit` al día en Logs e Integraciones lo marca («Hoy: N de M»). Solo cuentan los
    avisos de `deliver`; los códigos y las pruebas tienen sus propios topes. Un envío nuevo de avisos por WhatsApp pasa
    por `reserveWhatsappNotice`.
  - Pruebas: `tests/messaging.test.ts`, `tests/db/messaging.test.ts` y `tests/db/messaging-migration.test.ts`.
- (Ronda 74, v1.78) Avisos push del navegador, sin dependencias (`node:crypto`): `src/lib/web-push-core.ts` (cifrado
  aes128gcm RFC 8291, JWT VAPID RFC 8292, lista cerrada de servicios push), `web-push.ts` (clave VAPID en AppState
  `push.vapidEnc`, cifrada y creada sola; dispositivos en `PushSubscription` con endpoint y claves cifrados;
  `sendPushToUser`), `web-push-text.ts` (texto: quién y qué tarea o nota, nunca lo escrito), `actions/push.ts`,
  `PushSection.tsx`, `push-client.ts` y `public/sw.js` (`push`, `notificationclick`). Tabla propia, no un valor nuevo de
  `MessagingChannel`. El endpoint es un secreto: nunca va a Logs (solo el host del servicio), exportaciones ni la página;
  `rotate-keys` lo cubre. Un host de servicio push nuevo se añade a `PUSH_HOSTS`/`PUSH_HOST_SUFFIXES` (se comprueba al
  suscribir y al enviar; `fetch` con `redirect: "error"` y tiempo máximo). 404/410 borra la suscripción. Preferencias por
  tipo en `User.pushNotify*` (mismos grupos que `channelWants`), tope de 30/h por persona (`notify:push:`) y 10
  dispositivos por persona. Cada suscripción va atada a su sesión (`sessionId`, clave ajena en cascada: cualquier vía que
  borre la fila de `Session` corta sus avisos; si caducó sin borrarse, no se envía) y a la clave VAPID con la que se hizo
  (`vapidPublicKey`; si no coincide, se relee la clave y, si sigue sin coincidir, se borra). Si la clave VAPID no se puede
  descifrar, el proceso que la rehace borra todas las suscripciones en la misma transacción. Envío a los dispositivos de
  una persona en paralelo (`Promise.allSettled`, 5 s como mucho) y, en `deliver`, en paralelo con el email y Telegram.
  Pasar una suscripción a otra cuenta exige las mismas claves p256dh/auth. Al cerrar sesión, además, el navegador se
  desuscribe (`forgetPushOnThisDevice`). Pruebas:
  `tests/push.test.ts` (vector del RFC 8291) y `tests/db/push.test.ts` (servidor push falso con `tests/web-push-fake.ts`).

- (Ronda 75, v1.79) Avisos por email: `User.emailNotices` (casilla principal: apagada, ningún email de avisos ni resumen),
  `User.notifyAdminEmail` (administración/importantes, siempre al momento: PROJECT_TO_TEAM, REPORT_UNSUBSCRIBED,
  SHARE_REVOKED y «te han añadido a un proyecto», con enlace de baja `admin`/`x`), `notifyEmail` = menciones en tareas y
  notas, y la frecuencia es `dailyDigest` (resumen = lo de proyectos solo en el resumen). `User.noteMentionEmail` ya no se
  lee ni se escribe (quitar la columna en una versión posterior); `collab-prefs` lo acepta e ignora. Los códigos de baja
  viejos siguen valiendo. El resumen trae menciones, cambios de fecha/«Esperando» y solo comentarios de tareas seguidas.
- (Ronda 75, v1.79) Push: «Probar» va solo a este dispositivo (`testPush({hash})`). El service worker renueva la
  suscripción en `pushsubscriptionchange` con `/api/push/renew` (mismo origen, sesión, tope y solo la fila propia de esa
  sesión por huella); si no puede, `push-sync-core.ts` resincroniza al cargar con la huella de `localStorage`
  (`pz-push-hash`), nunca reactiva lo quitado. `badge` = `public/push-badge.png` (silueta, `scripts/push-badge.mjs`), fuera
  del matcher del proxy.
- (Ronda 76) Las cuatro casillas de temas de avisos salen de `src/app/(app)/settings/notice-labels.ts` (email, dispositivo, Telegram/WhatsApp); en Telegram/WhatsApp `noticeLabels(t, { notes: false })` («Menciones en tareas»: las de notas no salen por ahí). `testPush` exige la huella del dispositivo.
- (Ronda 86) Un envío que nadie espera pasa por `sendMailRetrying` o `sendMailInBackground`: un solo reintento, al minuto, y solo si
  es seguro que el email no salió (4xx, o conexión o DNS antes de mandar el contenido, que se sabe por `watchContent`). Un corte
  después del contenido no se repite.
- (Ronda 90) Correo periódico: el día se reserva con `claimMail`, se confirma con `keepClaim` y se devuelve con `returnClaim`;
  `recoverClaims` recoge lo que dejó a medias un proceso muerto (`src/lib/mail-claims.ts`). Guardar «enviado hoy» antes de enviar
  pierde la semana entera si algo se corta.
- (Ronda 91) Los avisos de fuera de la app pasan por `externalRoom` o `withinHourly` (el tope por hora, que deja una línea en
  Logs) y se envían con `deliverLater`.
- (Ronda 91) El resumen diario busca en `[anterior, ahora)`, con el mismo «ahora» que se guarda: sin el límite de arriba, lo que
  pasa mientras se envía sale dos veces.
- (Ronda 92) El HTML de un email empieza por un `<div lang>` con `t("es")` (el código del idioma del propio texto).
- (Ronda 93) «Te han asignado» no se crea con `notifyTask` desde la acción: se anota con `queueAssignedNotices(cambios, autor)`
  (`src/lib/assigned-notices.ts`), que guarda por tarea quién la tenía ANTES (`fromId`), y a los 20 s
  (`ASSIGN_NOTICE_DELAY_MS`) se avisa a quien la tenga entonces. Una vía nueva que cambie el responsable llama a eso con todas
  las tareas de la acción de una vez (un lote, un aviso por persona), también al dejarla sin nadie. En las pruebas con base,
  `assignedDone()` hace como si hubieran pasado. Lo que se crea o se retira fuera de una acción avisa al contador con
  `publishUnread` (evento `unread` del canal en vivo).
- (Ronda 93) El segundo intento de un email de aviso está en `Notification.emailRetryAt`, no en memoria (`retryNoticeEmails`); el
  de los demás emails (`sendMailInBackground`) sigue en memoria. Los tres trabajos de avisos a la espera los arranca
  `src/lib/notice-scheduler.ts` cada minuto, y `noticeTimer` los adelanta a su hora.

## Tareas de fondo y copias

- (Ronda 62) Tareas de fondo que no hacen nada: devuelven `{ skipped: "<motivo>" }` y `runJob` lo guarda en `JobRun.lastError` con el
  prefijo `skip:` y `lastOk = true` (`src/lib/job-run.ts`, `jobRunView`, que usan la pantalla y el diagnóstico). Un
  motivo nuevo necesita su texto en `BackupsAdmin.tsx`.
- (Ronda 63) Copia diaria: `estimateDumpBytes` + `assertDiskRoom` antes de volcar; nombres únicos con `freshBackupName`; `S3Destination.put`
  da por subido un objeto que ya existe con su tamaño cuando el bloqueo de R2 rechaza el reintento.
- Las copias de seguridad cifradas suben a un almacenamiento S3 compatible configurado por el propietario.
- (Ronda 70) `runJob` guarda `lastStartedAt` anterior cuando una tarea con `everyMs` falla, para que el reintento no espere
  su periodo (se reintenta en la pasada siguiente); Administración enseña `lastFinishedAt` si falló (`BackupsAdmin.tsx`).
- (Ronda 71) Prueba de restauración mensual: antes de crear la base temporal, `roomForTemporaryDatabase` pide el tamaño de
  la base ×1,2 libre en el disco de las copias; si no cabe, modo «verify» con `limit: "disk"`. Si la medida falla, restaura
  como antes.
- (Ronda 92) La base temporal de esa prueba lleva la huella del nombre de la base propia (`restoreTestDbPrefix`): los restos se borran a
  la fuerza solo si son nuestros. Los de versiones anteriores, sin huella, sin FORCE: pueden ser de otra instalación del mismo
  PostgreSQL y estar en uso (así fallaban a veces dos ficheros de pruebas a la vez, y paró una publicación).
- (Ronda 92) En las pruebas, «ahora» después de crear datos se pide con `nowAfter()` (`tests/db/helpers.ts`), no con `new Date()`: el
  resumen diario no incluye su propio instante y a veces era el mismo milisegundo.
- (Ronda 76) `purgeOrphanFiles` saca los ids de `UndoEntry.ops` en SQL (`undoReferencedTokens`), sin traer `ops` (puede pesar MB por entrada).
- (Ronda 79) `runJob`: un arranque sin final de hace más de 30 min se da por interrumpido (despliegue) y no cuenta para `everyMs`. Resumen diario rechazado para siempre (`smtpRejected`): la reserva se queda y un aviso por día, como el informe semanal.
- (Ronda 79) Leer una copia línea a línea con `splitLines` (`backup-core.ts`): nunca acumular el texto pendiente y volver a buscar el salto desde el principio (con una fila de 85 MB eran minutos de CPU). Una prueba que deje filas enormes en la base las borra al terminar (las pruebas de un mismo proceso comparten base). Ninguna prueba lanza procesos externos lentos con `spawnSync` (bloquea el proceso y la prueba no puede ni avisar).
- (Ronda 85) `syncBackup` busca otro fichero con el mismo contenido antes de dar uno por perdido, y al restaurar solo un error
  del propio objeto (404, no se descifra) se salta: los de red llevan `code` y paran.
- (Ronda 86) La subida externa tiene su candado (`LOCK_BACKUP_UPLOAD`), aparte del de crear la copia, y la pasada de mantenimiento
  la espera 5 minutos como mucho (`externalWait`). Por eso el aviso de «sin copia fuera» calla mientras haya una subida en marcha
  sin intentos fallidos (`notifyBackupAlertIfDue`). Una prueba que llame a `runMaintenance()` debe borrar `JobRun` al acabar: la base
  se comparte con otros ficheros.
- (Ronda 86) La clave de una copia no va en su formato: `encryptedWithOtherKey` descifra los primeros bytes y busca la cabecera gzip.
  Si el volcado deja de ir en gzip, la marca saldría en todas.
- (Ronda 90) Una marca de «última vez» del futuro (reloj adelantado y corregido) no cuenta: `isPastTime` (`backup-alert-core.ts`).
  Compararla sin más paraba las copias o el correo hasta esa fecha.
- (Ronda 91) «La última copia» sale solo de `listStems`/`byAge` (`backup-dest.ts`): las de fecha futura cuentan como las más
  antiguas y la limpieza las cuenta aparte.
- (Ronda 91) Un fichero cortado en un destino se vuelve a guardar en las carpetas, no en S3 (allí una subida cortada no crea el
  objeto y un bloqueo de retención haría fallar cada copia).
- (Ronda 93) Un fallo al escribir en una carpeta de copias pasa por `folderErrorText` (en español y con la carpeta); el texto del sistema va
  en los detalles del Log. El error guardado de una tarea programada se traduce al leerlo con `storedJobError`.
- (Ronda 94) `clock-watch.ts`: un salto del reloj es la diferencia entre lo que avanza `Date.now()` y `os.uptime()`. `performance.now()` no
  vale: se para con el equipo suspendido. `startClockWatch` va antes que el mantenimiento, que vuelve a escribir las fechas de `JobRun`.

## Plantillas y tipos

- (Ronda 93) El resultado de una copia, una subida o una prueba se anota con `recordRun` (si no se puede escribir `status.json`, queda en
  memoria y `readStatus` lo enseña). Un destino externo lleno pasa por `destinationFullText`. Recién arrancado (`BACKUP_FIRST_COPY_MS`), que
  no haya copia no es un aviso.
- Plantillas de serie retiradas (`RETIRED_BUILTINS`, `retireBuiltinTemplates` en `template-store.ts`, llamada desde
  `scripts/boot.ts`): sin modificar se borran, modificadas pasan a propias; sus filas de `BuiltinTemplateSeeded` se quedan
  como lápida (si no, una versión anterior las volvería a sembrar). Las claves retiradas no se reutilizan nunca.
- (Ronda 62) Cambiar de tipo: `switchKindDescription` (`kinds-special.ts`) lee el formulario por apartados (`formBlocks`): solo las
  etiquetas en negrita son anclas. `tests/kinds-special.test.ts` fija los casos raros.
- (Ronda 64) Prefijos de tipo (`switchKindTitle` con `known`): de otros tipos solo se quitan los que acaban en signo; los que acaban
  en palabra, solo si son del tipo anterior (no borrar lo que escribió la persona).
- (Ronda 66) `Project.templateKey`: clave de serie o `custom`; al importar solo `knownTemplateKey()`; las búsquedas en
  mapas por clave con `Object.hasOwn` (una clave «constructor» tiraba el tablero). La huella de «modificada»
  (`comparable()`) cuenta los tipos por defecto solo si alguna columna tiene uno (las demás conservan su huella).
- (Ronda 68) El aviso del cambio de tipo sale de `kindDescriptionChange` («aplicada», «quitada» o nada) y el deshacer nombra
  la tarea con `titleWithoutKindPrefix`.

- (Ronda 69) Textos de serie corregidos: `OLD_DESCRIPTIONS` + `withCurrentSeedText` (`src/lib/kinds-localize.ts`) reconocen
  el texto viejo como la plantilla actual (errata «de mi» → «de mí» en «Respuesta»); la migración
  `20261204110000_respuesta_errata` solo corrige las filas que nadie tocó. «Nueva tarea» solo pone el prefijo del tipo si es
  el de la columna o se elige a mano, no si viene de «el último usado» (`NewTaskDialog.tsx`).
- (Ronda 70) `template-apply.ts` bloquea al principio, una vez y en orden (`lockColumns`), todas las columnas que reciben o
  ceden tareas; bloquear dentro del bucle, con filas ya tomadas, se cruzaba con «Mover a…» (40P01).
- (Ronda 80) Un tipo general solo choca con los tipos de los proyectos que ve quien lo crea o renombra (`assertUniqueName` con `visibleProjectsWhere`); en los privados que no ve y ya tienen uno con ese nombre queda oculto (`hideClashingGeneral`, salvo si allí ya tiene tareas). Toda vía que vuelva a mostrar un general en un proyecto comprueba que no hay un tipo propio con su nombre: `setGeneralKindEnabled` (error) y `showGenerals` de las plantillas (`clashesWithOwnKind`).
- (Ronda 94) `waitingDays` y `routineTarget` de una columna de plantilla: el destino de *Rutinas* se guarda por nombre y se resuelve al
  final con `setColumnsByName`. En el editor es la clave de la fila, para que renombrar la columna no lo pierda.

## Deshacer

- (Ronda 65) `npm run test:db` (`scripts/test-db.mjs`) migra una base plantilla una vez y pasa los ficheros en 3 copias
  a la vez (`CREATE DATABASE … TEMPLATE …`), cada uno en su proceso, los más grandes primero; ficheros sueltos con
  `npm run test:db -- tests/db/x.test.ts`, en serie con `--jobs 1`, salida completa con `--verbose`; con Ctrl+C borra
  las bases y enseña lo que estaba en marcha. Una prueba de BD no puede depender de lo que dejaron otros ficheros (el
  orden cambia): si empareja por nombre, `freeUserNames()` (no hay lista de ficheros en serie: `SERIAL` se retiró, vacía). Las que
  miran `pg_locks` o `pg_stat_activity` filtran por `current_database()`.
- `tests/db/undo-perf.test.ts` (dentro de `npm run test:db`): guarda de rendimiento del deshacer. Mide las
  consultas y los bytes leídos al deshacer y rehacer «Mover a…» de cientos de tarjetas; si falla, algo ha vuelto a
  leer las descripciones completas o a hacer consultas entrada a entrada. También mide recortar la pila con 500
  adjuntos huérfanos y 4.000 entradas guardadas (una sola pasada por `UndoEntry` en `stillRetained`, `src/lib/undo.ts`).
- Huellas de deshacer (`fingerprintOps`, `src/lib/undo.ts`): solo existe el formato con prefijo `v3:` (`FP_CURRENT`, ronda 94): cubre lo
  que la entrada puede pisar. De una tarea que se quita o se crea, todo; si se le devuelven campos, campos y etiquetas (la descripción por su
  hash, y `blockedById`); si son subtareas, las subtareas; de un comentario, adjunto o enlace, esa fila. Así un comentario ajeno no hace
  preguntar al rehacer, igual que en el primer deshacer (`findUndoConflicts`). Los anteriores (sin prefijo, `v2:` y `v2:b:`) no se comparan; una entrada que aún
  traiga uno (copia de seguridad antigua restaurada) se descarta al intentar aplicarla con «ya no se puede deshacer»,
  también si se confirma, y no se pone al día al aplicar otra (`isObsoleteFingerprint`, «no empieza por `v3:`»;
  `applyEntry` en `src/actions/undo.ts`). Sin migración: esas entradas caducan solas a los 7 días. Si algún día cambia
  el formato, prefijo nuevo y el mismo trato para el anterior. Al quitar una tarea al deshacer o rehacer (`task.remove` en `mirrorOps`) y al
  borrarla, `dependentLinkOps` guarda las que dependían de ella como `task.set` con `relink`: al volver, recuperan la
  dependencia solo si siguen sin bloqueo y no cierra un ciclo (`blockProblem`). (Ronda 73) También guarda la siguiente
  aparición de una repetida (`recurrenceFromId`, SetNull): vuelve a colgar de la tarea que vuelve solo si sigue sin origen
  y esa tarea no tiene ya otra siguiente (es único); sin eso, archivarla o volver a terminarla duplicaba la serie. Ese
  `relink` no cuenta como conflicto ni entra en la huella (la siguiente aparición se toca a menudo); el del bloqueo sí.
  Un `relink` sobre una tarea que ya no existe no cuenta como parte perdida. `column.restore` comprueba el tope de 30
  columnas y el rol único bajo el candado de columnas (`columnsLockName`): si otra columna tiene ya el rol, vuelve «Sin rol».
  Sacar ese `relink` de la huella no cambió el prefijo de entonces (`v2:b:`) a sabiendas: una entrada de la v1.75.0 con él daría el
  aviso genérico una vez (se confirma) y caduca a los 7 días; un prefijo nuevo la habría descartado.
- (Ronda 70) Conflictos de deshacer (`undo-conflicts.ts`): lo de fuera es `userId`/`authorId: null` (web de «Compartir
  fuera», siempre otra persona; el nombre sale de `userName`/`authorName`), así que el filtro es `OR: [{ campo: null }, {
  campo: { not: userId } }]`, nunca `not: null`. Prueba: `tests/db/undo-conflicts.test.ts`.
- (Ronda 79) `restoreTaskSnapshot` («Cerrar sin guardar») consulta siempre `othersActivity`: con `others.complete`, no revierte campos, etiquetas ni campos de subtarea que otra persona tocó después (el texto lo sigue protegiendo `since`, con su aviso).
- (Ronda 85) `column.set` y `column.remove` guardan en `left` cómo quedó la columna; si al deshacer no coincide, se pregunta. Las
  entradas anteriores no lo llevan y se aplican como antes. `task.remove` lleva `next: true` solo cuando la tarea nació al
  terminar una repetida (`recurrence.ts`): esa no se quita si ya se terminó. El espejo la conserva en `task.restore`; sin la
  marca, rehacer un borrado no borraba la repetida intermedia.
- (Ronda 89) `task.set` y la instantánea de una tarea llevan `entered` (`columnEnteredAt`, `waitingNotifiedAt`): una operación que
  devuelva la tarea a otra columna sin él reinicia los días de «Esperando». Un botón «Deshacer» propio usa `undoEntry(id)`, no
  `undoLast(proyecto, tarea)`, que deshace lo último de la tarea aunque sea otra cosa.
- (Ronda 90) `column.set` lleva `entered` (`columnEntered`): sin él, deshacer un cambio de rol reinicia los días de «Esperando». La
  tarea borrada vuelve con su historial, sus seguidores y sus avisos; un dato nuevo que cuelgue de la tarea se añade a la instantánea.
- (Ronda 91) Las filas de comentario, adjunto y enlace para deshacer salen de `commentRow`, `attachmentRow` y `linkRow`
  (`undo.ts`): un campo nuevo se añade ahí.
- (Ronda 92) El valor «antes» de una entrada se lee dentro de la transacción, con la fila ya bloqueada (`lockActiveTask`,
  `lockSubtask`, `lockColumnNow`): leído antes, Ctrl+Z pisaba lo que otra persona cambió a la vez.
- (Ronda 92) Todo botón «Deshacer» pasa por `undoAsking` (`components/undoAsking.ts`): el servidor contesta si algo cambió después
  y la pantalla pregunta. `undoEntry` no aplica nada sin `confirmed` si hay conflicto.
- (Ronda 92) `applyUndo` anota en `UndoReport` lo que no ha vuelto y por qué (`UndoMiss`, `missNote`): el aviso no dice «Deshecho»
  a secas si falta algo, y si no vuelve nada es un error y la entrada se descarta.
- (Ronda 92) Deshacer un comentario con respuestas deja su marca de borrado (`removeComment`), y deshacer un cambio de plantilla
  solo toca lo que sigue como lo dejó (`snap.after` en `template-apply.ts`).
- (Ronda 93) Deshacer, rehacer y «Cerrar sin guardar» llaman a `settleUndoneAssignees` si tocan el responsable: retira el aviso sin leer
  de esa asignación y, al rehacer, vuelve a avisar. La instantánea de una tarea borrada lleva también su aviso a la espera
  (`pendingAssigned`).
- (Ronda 93) `Subtask` no guarda quién la añadió: el aviso de deshacer una creación las cuenta por el historial
  (`foreignSubtasks`). Si cambia el texto de «Añadió la subtarea…» o «Añadió {subs}…», cambia también en `subtasksAdded`.

## Pruebas y código sin uso

- Guardas de tiempo en las pruebas: con `assertFast`/`bestTime` de `tests/timing.ts` (la mejor de tres medidas, o una
  cota proporcional a una medida de referencia), nunca una sola medida contra un tope fijo; deben pasar con la CPU
  cargada. Las esperas a otra transacción, con `waitForLockWaiter()` (`tests/db/helpers.ts`), no con pausas. `npm test`
  corta cada fichero de pruebas a los 120 s (`--test-timeout` cuenta por fichero; `test:db`, a los 10 min); un intervalo o un temporizador que siga vivo al terminar deja el
  proceso colgado, así que se paran en un `finally`. No uses `--test-force-exit` en `npm test`: con la CPU cargada se
  pierden pruebas en silencio (se vio 891 → 862, sin ningún fallo).
- Código sin uso (solo informa, no está en las dependencias): `npx --yes knip@5`. La configuración está en `knip.json`
  (entradas que Next no declara: pruebas, `e2e/`, `scripts/`, `public/sw.js`, el worker de los PDF…). No hay ficheros
  ni dependencias sin uso, y desde la ronda 56 tampoco `export` ni tipos sin uso (se quitó el `export` de los ~45
  valores y 29 tipos que solo usaba su propio módulo, y los re-exports que nadie importaba por esa ruta): `npx --yes
  knip@5` no lista nada. Un `export` nuevo que nadie importa fuera de su módulo no debe volver a aparecer
  (quítale el `export`). Lo que `scripts/build-site.mjs` carga con `import()` de una
  ruta knip no lo ve: márcalo con `@public` en su comentario. Antes de quitar un `export`, busca el nombre en `src`,
  `tests`, `scripts` y `e2e`. Los nombres de las pruebas van por tema (`tests/db/comment-notices.test.ts`, no
  `review-fixes-…`): una prueba nueva va al fichero del tema que prueba.
- (Ronda 71) En GitHub, el PostgreSQL de servicio del job de pruebas con base va con `fsync`, `synchronous_commit` y
  `full_page_writes` en off (bases desechables) y `TEST_DB_JOBS=4`, igual en `ci.yml` y `release.yml`
  (`tests/release-pipeline.test.ts`). Nunca en una base de verdad.
- (Ronda 79) Una prueba que dependa del espacio libre del disco lo fija con `mock.method(fsp, "statfs", …)` + `syncBuiltinESMExports()`: las pruebas en paralelo de la CI lo mueven (falló la Release de la v1.81.0).

## e2e

- e2e: `page.accessibility` ya no existe en playwright-core 1.65: usa `L.axSnapshot(page, locator, { interestingOnly })`
  (`e2e/qa/lib.mjs`, árbol de Chromium por CDP con la misma forma).
- Agentes en paralelo: cada uno con su base (`pz_<nombre>`), su puerto y su carpeta de logs (`OUT=` en
  `scripts/e2e-all.sh`; por defecto todas escriben en `/tmp/pizarro-e2e`). `npm run test:db` necesita
  `APP_URL="http://localhost:3000"` en el `.env` (dos pruebas comprueban esa URL) y sus bases se llaman `pizarro_test_*`.
- (Ronda 66) `login()` borra las aperturas (`ProjectVisit`) de quien entra: con «Usados recientemente» `/` llevaría al
  último proyecto que abrió otro escenario. El servidor de las suites se arranca con `node` + `START_ARGS` (lo mismo que
  `npm start`) y se para con `stopServerTree` (taskkill en Windows); Prisma con `prismaMigrate()`, nunca `npx`.
- (Ronda 80) Pedir acceso tiene un tope de 3/h por persona: una suite que pida acceso más veces con la misma persona falla al
  cuarto intento. `cuentas-acceso-e2e` usa en `reject` una tercera persona (`qa_user_3`, copia del administrador, miembro
  de los demás proyectos para que el login llegue a un tablero), creada y quitada en el propio escenario.

## Entorno

- Entorno de la nube: `NODE_OPTIONS` trae `--max-old-space-size=8192`, que anula el tope de memoria del worker de PDF
  (`resourceLimits`): `tests/report-render.test.ts` se cuelga o falla. `npm test` ya lo quita solo (`scripts/run-tests.mjs`,
  ronda 68); las pruebas de PDF sueltas (`node --test tests/report-render.test.ts`), con `NODE_OPTIONS=--use-openssl-ca`. Los agentes no pueden lanzar `npx --yes knip@5` (lo bloquea el permiso): lo pasa la
  sesión principal.
- `npm install` en este entorno reescribe el `package-lock.json` quitando los campos `libc`: para añadir una dependencia,
  edita a mano `package.json` y su entrada del lock (o usa `npm ci` para instalar, que no lo toca).
- Entorno de la nube: `npm ci` instala solo el binario SWC musl; para `next build` hace falta
  `@next/swc-linux-x64-gnu` (misma versión que `next`) extraído en `node_modules/@next/`. La suite QA necesita
  `SEED_ADMIN_EMAIL="admin@example.com"`, `SEED_ADMIN_PASSWORD="cambia-esta-clave"` y `SEED_ADMIN_NAME="Administrador"` en el `.env` local, y
  `tests/db/task-json-paste.test.ts` espera `APP_URL="http://localhost:3000"` en el `.env` (los servidores de prueba en
  otro puerto, con `PORT` y `APP_URL` en la línea de comandos). Si PostgreSQL no arranca tras reiniciarse el contenedor:
  `pg_ctlcluster 16 main start` (usuario `postgres`, contraseña `postgres`). Los worktrees de los agentes quedan en
  `.claude/worktrees/` (añade `.claude/` a `.git/info/exclude` para que no salgan como ficheros sin seguir). Tras
  fusionar el PR de la rama de trabajo en `main`, no se puede forzar la subida de la rama: ponla igual que `main` con
  `git merge origin/<rama>` (sin cambios de contenido) y súbela normal.

Trampas del entorno de la nube vistas en las rondas 58 y 59 (antes en §0 del núcleo). En el PC del propietario no hacen
falta las de `PGPASSWORD`, `NODE_OPTIONS`, memoria, permisos y reinicios del contenedor (ver `docs/handoff/LOCAL.md`); las de
las bases `pizarro_test_<hex>`, `rm -rf .next/types` y la prueba de PDF con la CPU cargada valen también en local:

- `createdb`/`dropdb` con `PGPASSWORD=postgres … -h localhost … </dev/null` (sin eso se quedan esperando la contraseña).
- `NODE_OPTIONS` trae `--max-old-space-size=8192`: `npm test` lo quita solo (`scripts/run-tests.mjs`); las pruebas de
  PDF sueltas, con `NODE_OPTIONS=--use-openssl-ca` (si no, `tests/report-render.test.ts` se cuelga o falla).
- Las bases de `tests/db/` sueltas deben llamarse `pizarro_test_<hex>` (lo exige `tests/db/helpers.ts`).
- Tras borrar una página, `rm -rf .next/types` antes de `tsc` (los tipos viejos de la build la siguen citando).
- Los agentes no pueden lanzar `npx --yes knip@5` ni instalar paquetes del sistema (p. ej. Caddy): lo hace la sesión
  principal o se deja para el VPS.
- Las rondas grandes llenan la memoria (15 GB, 4 CPU): no más de 4–5 agentes a la vez y, salvo encargo expreso, que no
  compilen ni pasen e2e (lo hace la sesión principal al final, con la build de producción).
- Rondas 62 y 63: el contenedor puede reiniciarse a mitad de ronda (se pierden los procesos, no los ficheros): al
  volver, `pg_ctlcluster 16 main start` y recoger el informe final de los agentes que terminaron de sus ficheros de
  salida. Los agentes tampoco pueden descargar binarios (Caddy): el `Caddyfile` lo valida el job «Caddyfile» de CI.
- `tests/report-render.test.ts` («sin memoria…») falla a veces con la CPU cargada por varios agentes; sola, y con
  `NODE_OPTIONS=--use-openssl-ca`, pasa.
- (Ronda 91) Nada de `git stash` con varios worktrees: la pila es común y `pop` se lleva lo de otro. Para apartar cambios, `git
  diff > fichero`.

## Compartir fuera

- (Ronda 68) Columna «Compartir fuera»: rol NONE + fila en `ColumnShare` (sin valor de enum nuevo: la v1.71 la ve como
  columna normal). `/x/<token>` (página), `/x/<token>/t/<id>` (formularios) y `/x/<token>/a/<id>` (adjuntos) quedan fuera
  del proxy y de las cabeceras generales de `next.config.ts` **solo esas tres** (`x/[^/]+$`, `x/[^/]+/t/[^/]+$`,
  `x/[^/]+/a/[^/]+$`) y ponen las suyas (`shareResponseHeaders`, `SHARE_PAGE_CSP`/`SHARE_FILE_CSP`). Una ruta nueva bajo
  `/x/` se añade a las dos listas y a `tests/hardening.test.ts`. El token nunca va a Logs (`path: "/x/…"`); `/x/` está en
  `SECRET_PATH_PREFIXES` y `redactPath`. Las rutas de ficheros llevan `HEAD` propio (solo `stat`, sin contar ni registrar).
- El token se guarda como huella (`tokenHash`, HMAC con TOKEN_SECRET) y cifrado (`tokenEnc`, ENCRYPTION_KEY, en
  `ENCRYPTED_FIELDS`). Solo lo descifran `getShareLink` y `generateShareWeb` (`activeShareUrl`, que rehace la huella si no
  es la de la clave actual); nunca va al tablero en vivo, al PDF ni a las exportaciones. Toda vía que termina un enlace
  vacía `tokenEnc`. `rotate-keys` recifra `tokenEnc` y rehace las huellas (`rehashShareTokens`).
- Un enlace vivo solo existe mientras la columna sea «Compartir fuera»: quitar el rol, borrar la columna, apagar la
  función, deshacer/rehacer el cambio de rol o aplicar una plantilla lo terminan (`revokeUnsharedLinks`); el selector de
  caducidad no revive uno terminado. Generar y apagar no se cruzan (`FOR SHARE` sobre el proyecto en la misma
  transacción; apagar revoca en la misma transacción).
- Lo de fuera pasa por `applyShareChange`: historial firmado «<columna> (fuera)», aviso al responsable (o a quien generó
  la web, si sigue activo y ve el proyecto) con su propio cubo `notify:share:<shareId>` (10/h), y deshacer en su pila: como
  mucho una entrada de fuera por persona y proyecto (`SHARE_UNDO_KEYS`/`externalUndoWhere`), que no cuenta para el límite
  de 10. Lo que va después de guardar, en `sideEffect` (nunca un 500 con el cambio hecho). Un cuerpo ilegible da
  `?m=invalid` sin registrar. El tope por IP usa `shareout-ip:` (mapa general: no puede desalojar los bloqueos de acceso);
  los de cambios, descargas y avisos, el mapa de seguridad. `excerpt()` quita los caracteres de control (el separador
  `\u001E` de los avisos de fuera no puede venir de un comentario). `shareOut.getLink` está en `UNPUBLISHED_ACTIONS`.
- (Ronda 69) `MAX_SHARE_TASKS` vive en `src/lib/share-out-board.ts` (lo usa el navegador). `BoardShareInfo` lleva `taskIds`
  (solo con enlace activo, nunca el token) y `revokedBy`. `ColumnShare.revokedById` sin clave ajena: el nombre se lee de la
  cuenta y se vacía al generar un enlace nuevo y al borrar la cuenta (`user-delete.ts`); cualquier miembro puede revocar.
  `ColumnShare.generatedByName` ya no se escribe ni se lee (se quita la columna en la v1.74). «Cambios sin publicar»
  compara `taskIds` con las tareas de la columna (las terminadas no cuentan como quitadas). Sin enlace activo y sin tareas,
  generar se rechaza también en el servidor.
- (Ronda 69) Miniaturas de adjuntos en la web de fuera: `?inline=thumb` (variante thumb, `Cache-Control: private,
  max-age=3600` solo para esa); `?inline=1` (imágenes de la descripción) sigue `no-store` y sin registrar; la descarga (sin
  `inline`) cuenta en el tope del enlace y en Logs. Las descargas y aperturas llevan «<columna> (fuera)» en Logs.
- (Ronda 90) «Hecho» desde fuera se vuelve a mirar con la columna bloqueada: pulsado varias veces a la vez cuenta una.
- (Ronda 91) Un comentario que no se pudo enviar vuelve con su texto (`shareUnsentHtml`), menos si falla `shareFormAllowed`:
  entonces no se devuelve.
