# Pruebas en real

Lo que no se puede comprobar con las pruebas automáticas porque necesita cuentas o servicios de verdad (Google, Meta, Telegram, un servidor de correo, Stripe, Railway, un móvil). Hazlas en tu instalación real después de desplegar.

Cómo usar esta lista:

- Cada prueba dice **qué necesitas**, los **pasos**, **qué debe pasar** y **qué mirar si falla**.
- Para mirar los fallos: **Administración → Logs**. Escribe en **Buscar (acción, mensaje, ruta)** la palabra que indica cada prueba y, si hace falta, filtra por **Nivel** o **Categoría**. Los logs nunca muestran tokens ni contraseñas.
- Usa una **persona de prueba** (un usuario normal, no tu cuenta de administrador) para todo lo que borra o desconecta algo.
- Ejemplos de esta guía: `https://pizarro.example.com` es tu `APP_URL`.

## Resumen

| Hecho | Prueba | Necesitas |
|:---:|---|---|
| ☐ | 1.1 Baja de cuenta: Google pide la contraseña | Acceso con Google activo y una persona de prueba |
| ☐ | 1.2 Baja de cuenta: con otra cuenta de Google no deja | Dos cuentas de Google |
| ☐ | 2.1 WhatsApp: plantillas `aviso_pizarro` y `codigo_pizarro` aprobadas | Cuenta de Meta Business |
| ☐ | 2.2 WhatsApp: configurar y «Probar» | Token y Phone number ID |
| ☐ | 2.3 WhatsApp: conectar un número y recibir un aviso | Un móvil con WhatsApp |
| ☐ | 3.1 Telegram: crear el bot, configurarlo y «Probar» | App de Telegram |
| ☐ | 3.2 Telegram: conectar y recibir un aviso | App de Telegram |
| ☐ | 3.3 Telegram: modo webhook o sondeo | Saber cómo es tu `APP_URL` |
| ☐ | 4.1 Email: configurar y «Enviar email de prueba» | Servidor SMTP o Gmail con contraseña de aplicación |
| ☐ | 4.2 Email: invitación de una persona nueva | Un buzón de prueba |
| ☐ | 4.3 Email: «¿Olvidaste tu contraseña?» | El mismo buzón |
| ☐ | 4.4 Email: avisos y resumen diario | El mismo buzón |
| ☐ | 5.1 Licencia: botón «Comprar» sin enlace de pago | Nada |
| ☐ | 5.2 Licencia: registrar y declarar el uso | Nada |
| ☐ | 5.3 Stripe: compra de prueba y enlace real (pendiente) | Cuenta de Stripe |
| ☐ | 5.4 Web getpizarro.com | Dominio y GitHub Pages |
| ☐ | 6.1 Acceso normal con Google | Cliente OAuth de Google |
| ☐ | 6.2 Google Docs, Sheets y Slides | API de Drive activada |
| ☐ | 6.3 Rama `stable` y «Mover stable» | Permisos en el repositorio de GitHub |
| ☐ | 6.4 Railway despliega desde `stable` | Proyecto de Railway |
| ☐ | 6.5 Copias: destino externo | Bucket S3 compatible o carpeta montada |
| ☐ | 6.6 Copias: restauración de prueba | Una base de datos vacía |
| ☐ | 6.7 App instalada en Android y iPhone, con su icono | Un Android y un iPhone |
| ☐ | 6.8 Dos instalaciones en el mismo móvil | Dos instalaciones de Pizarro |
| ☐ | 6.9 Calendario suscrito en Google, Apple y Outlook | Cuentas de calendario |
| ☐ | 6.10 Aviso de versión nueva | Publicar una versión |
| ☐ | 7.1 Exportar tareas e importarlas en otro proyecto (y en otra instalación) | Dos proyectos; mejor dos instalaciones |
| ☐ | 7.2 Pegar una tarea copiada en «Nueva tarea» y en otra tarea | Un proyecto |
| ☐ | 7.3 Importar desde Trello, Jira, GitHub, Asana y CSV de otras herramientas | Cuentas o exportaciones reales de esas herramientas |
| ☐ | 13.1 Railway desde cero sin `APP_URL` | Proyecto de prueba en Railway |
| ☐ | 13.2 Copias en R2 con bloqueo de retención | Cuenta de Cloudflare |
| ☐ | 13.3 Emails: citas, baja en un clic, «Esperando» | Email configurado |
| ☐ | 13.4 Dos cuentas en el mismo navegador e invitación en otro idioma | Dos cuentas |
| ☐ | 13.5 Cloudflare sin reescribir emails | Dominio con Cloudflare |
| ☐ | 13.6 Tablero en vivo con dos navegadores | Dos navegadores |
| ☐ | 14.1 Plantillas de serie tras actualizar | Tu instalación |
| ☐ | 14.2 Informar de un error con captura | Instalación oficial |
| ☐ | 14.3 Avisos por email, invitación sin email y usuarios sin tope | Tu instalación |
| ☐ | 14.4 Calendario con el dedo en una tableta | Un iPad o tableta |
| ☐ | 14.5 Copias en R2 con bloqueo | Bucket con la regla |
| ☐ | 19.1 Railway: margen para el apagado (`RAILWAY_DEPLOYMENT_DRAINING_SECONDS`) | Tu Railway |
| ☐ | 19.2 WhatsApp: tope de la prueba | WhatsApp configurado |
| ☐ | 19.3 Informe semanal tras un despliegue | Email configurado |
| ☐ | 19.5 Logs: emails en los accesos fallidos | Una persona de prueba |
| ☐ | 21.1 Compartir fuera: la web sin cuenta, desde fuera y desde el tablero | Una ventana privada, una segunda cuenta y un móvil |

## 1. Baja de cuenta con Google

Quien entra con Google y no conoce su contraseña de Pizarro confirma el borrado de su cuenta de otra forma. Una de ellas es **Volver a entrar con Google**, y ahí Google tiene que pedir la contraseña aunque la sesión de Google ya esté abierta (Pizarro lo pide con `prompt=login` y `max_age=0`, y a la vuelta comprueba la hora en la que Google dice que te identificaste).

### 1.1 Google pide la contraseña

**Necesitas:** el acceso con Google activo (prueba 6.1) y una persona de prueba cuyo email sea una cuenta de Google tuya. Que **no** tenga la verificación en dos pasos con app: si la tiene, el diálogo pide ese código en lugar de ofrecer Google. No uses tu cuenta de administrador: el borrado es de verdad.

1. En el navegador, deja abierta la sesión de Google de esa cuenta (por ejemplo, con Gmail abierto en otra pestaña).
2. Entra en Pizarro con esa persona usando **Iniciar sesión con Google**.
3. Ve a **Mi perfil → Cuenta** y, al final, pulsa **Borrar mi cuenta**.
4. Pulsa **Entro con Google y no conozco mi contraseña**. Debe salir el texto «Google te pedirá la contraseña de tu cuenta de Google aunque ya tengas la sesión abierta.»
5. Pulsa **Volver a entrar con Google**.
6. Escribe la contraseña en Google y vuelve a Pizarro.

**Qué debe pasar:**

- En el paso 5, Google **pide la contraseña** (o volver a identificarte). Si solo te deja elegir la cuenta y vuelve sin pedir nada, la prueba no vale.
- De vuelta en Pizarro aparece «Has vuelto a entrar con Google: ya puedes borrar tu cuenta.»
- Al escribir **BORRAR** y confirmar, la cuenta se borra y vuelves a la pantalla de acceso con «Tu cuenta se ha borrado.»
- La confirmación vale 10 minutos y solo en ese navegador: si esperas más, hay que repetirla.

**Si Google no pide la contraseña:** Pizarro no debe dar la confirmación por buena. El diálogo muestra «Google no te ha pedido la contraseña. Para borrar la cuenta tienes que escribir la contraseña de tu cuenta de Google: vuelve a intentarlo.» y la cuenta sigue ahí. Es el comportamiento correcto; anótalo si te pasa siempre con tu cuenta (por ejemplo, con llaves de acceso), porque entonces esa persona tendría que usar el código por email.

**Si falla, en Logs busca** `googleReauth`: `auth.googleReauth` es la confirmación correcta y `auth.googleReauthFailed` (nivel aviso) explica el motivo. Otros mensajes del diálogo: «No se pudo confirmar con Google. Vuelve a intentarlo.» (falló la vuelta de Google; revisa la dirección de redirección de la prueba 6.1).

### 1.2 Con otra cuenta de Google no deja

**Necesitas:** otra persona de prueba y una segunda cuenta de Google distinta.

1. Repite los pasos 1 a 5 de la prueba 1.1.
2. En Google, elige la **otra** cuenta y escribe su contraseña.

**Qué debe pasar:** el diálogo dice «Esa cuenta de Google no es la de tu cuenta de Pizarro.» y no deja borrar.

**Si falla, en Logs busca** `googleReauthFailed`: debe haber una línea con «ha vuelto a entrar con otra cuenta de Google».

## 2. WhatsApp

Guía completa, con los textos exactos: [docs/guias/whatsapp.md](guias/whatsapp.md) (también en getpizarro.com, en **Guías**). Meta cobra cada mensaje entregado, también los de prueba y los códigos.

### 2.1 Crear las dos plantillas en Meta

**Necesitas:** una cuenta de Meta Business, la app de Meta for Developers con el producto WhatsApp, un número que envía (el de prueba de Meta sirve) y un token permanente de un usuario del sistema (pasos 1 a 4 de la guía).

1. En WhatsApp Manager, **Plantillas de mensajes → Crear plantilla**.
2. Plantilla de avisos: categoría **Utilidad**, nombre `aviso_pizarro` (exacto), idioma **Español** (`es`). En el cuerpo, el texto de la guía (paso 5), con las tres variables `{{1}}`, `{{2}}` y `{{3}}`. Sin cabecera, sin pie y sin botones. Rellena los ejemplos que pide Meta.
3. Plantilla del código: categoría **Autenticación**, nombre `codigo_pizarro` (exacto), el mismo idioma, entrega **Copiar código** y caducidad de **15 minutos** (paso 6 de la guía). El texto lo pone Meta.
4. Envía las dos y espera.

**Qué debe pasar:** las dos quedan en estado **Aprobada** (de minutos a un día).

**Si falla:** si Meta la rechaza o la cambia de categoría, revisa que el cuerpo sea el de la guía, sin añadidos. Esto ocurre en Meta: en los Logs de Pizarro todavía no hay nada.

### 2.2 Configurar en Pizarro y «Probar»

**Necesitas:** las dos plantillas aprobadas, el token y el **Phone number ID**.

1. **Administración → Integraciones → 3. Avisos por Telegram y WhatsApp → WhatsApp**.
2. Rellena **Token de acceso**, **Identificador del número (Phone number ID)**, **Nombre de la plantilla** (`aviso_pizarro`), **Idioma** (`es`, o el código exacto con el que se aprobó) y **Plantilla de verificación** (`codigo_pizarro`).
3. Pulsa **Guardar** y después **Activar**.
4. Escribe un número en formato internacional (`+34600111222`) y pulsa **Probar**. Con el número de prueba de Meta, tiene que ser uno de los 5 verificados.

**Qué debe pasar:** llegan **dos** WhatsApp: «Mensaje de prueba de Pizarro…» (plantilla de avisos) y un código de muestra, `123456`, con el botón **Copiar código** (plantilla de verificación). El token ya no se vuelve a mostrar, solo sus 4 últimos caracteres.

**Si falla:** la propia pantalla dice qué plantilla falló y el error de Meta. Los más habituales: **132001** (nombre o idioma no coinciden; `es` no es `es_ES`), **132000** (la plantilla no tiene exactamente tres variables, o `codigo_pizarro` no es de Autenticación), **131030** (con el número de prueba, el destino no está entre los verificados) y **190 o 401** (token caducado o sin permisos). En Logs busca `whatsapp` (`settings.testWhatsapp`; el teléfono sale enmascarado).

### 2.3 Conectar un número y recibir un aviso real

**Necesitas:** dos personas en un proyecto (tú y una de prueba) y un móvil con WhatsApp.

1. Con la persona que va a recibir: **Mi perfil → Avisos → Avisos en el móvil → WhatsApp**. Escribe el número (`+34…`) y marca la casilla de consentimiento.
2. Pulsa **Guardar y enviar código**. Llega «Tu código de verificación es 123456.» con el botón **Copiar código**.
3. Escribe las 6 cifras y pulsa **Confirmar**.
4. Deja marcadas menciones y asignaciones y pulsa **Guardar**.
5. Con la otra persona, asígnale una tarea o menciónala en un comentario.

**Qué debe pasar:** llega un WhatsApp «Aviso de Pizarro: … (proyecto …)» con el enlace a la tarea, y el enlace abre esa tarea. El aviso también está en la campana.

Comprueba además:

- Un código equivocado no conecta; tras 5 intentos o 15 minutos hay que pulsar **Enviar otro código**.
- Con el canal desconectado en Mi perfil, deja de llegar.

**Si falla:** «No llega el código»: revisa el formato del número y los límites (3 envíos al día por número, 5 por persona). «No llega el aviso»: comprueba que el número está confirmado y que ese tipo de aviso está marcado para WhatsApp; como mucho salen 10 por persona y hora. En Logs busca `whatsapp`: `notify.whatsapp` es un envío correcto, `notify.whatsappFailed` trae el error de Meta y `notify.whatsappRateLimited` indica que se alcanzó el tope por hora. El error **131026** significa que ese número no acepta mensajes de empresas.

## 3. Telegram

Guía completa: [docs/guias/telegram.md](guias/telegram.md). Es gratis.

### 3.1 Crear el bot, configurarlo y «Probar»

**Necesitas:** la app de Telegram.

1. En Telegram, abre **@BotFather** (el verificado) y escribe `/newbot`. Dale un nombre y un usuario que termine en `bot`. Copia el token.
2. En Pizarro: **Administración → Integraciones → 3. Avisos por Telegram y WhatsApp → Telegram (gratis)**. Pega el token en **Token del bot** y pulsa **Guardar y activar**.
3. Pulsa **Probar**.

**Qué debe pasar:** aparece «Activo: bot @…» con el usuario de tu bot y el modo (webhook o sondeo). **Probar** confirma que el bot responde. El token no se vuelve a mostrar.

**Si falla:** «Telegram no acepta este token»: cópialo entero, sin espacios. «Telegram ha respondido con un error»: con webhook, la dirección https no es accesible desde Internet o el certificado no es válido. En Logs busca `telegram` (`telegram.webhookFailed`, `telegram.syncFailed`).

### 3.2 Conectar en Mi perfil y recibir un aviso

**Necesitas:** dos personas en un proyecto y Telegram en el móvil o en el ordenador.

1. **Mi perfil → Avisos → Avisos en el móvil**, pulsa **Conectar Telegram**.
2. Pulsa **Abrir Telegram** (o escanea el código QR con el móvil).
3. En Telegram, pulsa **Iniciar**.
4. Vuelve a Pizarro, elige qué avisos quieres y pulsa **Guardar**.
5. En **Administración → Integraciones**, pulsa otra vez **Probar**.
6. Con la otra persona, asígnate una tarea o menciónate.

