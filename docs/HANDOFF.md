# Traspaso para una sesión nueva

Documento para retomar el desarrollo de Pizarro en una sesión nueva sin perder el método de trabajo. Este es el
**núcleo**: léelo entero antes de empezar. El detalle técnico, la historia de decisiones y la publicación paso a paso
están en anexos que se leen solo cuando hacen falta (índice en la sección 7). No contiene datos personales: el
repositorio es público y debe seguir sin ellos.

## 0. Arranque de una sesión nueva

1. Lee este núcleo entero, el índice del manual (`grep -n '^#' docs/MANUAL.md`) y solo las secciones del tema de la
   ronda, y `e2e/README.md`. Los anexos (§7) y `docs/PRUEBAS-CHROME.md`, solo cuando toque su tema (este último, si la
   ronda trae informes de Claude in Chrome o al cerrarla, para actualizar sus prompts).
2. Rama de trabajo: la que indique la sesión, igual que `main` (`git fetch origin main && git checkout -B <rama> origin/main`).
3. Entorno. **En el PC del propietario:** `docs/handoff/LOCAL.md`. **En la nube** (si no está hecho): `pg_ctlcluster 16 main start`;
   si `postgres` no tiene contraseña,
   `su postgres -c "psql -c \"alter user postgres password 'postgres'\""`; `.env` a partir de `.env.example` con
   `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/pizarro"`, un `SESSION_SECRET` aleatorio,
   `APP_URL="http://localhost:3000"`, `UPLOAD_DIR="./uploads"`, `SEED_ADMIN_EMAIL="admin@example.com"`,
   `SEED_ADMIN_PASSWORD="cambia-esta-clave"` y `SEED_ADMIN_NAME="Administrador"`; `npm ci` (comprueba que existe
   `node_modules/@next/swc-linux-x64-gnu`, ver `docs/handoff/GUARDAS.md`, «Entorno»), `createdb pizarro` y
   `npx prisma migrate deploy`.
4. Añade `.claude/` a `.git/info/exclude` (ahí van los worktrees de los agentes).
5. Los ZIP de capturas del propietario se extraen en una carpeta temporal fuera del repositorio. Las capturas y las
   auditorías que manda pueden llevar nombres, dominios y datos de su instalación: no se suben ni se copian a los briefs.
6. Antes de cada fusión en `main`, busca en el diff, en los PDF y en los mensajes de commit los términos personales que
   indique el propietario (no se apuntan aquí: el repositorio es público).
7. Trampas del entorno de la nube (rondas 58–63; `createdb` con `PGPASSWORD`, `NODE_OPTIONS=--use-openssl-ca`, bases
   `pizarro_test_<hex>`, `rm -rf .next/types`, memoria y número de agentes, reinicios del contenedor):
   `docs/handoff/GUARDAS.md`, «Entorno». Rama tras la fusión aplastada y publicar desde la sesión:
   `docs/handoff/PUBLICAR.md`.
8. Prompts para Claude in Chrome pendientes: `docs/PRUEBAS-CHROME.md` (se actualizan al cerrar cada ronda).
9. Las capturas, los informes de Claude in Chrome y las auditorías pueden traer el dominio real de la instalación del
   propietario y su email: nunca se copian a ficheros, briefs ni commits (el grep de privacidad antes de cada fusión).

## 0b. Sesión local en el PC del propietario

Desde la ronda 65 el propietario puede trabajar con Claude Code en el terminal de su PC y Claude in Chrome. El método
(§2–§5) es el mismo; cambian el entorno, los recursos y la publicación: **`docs/handoff/LOCAL.md`** (léelo solo en esa
sesión).

## 1. Qué es Pizarro

Kanban ligero con generador de release notes, documentación del proyecto, calendario, columnas especiales,
exportar/importar proyectos y copias de seguridad cifradas. Se instala en un servidor propio (Docker Compose) o en
Railway. Se está preparando para venderse como producto.

- **Stack:** Next.js 16 (App Router, acciones de servidor con `runAction` en `src/lib/action.ts`), Prisma 7 con
  adapter-pg, PostgreSQL 16, Tailwind 4, TipTap 3, @dnd-kit.
- **Repositorio:** `github.com/pla87/pizarro` (antes se llamaba `tablon`; algunas herramientas siguen usando ese
  nombre). Rama principal `main`.
- **Producción:** la instalación del propietario en Railway despliega desde la rama `stable` (solo versiones
  publicadas; la mueve el workflow Release al publicar). Fusionar en `main` no despliega nada: hay que publicar la
  versión (sección 5). Si un despliegue no llega, en Railway ⌘K → «Deploy Latest Commit». Dominio propio en `APP_URL`.
- **Versión actual:** la de `package.json` y el primer bloque de `changelog.json`.
- **Cómo funciona todo:** `docs/MANUAL.md`. Su PDF, `MANUAL.pdf`, no está en el repositorio: el workflow Release lo
  genera y lo adjunta a cada GitHub Release (la web enlaza a
  `https://github.com/pla87/pizarro/releases/latest/download/MANUAL.pdf`). Instalación: `docs/INSTALL.md`. Prueba en un
  VPS: `docs/PRUEBA-VPS.md`.
