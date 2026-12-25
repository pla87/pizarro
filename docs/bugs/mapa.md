# Mapa de Pizarro para la búsqueda de fallos por papeles

Qué hay que probar y quién puede tocarlo. Sacado del código (rutas de `src/app`, acciones de `src/actions`, modelos de
`prisma/schema.prisma`) el 24 de diciembre de 2026. El funcionamiento completo está en `docs/MANUAL.md`; lo encontrado, en
[`registro.md`](registro.md); las comprobaciones de rondas anteriores, en [`../BUGS-300.md`](../BUGS-300.md).

## Quién usa Pizarro

| Papel | Cómo entra | Qué ve y qué puede hacer |
|---|---|---|
| Visitante | Sin cuenta | La web del producto (`site/`), `/presentacion`, `/licencia`, `/privacy`, `/terms`, `/login`. No hay registro público |
| Quien instala | Código del log en `/setup`, una sola vez (404 cuando ya hay usuarios) | Crea la primera cuenta de administrador y el primer proyecto; correo, copias y dirección pública |
| Persona invitada | Enlace de un solo uso (`/reset/<token>`), por email o copiado | Elige contraseña y entra como usuario o administrador |
| Usuario | Contraseña, o Google si está activado; segundo paso opcional u obligatorio | Los proyectos de equipo a los que está asignado y sus privados. Crea privados (100 como mucho, 10 por hora) y los gestiona |
| Administrador | Igual | Todos los proyectos de equipo, no los privados ajenos; personas, integraciones, plantillas, logs, copias, ajustes y licencia |
| Persona de fuera | Enlace de *Compartir fuera* (`/x/<token>`), sin cuenta | Las tareas de una columna marcada como compartida: verlas, marcar y comentar, si se permite. Nada más |
| Calendario suscrito | Dirección `.ics` con token | Título y fechas de lo que ve su dueño; solo lectura |
| Quien mantiene el servidor | Consola | Variables, base de datos, copias cifradas, `/api/health`, diagnóstico |

La base de datos tiene un solo usuario, el de la aplicación: no hay permisos por fila en PostgreSQL. Todo permiso lo comprueba el
servidor (`src/lib/access.ts`), así que «tabla por tabla» se prueba acción por acción y ruta por ruta.

## Pantallas

| Pantalla | Quién | Qué se hace |
|---|---|---|
| `/login`, `/login/verify`, `/forgot-password`, `/reset/<token>`, `/confirm/<token>`, `/change-password` | Público o a medio entrar | Acceso, segundo paso, contraseña olvidada, cambio de email |
| `/setup` | Quien instala | Asistente del primer arranque |
| `/unsubscribe/<token>` | Quien recibe un email | Baja de un tipo de email |
| `/` y `/projects` | Con sesión | Proyectos; pedir acceso a uno |
| `/p/<id>` | Quien ve el proyecto | Tablero y lista: columnas, tarjetas, detalle (`#task=`), archivadas, deshacer |
| `/p/<id>/releases`, `/p/<id>/docs`, `/p/<id>/settings` | Quien ve el proyecto (ajustes: según el papel) | Releases, Documentación (archivos y notas), ajustes |
| `/my-tasks`, `/calendar`, `/notifications`, `/changelog` | Con sesión | Lo propio en todos los proyectos |
| `/share` | Con sesión, desde «Compartir» del móvil | Guardar lo compartido en un proyecto |
| `/settings` | Con sesión | Perfil, avisos, seguridad, sesiones, borrar la cuenta |
| `/admin/*` (usuarios, proyectos, plantillas, integraciones, copias, logs, legal, licencia, ajustes) | Administradores | Gestión de la instalación |
| `/x/<token>` | Persona de fuera | Tareas compartidas de una columna |

## Rutas de API

Los cambios de la interfaz van por acciones de servidor (`src/actions`, unas 240). Las rutas:

- **Sin sesión:** `/api/health`, `/api/version`, `/api/client-errors`, `/api/auth/reset`, `/api/auth/google/start` y `/callback`,
  `/api/unsubscribe/<token>`, `/api/calendar/<token>.ics`, `/api/telegram/webhook` (secreto en la cabecera), `/x/<token>` y sus
  adjuntos y tareas, iconos y manifiesto.