**Qué debe pasar:** el bot responde «Listo…» y Pizarro muestra «Conectado». Tras el paso 5 llega «Mensaje de prueba de Pizarro». Tras el paso 6 llega el aviso con el enlace a la tarea.

Comprueba además: escribir `/stop` al bot desconecta (Mi perfil deja de decir «Conectado»); el enlace de conexión sirve una sola vez y caduca a los 10 minutos.

**Si falla:** si Pizarro se queda esperando, comprueba que pulsaste **Iniciar** y que el enlace no caducó. En Logs busca `telegram`: `notify.telegramLinked` es una conexión correcta, `notify.telegramFailed` es un aviso que no salió y `notify.telegramDisconnected` indica que Pizarro desconectó a alguien (bloqueó el bot o borró el chat).

### 3.3 Modo webhook o sondeo

Pizarro elige solo, según `APP_URL`. Prueba el que te toque (o los dos, si tienes una instalación de cada tipo).

- **Webhook** (`APP_URL` https pública, puertos 443, 80, 88 u 8443): el estado en Ajustes dice **webhook**. Al pulsar **Iniciar** en Telegram, «Conectado» aparece al instante.
- **Sondeo** (instalación en casa o en la oficina: `http://`, una IP u otro puerto): el estado dice **sondeo**. Funciona sin abrir puertos; conectar puede tardar un par de segundos más. Solo vale con **una** instancia de Pizarro.

**Qué debe pasar:** el modo que muestra Ajustes coincide con tu `APP_URL` y los avisos llegan igual en los dos.

**Si falla:** en webhook, busca en Logs `telegram.webhookFailed` (Telegram no llega a tu dirección) o `telegram.webhookUnauthorized` (llamadas sin el secreto: no es Telegram). Si cambiaste `APP_URL`, reinicia: Pizarro registra el webhook al arrancar y lo reintenta solo.

## 4. Email

### 4.1 Configurar y «Enviar email de prueba»

**Necesitas:** una de las dos opciones de **Administración → Integraciones → 1. Avisos por email**:

- **Gmail de un administrador (uso familiar):** en esa cuenta de Google activa la verificación en 2 pasos y crea una **contraseña de aplicación** en `myaccount.google.com/apppasswords`.
- **Correo de la empresa:** los datos SMTP de tu proveedor (Google Workspace, Brevo, SendGrid, Amazon SES, Mailgun…).

1. Rellena la opción elegida. Con Gmail, la dirección y la contraseña de aplicación (no la normal).
2. Pulsa **Guardar**.
3. Pulsa **Enviar email de prueba**.

**Qué debe pasar:** el email de prueba llega a tu buzón (mira también la carpeta de correo no deseado). El remitente y el nombre son los esperados. La contraseña no se vuelve a mostrar.

**Si falla:** la pantalla muestra el error del servidor de correo (usuario o contraseña, puerto, seguridad). El botón está desactivado si hay cambios sin guardar. Si el servidor tiene variables `SMTP_*`, mandan ellas y la tarjeta es de solo lectura. En Logs busca `email`.

### 4.2 Invitación de una persona nueva

**Necesitas:** el email funcionando y un buzón de prueba.

1. **Administración → Usuarios**: crea una persona con el email de ese buzón.
2. Abre el email de invitación y pulsa el enlace.
3. Elige una contraseña y entra.

**Qué debe pasar:** llega la invitación; el enlace apunta a tu `APP_URL` (no a `localhost` ni a otra dirección), vale 72 horas y deja elegir la contraseña. **Reenviar invitación** manda otro enlace.

**Si falla:** en Logs busca `auth.email`: `auth.emailSent` es un envío correcto y `auth.emailFailed` trae el error. Si el enlace lleva a otra dirección, corrige `APP_URL`.

### 4.3 «¿Olvidaste tu contraseña?»

1. Cierra la sesión. En la pantalla de acceso, pulsa **¿Olvidaste tu contraseña?** y escribe el email de la persona de prueba.
2. Abre el enlace del email y elige una contraseña nueva.
3. Prueba también con un email que no existe.

**Qué debe pasar:** el enlace llega en menos de un minuto, vale 30 minutos y solo una vez (al abrirlo por segunda vez ya no sirve). Tras cambiarla se cierran las demás sesiones de esa persona. Con el email que no existe, la pantalla responde igual y no llega nada.

**Si falla:** en Logs busca `auth.emailFailed`.

### 4.4 Avisos y resumen diario

**Necesitas:** dos personas en un proyecto.

1. Con la persona de prueba, en **Mi perfil → Avisos** deja activados los avisos por email y activa el **resumen diario por email** a una hora cercana.
2. Con la otra persona, menciónala en un comentario y asígnale una tarea con fecha límite.
3. Espera a la hora elegida. Las tareas de envío se ejecutan cada hora, así que puede tardar hasta una hora más.

**Qué debe pasar:** llega el aviso de la mención con el enlace a la tarea, y a su hora el resumen con la actividad del proyecto, lo asignado y lo vencido. Los enlaces abren tu instalación. En **Administración → Copias de seguridad**, la tabla de tareas de mantenimiento muestra **Resúmenes e informes por email** con su última ejecución.

**Si falla:** en Logs busca `notify.email`: `notify.email` es un envío correcto y `notify.emailFailed` trae el error. Si no hubo actividad desde el resumen anterior, puede no haber nada que enviar.

## 5. Stripe y el botón «Comprar»

Cómo está hoy el código:

- **No hay integración con Stripe dentro de Pizarro.** La venta se hace con un **Payment Link** de Stripe (un enlace público) que se pega en la constante `BUY_URL` de `src/lib/product.ts`. Guía: [docs/VENTA.md](VENTA.md).
- **`BUY_URL` está vacía: el enlace de pago está pendiente.** Mientras siga así, no hay nada que cobrar ni que probar en Stripe desde la app.
- **Pendiente de implementar (y no previsto): la activación automática.** No hay webhook de Stripe, ni claves de licencia, ni comprobación en línea. Tras pagar, el comprador anota su licencia a mano en **Administración → Licencia**; ese registro es solo informativo y no bloquea nada.

### 5.1 El botón «Comprar» sin enlace de pago (estado actual)

**Necesitas:** nada.

1. Abre **Administración → Licencia** y pulsa **Comprar licencia (100 € + IVA)**.
2. Cierra la sesión, abre la página de presentación (`/presentacion`) y pulsa **Comprar**.
3. Repite con y sin email de contacto público en **Administración → Textos legales**.

**Qué debe pasar:** con email de contacto, el botón abre un correo nuevo a esa dirección; sin él, lleva a la página `/licencia`. Nunca debe llevar a una página rota.

**Si falla:** revisa el email de contacto en **Administración → Textos legales**.

### 5.2 Registrar la licencia y declarar el uso

**Necesitas:** ser administrador.

1. **Administración → Licencia → Registrar licencia**: escribe el titular y, si quieres, el número de factura y el email de compra. Guarda.
2. Comprueba que el recordatorio de licencia deja de salir a los administradores.
3. Pulsa **Quitar registro** y prueba la otra vía: declara **Uso personal o educativo** y después **Quitar la declaración**.

**Qué debe pasar:** el estado pasa de «Sin licencia registrada» a registrada (o a «Declarada de uso personal o educativo»), con la fecha puesta sola, y el recordatorio desaparece. Pizarro funciona igual en todos los casos.

**Si falla:** cada cambio queda en el registro de actividad; en Logs busca `License` (`settings.saveLicense`, `settings.removeLicense`, `settings.setPersonalUse`).

### 5.3 Stripe: compra de prueba y enlace real (pendiente)

**Necesitas:** una cuenta de Stripe y haber confirmado con tu gestor lo que indica [docs/VENTA.md](VENTA.md) (alta, IVA, ventas fuera de España).

1. En Stripe, en **modo de prueba**, crea el producto (100 €, pago único, impuesto exclusivo), configura el IVA y crea el Payment Link (secciones 1 a 4 de la guía).
2. Paga con una tarjeta de prueba de Stripe como comprador de España, con nombre de empresa y NIF.
3. Repite la creación del enlace en modo real, pégalo en `BUY_URL`, publica una versión y actualiza tu instalación.
4. Repite la prueba 5.1.

**Qué debe pasar:** tras el paso 2 llega por email la factura con el 21 % de IVA, el nombre de la empresa y el NIF, y la página de confirmación muestra tu mensaje. Tras el paso 4, los tres botones (presentación, **Administración → Licencia** y el recordatorio de licencia) abren el pago de Stripe.

**Si falla:** todo esto se revisa en el panel de Stripe (pagos, facturas, impuestos). Pizarro no recibe nada de Stripe, así que en Logs no habrá rastro.

### 5.4 Web getpizarro.com

**Necesitas:** GitHub Pages activado con origen **GitHub Actions** y el DNS del dominio (pasos en [docs/VENTA.md](VENTA.md), sección 8).

1. En GitHub, **Actions → Web**: la última ejecución está en verde.
2. Abre `https://getpizarro.com` en una ventana privada, y también `/en/`, `/instalar/`, `/guias/` y `/licencia/`.
3. Comprueba que `http://` y `www.` llevan a `https://getpizarro.com`.
4. Mira el botón de compra.

**Qué debe pasar:** se ve la presentación de Pizarro con las capturas y el precio, no el README. Mientras `BUY_URL` esté vacía, el botón dice **Próximamente** y está desactivado; cuando haya enlace (prueba 5.3), dice **Comprar licencia** tras el siguiente despliegue de la web.

**Si falla:** si se ve el README, Pages está en «Deploy from a branch»: cámbialo a **GitHub Actions**. Si el workflow falla en «Publicar en GitHub Pages», Pages no está activado.

## 6. Otras comprobaciones tras desplegar

### 6.1 Acceso normal con Google

**Necesitas:** el cliente OAuth creado según [docs/guias/google-login.md](guias/google-login.md), con la dirección de redirección `https://pizarro.example.com/api/auth/google/callback`.

1. **Administración → Integraciones → Acceso con Google**: pega el ID y el secreto y pulsa **Guardar**. El estado pasa a «Activo».
2. Cierra la sesión y pulsa **Iniciar sesión con Google** con una cuenta cuyo email ya existe en Pizarro.
3. Prueba con una cuenta de Google que **no** existe en Pizarro.
4. Prueba con tu cuenta de administrador.

**Qué debe pasar:** la persona entra directamente. La cuenta que no existe recibe «No hay ninguna cuenta con ese email de Google» (no se crea ninguna cuenta). El administrador pasa después por la verificación en dos pasos de Pizarro.

**Si falla:** **redirect_uri_mismatch**: la dirección de redirección no es idéntica (https, sin barra final). **access_blocked**: la aplicación está en **Testing** y esa cuenta no está en **Test users**. En Logs busca `google`.

### 6.2 Google Docs, Sheets y Slides

**Necesitas:** la API de Google Drive activada, el permiso `drive.file` y la segunda dirección de redirección, `https://pizarro.example.com/api/google/callback` ([docs/guias/google-docs.md](guias/google-docs.md)).

1. **Mi perfil → Cuenta → Google Docs, Sheets y Slides → Conectar con Google** y acepta el permiso de Drive.
2. Abre una tarea y, en **Documentos de Google**, pulsa **Nuevo Doc**, **Nuevo Sheet** y **Nuevo Slides**.
3. Escribe `@docs` en un comentario.
4. Con otra persona del proyecto, abre uno de los archivos desde la tarjeta.

**Qué debe pasar:** cada archivo se crea en tu Drive con el título de la tarjeta, se abre en otra pestaña y queda enlazado en la tarea. Con un dominio de Workspace permitido, la otra persona puede abrirlo. Quitar el enlace no borra el archivo de Drive.

**Si falla:** «Google ha denegado la creación del archivo…»: falta activar la API de Drive. «No se concedió el permiso de Google Drive»: vuelve a conectar y marca la casilla. En Logs busca `google.` (`google.createFileFailed`, `google.shareFailed`, `google.callbackError`). Con la aplicación en **Testing**, el permiso caduca a los 7 días.

### 6.3 Rama `stable` y «Mover stable»

**Necesitas:** permisos de mantenedor en el repositorio y el secreto `STABLE_PUSH_TOKEN` (pasos en `docs/handoff/PUBLICAR.md`, «Cerrar una versión paso a paso»).

1. Publica una versión (**Actions → Release**) y espera a que termine.
2. Mira el job **Rama stable** y comprueba que la rama `stable` apunta al commit de la etiqueta `vX.Y.Z` recién publicada.
3. Aunque haya ido bien, lanza una vez **Actions → Mover stable → Run workflow** (rama `main`).

**Qué debe pasar:** `stable` queda en la última versión publicada y nunca retrocede. **Mover stable** termina en verde y, si ya estaba al día, no cambia nada.

**Si falla:** el paso «Comprobar STABLE_PUSH_TOKEN» dice la causa (token caducado, sin acceso al repositorio o sin permiso de escritura). Regenera el token con **Contents** y **Workflows** en lectura y escritura, guárdalo en el secreto y vuelve a lanzar **Mover stable**. La imagen y la release ya están publicadas: no hay que repetirlas.

### 6.4 Railway despliega desde `stable`

**Necesitas:** tu proyecto de Railway.

1. En el servicio de Pizarro, **Settings → Source → Branch**: comprueba que es `stable`.
2. Sube un commit a `main` sin publicar versión y mira **Deployments**.
3. Publica una versión y vuelve a mirar.
4. En Pizarro, abre *Historial de versiones*.

**Qué debe pasar:** con el commit en `main` Railway **no** despliega; al publicar la versión, sí, y el historial muestra la versión nueva. El healthcheck `/api/health` responde.

**Si falla:** si `stable` no aparece en la lista de ramas, aún no se ha movido nunca (prueba 6.3). Si el despliegue falla, mira los logs del despliegue en Railway: Pizarro no ha llegado a arrancar y en sus Logs no habrá nada.

### 6.5 Copias de seguridad con destino externo

**Necesitas:** `BACKUP_KEY` definida y un destino: un bucket S3 compatible (Cloudflare R2, Backblaze B2, MinIO) con las variables `BACKUP_S3_*`, o una carpeta montada. Pasos: `docs/INSTALL.md`, sección 4.

1. Define las variables y despliega.
2. **Administración → Copias de seguridad**: pulsa **Crear copia ahora**.
3. En **Destino externo**, pulsa **Copiar ahora a destino externo**. Espera unos minutos y recarga.
4. Mira el bucket (o la carpeta).
5. Pulsa **Descargar** en una copia.

**Qué debe pasar:** la copia diaria y la copia a destino externo salen como **Correcta**. En el destino están el volcado cifrado, el manifiesto y los ficheros. **Descargar** pide tu contraseña (o un código de tu app) y baja la base de datos cifrada. Desaparece el aviso «Sin destino externo…».

**Si falla:** el estado sale **Con error** con el motivo. En Logs, categoría **sistema**, busca `backup` (`backup.failed`, `backup.externalFailed`). Lo habitual: endpoint, región o permisos de la clave del bucket.

### 6.6 Restauración de prueba

Una copia que no se ha restaurado nunca no cuenta como copia. Hazlo **en otra instalación o en una base de datos vacía**, nunca sobre la real.