- **Pruebas que el dueño hace en real** (Google, WhatsApp, Telegram, email, Stripe, Railway, móvil): `docs/PRUEBAS.md`;
  su PDF, `PRUEBAS.pdf`, también va adjunto a cada release (en local: `node scripts/build-manual-pdf.mjs pruebas`, con
  `CHROME_PATH` si hace falta). Los dos PDF están en `.gitignore`.

## 2. Cómo trabaja el propietario (protocolo de cada ronda)

El propietario envía rondas de tareas en español con códigos (`RxxF1` funcionalidad, `RxxC1` corrección, `RxxM1`
mejora, `RxxR1` respuestas a preguntas anteriores), a veces con un ZIP de capturas. Las capturas pueden contener
datos personales: **nunca se suben al repositorio**. Extrae cada ZIP en una carpeta nueva y temporal.

Cada ronda empieza con «Revisa todo antes de empezar y organiza el orden idóneo» y una indicación de qué modelo usar
para los agentes (p. ej. «Usa <modelo>», o «usa agentes con modelos más sencillos cuando sea posible y revisa siempre
con el modelo principal lo que han hecho»: entonces revisa tú cada entrega antes de fusionar) y termina con «merge a main y
commit, actualiza el pdf de cómo funciona todo, prepara un resumen de los cambios y después un listado de lo que
necesitas que decida junto con próximos pasos sugeridos». Suele incluir «Revisa el código» (arreglar lo evidente y
preguntar lo opcional) y «Bug hunt».

Método que ha funcionado:

1. Rama de trabajo: la que indique la sesión. Al empezar, ponla igual que `main`
   (`git fetch origin main && git checkout -B <rama> origin/main`).
2. Reparte el trabajo en agentes en paralelo (aislados en worktrees), uno por bloque que no toque los mismos
   ficheros. Dales un brief común (sección 3) y una tarea concreta con los ficheros a mirar.
3. Para «Revisa el código» y «Bug hunt»: dos agentes de **solo lectura** sobre el diff de la ronda; luego un agente
   que arregla lo verificado. Lo opcional se le pregunta al propietario en lenguaje sencillo.
4. Revisa tú cada entrega antes de fusionarla (diff, riesgos, trailers de commit), fusiona en la rama, resuelve
   conflictos y pasa todas las comprobaciones (sección 4).
5. Cierra la versión (sección 5), abre la PR, fusiónala en `main` y entrega el informe final en español:
   resumen de cambios, decisiones que necesitas y próximos pasos.

Preferencias del propietario: respuestas en español, claras y sin tecnicismos innecesarios; le gusta que se le
expliquen las opciones con su coste y beneficio y una recomendación.

Lo que ha funcionado en las rondas 58 y 59 para «Revisa el código» y «Bug hunt» (con «10 vueltas o hasta que no salgan»):

- Un brief común en un fichero temporal para los revisores (solo lectura; cuatro miradas: persona usuaria,
  administración, programación y atacante, más coste; cada hallazgo con `fichero:línea`, gravedad, escenario, arreglo y
  la marca **evidente** u **opcional**; y una lista aparte de «candidatos a retirar» con la prueba de que no se usan) y
  otro para los agentes que implementan (§3 más: no compilar ni pasar e2e salvo encargo, verificar antes de cambiar,
  pruebas en el fichero del tema, informe con lo que debe decir el manual).
- Cada vuelta, revisores por **áreas distintas** (acceso y permisos, ficheros, tablero, tareas de fondo, importar y
  exportar, releases y PDF, navegador, experiencia de uso y código sin uso, calendario, instalación; en la 59:
  administración, emails y mensajes, varias instancias, cuentas nuevas, rendimiento medido con datos grandes). Después,
  vueltas sobre el **diff de la propia ronda** (servidor y cliente, este probado en navegador) hasta que solo salgan
  detalles. Los hallazgos se guardan en ficheros temporales y se reparten entre arregladores sin ficheros en común.
- Lo evidente se arregla; lo opcional y lo de retirar va a la lista numerada de decisiones del informe final, con una
  recomendación entre paréntesis para que el propietario conteste «sí/no» por número.

## 3. Brief común para los agentes

- Su worktree puede nacer en un commit antiguo (el de `main`): al empezar, si `git log --oneline -1` no es el de la rama
  de trabajo, `git reset --hard <rama de trabajo>` (todavía sin commits propios). Nunca `npm install` (ver §4 y `docs/handoff/GUARDAS.md`, «Entorno»).
- Trabajan en su propio worktree. Dependencias: **solo dentro de su worktree** (comprobar `pwd`):
  `[ -e node_modules ] || cp -al <repo>/node_modules node_modules`. Nunca tocar el `node_modules` del repositorio
  principal (un agente lo sustituyó una vez por un enlace a sí mismo).