- **Con sesión y acceso al proyecto:** adjuntos, documentos, canal en vivo, presencia, tarjetas, exportar, importar tareas, informe PDF,
  ZIP y PDF de una columna, trabajos de exportar e importar (solo los propios), compartir desde el móvil (solo lo propio).
- **Solo administradores:** `/api/admin/*` (logs en CSV, copias, diagnóstico, icono) e importar un proyecto.

## Datos que se guardan

| Qué | Dónde | Personal |
|---|---|---|
| Cuentas, sesiones, dispositivos conocidos, segundo paso, códigos y enlaces de un solo uso | `User`, `Session`, `KnownDevice`, `RecoveryCode`, `LoginChallenge`, `AuthToken` | Sí. Contraseñas con bcrypt; códigos y enlaces, solo su huella |
| Cuenta de Google, canales (Telegram, WhatsApp, push) y suscripciones | `GoogleAccount`, `UserChannel`, `PushSubscription`, `CalendarFeed` | Sí. Claves cifradas |
| Proyectos, columnas, tareas, subtareas, comentarios, etiquetas, entregables | `Project`, `Column`, `Task`, `Subtask`, `TaskComment`… | Lo que escriba la gente |
| Adjuntos y documentos | `TaskAttachment`, `ProjectDocument`, `ReleaseAttachment` y la carpeta `UPLOAD_DIR` | Lo que suba la gente |
| Historial, deshacer y avisos | `TaskEvent`, `UndoEntry` (7 días), `Notification`, `Pending*Notice` | Sí |
| Registro de actividad | `AppLog` (7 días por defecto) | Email, IP y navegador |
| Copias | `backups/` y el destino externo | Todo lo anterior, cifrado |

## Servicios externos

Ninguno es obligatorio y todos se apagan o se quedan sin configurar: correo (SMTP), Google (acceso, Docs, Sheets y Slides), Telegram,
WhatsApp (Meta), avisos push del navegador, almacenamiento S3 para las copias y GitHub (aviso de versión nueva). **Pizarro no cobra nada**:
la licencia se compra fuera, con un enlace de pago, y se apunta en *Administración → Licencia* (titular, número de factura y email). **No llama a ninguna
IA**: «Plan de trabajo para IA» genera un texto que la persona copia.

## Papeles de esta búsqueda

De la lista pedida se usan todos. Dos se adaptan a este producto:

- **Cliente que paga:** no hay planes, cambios de plan, cobros ni devoluciones dentro de Pizarro. Se prueba lo que existe: entender qué se
  compra, instalar, activar la licencia, claves falsas o de otra instalación, el recordatorio y actualizar desde la versión anterior.
- **Hacker contra las integraciones:** no hay avisos de pago. Se atacan el webhook de Telegram, la vuelta de Google, los ficheros que se
  importan, las claves de licencia y el texto del plan para IA.

Y se añaden:

- **Persona de fuera** con un enlace de *Compartir fuera*.
- **Quien llega de otra herramienta** (Trello, Jira, Asana, ClickUp, Linear, Excel).
- **Quien usa Pizarro en inglés.**

## Entorno de pruebas

Todo en un contenedor aislado, con bases de datos propias (`pz_*`), datos inventados de `example.com` y sin claves de ningún servicio: el
correo, Google, Telegram, WhatsApp, S3 y push se prueban contra servidores falsos levantados en la propia máquina.

## Sin probar

Lo que no se puede comprobar en el entorno de la nube y queda para la sesión local o para el propietario:

- Un teléfono de verdad (Android e iPhone): teclado en pantalla, compartir con Pizarro, avisos y la app instalada.
- Safari y Firefox: solo hay Chromium.
- Un lector de pantalla de verdad: se han comprobado los nombres, el orden y los avisos, no cómo suenan.
- Los servicios externos reales (correo, Google, Telegram, WhatsApp, avisos del navegador, copias en S3): se han probado con sustitutos.
- La instalación completa con Docker, `install.sh` y Caddy con su certificado, y su actualización en un servidor de verdad.
- Las exportaciones reales de cada herramienta (Asana, ClickUp, Jira, Linear, Planner, Trello): se han usado archivos con su formato
  publicado.