**Necesitas:** la `BACKUP_KEY` guardada fuera del servidor y una base de datos vacía. Pasos: `docs/INSTALL.md`, sección 6.3.

1. En **Administración → Copias de seguridad**, mira **Prueba de restauración mensual**: debe decir cuándo se hizo la última y que fue correcta.
2. En la instalación de prueba, con `BACKUP_PAUSE=1`, lista las copias: `node dist/restore.mjs --list`.
3. Restaura la última del destino externo con sus ficheros: `node dist/restore.mjs s3:latest --files` (o `external:latest` con una carpeta montada, `BACKUP_EXTERNAL_DIR`).
4. Arranca, entra y abre un proyecto con adjuntos.

**Qué debe pasar:** entras con tu usuario de siempre, están los proyectos, las tareas y los adjuntos, y la verificación en dos pasos sigue funcionando (si conservaste `ENCRYPTION_KEY`).

**Si falla:** la herramienta dice si la copia está dañada o se hizo con otra `BACKUP_KEY`. Una copia de una versión más nueva que la imagen se rechaza: usa la misma versión o una posterior. En la instalación real, busca en Logs `backup.restoreTest`.

### 6.7 App instalada en Android y iPhone, con su icono

**Necesitas:** un Android con Chrome y un iPhone con Safari.

1. **Administración → Ajustes → Icono de la app**: elige un color que no sea el azul por defecto.
2. Android: abre Pizarro en Chrome y, en el menú lateral, pulsa **Instalar app**.
3. iPhone: abre Pizarro en **Safari** y pulsa *Compartir → Añadir a pantalla de inicio*.
4. Abre la app instalada en los dos.

**Qué debe pasar:** el icono de la pantalla de inicio tiene el **color elegido** y debajo el nombre de la organización (o «Pizarro»). La app abre a pantalla completa, sin barra del navegador, y mantiene la sesión. La pestaña del navegador también cambia de color al recargar.

**Si falla:** el icono puede tardar unos minutos en cambiar (recarga con Ctrl+F5 en el ordenador). En Android, la app ya instalada se actualiza sola al cabo de un tiempo; en iPhone hay que quitarla y volver a añadirla. Los errores de la app instalada quedan en Logs, aunque no haya sesión («(sin sesión)»).

### 6.8 Dos instalaciones en el mismo móvil

**Necesitas:** dos instalaciones de Pizarro (por ejemplo, la del trabajo y la personal), cada una con su color de icono y su nombre de organización.

1. Instala las dos en el mismo móvil como en la prueba 6.7.
2. Abre una, inicia sesión; abre la otra, inicia sesión.
3. Vuelve a la primera.

**Qué debe pasar:** hay **dos iconos distintos**, cada uno con su color y su nombre, y cada app abre su instalación con su propia sesión. Entrar en una no cierra la otra.

**Si falla:** si los dos iconos salen iguales, comprueba el color y el nombre de la organización en **Administración → Ajustes** de cada una, y reinstala la app (prueba 6.7).

### 6.9 Calendario suscrito en Google, Apple y Outlook

**Necesitas:** tareas con fecha límite asignadas a ti y una cuenta de cada calendario que uses. Para Google y Outlook en la web, tu `APP_URL` tiene que ser accesible desde Internet.

1. En **Calendario**, pulsa **Suscribirse** y después **Generar enlace de suscripción**.
2. Pulsa **Abrir en Google Calendar** y acepta.
3. Pulsa **Abrir en Apple Calendar** (en un Mac o un iPhone).
4. Para Outlook, pulsa **Copiar enlace** y pégalo en *Agregar calendario → Suscribirse desde la web*.
5. Cambia la fecha de una tarea y espera a la siguiente sincronización.
6. Pulsa **Regenerar enlace**.

**Qué debe pasar:** las fechas límite y los entregables aparecen como eventos de día completo, con el proyecto en el título y un enlace a la tarea. El cambio de fecha llega solo, pero tarda: esos programas consultan cada cierto tiempo (de una a varias horas; Google puede tardar más). Tras **Regenerar enlace**, el enlace anterior deja de funcionar.

**Si falla:** si el calendario externo no carga nada, abre el enlace copiado en una ventana privada: debe descargar un fichero de calendario. El enlace es secreto y nunca aparece en Logs.

### 6.10 Aviso de versión nueva

**Necesitas:** una instalación que no esté en la última versión publicada (y sin `UPDATE_CHECK=0`).

1. Publica una versión nueva (o espera a la siguiente).
2. Como administrador, abre **Administración**. La comprobación consulta GitHub como mucho cada 12 horas.
3. Pulsa **Ver novedades** y **Cómo actualizar**.
4. Actualiza la instalación y deja una pestaña de Pizarro abierta durante el despliegue.

**Qué debe pasar:** aparece el aviso de versión nueva, con un punto en el menú junto a **Administración**; **Ocultar este aviso** lo quita para esa versión. Tras actualizar, el aviso desaparece y la pestaña que estaba abierta se recarga sola al volver a ella (o muestra «Hay una versión nueva…»).

**Si falla:** el servidor necesita salida a Internet hacia GitHub. Si tras actualizar aparece «Algo ha fallado», usa **Recargar**; esos errores quedan en Logs.

## 7. Importar y exportar tareas

### 7.1 Exportar tareas e importarlas en otro proyecto

**Necesitas:** dos proyectos en tu instalación (mejor uno con tareas de verdad, con descripciones largas, etiquetas, subtareas y responsables); si puedes, una segunda instalación (por ejemplo, la del VPS de prueba).

1. En el tablero, marca con su casilla unas cuantas tarjetas (prueba también con muchas, cientos si las tienes). El botón de la cabecera pasa a **Exportar (N)**: pulsa **Descargar .json**.
2. Abre el otro proyecto, pulsa **Importar**, elige el fichero y mira la vista previa (columna a la que irá cada una y avisos). Pulsa **Importar N tareas**.
3. Pulsa **Ctrl+Z** (o el botón de deshacer) y comprueba que desaparecen todas.
4. Repite copiando en vez de descargar (**Exportar (N) → Copiar**) y pegando con **Ctrl+V** en el tablero del otro proyecto.
5. Si tienes una segunda instalación, importa allí el mismo fichero, con la app en el otro idioma (inglés/español).

**Qué debe pasar:** las tareas llegan con su título, descripción, tipo (también entre inglés y español), columna si existe con el mismo nombre, etiquetas (las que faltan se crean), subtareas y fecha. El responsable solo se asigna si existe una persona con ese nombre; el fichero nunca lleva emails. Tú eres el creador de las tareas importadas. Las dependencias con tareas de otro proyecto se ignoran. El deshacer quita también las etiquetas que creó.

**Si falla:** busca `tasks.importTasks` en Logs. Si sale «Error inesperado» con un fichero grande, apunta su tamaño.

### 7.2 Pegar una tarea en «Nueva tarea» y en otra tarea

**Necesitas:** un proyecto con alguna tarea completa.

1. Abre una tarea y pulsa **Copiar tarea** (o Ctrl+C sin texto seleccionado).
2. Abre **Nueva tarea** (el cursor queda en el título) y pulsa **Ctrl+V** sin escribir nada. Repite con el foco en un desplegable o tras hacer clic en una zona vacía del formulario.
3. Abre otra tarea y pulsa **Ctrl+V** fuera de un campo de texto; luego prueba **Importar tarea → Desde el portapapeles** y **Desde un fichero**.
4. En el móvil, abre el detalle de una tarea y usa **⋯ → Copiar tarea / Importar**.

**Qué debe pasar:** en «Nueva tarea» se rellena el formulario (título, descripción idéntica, tipo, columna, etiquetas que existan, color, enlace…) y avisa de lo que no admite; en otra tarea se sustituyen sus campos con un solo deshacer. Si el portapapeles tiene otra cosa (texto normal), Ctrl+V pega como siempre.

**Si falla:** anota en qué campo estaba el cursor y qué navegador usas.

### 7.3 Importar desde otras herramientas

**Necesitas:** exportaciones reales (las de prueba usan formatos sacados de la documentación de cada herramienta; hay que confirmarlos con ficheros de verdad).

1. **Trello:** exporta el JSON de un tablero (menú del tablero → Imprimir, exportar y compartir → Exportar como JSON) con listas, etiquetas con y sin nombre, checklists, fechas, miembros, tarjetas archivadas, comentarios y un adjunto. Importa en un proyecto con alguna columna del mismo nombre. Repite con un tablero grande (más de 5 MB) y con el `.json` de una sola tarjeta (abre la tarjeta y añade `.json` a la dirección; prueba también con `?list=true`).
2. **Jira:** el CSV exportado con todos los campos (varias columnas «Labels», «Parent summary», «Due date») y, si puedes, el JSON de `/rest/api/3/issue/CLAVE`.
3. **GitHub:** `gh issue list --state all --json title,body,labels,state,assignees,url` (o la API). Las cerradas y las pull requests no deben importarse.
4. **Asana:** el CSV del proyecto y, si puedes, el JSON de la API.
5. **Linear, Notion, ClickUp, Todoist, GitHub Projects:** el CSV de cada uno.
6. **Planner y Monday:** guarda el Excel como CSV (prueba «CSV UTF-8» y «CSV delimitado por comas») e impórtalo.
7. Repite alguno con la app en inglés y en el móvil.

**Qué debe pasar:** la vista previa dice «Formato detectado: …» con la herramienta correcta; títulos, descripciones, estados (pasan a columnas del mismo nombre), etiquetas, fechas (sin desfases de un día) y subtareas salen bien; lo que no se trae (archivadas, comentarios, adjuntos subidos) se avisa.

**Si falla:** guarda el fichero de prueba (sin datos personales, o con datos inventados) y anota la herramienta y la fecha de la exportación: así se puede ajustar el lector.

## 8. Novedades de la v1.59.0

### 8.1 Copiar con Ctrl al panel de tareas fijas

**Necesitas:** un proyecto con columna *Siguiente salto a producción* (y, si puedes, una de *Plan de trabajo para IA*).

1. Abre el panel **Siempre en la release** con 3 o 4 tareas fijas y pocas tarjetas en la columna: no debe salir barra de desplazamiento en la lista si las tarjetas caben.
2. Arrastra una tarjeta de otra columna y suéltala **con Ctrl** (⌥ en Mac) sobre el panel abierto. Repite sobre el panel cerrado (se abre al mantenerla encima) y sobre «Siempre en el plan».
3. Arrastra varias veces seguidas, rápido, entre la lista de la columna y el panel, con y sin Ctrl.
4. Ctrl/⌘+Z tras la copia.

**Qué debe pasar:** la copia aparece al momento dentro del panel y queda como fija (con la misma cadencia si la original lo era); la original no se mueve; un solo deshacer la quita. Nunca sale «Algo ha fallado».

**Si falla:** anota exactamente qué arrastre hacías justo antes (y si el panel estaba abierto) y mira *Administración → Logs* (categoría *client*).

### 8.2 Subidas con dos personas a la vez

**Necesitas:** dos personas con la app abierta (dos navegadores valen) y varios archivos grandes (10–20 MB).

1. Con solo una persona conectada, adjunta 3 archivos a la vez a una tarea.
2. Con las dos conectadas, la primera adjunta 3 archivos a la vez y la segunda, mientras tanto, adjunta uno.
3. Con una subida grande en curso, importa unas tareas en JSON pequeñas.

**Qué debe pasar:** sola, los 3 suben a la vez; con dos personas, los de la primera van de uno en uno, sin errores ni repeticiones, y el de la segunda entra sin esperar; la importación pequeña no espera.

### 8.3 Detalle de tarea compacto

1. Abre una tarea en un portátil (1280×720 o similar) en un proyecto con *Fecha de inicio* activada: la columna de campos debe caber sin desplazarse.
2. En un proyecto con muchos tipos y etiquetas, en una pantalla ancha: la columna se ensancha.
3. En el móvil, comprueba que se puede quitar la fecha límite con la ✕ junto a su rótulo.

### 8.4 Jira con cabeceras en español

Exporta un CSV de Jira con la interfaz en español que incluya incidencias resueltas y sin resolver. **Qué debe pasar:** «Formato detectado: Jira», las resueltas no se importan y se avisa de cuántas son.

## 9. Novedades de la v1.60.0

### 9.1 Presencia en vivo y recarga

**Necesitas:** dos personas (dos navegadores) en el mismo tablero de tu instalación en Railway.

1. B abre una tarea; en el tablero de A, la tarjeta muestra la burbuja de B al momento. B la cierra: desaparece en un segundo. Repite abriendo y cerrando muy deprisa.
2. B cierra la pestaña o cierra sesión: deja de salir en «Quién está» enseguida.
3. Deja el tablero abierto 20 minutos sin tocar nada y mira en *Administración → Logs* que no hay visitas cada 2 minutos.

**Qué debe pasar:** todo al momento, sin burbujas que se queden.

### 9.2 Error de hidratación (Cloudflare)

Abre *Mi perfil* y *Administración → Usuarios* con la consola del navegador abierta y mira *Administración → Logs* (categoría *client*): no debe aparecer «Minified React error #418». Si usas Cloudflare, comprueba en su panel *Scrape Shield → Email Address Obfuscation* y desactívalo.

### 9.3 Descargas ZIP de adjuntos

En *Releases*, abre una release con adjuntos y pulsa **Descargar adjuntos**: la descarga la hace el navegador, con su barra de progreso. Prueba también **Descargar adjuntos** en *Generar release* y en un plan de trabajo con varios paquetes. Cancela una a mitad: sale el aviso «No se pudieron descargar los adjuntos».

### 9.4 Móvil

1. Abre el tablero en el móvil: abre la última columna que viste; la lupa abre el buscador con el teclado; al buscar, salta a la columna con resultados.
2. Calendario: abre en hoy (o en el aviso de vencidas, con «Ir a hoy»).
3. *Administración → Usuarios*: las acciones de cada persona en «⋯».
4. Con la app instalada, Pizarro en *Oscuro* y el móvil en claro: la barra de estado sale oscura.

### 9.5 Informe semanal y cambio de email

1. En *Ajustes del proyecto → Informes*, elige destinatario por nombre. Con una cuenta de miembro, mira que una dirección externa puesta por un administrador sale enmascarada.
2. Cambia el email de la persona destinataria: el informe le sigue llegando a la nueva dirección.

## 10. Novedades de la v1.61.0

### 10.1 Compartir con Pizarro (móvil)

**Necesitas:** la app instalada en un Android (o Chrome/Edge en el ordenador) con la versión nueva (si ya estaba instalada, ábrela una vez para que se actualice el manifiesto).

1. Desde la galería, *Compartir → Pizarro* con una o dos fotos; desde el navegador, comparte un enlace; desde una app de notas, un texto.
2. Cambia el proyecto en el selector antes de *Crear tarea*.
3. Repite sin sesión iniciada.

**Qué debe pasar:** se abre *Nueva tarea* con el texto, el enlace y los archivos; al crear vas al tablero del proyecto elegido. Sin sesión, pide entrar y conserva los textos (los archivos hay que volver a compartirlos).

### 10.2 Plantillas de serie