- Copian el `.env` y apuntan `DATABASE_URL` a una base propia (`pz_<agente>`), puerto propio. Si PostgreSQL no
  arranca: `pg_ctlcluster 16 main start`. Solo borran las bases que crearon.
- i18n: el texto en español es la clave (`t("...")`); cada texto nuevo necesita su entrada en `src/i18n/en/*.ts`.
  `npm run i18n:check` debe pasar. **Diccionarios por tema**: cada texto va al fichero de su tema (`mensajeria.ts`,
  `detalle.ts`, `web.ts`, `licencia.ts`, `releases.ts`…) o, si no hay ninguno que encaje, a uno nuevo con el nombre del
  tema, registrado en `src/i18n/en/index.ts`; nunca a uno con el nombre de la ronda o de la tarea (`bh48a.ts`,
  `rev2.ts`). Para no chocar entre agentes basta con añadir al final del objeto, bajo un comentario propio. Sin claves
  repetidas entre ficheros (`npm run i18n:unused` las cuenta).
- Migraciones nuevas: carpeta `prisma/migrations/<timestamp>_<nombre>` con un timestamp posterior al último. Las ya
  publicadas no se editan nunca (cambia su checksum y `prisma migrate deploy` falla en las instalaciones que la aplicaron).
  El SQL de cada migración nueva va **entre `BEGIN;` y `COMMIT;`** (solo comentarios antes y después): si una sentencia
  falla, no queda la base con media migración aplicada. Lo comprueba `tests/migrations.test.ts` para las posteriores a
  la última de la v1.62.0 (`20261126100000`); las anteriores no se tocan. Nada que no pueda ir en una transacción
  (`CREATE INDEX CONCURRENTLY`), ni usar en la misma migración un valor de enum recién añadido.
- Migraciones: **expandir y luego contraer**. No se borra ni se renombra una columna (o tabla, o valor de un enum) en
  la misma versión que deja de usarla: primero sale la versión que ya no la lee ni la escribe (con una migración que
  solo añade, si hace falta) y la columna se quita en una migración de la versión siguiente. Con volumen, Railway no
  solapa versiones (hay unos segundos sin servicio), pero la versión anterior vuelve a servir sobre la base ya migrada si
  el despliegue nuevo falla después de migrar (Railway mantiene la anterior) o si se vuelve atrás a mano (redesplegar
  uno viejo, fijar una versión anterior en compose): si la migración quitó algo que esa versión usa, falla. Igual para cambiar un tipo o volver
  obligatoria una columna: columna nueva, copiar los datos, usarla, y quitar la vieja una versión después.
- No tocan `changelog.json`, `CHANGELOG.md`, la versión de `package.json`, `docs/MANUAL.md` ni `MANUAL.pdf`: los
  actualiza la sesión principal al cerrar la versión. Terminan su informe con lo que debería decir el manual.
- Commits con el mensaje terminado en la línea de coautoría que haya fijado el propietario. Nada de enlaces de
  sesión ni nombres de modelos en commits, PR ni ficheros.
- Privacidad: el repositorio es público. Nada de nombres, emails, dominios ni capturas del propietario; en pruebas,
  direcciones `example.com`.


## 4. Comprobaciones antes de fusionar

```sh
npx prisma generate
npx tsc --noEmit
npm run lint
npm test                 # unitarias
npm run i18n:check
npm run i18n:unused      # solo informa (ver abajo)
npm run test:db          # con base de datos: 3 copias en paralelo (-- tests/db/x.test.ts, --jobs 1, --verbose)
npx next build --webpack && node scripts/postbuild.mjs && npm run build:boot
```

`npm run build` (el que usan el `Dockerfile` y Railway) también compila con `--webpack`, el mismo empaquetador que
prueban las suites. Con Turbopack (el de Next 16 por defecto) el standalone arrastraba todo el proyecto (`src/`,
`tests/`, `docs/`…) por un `stat()` dinámico y el JS de cada página pesaba 7–18 KB más; no lo cambies sin probarlo todo.

Pruebas en navegador (suites de `e2e/`, nombradas por tema: `tablero-*`, `importar-*`, `plantillas-*`…), contra la
build de producción con `scripts/e2e-all.sh` (cada suite con su servidor recién arrancado; base `pz_qa` o `E2E_DB`,
puerto 3231 o `E2E_PORT`; instrucciones en su cabecera):

- **En cada ronda, antes de fusionar:** las afectadas, `AFFECTED=1 scripts/e2e-all.sh` (la QA siempre, y las que
  cubren los ficheros cambiados respecto a `origin/main` según `e2e/suites.json`; `DRY_RUN=1` dice cuáles y por qué).
- **Antes de publicar una versión:** todas, `scripts/e2e-all.sh` (la de instalación incluida, al final).
- `SUITES="tablero-e2e importar-json-detalle-e2e" scripts/e2e-all.sh` lanza solo esas.