Crea un proyecto con *Mantenimiento e instalaciones*, *Ventas* y alguna revisada (*Negocio*, *Reformas y obras*, *Tareas familiares*) y úsalo un rato como lo usarías en real. Anota columnas, tipos o etiquetas que sobren o falten.

### 10.3 Cabecera, menú de columna y Nueva tarea

1. En el ordenador, cambia de proyecto desde la barra lateral (también con Alt+P); el informe PDF está en el menú lateral.
2. En el menú ⋯ de una columna, *Rol de la columna ›*.
3. Crea una tarea con un tipo y abre otra vez *Nueva tarea*: propone ese tipo, con su título y subtareas si los tiene.

### 10.4 Móvil

Los avisos salen abajo; abre una tarea archivada para leerla; en el detalle, *Deshacer todo* (antes *Descartar cambios*; *Deshacer* en pantallas estrechas) pregunta antes; *Editar* en tus comentarios.

### 10.5 Administración

*Administración → Integraciones*: email, Google, Telegram y WhatsApp siguen configurados como estaban. Abre `/robots.txt` de tu instalación: debe decir `Disallow: /`.

## 11. Novedades de la v1.62.0

### 11.1 Railway: arranque con la base de datos parada

1. En Railway, reinicia a la vez el servicio de PostgreSQL y el de Pizarro (o detén Postgres un minuto y reinicia Pizarro).
2. Mira los logs del despliegue de Pizarro.

**Qué debe pasar:** salen avisos de espera («PostgreSQL aún no responde… Se reintenta cada 3 s») y, en cuanto la base responde, Pizarro arranca solo, sin quedarse en «Crashed». Un despliegue normal no debe tardar más que antes.

### 11.2 Servidor propio: actualizar

1. Actualiza con el mismo comando de instalación (`get.sh`).
2. Comprueba que en la salida se descargan las imágenes de Pizarro, Caddy y PostgreSQL, y que el mensaje final es el de actualización (no «crea el primer administrador»).
3. `docker compose exec app sh -c 'echo "[$POSTGRES_PASSWORD]"'` (en `/opt/pizarro/deploy`) debe mostrar `[]`.
4. Abre `deploy/recovery-kit.txt`: lleva las cuatro claves y los pasos de la guía de la web.

### 11.3 Releases y Documentación

1. En *Releases*, abre una release: *Borrar adjuntos* y *Borrar release* están en el botón ⋯ al final de la fila Copiar/.md/.txt.
2. En *Documentación*, cada fila tiene ⋯ con *Descargar* y *Enviar a la papelera*.
3. Genera un PDF grande (programa del curso, lista consolidada o resumen para el cliente con muchas tareas): debe salir en segundos y verse igual que antes.

### 11.4 Varios

- Con el móvil en modo oscuro, los textos en rojo (Borrar…) y los enlaces de color se leen bien.
- Cambia el día del informe semanal a otro posterior de la misma semana tras un envío: si han pasado 3 días o más, llega.
- Cierra sesión y abre `/login?next=/.//example.com`: tras entrar, debes quedarte en Pizarro.

## 12. Novedades de la v1.63.0

### 12.1 Miembros e invitaciones (con email configurado)

1. En *Ajustes del proyecto → General*, añade a un administrador como miembro: sale con la marca «admin».
2. Añade a una persona que ya tiene cuenta: debe recibir «… te ha añadido al proyecto «X»» con el botón *Abrir el tablero*. Quítala y vuelve a añadirla: no recibe un segundo email ese día.
3. *Invitar por email* a una dirección tuya sin cuenta: llega la invitación al proyecto; al elegir la contraseña entras directamente en el tablero.
4. *Copiar enlace* tras añadir o invitar: pégalo en otro navegador y comprueba que lleva al sitio correcto.

### 12.2 Móvil (en el teléfono)

- Todas las columnas llegan hasta abajo, también «Siguiente salto» con su panel «Siempre en la release».
- En una columna larga no hay barra de desplazamiento fija a la derecha.
- Dicta una tarea larga sin tocar la pantalla: la pantalla no se apaga y el dictado no se corta.
- En *Documentación*, sube una foto de la cámara (12–48 MP): se ve su vista previa.

### 12.3 Servidor propio (VPS)

1. Antes de actualizar: `docker run --rm -v $PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro -e DOMAIN=:80 caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile` (en la carpeta del repositorio de la versión nueva) debe decir «Valid configuration».
2. Actualiza con `curl … /pizarro/stable/deploy/get.sh | sh`. Tras actualizar, `docker compose logs caddy` muestra peticiones sin la ruta.
3. Si usas `SMTP_*` en el `.env` con un servidor que no es local y un puerto distinto de 465: envía un email de prueba. Si falla por STARTTLS, el diagnóstico lo avisa (`smtp_starttls_required`).

### 12.4 Emails

- El informe semanal a una persona que usa Pizarro en inglés llega en inglés, con el nombre de la organización y quién lo configuró.
- Los emails llevan el pie «No respondas a este email…» y, si el remitente no tiene nombre, el de la organización.
- El aviso de nuevo inicio de sesión muestra la hora con la zona (por ejemplo «(CET)»).

### 12.5 Publicar la versión

- En la GitHub Release de la v1.63.0 deben aparecer adjuntos `MANUAL.pdf` y `PRUEBAS.pdf`, y el enlace «Manual en PDF» de getpizarro.com debe descargarlo.

## 13. Novedades de la v1.64.0

### 13.1 Railway desde cero (proyecto de prueba)

1. Sigue la guía de getpizarro.com (*Instalar → Railway*) en un proyecto nuevo: dominio y volumen primero, variables con **Generar mis variables** (sin `APP_URL`) y un solo **Deploy**.
2. Qué debe pasar: el servicio no sale *Active* hasta que Pizarro está listo; al final del log aparece `PIZARRO ESTÁ SIN CONFIGURAR` con el código y la dirección `https://…up.railway.app/setup` (no `localhost`). *Administración → Ajustes → Instalación* dice que la dirección sale de Railway.
3. En *Settings → Deploy* del servicio, comprueba que *Healthcheck Path* es `/api/health` con *Healthcheck Timeout* `600` (se pone a mano: paso 7 de la guía de Railway de getpizarro.com) y que el log de construcción del despliegue trae `Starting Healthcheck` con `Path: /api/health`.
4. Si falla: *Logs*, busca `appUrl` y `migrate`; la línea «Base de datos al día (migraciones: … s; espera a PostgreSQL: … s)» dice en qué se fue el tiempo. Desde la v1.71, si no había migraciones nuevas, la línea es «Base de datos al día: N migraciones aplicadas, sin lanzar Prisma».

### 13.2 Copias de seguridad en R2 con bloqueo de retención

1. En tu instalación, *Administración → Copias de seguridad*: si sale *Omitida: sin destino externo*, faltan las variables `BACKUP_S3_*` en el servicio (en tu Railway parece que desaparecieron hacia el 18-11: la última copia del bucket es de ese día). Vuelve a ponerlas y despliega.
2. En Cloudflare, bucket de Pizarro → *Settings → Bucket Lock Rules*: regla con el prefijo de las copias (`pizarro/pizarro-backup-` si usas `BACKUP_S3_PREFIX=pizarro`) a 31 días y, si el espacio lo permite, otra para `pizarro/files/` (indefinida o 180 días).
3. Pulsa *Copiar ahora a destino externo*: debe salir *Correcta*. A partir del día 15, la página puede decir «N objetos retenidos por el bloqueo del bucket»: es lo esperado, no un error.

### 13.3 Emails

- Un aviso de comentario por email presenta el texto como «Ana ha escrito:» seguido de la cita.
- Al pie de los avisos, del resumen diario y del informe semanal sale «Dejar de recibir estos emails»: ábrelo (no da de baja), pulsa *Darme de baja* y comprueba que la casilla correspondiente de *Mi perfil → Avisos* queda desmarcada. En Gmail (con `APP_URL` en https) aparece además «Cancelar suscripción» junto al remitente.
- Con la casilla «Email con los cambios de fecha límite y los recordatorios de «Esperando»» marcada, llegan los recordatorios de una tarea que lleva días en «Esperando».
- El informe semanal de un proyecto grande muestra como mucho 15 tareas por listado con «… y N más».

### 13.4 Cuentas en el mismo navegador

- Entra con dos cuentas, una tras otra, en el mismo navegador marcando «Recordar este dispositivo»: ninguna recibe el aviso de nuevo inicio de sesión al volver a entrar ni vuelve a pedir el segundo factor.
- Invita desde un proyecto con la app en inglés: el email llega en inglés y la persona sale como «Invitación pendiente» hasta que elige su contraseña.

### 13.5 Cloudflare

- Con la ofuscación de emails activada en la zona, abre *Mi perfil* o *Administración → Usuarios* y mira el código fuente: no debe aparecer `__cf_email__` ni `email-decode.min.js`.

### 13.6 Varias pestañas y tablero grande

- Con el mismo tablero abierto en dos navegadores, mueve, edita y archiva tarjetas en uno: el otro las cambia en uno o dos segundos sin recargar entero (la búsqueda y la selección se mantienen).
- En un tablero con cientos de tarjetas por columna, el móvil abre el tablero antes y nada salta al cargar.

### 13.7 Publicar la versión

- En la GitHub Release de la v1.64.0 deben aparecer `MANUAL.pdf` y `PRUEBAS.pdf`, y la rama `stable` debe quedar en el commit de la versión (Railway despliega solo).

## 14. Novedades de la v1.65.0

### 14.1 Plantillas tras actualizar (tu instalación)

1. *Administración → Tipos y plantillas → Plantillas*: deben quedar las 6 de serie (*Vibecoding*, *Trabajo y clientes*, *Casa y familia*, *Eventos y viajes*, *Estudios y aprendizaje*, *Curso o charla*) y, como **propias**, solo las antiguas que hubieras modificado.
2. *Nuevo proyecto* → *Casa y familia* con **Con tarjetas de ejemplo**: se abre el tablero con unas pocas tarjetas «Ejemplo» en columnas que existen.
3. Tus proyectos ya creados no cambian.
4. Si falla: *Logs*, busca `boot` (la línea de plantillas retiradas).

### 14.2 Informar de un error (instalación oficial: tu Railway)

1. Junto a *Cerrar sesión* aparece el bicho. Con la última versión, se abre el diálogo; marca la captura: se ve la página sin el diálogo.
2. Con el envío de emails configurado, «Enviar» lo manda en privado a `feedback@getpizarro.com` (`FEEDBACK_EMAIL`): envía uno de prueba y comprueba que llega con la captura adjunta (la dirección tiene que existir y reenviar a tu buzón).
3. En una instalación sin envío de emails: «Enviar por email» abre tu programa de correo con el asunto, los datos técnicos y el texto para `feedback@getpizarro.com`; con captura, «Descargar la captura» para adjuntarla a mano. «o publicarlo en GitHub» abre el formulario público con lo escrito.

### 14.3 Avisos y usuarios

- *Mi perfil → Avisos*: una sola tarjeta de email con un solo «Guardar» (desde la v1.79.1; antes «Guardar avisos»).
- Sin email configurado: en los miembros del proyecto, una invitación pendiente muestra «Generar enlace de invitación nuevo» con confirmación.
- *Administración → Usuarios*: «N usuarios activos» sin «de 10» (salvo que tengas `MAX_USERS`).

### 14.4 Calendario en una tableta (iPad con Safari)

- Desliza el dedo sobre una franja de entregable: la página se desplaza y la fecha no cambia.
- Mantén el dedo hasta que la franja se marque y arrástrala: cambia de fecha.

### 14.5 Copias en R2 con el bloqueo puesto

- A partir del día 15 desde que creaste la regla, *Administración → Copias de seguridad* puede decir «N objetos retenidos por el bloqueo del bucket» en el destino externo: es lo esperado, no un error. La copia sigue saliendo *Correcta*.

## 15. Novedades de la v1.66.0

### 15.1 Antes de publicar: la dirección de los informes

- `feedback@getpizarro.com` debe existir y reenviar a tu buzón (prompt 1 de `docs/PRUEBAS-CHROME.md`). Envía un email de prueba a esa dirección desde otro correo y comprueba que llega. Si no existe, los informes de las instalaciones con email rebotarán.

### 15.2 Railway sin `railway.json` (tus dos proyectos)

1. *Settings → Deploy*: *Healthcheck Path* `/api/health`, *Healthcheck Timeout* `600` (el campo aparece al rellenar *Healthcheck Path*; no hace falta `RAILWAY_HEALTHCHECK_TIMEOUT_SEC`), *Restart Policy* «On Failure», una réplica (con el volumen, Railway no deja subirlas; prompt 3 de `docs/PRUEBAS-CHROME.md`).
2. Al desplegar, el log de construcción (*Build Logs* del despliegue, no *Deploy Logs*) termina con «Starting Healthcheck», «Path: /api/health», «Retry window: 10m0s» y «Healthcheck succeeded!».

### 15.3 Informar de un error (tu Railway, instalación oficial)

- Con email configurado: «Enviar» con una captura; debe llegarte a tu buzón por el reenvío de `feedback@`.
- Con el teclado, el resaltado de «Tipo» rodea toda la opción; el texto de GitHub es un solo párrafo.

### 15.4 Usuarios sin email (instalación de prueba)

1. *Administración → Usuarios → Nuevo usuario*: no pide contraseña; al crear sale el enlace de invitación con «Copiar». Pulsa Atrás: solo se cierra el diálogo.
2. Abre el enlace en una ventana de incógnito, elige contraseña y entra.
3. *Forzar cambio de contraseña* sobre alguien con la invitación pendiente: el enlace de invitación anterior deja de valer.

### 15.5 Render o Fly.io (opcional, solo si quieres probar las guías nuevas)

- Sigue la guía de `getpizarro.com/instalar` (Render: botón *Deploy to Render*, plan de pago; Fly.io: `flyctl`). Al terminar, `/setup` debe abrir con la dirección pública correcta, y en *Administración → Logs* tu IP real (no la de la plataforma).
- Borra después el servicio, el disco y la base para no pagar de más.

### 15.6 En el móvil (teléfono real)

- Doble clic (doble toque) en una descripción larga: el editor se abre sin mover el texto.
- «@» en un comentario con el teclado abierto: la lista no queda tapada ni cortada.
- Menú → «+ Nuevo proyecto»: el menú se cierra y se escribe el nombre a la primera.

## 16. Novedades de la v1.67.0

### 16.1 Columna «Asignación a persona» (instalación de prueba, también en el móvil)

1. Menú de una columna → *Rol de la columna* → *Asignación a persona*: elige persona y «Vence en 3 días».
2. Crea una tarea en la columna (sin fecha): queda asignada y vence en 3 días. Arrastra otra con fecha: se asigna y conserva su fecha. Ctrl+Z la devuelve como estaba.
3. Arrastra varias a la vez: la persona recibe un solo aviso.
4. Cambia la persona: pide confirmación y reasigna todas. Cambia solo el plazo: no reasigna nada.
5. *Descargar plan (PDF)* (antes «Generar plan»): el PDF agrupa en Vencidas, Hoy, Esta semana, Este mes, Más adelante y Sin fecha (en inglés, la semana empieza en domingo).
6. Con la columna configurada, abre el tablero en otra pestaña: los cambios de responsable y fecha llegan sin recargar.

### 16.2 Copias y Docker

- Tu Railway: *Administración → Copias de seguridad* sigue saliendo *Correcta* cada día (la comprobación de espacio no debe bloquearla).
- Servidor propio con Docker (si tienes uno): tras actualizar, el diagnóstico avisa si `deploy/.env` aún tiene `APP_HEAP_MB` (ya no se usa) y la memoria la fija `APP_MEM_LIMIT`.

### 16.3 Logs en inglés y plantillas propias

- Con la interfaz en inglés, los mensajes nuevos de *Logs* salen en inglés (también el CSV).
- Un miembro (no administrador) ve las plantillas propias en *Nuevo proyecto* y en *Aplicar plantilla* de sus proyectos privados.

## 17. Novedades de la v1.68.0

### 17.1 Descargas de las columnas (instalación de prueba; también en el móvil)

1. Columna *Asignación a persona*: **Descargar plan (PDF)** (antes «Generar plan») está bajo la cabecera. Al pulsarlo se descarga el PDF (sin abrir otra pestaña), sale el aviso «Plan de <persona> descargado» y, mientras se genera, el botón sale ocupado y un segundo clic no hace nada. Cada tarea lleva sus etiquetas y un resumen de la descripción sin los apartados vacíos de su tipo.
2. Columna *Planificación semanal*: **PDF de la semana** (por día y por persona) se descarga igual. Lo mismo el **PDF** de *Ver lista* en una *Lista consolidada*.
3. En el iPhone y en Android: comprueba que el PDF llega a *Descargas* (o al visor del sistema) y se puede abrir.

### 17.2 Tipo por defecto y roles retirados (tu instalación, tras actualizar)

1. En un proyecto que tuviera una columna con rol *Agenda* o *Entrega al cliente*: tras actualizar, la columna sigue con su nombre y sus tarjetas, y *Rol de la columna* dice *Sin rol*. Esos dos roles ya no salen en la lista. Si usabas el `.ics` de la Agenda, suscríbete desde *Calendario → Suscribirse*.
2. Menú «⋯» de una columna → **Tipo por defecto…** → elige un tipo. El «+» de esa columna abre *Nueva tarea* con ese tipo (y su título automático). Con *Ninguno*, vuelve el último tipo que usaste.
3. Exporta ese proyecto e impórtalo: la columna conserva su tipo por defecto.

### 17.3 Prefijos de tipo (proyecto *Casa y familia*)

- Crea una tarea «Pan» de tipo *Compras* (sale «Comprar Pan») y cambia a *Papeleo*, *Casa* y otra vez *Compras*: en cada cambio el título lleva solo el prefijo del tipo actual (o ninguno con *Casa*), sin acumularse.
- Una tarea de *Casa* titulada «Comprar regalo de Ana» pasada a *Cita*: queda «Cita: Comprar regalo de Ana».

### 17.4 Informe semanal con un destinatario rechazado (solo si tienes SMTP configurado)

1. Configura el informe semanal de un proyecto de prueba a «Otra dirección…» con un buzón que no exista en tu propio dominio (`no-existe@` y tu dominio) para dentro de unos minutos.
2. A la hora: en *Logs* (busca `scheduledRejected`) queda un error con el rechazo del servidor de correo, y en la hora siguiente no se reintenta (`report.scheduledFailed` sería un fallo de la configuración del correo, que sí se reintenta cada hora). Vuelve a poner un destinatario real.

### 17.5 Usuarios y miembros

- *Administración → Usuarios*, con alguien con la invitación pendiente: la cabecera dice «N activos · 1 invitación pendiente». En su fila no aparece *Forzar cambio de contraseña*; al pasar el ratón por los botones de icono sale su descripción.
- *Ajustes del proyecto → General* de un proyecto de equipo: la lista se llama **Miembros**. Añade a esa persona pendiente: como administrador ves hasta cuándo vale su invitación y **Generar enlace de invitación nuevo**.

### 17.6 Logs en inglés

1. *Mi perfil → English*. Cambia el tema y el idioma: en *Administration → Logs* las filas dicen qué cambió.
2. Cambia el rol de una columna: la fila dice de qué rol a qué rol.
3. Reinicia el servicio (Railway → *Restart*) y vuelve a *Logs*: el apagado y el arranque salen en inglés. Vuelve a español.

## 18. Novedades de la v1.69.0

### 18.1 Botones encima del fondo de un diálogo (ordenador)

1. Abre una tarea: el botón de informar de un error (pie del menú, junto a *Cerrar sesión*) se ve entero por encima del fondo oscurecido. Púlsalo: se abre su diálogo sin cerrar la tarea. Ciérralo.
2. Con la tarea abierta, pulsa el «+» flotante (*Nueva tarea*): se abre otra al lado. Con las dos abiertas, el «+» sigue visible entero, no abre una tercera y al pasar el ratón dice «Ya hay dos tareas abiertas».
3. Cambia la descripción de una y ciérrala: mientras sale «Cambios sin guardar», esos botones y *Deshacer* no se ven. Cancela.

### 18.2 Historial de versiones

- Salen las 10 versiones más recientes; **Ver más** carga las anteriores.
- Busca una palabra de una versión antigua: la primera vez avisa «Buscando en todas las versiones…» y la encuentra.
- Abre `https://pizarro.example.com/changelog#v1.60.0`: baja a esa versión aunque no esté entre las 10 primeras.

### 18.3 Mis tareas

- Ya no hay filtros. Con tareas en varios grupos, arriba sale una línea como «Vencidas 2 · Hoy 1 · …» (solo los grupos con tareas); cada enlace baja a su grupo. Con un solo grupo, la línea no sale.
- Una dirección antigua `/my-tasks?filter=overdue` lleva a */my-tasks*.

### 18.4 Cambiar de tipo en el detalle (instalación de prueba, proyecto *Casa y familia*)

1. Crea una tarea de un tipo con subtareas predefinidas. Marca una, renombra otra y añade una a mano.
2. Ábrela y cámbiala a otro tipo con subtareas: las tres que tocaste se quedan, las demás del tipo anterior se sustituyen por las del nuevo, y el aviso dice lo que ha cambiado (desde la v1.70, «Tipo cambiado: 3 subtareas añadidas, 2 quitadas…»; si solo cambia el tipo, no hay aviso).
3. Pulsa **Deshacer** en el aviso: vuelven el tipo, el título, la descripción y las subtareas de antes.

### 18.5 Tipo por defecto en plantillas y en «Varias tareas»

1. *Administración → Tipos y plantillas → Plantillas*: **Crear desde un proyecto…** con una columna que tenga *Tipo por defecto*: en el editor, esa columna lo trae en su selector. Renombra el tipo en el editor: la columna sigue con él. Guarda.
2. Crea un proyecto con esa plantilla: la columna tiene el tipo por defecto (menú «⋯» → «Tipo por defecto: …»). Prueba también *Aplicar plantilla…* en otro proyecto y deshazlo: el tipo por defecto vuelve a como estaba.
3. **Varias tareas** eligiendo esa columna: el tipo para todas empieza con el de la columna.

### 18.6 Logs buscando en inglés

- *Mi perfil → English*, haz algo (cambia el tema) y en *Administration → Logs* busca una palabra en inglés del mensaje («theme»): lo encuentra. Los registros anteriores a la v1.69 se siguen encontrando por su texto en español. Vuelve a español.

### 18.7 Reenviar invitación desde Ajustes del proyecto (con email configurado)

1. Invita a una persona de prueba a un proyecto y no aceptes la invitación.
2. En otro proyecto, *Ajustes del proyecto → General → Miembros*, añádela: en su fila sale **Reenviar invitación**. Púlsalo: llega un email nuevo; el enlace lleva a ese proyecto y el del primer email ya no vale.

### 18.8 Informe semanal rechazado (solo si tienes SMTP configurado)

- Repite 17.4 con una dirección que no exista. Además del error en *Logs*, quien configuró el informe recibe el email «No se ha podido enviar el informe semanal de «…»» (como mucho uno por semana). Vuelve a poner un destinatario real.

### 18.9 WhatsApp con el token caducado (solo si lo usas)

- Si el token de Meta caduca o lo revocas, *Administración → Integraciones → WhatsApp* muestra el último error, como Telegram. Pega un token nuevo, guarda y pulsa **Probar**: el aviso de prueba debe llegar.

## 19. Novedades de la v1.70.0

### 19.1 Railway: margen para el apagado (tu instalación y la de prueba)

1. En el servicio de Pizarro, *Variables*: añade `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15` y despliega. Si además activaste *Teardown* en *Settings → Deploy*, deja *Overlap* en 0.
2. Con el despliegue nuevo en marcha, sube un adjunto grande y, mientras sube, pulsa **Redeploy**.

**Qué debe pasar:** el adjunto se sube entero o el navegador dice que ha fallado y lo puedes repetir; no queda un adjunto roto. En los *Deploy Logs* del despliegue viejo, el apagado termina en unos segundos (como mucho 14) y en *Administración → Logs* (busca `system.shutdown`) no aparecen conexiones ni envíos pendientes.

**Si falla:** comprueba que la variable está en el servicio de Pizarro (si la tienes como *Shared Variable*, en el servicio tiene que estar `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=${{shared.RAILWAY_DEPLOYMENT_DRAINING_SECONDS}}`: una compartida no llega sola) y que el despliegue es posterior a añadirla. Sin la variable, Pizarro espera solo 5 segundos.

### 19.2 WhatsApp: tope de la prueba (solo si lo usas; cada prueba son dos mensajes de pago)

- No hace falta gastar 10 pruebas: comprueba solo que **Probar** sigue funcionando (llegan los dos WhatsApp). Si alguna vez pasas de 10 pruebas en un día al mismo número, sale «Has llegado al máximo de mensajes de WhatsApp de prueba por hoy. Vuelve a intentarlo mañana.».

### 19.3 Informe semanal tras un despliegue (solo si tienes SMTP configurado)

- Programa un informe semanal para dentro de unos minutos y despliega justo a esa hora (o reinicia el servicio): el informe llega igual, aunque sea un poco más tarde, y no llega dos veces. En *Logs*, busca `report.scheduledSent`.

### 19.4 Mi perfil y Administración (tu instalación)

1. *Administración → Usuarios → Editar* en tu propia fila: el email sale bloqueado con «Tu propio email se cambia en «Mi perfil».». En otra persona, sí se puede cambiar.
2. En otro navegador entra con tu cuenta marcando **Recordar este dispositivo 14 días**. Vuelve al primero, *Mi perfil → Cuenta → Sesiones* y **cierra las demás**. En el segundo navegador, al volver a entrar, te pide otra vez la verificación en dos pasos.
3. *Mi perfil → Preferencias → Orden de los proyectos*: **Alfabético** ordena el selector de la barra lateral y la página de inicio por nombre; **Usados recientemente** pone arriba el último tablero que abriste (se ve al recargar).

### 19.5 Logs: emails en los accesos fallidos (tu instalación)

1. En una ventana privada, intenta entrar con un email que no tiene cuenta: en *Logs* sale enmascarado («a***@…») y se encuentra buscando el dominio.
2. Con *Acceso con Google*, entra con una cuenta de Google que no tiene cuenta en Pizarro: el email sale también enmascarado.
3. Con la persona de prueba, falla la contraseña hasta que salga el bloqueo por intentos: la fila «Inicio de sesión bloqueado por demasiados intentos» muestra su email entero y su usuario. Restablece después su contraseña o espera 15 minutos.
4. **Periodo → Personalizado…**: elige *Desde* y *Hasta*; la lista y **Descargar CSV** muestran lo mismo.

### 19.6 Columnas y detalle en el móvil (teléfono real)

- En el menú «⋯» de una columna, *Mover a la izquierda* y *Mover a la derecha* la cambian de sitio y las pestañas lo reflejan.
- En el detalle de una tarea, el botón del pie dice **Deshacer** (en el ordenador, **Deshacer todo**); tras cambiar algo, pregunta «¿Deshacer todos los cambios?».
- En un proyecto *Casa y familia* con dos personas, *Nueva columna → Organizar por personas* crea una columna por persona; al mover una tarjeta a una de ellas (con *Mover a…*) sale «Asignada a … » con **Deshacer**.

## 20. Novedades de la v1.71.0

### 20.1 Arranque sin Prisma (tu instalación y la de prueba)

1. Despliega la v1.71.0 (trae una versión sin migraciones nuevas respecto a la v1.70.0).
2. En los *Deploy Logs* del arranque busca `[start]`.

**Qué debe pasar:** «Base de datos al día: N migraciones aplicadas, sin lanzar Prisma (comprobación: 0,… s)». En la siguiente versión que traiga una migración, la línea será «Aplicando migraciones (1 pendiente: …)…».

**Si falla:** si sale «Aplicando migraciones (… quedó a medias o falló)», hay una migración rota de antes: mira «Problemas al desplegar» en la guía de instalación. No es un fallo del arranque nuevo, que ante cualquier duda hace lo de siempre.

### 20.2 Railway sin margen de apagado (solo si alguna instalación no tiene la variable)

- En una instalación de Railway sin `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`, el log del arranque dice «[boot] Aviso: Falta RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15…» y *Administración → Ajustes → Descargar diagnóstico* lo lista en `warnings` (`railway_no_draining`). Con la variable puesta, no sale.

### 20.3 «¿Olvidaste tu contraseña?» y códigos por email (con SMTP configurado)

1. Desde tu navegador de siempre, pide «¿Olvidaste tu contraseña?» para tu cuenta: llega el email (desde un dispositivo conocido no hay tope diario).
2. En una ventana privada (navegador desconocido), pídelo seis veces para la cuenta de prueba, dejando más de 5 minutos entre una y otra o desde otra conexión: llegan 5; el sexto no llega y la pantalla dice lo mismo que siempre.
3. Con la verificación en dos pasos por email activada, entra desde una ventana privada: llega el código. (El tope de 10 por hora no hace falta gastarlo; si se pasa, la pantalla de verificación dice «Demasiados envíos. Espera unos minutos.».)

### 20.4 Organizar por personas en un proyecto de equipo (tu instalación)

1. En un proyecto **de equipo** creado con *Casa y familia*, con un miembro y tú como administrador, quita el proyecto de *Proyectos en los que trabajo*.
2. *Añadir columna → Organizar por personas*: solo cuenta al miembro, y sale la nota «Los administradores cuentan solo si tienen el proyecto en «Proyectos en los que trabajo».».
3. Vuelve a añadirlo a tu lista y recarga: ahora te cuenta a ti también.

## 21. Novedades de la v1.73.0

### 21.1 Compartir fuera (instalación de prueba; una ventana privada, una segunda cuenta y el móvil)

**Necesitas:** un proyecto con una columna terminada («Hecho») y otra con 2 o 3 tareas: una con una imagen en la descripción, otra con un adjunto y algún comentario, y una asignada a la persona de prueba. La persona de prueba, con acceso al proyecto, en otro navegador. Una ventana privada (o un navegador sin sesión) y tu móvil.