Termina con `Total: N/M comprobaciones OK`. Una suite nueva va con el prefijo de su tema y con su entrada en
`e2e/suites.json` (lo comprueba `tests/e2e-affected.test.ts`); si una pieza nueva de la app la prueba una suite, añade
su ruta a esa entrada. Cuántas comprobaciones tiene cada una: `e2e/README.md` (las cifras solo se
apuntan allí); qué prueba y cómo se lanza sola: `e2e/SUITES.md`. Si cambias el rol o la
etiqueta de un elemento que una suite usa, actualiza el script correspondiente. Para esperar al canal en vivo del
tablero, `L.liveOpen(page)` (la raíz del tablero lleva `data-live="open"`), no una pausa fija. Las suites declaran la
instalación de uso personal en `prepareUsers` (`e2e/qa/lib.mjs`) para que no salga el recordatorio de licencia.
Chromium: `CHROME` o, si no, el más reciente de `/opt/pw-browsers`.

Las guardas técnicas (qué no romper en cada parte de la app) están en `docs/handoff/GUARDAS.md`, agrupadas por tema
con un índice. Léelas cuando la ronda toque ese tema. Las imprescindibles, en una línea:

- Migraciones: `BEGIN;`/`COMMIT;`, expandir y luego contraer, nunca editar una publicada (§3); un valor de enum nuevo que
  la app escribe se añade en una versión y se escribe en la siguiente (GUARDAS, «Migraciones y enums»).
- Logs: todo `logEvent` lleva `label` (plantilla `{k, p}`), sin `message` (GUARDAS, «Logs»).
- Tablero en vivo: una acción nueva solo entra en `PATCHABLE_ACTIONS` si anota cada tarjeta (`noteTask`) y llama a
  `needOwnRefresh()` si toca algo más; un campo nuevo de `BoardTask` necesita su valor en `BOARD_TASK_DEFAULTS`
  (GUARDAS, «Tablero»).
- Toda vía nueva por la que una tarea entre en una columna pasa por `assertColumnRoom` + `columnAssignment` (GUARDAS, «Tablero»).
- Diálogos: un botón portado que deba usarse encima de un `Modal` lleva `data-pz-layer=""` (GUARDAS, «Navegador e interfaz»).
- Un secreto nuevo que se muestre en pantalla lleva `data-pz-no-capture` (GUARDAS, «Seguridad y límites»).
- Los topes de lo que cuesta dinero o molesta a terceros van en el mapa de seguridad del limitador (GUARDAS, «Seguridad y límites»).
- Una ruta nueva con token en la URL va en `SECRET_PATH_PREFIXES` y `redactPath` (GUARDAS, «Emails y mensajería»).
- Ids de la URL con `isRowId` antes de tocar la base (GUARDAS, «Servidor, arranque y red»).
- `APP_URL` siempre con `resolveAppUrl()`, nunca `process.env.APP_URL` (GUARDAS, «Servidor, arranque y red»).
- Ningún `route.ts` importa `src/actions` (GUARDAS, «Importar y exportar»).
- Una ruta de subida nueva usa `acquireUploadSlot` y `withUploadCapHeader` (GUARDAS, «Subidas y Compartir»).
- Un PDF de columna nuevo se descarga con `columnDownload.ts` y responde `attachment` (GUARDAS, «PDF y descargas»).
- Nada que llegue al navegador importa `zod`; acciones en transición con `useActionTransition()`; URL sin recargar con
  `replaceUrlKeepingState` (GUARDAS, «Navegador e interfaz»).
- SQL propio sin `NOW()` sobre `timestamp(3)`; consultas de un `pg.Client` propio, en fila (GUARDAS, «Base de datos»).
- Nunca `--max-old-space-size` en `NODE_OPTIONS` (anula el tope del worker de PDF) (GUARDAS, «PDF y descargas»).
- Nunca `npm install` (reescribe el lock sin `libc`): `npm ci`, y las dependencias se añaden a mano (GUARDAS, «Entorno»).
- Guardas de tiempo con `assertFast`/`bestTime`, nunca un tope fijo; sin `--test-force-exit` (GUARDAS, «Pruebas y código sin uso»).
- Un `export` que nadie importa fuera de su módulo no se deja (knip); pruebas en el fichero de su tema (GUARDAS, «Pruebas y código sin uso»).
- Antes de borrar una traducción sin uso, mira el historial, el deshacer y los errores de importar (GUARDAS, «i18n»).

Antes de cada fusión en `main`, comprueba que no se cuela ningún dato personal del propietario en el diff ni en el
PDF del manual (busca su nombre, email y dominios; pídeselos si no los sabes) y que los mensajes de commit no
llevan enlaces de sesión ni nombres de modelos.

## 5. Cerrar una versión

Resumen (el detalle, `STABLE_PUSH_TOKEN`, mover `stable` y Dependabot: `docs/handoff/PUBLICAR.md`):

1. `TZ=Europe/Madrid npm run version:bump -- minor --summary "…"` (o `patch`); rellenar el bloque nuevo de
   `changelog.json` (`changes` y `en`) y `npm run version:bump -- --render`.