1. **Activar:** *Ajustes del proyecto → Tablero → Compartir fuera*, marca **Permitir columnas «Compartir fuera»**: sale ««Compartir fuera» activado». En el tablero, menú «⋯» de la columna de las tareas → *Rol de la columna ›* → **Compartir fuera** (al final de la lista).
2. **Generar:** al pie de la columna salen **Generar web**, el aviso «Se publica todo el contenido de las tareas.», el botón **Link** y la caducidad «Caduca tras 1 mes sin uso» (púlsala: 3 meses, 7 días, 1 mes). Pulsa **Generar web**: el diálogo dice «Se han publicado N tareas.» y muestra la dirección (`…/x/…`) destacada, **Copiar**, **Abrir** y **Enviar por email** (abre tu programa de correo con el mensaje preparado; no hace falta enviarlo). En la cabecera, un globo verde: al pasar el ratón, «Compartir fuera: Enlace activo hasta el …».
3. **Abrir desde fuera:** pega la dirección en la ventana privada. Se ven las tareas con su descripción (con la imagen), subtareas, adjuntos y comentarios, arriba «Compartida por <tu nombre de pila> desde Pizarro», la imagen de la descripción como bloque, una miniatura en el adjunto que es imagen y, al pie, «Este enlace deja de funcionar si nadie lo usa hasta el …». No sale nada más del proyecto ni el menú de Pizarro, y no pide iniciar sesión.
4. **Marcar hecha:** en la tarea asignada a la persona de prueba, **Marcar como hecha**: «Tarea marcada como hecha.». En tu tablero, sin recargar, la tarea está arriba de «Hecho»; en su *Historial*, firmado «<columna> (fuera)».
5. **Fecha:** en otra tarea, cambia la fecha y pulsa **Cambiar fecha**: «Fecha cambiada.»; el tablero la muestra.
6. **Comentar:** en una tarea que no sea de la persona de prueba, escribe un comentario con una @mención: «Comentario publicado.». En la app, el comentario va firmado «<columna> (fuera)» y la mención sale como texto (no avisa a esa persona).
7. **Descargar:** pulsa un adjunto en la página: se descarga con su nombre (una imagen, como .webp); pulsar su miniatura también lo descarga.
8. **Aviso:** la persona de prueba (responsable de la tarea) recibe en la campana «<columna> (fuera) ha marcado como hecha «…»» o el del comentario o la fecha (y por email, Telegram o WhatsApp si los tiene activados).
9. **Deshacer:** con la persona de prueba, en el tablero, Ctrl+Z (o la flecha ↶) deshace lo último hecho desde fuera en su tarea (la tarea del paso 4 vuelve a su columna).
10. **Misma dirección para todos:** con la persona de prueba, en la misma columna, el botón **Link** (junto a **Actualizar web**): ve la misma dirección que tú.
11. **Actualizar:** saca una tarea de la columna y crea otra en ella. Recarga la ventana privada: la que sacaste sigue y la nueva no sale. Antes de actualizar, el pie muestra en ámbar «Hay cambios sin publicar: pulsa «Actualizar web»». Pulsa **Actualizar web** (la dirección es la misma) y recarga: ahora sale la nueva y no la que sacaste, y el aviso ámbar desaparece. Si vacías la columna del todo, *Actualizar web* sigue activo (la web queda sin tareas); sin enlace activo, *Generar web* está apagado y dice «No hay tareas en «…»».
12. **Móvil:** abre la dirección en el teléfono: se lee bien, sin desplazamiento lateral, y los botones y el campo de fecha se pueden usar.
13. **Revocar:** con la persona de prueba (que es miembro, no administradora), en el diálogo, **Revocar enlace** y confirma: el globo pasa a gris («Enlace revocado por <su nombre> el <fecha>»), y tú ves lo mismo en el pie y en el diálogo. Recarga la ventana privada: «Esta lista de tareas ya no está disponible. Contacta con la persona que te ha dado el enlace.».
14. **Apagar:** pulsa **Generar web** otra vez (enlace nuevo) y, en *Ajustes del proyecto*, desmarca la casilla: pide confirmar («Hay 1 enlace activo: dejará de funcionar al momento. ¿Apagarlo?»). La dirección nueva pasa a decir que ha caducado y *Compartir fuera* deja de salir en el menú de las columnas.

**Qué debe pasar además:** en *Administración → Logs* (busca `shareOut`) salen «Generó la web de «…»», «Abrieron la web de «Compartir fuera» de la columna «…»», «Descarga de «…» desde la web de «Compartir fuera»», lo hecho desde fuera y «Revocó el enlace…», siempre con la ruta `/x/…` y nunca el token.

**Si falla:** *Logs*, busca `shareOut` (nivel Error). La página no debe mostrar nunca un error del servidor: si una dirección recién generada da «No encontrado», comprueba que abres la misma instalación que la generó (su `APP_URL` o la dirección de Railway).


## 22. Novedades de la v1.75.1

### 22.1 Tope diario de WhatsApp (solo si lo usas)

- *Administración → Integraciones → 3*: el estado de WhatsApp dice «Hoy: N de M avisos». No hace falta llegar al tope (cuesta dinero): comprueba solo que la cifra sube al recibir un aviso por WhatsApp y que, si cambias el tope y guardas, se conserva.

### 22.2 Restaurar una copia cierra las sesiones (instalación de prueba, nunca la real)

- Tras restaurar una copia con `node dist/restore.mjs` (ver `docs/INSTALL.md` §6.3), todos los navegadores piden volver a iniciar sesión. El final de la salida lo dice («Sesiones cerradas…»).

### 22.3 Tablero en vivo con menos recargas (tu instalación)

- Deja un tablero abierto en dos navegadores. Cambia una tarjeta en uno: el otro la ve en uno o dos segundos, como siempre. Deja los dos quietos un buen rato (más de 15 minutos) y vuelve a cambiar algo: se sigue viendo al momento en el otro.

## 23. Novedades de la v1.78.0: avisos en el dispositivo (push; con https)

1. **Chrome en el ordenador:** *Mi perfil → Avisos → Avisos en este dispositivo*: activa, acepta el permiso y pulsa **Probar**. Pide a otra persona que te mencione: llega el aviso y, al pulsarlo, se abre la tarea. Desactívalo; vuelve a activarlo, cierra sesión y comprueba que dejan de llegar.
2. **Edge, Firefox y Safari (macOS):** activar y **Probar** en cada uno.
3. **Android con Chrome**, con Pizarro instalado y sin instalar: aviso con Pizarro cerrado, icono y pulsación.
4. **iPhone:** en Safari sin instalar sale el mensaje de instalar; instalado en la pantalla de inicio (iOS 16.4 o posterior), activar y recibir.
5. **Permiso bloqueado** en el navegador: la sección lo explica y el interruptor queda apagado.
6. **Quitar** un dispositivo desde otro; **Cerrar las demás sesiones** corta los avisos de los otros dispositivos; una **mención en una nota** llega también.
7. En *Logs*: `notify.push` y `notify.pushExpired`, sin la dirección del dispositivo.

## 24. Novedades de la v1.79.0

### 24.1 Avisos en el dispositivo en el ordenador (Chrome en Windows)

1. *Mi perfil → Avisos → Avisos en este dispositivo*: **marca la casilla** en el ordenador (en tu captura estaba sin marcar: por eso el aviso de prueba llegaba al móvil). Acepta el permiso.
2. **Probar**: el aviso sale en este ordenador (ya no en el móvil). Si no lo ves: Configuración de Windows → Sistema → Notificaciones → Google Chrome activado, y «No molestar» o «Asistencia de concentración» desactivados.
3. En el móvil: el icono de la barra de estado es ahora la silueta de Pizarro (no un cuadrado blanco). Para que salga como ventana emergente arriba: Ajustes → Aplicaciones → Pizarro (o Chrome) → Notificaciones → el canal o sitio de Pizarro → importancia alta / «Mostrar como emergente».

### 24.2 Avisos por email (tu cuenta)

1. *Mi perfil → Avisos → Avisos por email*: casilla principal, tu casilla de administración y las cuatro de proyectos con **Frecuencia de los emails**. Comprueba que lo que tenías marcado sigue igual.
2. Con **Resumen diario**, al día siguiente llega un solo email con lo marcado (y no emails sueltos de proyectos).


## 25. Novedades de la v1.79.1

### 25.1 Hacer foto en Android (cabecera sin cámara)

1. En el móvil (Chrome en Android), abre una tarea → adjuntos → **Hacer foto** (o el **+** flotante → *Cámara*): se abre la cámara del sistema, haces la foto y se adjunta como siempre. Si en vez de eso sale un error de permisos, avísame: se volvería a permitir la cámara.
2. **Dictado por voz** (micrófono en una descripción o un título): sigue funcionando (el micrófono se mantiene a propósito).

### 25.2 Pestaña Avisos y menú del móvil

1. En el ordenador, *Mi perfil → Avisos*: las tarjetas de email y de este dispositivo tienen las mismas casillas, en el mismo orden, y el mismo botón **Guardar**; la ayuda de **Probar** sale a su lado si el dispositivo no está activado.
2. En el móvil, en modo oscuro, abre el menú lateral: tiene un borde a la derecha y la página de detrás se ve más oscura.

### 25.3 Notas y comentarios

1. Abre una nota de Documentación en un navegador y escribe. Desde otro (u otra persona), mándala a la papelera: en el primero sale un aviso y el visor se cierra. Restaura la nota y ábrela: lo que escribiste aparece como «Sin guardar» y se guarda solo.
2. En un comentario, pulsa **Comentar** y sigue escribiendo enseguida: lo nuevo se queda en la caja (sin el texto ya enviado).

## 26. Novedades de la v1.80.0

### 26.1 Una URL por tarea y pedir acceso (necesitas una segunda cuenta sin acceso a un proyecto)

1. Abre una tarea y pulsa **Copiar enlace** (en el detalle, bajo *Seguir*) y pégalo en otra pestaña: se abre el tablero con esa tarea. Ctrl+clic en una tarjeta la abre en otra pestaña.
2. Manda ese enlace a alguien con cuenta que **no** esté en el proyecto (o ábrelo con esa cuenta en una ventana de incógnito): ve «No tienes acceso a este proyecto» sin el nombre del proyecto y **Pedir acceso**. Que lo pulse.
3. Tú (miembro del proyecto): sale un **bocadillo ámbar** con «1» junto a *Avisos* (en el móvil también arriba). En *Avisos*, la tarjeta **Peticiones de acceso**: **Aprobar**. La otra persona recarga el enlace y entra con la tarea abierta (y le llega el email de «te han añadido» si tiene esos avisos).
4. Repite con otra cuenta o proyecto y pulsa **Rechazar**: desaparece y esa persona puede volver a pedirlo.

### 26.2 Arranque con el migrador propio (Railway)

1. Tras desplegar la v1.80, en el log del despliegue sale «Aplicando la migración …» para las 3 nuevas y «Base de datos al día». La app arranca normal.
2. Si algo fallara al migrar, avísame con el log (desde la v1.81 ya no existe la vuelta a la herramienta de Prisma).

### 26.3 Detalle y duplicados

1. En el detalle de una tarea, el botón del pie dice **No guardar** (o **Cerrar sin guardar** si cabe); tras cambiar algo pregunta «¿Cerrar sin guardar?».
2. En el ordenador, crea una tarea en una columna larga: la vista baja hasta la tarjeta nueva con un destello.
3. (Opcional) En el móvil, crea una tarea con muy mala cobertura y, si dice que no se guardó, pulsa otra vez **Crear tarea**: solo queda una.

## 27. Novedades de la v1.81.0

### 27.1 La tarea en la dirección

1. Abre una tarea: la dirección termina en `#task=…`. Recarga: sigue abierta. Atrás: se cierra; Adelante: se vuelve a abrir.
2. Con un cambio en vivo de otra persona (otra tarjeta) mientras escribes en la tarea abierta: no se cierra ni pierdes lo escrito.
3. Copia la dirección con la tarea abierta, cierra sesión y pégala: tras entrar, vuelves a esa tarea.

### 27.2 Avisos de las peticiones de acceso

1. Repite §26.1 con otra cuenta: al pedir acceso, a ti te llega el aviso en la campana, el email («Avisos de administración / importantes») y, si tienes los avisos del dispositivo activados, la notificación.
2. Aprueba: el aviso desaparece y la otra persona recibe «… te ha dado acceso a …» en la app y en su dispositivo.

### 27.3 Despliegue sin la herramienta de Prisma (Railway)

1. Tras desplegar la v1.81, el log dice «Aplicando la migración 20261212100000_quitar_aviso_notas…» y «Base de datos al día». La app arranca normal.

## 28. Novedades de la v1.81.1

1. En el ordenador, abre una tarea con Intro sobre su tarjeta y ciérrala con Esc: el foco vuelve a la tarjeta (sigue con las flechas).
2. Adjunta a una tarea una captura muy grande (por ejemplo de un monitor 4K/8K): sale con miniatura.
3. En *Administración → Logs*, tras cortar a propósito una subida grande (cierra la pestaña mientras sube), no aparece un error.
4. Con dos personas en la misma tarea: tú cambias la fecha; la otra persona cambia después la fecha y la columna; tú pulsas **Cerrar sin guardar**: se queda lo que puso la otra persona.
5. Sin red en el móvil, adjunta una foto a una tarea: el aviso dice «Sin conexión: no se ha guardado».

## 29. Email para quien prueba en iPhone y Safari

Texto listo para copiar y enviar a una persona con iPhone (y, si puede, Safari en un Mac). Cubre lo que falta de §23 y §24
en Apple: avisos en el dispositivo con Pizarro instalado, Safari en el Mac y «Hacer foto». Antes de enviarlo, crea o
comprueba su cuenta y mándale la dirección de tu instalación aparte. Cuando conteste, apunta sus respuestas paso a paso.

**Asunto:** ¿Me ayudas a probar Pizarro en tu iPhone y en Safari? (15 minutos)

```text
Hola:

¿Me echas una mano con una prueba corta de Pizarro? Necesito comprobar que todo va bien en iPhone y en Safari del Mac.
Son unos 15 minutos. No hace falta que sepas nada técnico: solo dime qué ves en cada paso.

Antes de empezar
- Entra en Pizarro con tu cuenta (te paso la dirección aparte).
- En el iPhone hace falta iOS 16.4 o posterior (Ajustes → General → Información → Versión de iOS).

1. iPhone, en Safari, sin instalar
   - Abre Pizarro en Safari y ve a Mi perfil → Avisos → «Avisos en este dispositivo».
   - Debería salir un mensaje que dice que en iPhone los avisos solo funcionan con Pizarro instalado en la pantalla de inicio.
   - ¿Lo ves? (sí/no)

2. iPhone: instalar Pizarro
   - En Safari, pulsa el botón Compartir (el cuadrado con la flecha) → «Añadir a pantalla de inicio» → Añadir.
   - Cierra Safari y abre Pizarro desde el icono nuevo de la pantalla de inicio.
   - ¿Se abre a pantalla completa, sin la barra de Safari? (sí/no)

3. iPhone: activar los avisos
   - En la app instalada: Mi perfil → Avisos → marca «Recibir avisos en este dispositivo» y pulsa «Permitir» cuando lo pida.
   - Pulsa «Probar». ¿Te llega una notificación de Pizarro? (sí/no)
   - Cierra la app del todo y pídeme que te mencione en una tarea (o te la asigne). ¿Te llega el aviso con la app cerrada? Al pulsarlo, ¿se abre esa tarea? (sí/no)

4. iPhone: dejar de recibirlos
   - Desmarca «Recibir avisos en este dispositivo». Pídeme otra mención: ya no debería llegar nada.
   - Vuelve a marcarla, luego cierra sesión (menú → tu nombre → salir) y pídeme otra mención: tampoco debería llegar.

5. Safari en el Mac
   - Abre Pizarro en Safari, Mi perfil → Avisos → marca «Recibir avisos en este dispositivo» y acepta el permiso.
   - Pulsa «Probar». ¿Sale la notificación? Si no la ves, mira Ajustes del Sistema → Notificaciones → Safari.
   - Pídeme una mención en una nota de Documentación: ¿llega el aviso y, al pulsarlo, se abre la nota?

6. Fotos en el iPhone (de paso)
   - En una tarea, pulsa «Hacer foto», haz una foto y comprueba que se adjunta.

Cuando termines, contéstame con el número de cada paso y «bien», «mal» o «no pude». Si algo sale mal, una captura me ayuda mucho.

¡Gracias!
```