2. Actualizar `docs/MANUAL.md` (las dos líneas de versión y las secciones afectadas), `docs/PRUEBAS.md` y
   `docs/PRUEBAS-CHROME.md`. Los PDF se revisan en local (`node scripts/build-manual-pdf.mjs`) y **no se suben**.
3. Commit «vX.Y.Z: …», PR a `main` (esperar sus tres comprobaciones), fusionar aplastando.
4. **Actions → Release → Run workflow** sobre `main` (desde otra rama no hace nada; pasan antes los jobs `checks` (tipos,
   lint, pruebas y traducciones) y `db` (pruebas con base de datos, en orden al azar), y si falla alguno no publica) y comprobar que `origin/stable` y la etiqueta `vX.Y.Z` apuntan
   al commit fusionado (unos 7 min). «Comprobaciones» (`ci.yml`) solo corre en las PR y a mano.
5. Una actualización de Dependabot se aprueba solo si pasan **todas** las comprobaciones (PUBLICAR, «Dependabot»).

## 6. Estado y pendientes

**Paquetización (paso a paso, a petición del propietario):**

- Lo hecho de la paquetización (instalación, web, guías, recordatorio y modelo de venta, publicación):
  `docs/handoff/HISTORIA.md`, «Paquetización: lo hecho».
- Pendiente de confirmar por el propietario: prueba real en un VPS siguiendo `docs/PRUEBA-VPS.md`; plantilla de
  Railway (pasos en `docs/handoff/PUBLICAR.md`, «Plantilla de Railway»; la sintaxis de variables generadas debe
  verificarse en Railway); las pruebas en real de `PRUEBAS.pdf` (Google, WhatsApp, Telegram, email, Stripe).
- Siguientes pasos: revisión de la licencia por un abogado (en especial las definiciones de «centro educativo» y
  «uso educativo» de §2: academias privadas, gestión del centro, administraciones educativas y formadores autónomos), vídeo para la presentación (sustituye a la demo),
  capturas reales sin datos personales, poner en marcha getpizarro.com (`docs/VENTA.md` §8) y el Payment Link.
- Telegram y WhatsApp: implementados; la única decisión pendiente del propietario es de coste (si activa WhatsApp en
  su instalación). Detalle: `docs/handoff/GUARDAS.md`, «Emails y mensajería».

**Versión publicada:** la v1.88.1 (`stable` y la etiqueta `v1.88.1`, publicada desde la sesión en la nube de la ronda 95).
Historia reciente (detalle en `HISTORIA.md`, rondas 73-80, y las guardas «(Ronda N)» de `GUARDAS.md`):
- v1.79.x (rondas 75-76): avisos por email simplificados, push por dispositivo, pestaña Avisos unificada.
- v1.80.0 (ronda 77, que el propietario llamó «R73»): una URL por tarea, **pedir acceso a un proyecto**
  (`ProjectAccessRequest`), sin duplicados al reintentar (`clientRequestId`), **migrador propio** sin la CLI de Prisma.
- v1.81.0 (ronda 78): la tarea abierta en la dirección con el fragmento `#task=` (no `?task=`: remontaba el tablero),
  avisos de las peticiones de acceso (`ACCESS_REQUEST`), imagen Docker sin la CLI de Prisma (598 → 454 MB), columna
  `User.noteMentionEmail` borrada.
- v1.81.1 (ronda 79): 5 vueltas de caza de bugs y mejoras operativas (concurrencia con varias personas, datos raros,
  subidas cortadas, tareas de fondo tras un despliegue, foco al cerrar una tarea, barrido de seguridad de todas las
  acciones y rutas, rendimiento con 3.000 activas y 20.000 archivadas).
- v1.82.0 (ronda 80): búsqueda en Archivadas en dos pasos con índice trigram, `random_page_cost=1.1`, copias sin
  `AppLog` ni `UndoEntry`, pedir acceso 3/h sin repetir avisos tras un rechazo (`rejectedAt`), nombres con algún carácter
  visible y sin controles bidi.
- v1.82.1 (respuestas a la ronda 80): `#task=` cambiado a mano abre esa tarea, `rebalanceColumn` solo con las activas,
  tipos generales sin desvelar los nombres de los privados ajenos, comillas inglesas en inglés y `docs/FUTURO.md`.
- v1.83.0 (ronda 81, sesión local con Claude in Chrome y la ronda «R74» del propietario): rehacer un despliegue deshecho
  (`release.restore` en undo.ts; no si su número ya es de otra, `releaseNumberFree`), archivos soltados en la tarea de
  debajo con dos abiertas (`useFileDrop` con ancla), fecha escrita que se guarda con Intro o al salir, recuadro de
  soltar hasta el pie de la columna, barra de scroll de 6 px con `scrollbar-gutter`, caza en vista de móvil (Playwright,
  390×844: sin desbordes ni errores) y dos pasadas de revisión.
- v1.83.1 (ronda 82, sesión local con Claude in Chrome): dependencias de Dependabot #119 (pdfkit 0.21 y unicode-properties
  2 rompían el worker de los PDF: el plugin de fuentes de `scripts/postbuild.mjs` acepta la ruta nueva, la tabla de
  unicode-properties va en el JavaScript y la build genera un PDF de prueba desde una carpeta aislada), fecha de Alt+D que
  se guarda con un clic fuera (`onPointerOutside` en `PopoverPanel`), avisos de comentarios de fuera que conservan su
  autor al vaciarse (`setCommentNoticesText`) y dos textos.
- v1.83.2 (ronda 83, sesión en la nube): todo pasado en Linux (sin fallos propios), el salto de *Ajustes del proyecto*
  al guardar tras abrir una pestaña con otro nombre (`?tab=board`) arreglado con `router.replace` en `CanonicalTabParam`,
  Logs con descripción en las acciones que dejaban «OK» y cifras de `e2e/README.md` al día (3734).
- v1.84.0 (ronda 84, sesión en la nube; «R75» del propietario): Mayús+↑/↓ para seleccionar, descripción antes que los
  adjuntos en la release, editor sin línea de soltar con archivos que se adjuntan y con clic a la derecha al final de la
  línea, anillo de foco de las fijas y tres vueltas de caza de fallos (reintentos sin duplicar con
  `ProjectDocument.clientRequestId`, títulos escapados, release o plan demasiado largos, plantillas, Logs). 3890 e2e.
- v1.85.0 (rondas 85, 86 y 87, sesión en la nube): caza de fallos de 689 comprobaciones (`docs/BUGS-300.md`), lo aprobado de la
  ronda 84 (1 a 8; la 9, no), las diez primeras mejoras de la 85 y la «R76» del propietario («Compartir → Pizarro» en el último
  proyecto y columna usados, y botones de adjuntos iguales en todas partes). Tres migraciones que solo añaden. 3961 e2e.
- v1.86.0 (rondas 88 a 91, sesión en la nube), sin migraciones:
- **Ronda 88 (v1.86.0):** «Nueva tarea» y «Varias tareas» junto al visor de Documentación se abren en la columna de la última
  tarea de la persona en el proyecto. Sin migraciones. 3966 e2e. Prueba en real: `docs/PRUEBAS.md` §37.
- **Ronda 89 (v1.86.0):** 261 comprobaciones más (`docs/BUGS-300.md`, 690 a 950) y sus 63 fallos arreglados: cuentas (seguridad, en
  privado), formularios que pisaban cambios ajenos, calendario, deshacer, columna del móvil, corte de red, lista consolidada y copiar
  tareas en JSON. Sin migraciones. 4009 e2e. Prueba en real: `docs/PRUEBAS.md` §38.
- **Ronda 90 (v1.86.0):** mejoras 17 a 25 y 28 del registro, y 345 comprobaciones más (`docs/BUGS-300.md`, 951 a 1295) con sus
  fallos arreglados: dos personas a la vez, altas repetidas al perder la respuesta, lo escrito que se perdía sin preguntar, correo y
  copias con cortes o con el reloj adelantado, conexión muda con la base, importar, informe PDF y deshacer. Sin migraciones. 4045 e2e.
  Prueba en real: `docs/PRUEBAS.md` §39. Mejoras 26, 27 y 29 a 47 del registro, por decidir.
- **Ronda 91 (v1.86.0):** las propuestas de leer las 4000 funciones una por una (`docs/handoff/REVISION-FUNCIONES.md`): 147 de 149
  aplicadas, más una de seguridad (en privado). Lo que más se nota: etiquetas sin gemelas en mayúsculas, avisos cuando algo no cabe o
  no se guarda, lo escrito que ya no se pierde al archivar o renombrar, importar de Trello, Jira, Asana y ClickUp, y copias con el reloj
  adelantado. Sin migraciones. 4202 e2e. Prueba en real: `docs/PRUEBAS.md` §40.
- **Ronda 92 (v1.86.1):** 615 comprobaciones más (`docs/BUGS-300.md`, 1296 a 1910) y sus fallos arreglados: editor visual,
  deshacer cuando otra persona ha cambiado lo mismo, móvil con el teclado abierto, foco, instalación con variables mal escritas y
  seguridad (en privado). Sin migraciones. 4270 e2e. Prueba en real: `docs/PRUEBAS.md` §41.
- **Ronda 93 (v1.87.0):** 35 mejoras del registro, elegidas por el propietario (11 a 16, 30 a 42, 48 a 57 y 61 a 66): el aviso de una
  asignación sale a los 20 s y se retira al deshacerla, subtareas al momento entre dos personas, borradores de subtareas y comentarios,
  quien pierde el acceso lo sabe al momento en cualquier página, conflictos en *Ajustes → General*, importar CSV de Asana, Linear y
  Excel (con coste y horas), pegar listas de Word, avisos de copias más claros, botón «atrás» del móvil y zonas de toque. Dos migraciones que solo añaden. 4528 e2e. Prueba en real: `docs/PRUEBAS.md` §42.