## 30. Novedades de la v1.82.0

1. Con una segunda cuenta sin acceso a un proyecto tuyo, pide acceso; recházalo; vuelve a pedirlo con la segunda cuenta: la petición sale otra vez en *Avisos*, pero no te llega ni aviso en la campana, ni email, ni aviso en el móvil. Al día siguiente, otra petición sí avisa.
2. Con la segunda cuenta, pulsa «Pedir acceso» cuatro veces en menos de una hora: la cuarta dice «Demasiadas peticiones…».
3. Pon de nombre a una etiqueta, una columna o un proyecto solo «⠀» o «ㅤ» (o solo espacios): sale que es obligatorio.
4. Tras la siguiente copia automática, en *Administración → Copias de seguridad* la copia pesa bastante menos que las anteriores. Si restauras una (en una instalación de prueba), *Logs* empieza vacío y no hay nada que deshacer.
5. En *Archivadas* de tu proyecto con más tareas archivadas, busca una palabra rara y una muy común: las dos responden enseguida.

## 31. Novedades de la v1.82.1

1. Abre una tarea; en la barra de direcciones cambia el final `#task=…` por el de otra tarea del mismo tablero (cópialo de «Copiar enlace» de esa otra) y pulsa Intro: se abre la otra tarea. Sin ninguna abierta, igual.
2. En inglés (*Mi perfil → Idioma*), los avisos y el *Historial de versiones* usan comillas “…” y no «…».

## 32. Novedades de la v1.83.0

1. Genera una release y márcala como desplegada; pulsa **Deshacer** y después **Rehacer**: vuelve la misma release (mismo número, título, texto, tareas y adjuntos descargables).
2. Repite el 1, pero entre **Deshacer** y **Rehacer** despliega otra release (con otra persona, o desde otra pestaña): **Rehacer** no se aplica y avisa «Ya hay otra release con ese número…».
3. En escritorio, abre una tarea y, con el «+» de al lado, otra nueva. Arrastra un archivo desde el explorador sobre cada una: el recuadro «Suelta para adjuntar» sale solo encima de la que tienes debajo, y se adjunta a esa. Soltado fuera de las dos, no se adjunta a ninguna.
4. Arrastra un archivo a la columna *Siguiente salto a producción* con pocas tarjetas: el recuadro llega hasta «Siempre en la release».
5. En una tarjeta, **Alt+D**; escribe una fecha con el teclado (día, mes, año) sin que se cierre a medias; **Intro** la guarda. Repite y, en vez de Intro, haz clic fuera: también se guarda. Con **Escape** no cambia.
6. En el detalle de una tarea, escribe la fecha límite con el teclado y pulsa Intro o pasa a otro campo: se guarda; elegida en el calendario, al momento.
7. En escritorio, en el detalle de una tarea, «Dejar de seguir» y «Copiar enlace» van en la misma fila. En el móvil, uno debajo del otro.
8. En una columna larga (Windows, o Mac con las barras siempre visibles), al aparecer la barra de desplazamiento los títulos de las tarjetas no cambian de línea.
9. Con muchas tareas vencidas asignadas (en una instalación de prueba), el resumen diario por correo sigue trayendo «Tus tareas para hoy».
10. Con un miembro (no admin) que tenga activada la verificación en dos pasos, entra con Google en un navegador nuevo: te pide el código antes de entrar. Un miembro sin ella entra directamente.
11. En *Ajustes del proyecto → Tablero → Tipos*, edita un tipo, cambia algo y pulsa Escape: pregunta «Cambios sin guardar»; «Seguir editando» lo deja abierto. Borra un tipo sin tareas: no pide destino.
12. En *Administración → Textos legales*, cambia un texto y pulsa otra pestaña de Administración: pregunta antes de salir.
13. Selecciona dos tareas, archívalas y deshaz: el aviso dice sus nombres.

Pasado con Claude in Chrome en la instalación de prueba (ronda 82, 6 de diciembre): 1, 5 (salvo el clic fuera, que no
guardaba: corregido en la v1.83.1), 6, 7 (escritorio), 11, 12 y 13, bien. Quedan para ti: 2 (necesita a Persona Prueba),
3 y 4 (arrastrar desde el explorador), 7 en el móvil, 8 (una columna larga), 9 y 10 (la instalación de prueba no tiene
correo ni Google configurados).

## 33. Novedades de la v1.83.1

1. En una tarjeta, **Alt+D**, escribe una fecha con el teclado y haz clic fuera del recuadro: se guarda (en la v1.83.0 se
   perdía). Con **Escape** sigue sin cambiar.
2. Comenta desde la web de «Compartir fuera» y deshaz ese comentario con la flecha ↶: en *Avisos*, el aviso sigue diciendo
   «<columna> (fuera) ha comentado en…», no «Alguien ha comentado en…» (los avisos anteriores a la v1.83.1 se quedan
   como estaban).
3. Como miembro (no admin), en *Mi perfil → Cuenta*, la explicación de la verificación en dos pasos dice que se pide
   también al entrar con Google.
4. En *Administración → Copias de seguridad*, sin destino externo, la última prueba de restauración ya no dice «Ficheros
   comprobados en los destinos: 0, y 0 abiertos de muestra…».


## 34. Novedades de la v1.83.2

1. Abre los ajustes de un proyecto escribiendo en la dirección `…/settings?tab=board` (o `?tab=tipos`): la barra pasa a
   `?tab=tablero`. Baja hasta *Tipos de tarea*, crea uno nuevo y guárdalo: la página se queda donde estaba (antes saltaba
   arriba del todo y se recargaba). Haz lo mismo con `?tab=templates` en *Mi perfil* y guarda una plantilla.
2. En *Administración → Logs*, tras crear, editar, mover y borrar un tipo de tarea y una plantilla de release, cada línea
   dice qué se hizo («Creó el tipo «X» del proyecto», «Borró su plantilla «Y» (pie de release)»…), no «OK». También al
   marcar avisos como leídos, activar o desactivar el calendario suscrito y enviar un mensaje de prueba por Telegram.
3. Con el idioma en inglés, esas mismas líneas de Logs salen en inglés.

## 35. Novedades de la v1.84.0

1. En el tablero, pon el foco en una tarjeta (Tab) y pulsa Mayús+↓ tres veces: quedan seleccionadas ella y las tres de
   debajo, con el foco en la última. Pulsa Mayús+↑ dos veces: se desmarcan las dos últimas. Mantén pulsada Mayús+↓: avanza
   sin saltarse ninguna. La barra de abajo dice cuántas hay.
2. En el panel *Siempre en la release*, llega con Tab a una tarea fija: el resaltado rodea toda la fila (chips incluidos).
   El siguiente Tab va al interruptor *Cada dos / Cada tres*.
3. Genera una release con una tarea que tenga descripción y adjuntos: la descripción va antes que la línea «Adjuntos:».
   Pon a otra tarea el título «Arreglar el <Select> de __init__» y genera de nuevo: el paso 2, la vista previa y el
   histórico lo muestran igual que la tarjeta.
4. Abre una tarea, edita la descripción con la barra y haz clic en el hueco a la derecha del final de una línea, cerca del
   borde: el cursor queda al final de esa línea (también en un punto de lista).
5. Arrastra un ZIP desde el escritorio sobre la descripción de *Nueva tarea*: la caja no muestra la línea de inserción y
   sale «Suelta para adjuntar». Con una imagen sobre la descripción en edición del detalle, sí sale la línea donde entrará.
6. *Varias tareas*: pega tres líneas con una vacía entre medias copiada de una web (con un espacio invisible): se crean
   dos tareas, sin error.
7. Selecciona dos tarjetas de *Backlog* y elige *Mover a… Backlog*: no pasa nada y siguen seleccionadas.
8. Alt+D en una tarjeta con fecha de hoy → *Hoy*: el panel se cierra y en *Logs* no aparece «Modificó…».
9. *Administración → Tipos y plantillas → Plantillas de proyecto*: edita una, cambia algo y pulsa Atrás del navegador:
   pregunta «Cambios sin guardar». Deja vacío el nombre de la columna 3 y pulsa *Guardar*: dice «Falta el nombre de la
   columna 3.» y lleva el cursor allí. Recarga con cambios: el navegador avisa.
10. *Ajustes del proyecto → Tablero → Nuevo tipo*: escribe algo, pulsa Atrás, *Seguir editando*, y otra vez Atrás: vuelve
    a preguntar (antes salía de la página).
11. Abre un documento desde un aviso de mención, ciérralo y recarga: no se vuelve a abrir. Con Adelante, sí.
12. *Compartir fuera*: una tarea con una tabla en la descripción se ve con bordes en la web pública, y en el móvil la tabla
    se desplaza de lado.
13. En *Administración → Logs*, tras editar un usuario (por ejemplo, su rol), la línea dice qué cambió sin mostrar su email.


## 36. Novedades de la v1.85.0

Del 13 al 15, con un teléfono Android y la app instalada.

1. En una columna con cinco tarjetas, marca la casilla de la segunda y haz **Mayús+clic** en la cuarta: quedan marcadas las tres,
   sin abrirse la tarea ni marcarse texto de la página. Mayús+clic en la tercera: se desmarca la cuarta. Mayús+clic en una de
   otra columna: se suma solo esa.
2. Escribe algo en el buscador que deje dos tarjetas de una columna con otras ocultas entre medias. Con el foco en la segunda,
   Alt+↑ la pone encima de la primera a la primera pulsación. Quita el filtro: las demás siguen en su orden.
3. Borradores: abre la tarea A, escribe en la descripción y, a los 6 segundos, cierra la pestaña. Haz lo mismo con la B. Vuelve al
   tablero: se reabre B con lo tuyo. Guárdala y abre A: también está lo que escribiste.
4. Abre el mismo tablero en once ventanas a la vista (o entre varios dispositivos): la última avisa «Tienes demasiados tableros
   abiertos a la vez…». Cierra una y espera un minuto: los cambios vuelven a verse al momento.