- **Ronda 94 (v1.88.0):** las 11 mejoras que quedaban del registro (26, 27, 29,
  43 a 47 y 58 a 60), pedidas por el propietario: descargas que se reanudan, aviso de que el reloj del servidor ha dado un salto,
  deslizar entre imágenes en el móvil, Ctrl+Z varias veces en el calendario, enlaces internos que siguen valiendo en un proyecto
  importado, plantillas más completas y tablas legibles en el PDF de una persona. Y las 21 menores que quedaban abiertas (67 a 87):
  deshacer y rehacer cuentan y preguntan mejor, editor con barra (imagen con enlace, «&copy;», pegar un registro), copias y correo con
  avisos más claros, y móvil. Después, una caza de fallos de seis horas por papeles (visitante, persona nueva, administrador, solo teclado,
  hacker…): mapa en `docs/bugs/mapa.md` y los fallos, con sus pasos y su commit, en `docs/bugs/registro.md`. Tres migraciones que no borran
  nada: el disparador de «Rutinas», las bajas del informe por email y de qué archivo salió cada copia de una release. 4764 e2e. Prueba en real: `docs/PRUEBAS.md` §43.
- **Ronda 95 (v1.88.1):** todo lo que quedaba en «Abierto» del registro de fallos por papeles (unos 30 detalles) y la política de privacidad
  de fábrica al día, autorizada por el propietario; una prueba compara las cookies del código con las del texto. Lo que cambia por dentro:
  borradores de la release y del plan (`draft-storage.ts`), lo escrito antes de hidratar (`early-typing.ts`, con el nonce de la CSP),
  búsquedas con expresión regular en vez de LIKE (`foldedPattern`, sobre los mismos índices) y nombres anteriores de los documentos. Una
  migración que solo añade: `ProjectDocument.previousNames`. 4844 e2e. Prueba en real: `docs/PRUEBAS.md` §44.

**Pendiente del propietario para vender:** el enlace de pago (`BUY_URL`) y la dirección de contacto (`SALES_EMAIL`),
los dos en `src/lib/product.ts`. La dirección elegida es hello@getpizarro.com: se crea y se prueba en la sesión local (prompt 5 de
`docs/PRUEBAS-CHROME.md`) y solo entonces se pone, porque fusionarla la publica en la web. Con ellos, la web saca sola el botón y la dirección; hasta entonces no se puede
comprar ni preguntar, y la licencia (§10) remite a un email que no sale. **El propietario ha pedido que las dos cosas, y configurar Stripe, se
hagan en la próxima sesión local, con él delante:** son los prompts 5 (dirección) y 6 (Stripe) de `docs/PRUEBAS-CHROME.md`, con `docs/VENTA.md`
como guía. Antes de publicar el enlace real faltan dos textos suyos: el aviso legal de getpizarro.com (quién vende) y qué pasa con las devoluciones.

**Siguiente sesión (local, con Claude in Chrome):** `docs/PRUEBAS-CHROME.md`, «Estado tras la ronda 95» y los de las 94, 93, 92, 88 a 91 y 85 a 87: qué pasar, dónde y
qué tiene que hacer el propietario a mano. Dependabot abrirá PR nuevos: se revisan como dice `docs/handoff/PUBLICAR.md` y **con la
build de producción** (el #119 rompía el worker de los PDF y las comprobaciones de GitHub no lo veían). El entorno de la nube bloquea
`npx knip@5` (clasificador de permisos): pasarlo en local.

**Al abrir la sesión con «lee handoff.md y seguimos»:** lee este fichero entero, prepara el entorno (§0) y pregunta al propietario
qué quiere hacer: no quedan decisiones suyas sin contestar, salvo los dos datos de venta de arriba. En `docs/BUGS-300.md` no queda
ninguna mejora abierta, y de la caza por papeles solo quedan los límites conocidos de `docs/bugs/registro.md` («Límites conocidos»); las ideas pospuestas están en `docs/FUTURO.md`, y ninguna se empieza sin que el propietario la elija.
Al darle a elegir, se le explican en claro, no por su número: en la ronda 94 se quejó, con razón, de que no las conocía.

**Siguiente ronda:** la marca el propietario. Lo aprobado tras la ronda 79 quedó hecho en la ronda 80 (v1.82.0; detalle en
`HISTORIA.md`). Respuestas del propietario a la ronda 80 (aplicadas en la v1.82.1): 1 no (no hay nombres invisibles guardados); 2 al
`docs/FUTURO.md` (índice de archivadas por proyecto); 3 no (no se avisa del rechazo); 4a, 4b, 4c y 4d sí (hechos); 4e no
(la retención local de copias con destino externo se queda como está).

**Pendiente del propietario:**
- Probar en real (`docs/PRUEBAS.md`): §44 (v1.88.1), §43 (v1.88.0), §42 (v1.87.0), §41 (v1.86.1), §37 a §40 (v1.86.0), §36 (v1.85.0; los pasos 13 a 15, con el teléfono Android), §35 (v1.84.0: Mayús+flechas, release, editor, plantillas, `?doc=`; con arrastres reales del escritorio), §34 (v1.83.2: guardar tras `?tab=board` sin salto, Logs sin «OK»), §33 (v1.83.1: fecha con clic fuera, aviso de un comentario de fuera deshecho), lo que
  queda de §32 (v1.83.0: deshacer con otra persona, soltar archivos con dos tareas, móvil, resumen diario y Google), §30 (v1.82.0: rechazar y volver a pedir acceso, nombres invisibles, copias más
  ligeras, buscar en Archivadas), §28 (v1.81.1: foco al cerrar, «Cerrar sin guardar» con dos personas, subir sin
  red), §27 (v1.81.0: tarea en la dirección, avisos de peticiones de acceso, despliegue sin Prisma), §26 (v1.80.0: pedir
  acceso con una segunda cuenta), §25 (v1.79.1: «Hacer foto» en Android sin el permiso de cámara) y lo que falte de §23-24.
- La prueba del prompt para que una IA agéntica instale en Railway (crea un proyecto de pago): con el propietario delante.

**Método que funcionó (rondas 75-79, «usa agentes con modelos más sencillos y revisa siempre con el principal»):**
- Implementadores y revisores con `model: "sonnet"`; los que tocan código, en worktrees.
- Briefs en ficheros temporales del scratchpad: IMPL (normas comunes) y BRIEF (revisores de solo lectura con fichero:línea,
  gravedad, evidente/opcional y candidatos a retirar).
- La sesión principal revisa cada diff antes de fusionar (ha cazado fallos de los agentes: un `?task=` que remontaba el
  tablero, una regla de CSV que habría roto el pegado, una columna borrada sin expandir y contraer), integra y pasa
  tsc/lint/i18n/unitarias/con base y las e2e completas con la build de producción antes de publicar.
- Vueltas que más hallaron: concurrencia con scripts de varias personas a la vez contra una base `pizarro_test_*`, datos
  raros por todas partes, simulación en el navegador con Playwright (escritorio, iPhone, Pixel, inglés, red mala).
- Trampas: knip lo bloquea a veces el clasificador de permisos de la sesión; la sesión no puede forzar la subida de la
  rama (tras una fusión aplastada, `git merge origin/main` y subir normal); la CI de la Release pasa las pruebas con base
  en orden al azar y en paralelo (una prueba que mida el disco real falla: fijar `statfs`); las e2e con fechas deben
  valer los días 29-31 y a medianoche.

Decisiones ya aplicadas de cada ronda: `docs/handoff/HISTORIA.md`. Ideas pospuestas, límites conocidos y menores sin numerar:
`docs/FUTURO.md`.

## 7. Anexos: cuándo leer cada uno

| Anexo | Qué tiene | Cuándo leerlo |
|---|---|---|
| `docs/handoff/GUARDAS.md` | Las guardas técnicas de §4 (y las de cada ronda) por tema: tablero, navegador, logs, migraciones, base de datos, PDF, subidas, importar, i18n, fechas, servidor, seguridad, emails, tareas de fondo, plantillas, deshacer, pruebas, e2e, entorno | Al repartir una ronda, la sección del tema de cada agente (cópiala a su brief); al revisar una entrega de ese tema |
| `docs/FUTURO.md` | Arreglos y desarrollos futuros: ideas pospuestas, mejoras posibles con su coste, menores sin numerar y límites conocidos | Antes de proponer algo nuevo; al cerrar una ronda, para añadir lo que se deja para más adelante (y quitar lo que se haya hecho) |
| `docs/handoff/HISTORIA.md` | Decisiones de cada ronda ya aplicadas, lo hecho de la paquetización, ideas pospuestas, límites conocidos y menores sin numerar | Cuando el propietario pregunte por algo ya decidido, antes de proponer algo que pudo descartarse, y al cerrar la ronda (para añadir sus decisiones) |
| `docs/handoff/LOCAL.md` | Sesión en el PC del propietario: requisitos, puesta en marcha, trampas de Windows, recursos, publicar desde local y reglas de Claude in Chrome | Solo si la sesión corre en el PC del propietario |
| `docs/PRUEBAS-CHROME.md` | Prompts para Claude in Chrome pendientes y lo aprendido al usarlos | Si la ronda trae informes de Claude in Chrome y al cerrarla (para actualizar los prompts) |
| `docs/handoff/PUBLICAR.md` | Cerrar y publicar una versión paso a paso, `STABLE_PUSH_TOKEN`, mover `stable`, publicar desde la sesión, Dependabot | Al cerrar una versión o si falla el workflow Release; al revisar un PR de Dependabot |
| `e2e/SUITES.md` | Qué prueba cada suite e2e y cómo se lanza sola (las cifras, en `e2e/README.md`) | Al tocar o lanzar una suite concreta |
| `docs/MANUAL.md` | Cómo funciona todo (para el usuario y el administrador) | Su índice al empezar; las secciones del tema de la ronda |

Al cerrar una ronda: las decisiones nuevas van a `HISTORIA.md` (arriba, la más reciente), las guardas nuevas a su tema
de `GUARDAS.md` (con «(Ronda N)») y aquí solo el estado y las preguntas abiertas de la última ronda.