5. Archiva una tarea con una mención en el título y busca en *Archivadas*: por el nombre de la persona sale; por «user» o «](», no.
   Cambia el nombre de la persona en *Usuarios* y busca por el nuevo: sale.
6. Con una tarea abierta y la red cortada, pega una captura en la descripción (Ctrl+V): avisa y, al volver la red, se puede
   reintentar sin volver a pegarla.
7. En *Ajustes del proyecto → Miembros*, quita a quien sea la persona de una columna «Asignación a persona» o reciba el informe
   semanal: antes de quitarla dice qué columnas e informes dejarán de funcionar. Igual en *Administración → Usuarios* al
   desactivarla o borrarla. *Cancelar* no cambia nada.
8. Importa un proyecto exportado que tenga informe semanal: el resumen dice que ahora lo recibes tú.
9. Genera una release con tareas cuyo texto pase de 200.000 caracteres: pregunta antes de abrir el editor. *Elegir menos tareas* te
   deja en la lista; *Abrir para recortarla*, en el editor.
10. Asistente de instalación (base de datos vacía) con el navegador en inglés: sale en inglés desde el primer paso, y el selector de
    idioma sigue ahí. Con el navegador en español, en español.
11. *Administración → Copias de seguridad*, después de cambiar `BACKUP_KEY`: las copias anteriores salen marcadas como que
    necesitan la clave de antes.
12. *Mi perfil → Email*: pide el cambio seis veces en el mismo día (esperando 15 minutos tras la quinta): la sexta dice que lo
    intentes mañana. En la descripción de una tarea, `[prueba](javascript:alert(1))` se lee como texto y no se puede pulsar.
13. En el ordenador, abre un proyecto distinto del último que viste en el móvil y crea una tarea en su tercera columna. En el
    móvil, *Compartir → Pizarro* con una captura: *Nueva tarea* sale en ese proyecto y en esa columna. Cambia de proyecto en el
    selector: la columna pasa a ser la de tu última tarea en él. *Cancelar* no crea nada.
14. En el móvil, los botones de adjuntos salen como **Archivo** y **Cámara**, en ese orden, en *Nueva tarea* y en el detalle de una
    tarea.
15. Pulsa **Archivo** en los dos sitios y *Documentación → Subir archivos*: se abren los archivos del teléfono, sin la pregunta
    «Selecciona una acción». Comprueba que se pueden elegir una foto, un PDF y varios a la vez. **Cámara** abre la cámara. Si algún
    archivo sale en gris, apunta la versión de Chrome (*chrome://version*).

## 37. Novedades de la v1.86.0 (ronda 88)

1. En *Documentación*, abre un documento y pulsa el «+» de abajo a la derecha: *Nueva tarea* sale en la columna en la que creaste tu
   última tarea de ese proyecto. Elige otra columna y crea la tarea. Vuelve a pulsar «+», sin recargar: propone la que acabas de usar.
   Lo mismo con *Varias tareas*.

## 38. Novedades de la v1.86.0 (ronda 89)

1. **Móvil, tablero:** ve a la tercera columna, sal del tablero, vuelve y abre una tarea. Ciérrala con el botón atrás: sigues en esa
   columna. En el *Calendario*, con alguna tarea que se repite, la cabecera con el menú no desaparece.
2. **Dos personas, Lista consolidada:** las dos abren *Ver lista* de la misma columna. Lo que marca una aparece marcado en la otra.
3. **Dos ventanas, Ajustes del proyecto:** abre los ajustes en las dos. En una cambia el nombre; en la otra, sin recargar, solo la
   descripción. Quedan los dos cambios. Lo mismo con el color y la descripción de un tipo de tarea.
4. **Esperando:** mueve a otra columna una tarea que lleve varios días esperando y pulsa ↶: sigue diciendo los mismos días.
5. **Calendario:** cambia una fecha arrastrando y pulsa *Deshacer*. Repite cambiando antes el título de esa tarea en otra pestaña:
   *Deshacer* no toca el título y dice que hay otro cambio después.
6. **Documentación:** abre un documento, pulsa «+», escribe un título y cierra el documento con la X: *Nueva tarea* sigue abierta con
   lo escrito.
7. **Compartir desde el móvil:** comparte un vídeo que no quepa en el proyecto propuesto y elige otro que admita archivos mayores: el
   vídeo vuelve a la lista.

## 39. Novedades de la v1.86.0 (ronda 90)

1. **Subir sin red:** en el detalle de una tarea, corta la red y pega una captura y un PDF a la vez. El aviso dice cuáles no se han
   subido; al volver la red se suben los dos. En *Documentación*, el archivo que falló tiene **Reintentar**. Con una subida en marcha,
   recarga: el navegador pregunta.
2. **Guías .md:** sube dos guías que se enlacen entre sí (`[Paso 2](paso-2.md)`) y una imagen. El enlace abre la otra guía y la imagen
   se ve. Un enlace a una guía que no existe sale atenuado.
3. **Ajustes del proyecto:** escribe en la descripción y pulsa *Ir al tablero*: pregunta antes de salir. Lo mismo con un entregable a
   medio escribir (Escape, clic fuera y Atrás) y con tu nombre en *Mi perfil → Cuenta*.
4. **Dos ventanas, Etiquetas:** en una cambia el color de una etiqueta; en la otra, abierta de antes, solo el nombre. Quedan los dos.
5. **Doble clic** en *Duplicar*, en *Añadir* de una etiqueta y en *Crear* de un proyecto: sale uno solo.
6. **Deshacer un borrado:** borra una tarea con historial, comentarios y seguidores y pulsa ↶: vuelve todo, también el historial.
7. **Fecha deshecha:** cambia la fecha límite de una tarea de otra persona y deshazlo: esa persona recibe también el aviso de la vuelta.
8. **Informe PDF** de un proyecto con mucho coste: los totales cuadran con el tablero, y el avance no dice 100% si falta una tarea.
9. **CSV de Todoist o Excel:** importa uno con subtareas y dos tareas que se llamen igual: cada subtarea queda en la suya. La vista
   previa dice qué columnas no se leen.
10. **Código por email al entrar** con el correo mal configurado: la pantalla dice que no se ha podido enviar, no que se ha enviado.
11. **Informe semanal y resumen diario** de esa semana: llegan una vez, también si el servidor se reinició a la hora del envío.

## 40. Novedades de la v1.86.0 (ronda 91)

1. **Etiquetas:** con una etiqueta «Urgente», crear o renombrar otra a «urgente» no deja y dice cuál hay. Pegar una tarea en JSON con
   «URGENTE» le pone la que ya existe.
2. **Archivar con algo a medias:** escribe en la descripción de una tarea sin guardar y pulsa *Archivar*: pregunta antes.
3. **Renombrar sin red:** corta la red y cambia el título de una tarjeta: el aviso trae **Copiar tu texto**.
4. **Subtareas:** borra una: sale «Subtarea borrada» con **Deshacer**.
5. **Archivadas:** abre una tarea archivada: se ven su responsable, fechas, etiquetas y enlace sin restaurarla.
6. **Copiar en Safari** (Mac o iPhone): el botón de copiar la descripción la pega con formato en un correo. Es lo único de esta lista
   que no se ha podido probar en la nube.
7. **Dos administradores, Google:** los dos abren *Integraciones → Google*. Uno guarda; el otro, sin recargar, guarda después: le avisa
   de que ha cambiado, no lo pisa.
8. **Importar de Trello** un tablero con fechas marcadas como cumplidas: un aviso dice cuántas.
9. **Tabla en una descripción:** copia una tabla con negritas y enlaces de una tarea y pégala en otra: llega igual.
10. **Aviso de versión nueva** con un diálogo abierto (tras publicar): *Recargar* funciona.
11. **Compartir fuera, comentario que no se puede guardar** (demasiados seguidos, por ejemplo): vuelve escrito, para copiarlo, y dice por qué.
12. **Descripción con el teclado:** guarda con Ctrl+Intro y pulsa *Intro*: se vuelve a abrir sin una línea en blanco de más.

## 41. Novedades de la v1.86.1 (ronda 92)

1. **Editor con barra, Ctrl+Intro:** en la descripción de una tarea, selecciona una palabra (doble clic) y pulsa Ctrl+Intro: se guarda
   entera. Repite con el cursor en medio de una frase y tras pegar una tabla de Excel: no falta ni sobra nada.
2. **Dos ventanas, deshacer:** en una mueve la fecha de una tarea; en la otra, cámbiala otra vez; en la primera pulsa ↶ (o «Deshacer»
   del aviso, o el del calendario): pregunta antes de quitar lo de la otra persona.
3. **Deshacer un comentario con respuesta:** comenta, responde desde la otra ventana y deshaz el comentario: queda «Comentario borrado» y
   la respuesta sigue debajo.
4. **Mantener Intro** en *Archivadas*, sobre el primer «Restaurar»: solo se restaura esa tarjeta.
5. **Nueva tarea al lado:** con una tarea abierta, pulsa Alt+N, escribe un título y recarga: el navegador pregunta.
6. **Teléfono, teclado abierto:** en *Nueva tarea*, sin red, pulsa *Crear*: el aviso se ve por encima del teclado. En una nota de
   *Documentación* se leen varias líneas mientras escribes.
7. **Teléfono, gestos:** deslizar a la derecha en el tablero no vuelve a la página anterior, y un doble toque en *Crear tarea* no abre
   otra. Gira el teléfono con *Filtrar* abierto: se cierra, sin quedarse en una esquina.
8. **Teléfono con muesca, en horizontal:** ningún botón queda debajo de la muesca.
9. **Letra grande** (150 % en los ajustes del teléfono): el título de la tarea y el nombre del proyecto se leen.
10. **Alt+R** sin tarjetas en la columna de la próxima release: dice qué falta. En **?** salen también los atajos del calendario.
11. **Vista Lista** con tareas vencidas: solo se desplaza la lista, no la página.
12. **Instalación de prueba, variables:** pon `APP_URL` sin `https://` y mira el log al arrancar: dice cómo la lee, y los enlaces de los
    emails funcionan. *Administración → Ajustes → Descargar diagnóstico* no debe traer avisos nuevos.

## 42. Novedades de la v1.87.0 (ronda 93)

Con dos cuentas (la tuya y una de prueba), en dos navegadores.

1. **Aviso de asignación, a los 20 s:** asigna una tarea a la otra persona. A los 20 segundos le sale el número en la campana, sin
   recargar, y le llega el email. Asígnasela y deshazlo antes de 20 s: no le llega nada. Deshazlo después, sin que lo haya leído: el
   aviso desaparece (el email ya enviado, no).
2. **Subtareas a la vez:** los dos con la misma tarea abierta. Lo que uno añade, marca, ordena o borra le sale al otro al momento, y
   lo que el otro está escribiendo no se pierde.
3. **Quitar el acceso:** con la otra persona escribiendo un comentario en el tablero, quítala del proyecto. A ella le sale «Ya no tienes
   acceso a este proyecto.» con «Copiar tu texto». Al quitarla, *Ajustes → Miembros* pregunta antes. Repítelo con ella en
   *Releases*, *Documentación* (escribiendo una nota) y *Calendario* (ahí el aviso dice el nombre del proyecto).
4. **Deshacer una tarea nueva** en la que la otra persona ha añadido subtareas y comentarios: la pregunta dice cuántos se pierden.
5. **Ajustes → General, a la vez:** cambiad los dos la descripción del proyecto. Al segundo le sale lo que guardó el primero y elige:
   «Quedarme con la mía» o «Usar la otra».
6. **Borradores:** escribe a medias una subtarea y edita a medias un comentario, recarga y abre la tarea: lo escrito sigue ahí.
7. **Volver a la pestaña:** con *Calendario*, *Mis tareas* o *Releases* abiertos más de un minuto en segundo plano, cambia algo desde la
   otra cuenta y vuelve: ya está al día.
8. **Calendario:** arrastra el borde de una tarea de varios días y suéltalo fuera de la cuadrícula: se queda como estaba.
9. **Teléfono, botón «atrás»:** con *Filtrar*, el menú de una columna o *Suscribirse* abiertos, «atrás» los cierra sin salir del
   tablero. En una tarea, las casillas de las subtareas y «Responder», «Editar» y «Borrar» se aciertan con el dedo a la primera.
10. **Importar:** pega o sube un CSV guardado con Excel que empiece por `sep=;`, y uno de Asana o Linear con tareas terminadas: entran
    solo las pendientes y dice cuántas ha dejado fuera.
11. **Exportar un proyecto** con pocos adjuntos: el archivo pesa mucho menos que antes, y se importa igual.
12. **Importar costes y horas:** un CSV con las columnas `título;coste;horas estimadas` y cifras como `1.234,56 €` y `2h 30m`, como
    proyecto nuevo: las tareas las traen. Con una columna `tarea principal`, el aviso dice qué datos pierden las subtareas.
13. **Pegar de Word:** una lista con viñetas y otra numerada, con un segundo nivel, en la descripción de una tarea: entran como listas.
14. **Teclado:** abre una tarea con Intro y archívala con Alt+A: el foco queda en la tarjeta de al lado.
15. **Adjunto citado:** inserta una imagen en la descripción, guarda y borra ese adjunto: el aviso dice que ahí queda un hueco.
16. **Copias:** en una instalación recién hecha no sale «Copia atrasada»; *Copias de seguridad* dice que la primera se hace sola.
17. **Lector de pantalla** (TalkBack o VoiceOver): el tablero del móvil dice el nombre del proyecto como título, y cada casilla de una
    descripción dice su texto.

## 43. Novedades de la v1.88.0 (ronda 94)

1. **Teléfono, imagen ampliada:** en una tarea con tres fotos, amplía la primera y desliza el dedo a la izquierda: pasa a la segunda. A la
   derecha, vuelve, sin salir de la imagen ni de la página. Amplía con dos dedos: ahora un dedo la recorre y no la cambia.
2. **Calendario, deshacer varias veces:** mueve una tarea tres días con Alt+→ y pulsa Ctrl+Z tres veces: vuelve día a día al de partida.
   Con una cuarta, dice que no hay nada que deshacer.
3. **Documentación, buscador:** busca una palabra que solo esté en el texto de una nota, ábrela, quítasela y ciérrala: ya no sale.
4. **Documentación, dos personas:** deja abierta una nota, cámbiale el nombre desde la otra cuenta y, pasado un minuto, vuelve a la
   pestaña: el título es el nuevo.
5. **Descarga cortada:** adjunta un archivo de 15 MB o más, descárgalo, páusalo a la mitad en las descargas de Chrome y reanúdalo: sigue
   donde estaba y el archivo se abre bien.
6. **Importar un proyecto:** en una descripción pega el enlace de otra tarea («Copiar enlace») y desde un documento pulsa *Crear tarea*.
   Exporta el proyecto e impórtalo: en la copia, los dos enlaces abren la tarea y el documento de la copia, no los de antes.
7. **Plantilla desde un proyecto** con una columna *Esperando* con días puestos, otra *Rutinas* con destino y un pie del plan para IA:
   *Administración → Plantillas → Crear desde un proyecto…* los enseña, y un proyecto creado con ella los trae.
8. **PDF «Plan de persona»** de una tarea cuya descripción tiene una tabla: se lee «Talla: M · Cantidad: 4», sin barras ni guiones.
9. **Reloj del servidor** (solo en un servidor de prueba propio, que lleve más de 10 minutos encendido): adelanta la hora un día. En un
   minuto o dos, *Administración* lo dice, con un punto en el menú. Vuelve a ponerla bien y quita el aviso con la X.
10. **Móvil estrecho, Ajustes → Tablero** con una etiqueta de 60 letras sin espacios: la página no se desplaza a lo ancho y «Borrar» se ve.
11. **Teléfono con muesca, Pizarro instalado en la pantalla de inicio:** la cabecera no queda debajo de la hora ni de la cámara, y el menú
    lateral tampoco.
12. **Android con el teclado abierto:** en *Nueva tarea*, provoca un aviso (por ejemplo, sin conexión) con el cursor en el título: el aviso
    sale debajo, sin taparlo.
13. **Ctrl+Z pulsado** en el tablero tras mover tres tarjetas: vuelve solo la última. Suelta y pulsa otra vez: la anterior.
14. **Tablero:** suelta la última tarjeta de una columna sobre el nombre de esa misma columna: queda la primera.
15. **Descripción con barra:** pega un error con varias líneas sangradas (de una consola): entra en un recuadro de código, sin líneas en
    blanco de más.
16. **Subrayado:** en una descripción con barra, subraya una palabra con Ctrl+U y guarda: se ve subrayada, no entre «++».
17. **Casillas vacías:** deja en una descripción tres casillas y rellena solo la primera: al guardar se ven las tres casillas, y al volver a
    editar siguen siéndolo.
18. **Pegar de Word o de una web:** pega una tabla y un párrafo con palabras en negrita pegadas a otras («**Precio:**20 €»): ni en la tarea
    ni en «Compartir fuera» se ven asteriscos.
19. **Teclado:** escribe un comentario, llega con el tabulador a *Comentar* y pulsa la barra espaciadora: el cursor vuelve al campo.

## 44. Novedades de la v1.88.1 (ronda 95)

1. **Política de privacidad:** abre `/privacy` en una instalación sin texto propio: dice «software de código disponible», nombra Telegram,
   WhatsApp y los avisos del navegador, y la fecha es la del texto. Si en *Administración → Textos legales* hay un texto tuyo, no ha
   cambiado: compáralo con el de fábrica.
2. **Release a medias:** en *Generar release*, paso 2, retoca el texto y recarga la página: vuelve a abrirse con lo escrito. Ciérrala con
   «Descartar cambios» y recarga: ya no vuelve. Lo mismo con *Generar plan de trabajo*.
3. **Buscador del tablero:** escribe algo, recarga: sigue ahí. En una pestaña nueva, no.
4. **Buscar sin signo:** crea «Reunión con Søren Łukasz» y busca «soren lukasz»: sale, también en *Archivadas*.
5. **Archivo fuera de sitio:** arrastra un PDF desde el escritorio y suéltalo en *Mis tareas*: un aviso dice dónde soltarlo y la página
   sigue abierta.
6. **Cuenta cerrada en otro sitio:** con el tablero abierto en el móvil, cierra esa sesión desde *Mi perfil → Sesiones* en el ordenador:
   el móvil pasa solo a la pantalla de acceso.
7. **Hoja hecha a mano:** copia de Excel tres filas con las columnas «Nombre», «Tarea» y «Coste» (con «99,90 €») y pégalas en el tablero:
   la tarea es el título, el nombre su responsable y el coste, 99,90.
8. **Renombrar un documento** al que enlaza otro: el enlace sigue abriéndolo.
9. **«Esperando»** con email configurado y dos tareas vencidas de la misma persona: llega un solo email con las dos.
10. **Alto contraste de Windows** (*Configuración → Accesibilidad → Temas de contraste*): «Nueva tarea», «Guardar» y «Borrar» se ven como
    botones, con borde.
11. **Instalación nueva** (servidor de prueba): el asistente propone tu zona horaria; recarga en el paso 2 y sigue donde estaba. Al
    acabar, `/setup` dice que Pizarro ya está instalado y lleva a la entrada.
