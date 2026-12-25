// Textos legales por defecto (Markdown) de /privacy y /terms, orientados al RGPD y la LOPDGDD (España/UE), en español e inglés.
// Llevan los marcadores {responsable} y {email}. Son plantillas: el responsable debe completarlas (proveedores, plazos) y
// revisarlas con un profesional jurídico. Plazos que reflejan la aplicación: sesión 14 días, sin pedir el segundo factor
// TRUST_DEVICE_DAYS (14), dispositivo conocido 400 días, logs técnicos LOG_RETENTION_DAYS (7 por defecto, máx. 90),
// historial de tareas 365 días, copias 14 diarias + 6 mensuales, borradores del navegador 7 días.
// Al añadir una cookie, un canal de avisos o un servicio de fuera, hay que contarlo aquí en los dos idiomas:
// tests/legal.test.ts compara las cookies y los servicios de avisos con los del código.

/** Fecha de la última revisión de estos textos: la enseñan /privacy y /terms mientras no haya texto propio. */
export const LEGAL_DEFAULTS_UPDATED = "2026-12-25";

const PRIVACY_ES = `## 1. Responsable del tratamiento

El responsable del tratamiento de tus datos personales en esta instalación de Pizarro es {responsable}. Puedes contactar para cualquier asunto de protección de datos en {email}. Pizarro es un programa de código disponible que se instala en un servidor propio; quienes lo desarrollan no tienen acceso a los datos de esta instalación.

## 2. Finalidades del tratamiento

Tratamos tus datos para:

- Gestionar tu cuenta de usuario y permitirte acceder al servicio.
- Gestionar proyectos, tareas, comentarios, archivos y notas de versión, y la colaboración con otras personas de tu equipo.
- Enviarte por email los mensajes de tu cuenta (invitación, restablecimiento de contraseña, códigos de verificación, avisos de seguridad) y los avisos del servicio (asignaciones, menciones, comentarios, fechas).
- Enviarte esos mismos avisos del servicio por Telegram, WhatsApp o notificaciones del navegador, solo si tú los activas (opcional). No enviamos comunicaciones comerciales por ningún medio.
- Permitir el inicio de sesión con Google y la creación de documentos de Google Docs, hojas de Google Sheets y presentaciones de Google Slides, si el administrador lo ha activado y tú decides usarlo (opcional).
- Garantizar la seguridad del servicio (registros técnicos, detección de accesos indebidos) y realizar copias de seguridad.

## 3. Base jurídica

- La ejecución del servicio que has solicitado o del que formas parte por tu relación con {responsable} (art. 6.1.b RGPD): cuenta, proyectos, tareas y avisos del servicio.
- El interés legítimo de {responsable} en la seguridad de la información y la continuidad del servicio (art. 6.1.f RGPD): registros de seguridad y copias de seguridad.
- Tu consentimiento (art. 6.1.a RGPD) para el inicio de sesión con Google, la integración con Google Docs, Sheets y Slides y los avisos por Telegram, WhatsApp o notificaciones del navegador; puedes retirarlo en cualquier momento desvinculando tu cuenta de Google o desactivando esos avisos en tu perfil, sin que ello afecte a la licitud del tratamiento anterior.
- El cumplimiento de obligaciones legales cuando corresponda (art. 6.1.c RGPD).

## 4. Datos que tratamos

- Identificación y contacto: nombre y dirección de email. De la contraseña solo se guarda una huella (hash), nunca la contraseña en claro.
- Si activas otros avisos: tu número de WhatsApp, el identificador y el nombre de tu chat de Telegram, o la dirección de notificaciones que tu navegador da a cada dispositivo.
- Contenido que subes o escribes: proyectos, tareas, descripciones, comentarios, archivos adjuntos y enlaces. Eres responsable de no incluir datos innecesarios o de categorías especiales.
- Datos de uso, técnicos y de seguridad: dirección IP, navegador, fechas de acceso, dispositivos recordados, intentos de inicio de sesión y eventos de actividad. De quien abre sin cuenta una página compartida, solo los datos técnicos de la visita, lo que cambie en las tareas y lo que escriba.
- Si usas Google: tu nombre, email y perfil básico para reconocer tu cuenta, y acceso solo a los archivos que crea la propia aplicación; no vemos el resto de tu Drive.

No usamos analítica de terceros ni publicidad, ni elaboramos perfiles con efectos jurídicos sobre ti.

## 5. Destinatarios y encargados del tratamiento

No vendemos ni cedemos tus datos a terceros con fines propios. Pueden acceder a ellos, como encargados del tratamiento y con las garantías del art. 28 RGPD:

- El proveedor de alojamiento (servidor) de esta instalación.
- El proveedor del servicio de correo electrónico usado para los avisos.
- El proveedor de almacenamiento de las copias de seguridad, si se usa uno externo.
- Google, solo si se usa el inicio de sesión con Google o la integración con Docs, Sheets y Slides.

El responsable debe indicar aquí los proveedores concretos que utiliza.

Además, estos servicios reciben datos solo si tú los activas o los usas, y los tratan según sus propias condiciones:

- Telegram: el texto de tus avisos (quién te avisa, el título de la tarea, el proyecto y un extracto de lo escrito).
- WhatsApp (Meta): tu número de teléfono, el código para confirmarlo y el texto de tus avisos (quién te avisa, el título de la tarea y el proyecto).
- El servicio de notificaciones de tu navegador (Google, Apple, Mozilla o Microsoft): la dirección de tu dispositivo y el aviso, que viaja cifrado y ese servicio no puede leer.
- El dictado por voz lo hace tu navegador, y algunos envían el audio al servicio de voz de su fabricante; Pizarro no lo recibe ni lo guarda.
- El equipo que desarrolla Pizarro, si le envías un informe de error o una sugerencia desde la aplicación: lo que escribas, los datos técnicos que se muestran antes de enviar y, si decides incluirlos, una captura y tu email.

Dentro de tu organización, el resto de miembros de un proyecto ven el contenido y tu nombre en ese proyecto, y los administradores pueden gestionar cuentas y proyectos. Si en un proyecto se comparte una columna con alguien de fuera, quien tenga ese enlace ve sin cuenta sus tareas: el contenido, los adjuntos, los comentarios y el nombre de pila de las personas.

## 6. Transferencias internacionales

Si alguno de los proveedores anteriores trata datos fuera del Espacio Económico Europeo, la transferencia se ampara en una decisión de adecuación de la Comisión Europea, en cláusulas contractuales tipo u otra garantía adecuada del capítulo V del RGPD. Los servicios opcionales del apartado anterior (Telegram, WhatsApp, las notificaciones del navegador y Google) pueden tratar datos fuera de ese espacio: si no quieres, no los actives; el resto de Pizarro funciona igual. Puedes pedir información sobre estas garantías escribiendo a {email}.

## 7. Plazos de conservación

- Cuenta y contenido: mientras tu cuenta esté activa. Al darla de baja se suprimen o anonimizan tus datos, salvo los que haya que conservar por obligación legal (bloqueados hasta que prescriban las responsabilidades).
- Registros técnicos y de seguridad (con IP): 7 días por defecto (el administrador puede ampliarlo hasta 90 días).
- Historial de actividad de las tareas: hasta 365 días.
- Copias de seguridad: se conservan las diarias de las últimas dos semanas y las mensuales de los últimos seis meses; los datos suprimidos desaparecen de las copias al rotar.
- Sesión iniciada: 14 días desde el último uso; dispositivo conocido: hasta 400 días desde la última entrada.
- Datos de Telegram, WhatsApp y notificaciones del navegador: hasta que desactives esos avisos o borres tu cuenta. Las notificaciones del navegador se desactivan también al cerrar la sesión.

## 8. Tus derechos

Puedes ejercer los derechos de acceso, rectificación, supresión, oposición, limitación del tratamiento y portabilidad escribiendo a {email}, indicando qué derecho ejerces y acreditando tu identidad. Responderemos en el plazo de un mes. Si consideras que no se han atendido correctamente, puedes presentar una reclamación ante la Agencia Española de Protección de Datos (AEPD, [www.aepd.es](https://www.aepd.es)) o ante la autoridad de control de tu país.

## 9. Seguridad

Aplicamos medidas técnicas y organizativas adecuadas: conexiones cifradas en tránsito (HTTPS), contraseñas almacenadas con hash, verificación en dos pasos (2FA) disponible y obligatoria para administradores, control de acceso por proyecto, límites de intentos de acceso y copias de seguridad cifradas. Si se produjera una brecha que te afecte, se te notificará conforme a la ley.

## 10. Cookies

Solo usamos cookies técnicas estrictamente necesarias, que no requieren consentimiento. No usamos cookies de analítica ni de publicidad.

- Sesión (\`tablon_session\`, o \`__Host-tablon_session\` con HTTPS): mantiene tu inicio de sesión; caduca a los 14 días sin usarla.
- Verificación en dos pasos (\`pz_2fa\`): recuerda que estás completando el segundo factor; dura como mucho 30 minutos.
- Dispositivo conocido (\`pz_device\`, o \`__Host-pz_device\` con HTTPS): reconoce este navegador para avisarte si alguien entra desde otro y, si marcas «Recordar este dispositivo», no pedir el segundo factor durante 14 días; guarda una marca aleatoria por cada cuenta que entra desde él; dura hasta 400 días.
- Cambio de contraseña (\`pz_pwchange\`): indica que debes cambiar la contraseña antes de continuar; se borra al cambiarla y dura como mucho 14 días.
- Inicio de sesión con Google (\`pz_glogin\`): protege el proceso de acceso con Google; dura 10 minutos.
- Conexión con Google Docs (\`tablon_google_state\`): protege el proceso de conectar tu cuenta de Google; dura 10 minutos.
- Último proyecto (\`tablon_last_project\`): recuerda qué proyecto tenías abierto para volver a él; dura un año.

Tu preferencia de idioma se guarda en tu cuenta, no en una cookie. Además, tu navegador guarda en tu propio dispositivo algunas preferencias (los filtros y la vista del tablero, el dictado) y los borradores de lo que estás escribiendo, estos durante 7 días como mucho; en tu perfil puedes elegir que se borren al cerrar la sesión.

## 11. Cambios en esta política

Podemos actualizar esta política; la versión vigente es siempre la publicada aquí, con su fecha de última actualización. Si el cambio es relevante, te lo comunicaremos.`;

const PRIVACY_EN = `## 1. Data controller

The controller of your personal data in this Pizarro installation is {responsable}. For any data protection matter, contact {email}. Pizarro is source-available software installed on a self-hosted server; the people who develop it have no access to the data of this installation.

## 2. Purposes of processing

We process your data to:

- Manage your user account and let you access the service.
- Manage projects, tasks, comments, files and release notes, and collaboration with others on your team.
- Send you account emails (invitation, password reset, verification codes, security notices) and service notices (assignments, mentions, comments, dates) by email.
- Send you those same service notices by Telegram, WhatsApp or browser notifications, only if you turn them on (optional). We send no marketing by any means.
- Allow sign-in with Google and the creation of Google Docs, Google Sheets and Google Slides presentations, if the administrator has enabled it and you choose to use it (optional).
- Keep the service secure (technical logs, detection of improper access) and make backups.

## 3. Legal basis

- Performance of the service you requested or are part of through your relationship with {responsable} (Art. 6(1)(b) GDPR): account, projects, tasks and service notices.
- The legitimate interest of {responsable} in information security and service continuity (Art. 6(1)(f) GDPR): security logs and backups.
- Your consent (Art. 6(1)(a) GDPR) for sign-in with Google, the Google Docs, Sheets and Slides integration and notices by Telegram, WhatsApp or browser notifications; you can withdraw it at any time by unlinking your Google account or turning those notices off in your profile, without affecting the lawfulness of earlier processing.
- Compliance with legal obligations where applicable (Art. 6(1)(c) GDPR).

## 4. Data we process

- Identification and contact: name and email address. Only a hash of your password is stored, never the password in clear text.
- If you turn on other notices: your WhatsApp number, the identifier and name of your Telegram chat, or the notification address your browser gives each device.
- Content you upload or write: projects, tasks, descriptions, comments, attachments and links. You are responsible for not including unnecessary data or special-category data.
- Usage, technical and security data: IP address, browser, access dates, remembered devices, sign-in attempts and activity events. For anyone who opens a shared page without an account, only the technical data of the visit, what they change in the tasks and what they write.
- If you use Google: your name, email and basic profile to recognize your account, and access only to files created by the app itself; we cannot see the rest of your Drive.

We use no third-party analytics or advertising, and we do not profile you in ways that produce legal effects.

## 5. Recipients and processors

We do not sell or give your data to third parties for their own purposes. The following may access it as processors, under the safeguards of Art. 28 GDPR:

- The hosting provider (server) of this installation.
- The email service provider used for notices.
- The backup storage provider, if an external one is used.
- Google, only if sign-in with Google or the Docs, Sheets and Slides integration is used.

The controller should name the specific providers it uses here.

In addition, these services receive data only if you turn them on or use them, and they process it under their own terms:

- Telegram: the text of your notices (who is notifying you, the task title, the project and an excerpt of what was written).
- WhatsApp (Meta): your phone number, the code to confirm it and the text of your notices (who is notifying you, the task title and the project).
- Your browser's notification service (Google, Apple, Mozilla or Microsoft): your device's address and the notice, which travels encrypted and which that service cannot read.
- Voice dictation is done by your browser, and some browsers send the audio to their maker's speech service; Pizarro neither receives nor stores it.
- The team that develops Pizarro, if you send it an error report or a suggestion from the app: what you write, the technical details shown before sending and, if you choose to include them, a screenshot and your email.

Within your organization, other members of a project see the content and your name in that project, and administrators can manage accounts and projects. If a column of a project is shared with someone outside, whoever has that link sees its tasks without an account: the content, attachments, comments and people's first names.

## 6. International transfers

If any of the providers above processes data outside the European Economic Area, the transfer relies on a European Commission adequacy decision, standard contractual clauses or another appropriate safeguard under Chapter V GDPR. The optional services in the previous section (Telegram, WhatsApp, browser notifications and Google) may process data outside that area: if you do not want that, do not turn them on; the rest of Pizarro works the same. You can request information about these safeguards by writing to {email}.

## 7. Retention periods

- Account and content: while your account is active. When it is closed, your data is deleted or anonymized, except what must be kept to meet legal obligations (blocked until liability expires).
- Technical and security logs (with IP): 7 days by default (the administrator may extend this up to 90 days).
- Task activity history: up to 365 days.
- Backups: daily backups of the last two weeks and monthly backups of the last six months are kept; deleted data disappears from backups as they rotate.
- Signed-in session: 14 days since last use; known device: up to 400 days since the last sign-in.
- Telegram, WhatsApp and browser notification data: until you turn those notices off or delete your account. Browser notifications are also turned off when you sign out.

## 8. Your rights

You can exercise your rights of access, rectification, erasure, objection, restriction of processing and portability by writing to {email}, stating which right you are exercising and proving your identity. We will reply within one month. If you believe your request was not handled properly, you can lodge a complaint with the Spanish Data Protection Agency (AEPD, [www.aepd.es](https://www.aepd.es)) or with the supervisory authority of your country.

## 9. Security

We apply appropriate technical and organizational measures: encrypted connections in transit (HTTPS), hashed passwords, two-factor authentication (2FA) available and mandatory for administrators, per-project access control, sign-in attempt limits and encrypted backups. If a breach affecting you occurs, you will be notified as required by law.

## 10. Cookies

We only use strictly necessary technical cookies, which do not require consent. We use no analytics or advertising cookies.

- Session (\`tablon_session\`, or \`__Host-tablon_session\` over HTTPS): keeps you signed in; expires after 14 days without use.
- Two-factor verification (\`pz_2fa\`): remembers that you are completing the second factor; lasts 30 minutes at most.
- Known device (\`pz_device\`, or \`__Host-pz_device\` over HTTPS): recognizes this browser so we can warn you if someone signs in from another one and, if you tick “Remember this device”, not ask for the second factor for 14 days; holds one random marker per account that signs in from it; lasts up to 400 days.
- Password change (\`pz_pwchange\`): indicates that you must change your password before continuing; it is deleted when you change it and lasts 14 days at most.
- Google sign-in (\`pz_glogin\`): protects the Google sign-in flow; lasts 10 minutes.
- Google Docs connection (\`tablon_google_state\`): protects the process of connecting your Google account; lasts 10 minutes.
- Last project (\`tablon_last_project\`): remembers which project you had open so you return to it; lasts one year.

Your language preference is stored in your account, not in a cookie. In addition, your browser keeps some preferences on your own device (board filters and view, dictation) and drafts of what you are writing, the latter for 7 days at most; in your profile you can choose to have them deleted when you sign out.

## 11. Changes to this policy

We may update this policy; the current version is always the one published here, with its last-updated date. If a change is significant, we will let you know.`;

const TERMS_ES = `## 1. Objeto

Estas condiciones regulan el uso de esta instalación de Pizarro, una herramienta de gestión de tareas y proyectos en equipo operada por {responsable}. Al usar el servicio las aceptas.

## 2. Acceso y cuentas

Solo pueden usar el servicio las personas a las que {responsable} ha dado de alta o invitado. Eres responsable de mantener la confidencialidad de tus credenciales y de la actividad realizada con tu cuenta; avisa cuanto antes en {email} si sospechas un uso no autorizado. Debes facilitar datos veraces y no compartir tu cuenta.

## 3. Uso aceptable

No puedes usar el servicio para fines ilícitos, para vulnerar derechos de terceros, para enviar malware o spam, ni para intentar acceder a datos o cuentas ajenos, interferir en el funcionamiento o eludir las medidas de seguridad y los límites establecidos.

## 4. Contenido de los usuarios

El contenido que subes o escribes sigue siendo tuyo (o de quien te lo licencie o de tu organización). Concedes a {responsable} el permiso necesario para almacenarlo, mostrarlo a los miembros de tus proyectos y copiarlo en las copias de seguridad, solo para prestar el servicio. Eres responsable de que tengas derecho a subirlo y de que no sea ilícito, ofensivo ni vulnere derechos de terceros.

## 5. Disponibilidad y copias de seguridad

El servicio se ofrece tal cual, sin garantía de disponibilidad continua; puede haber interrupciones por mantenimiento o fallos. Se realizan copias de seguridad periódicas, pero no se garantiza la recuperación de todo el contenido: conserva una copia de lo importante.

## 6. Limitación de responsabilidad

En la medida permitida por la ley, {responsable} no responde de daños indirectos, lucro cesante o pérdida de datos derivados del uso o la imposibilidad de usar el servicio, salvo dolo o negligencia grave. Esto no limita los derechos que la ley reconozca irrenunciablemente a los consumidores.

## 7. Suspensión y baja

{responsable} puede suspender o cancelar cuentas que incumplan estas condiciones o pongan en riesgo la seguridad del servicio. Puedes pedir la baja de tu cuenta en cualquier momento escribiendo a {email}; tus datos se tratarán según la política de privacidad.

## 8. Protección de datos

El tratamiento de tus datos personales se describe en la política de privacidad de esta instalación.

## 9. Licencia del software

Pizarro se usa bajo su propia licencia, que puedes consultar en [/licencia](/licencia?lang=es). El uso con fines empresariales o profesionales requiere una licencia comercial, y {responsable} es quien debe disponer de ella para esta instalación.

## 10. Cambios

Podemos modificar estas condiciones; la versión vigente es la publicada aquí. Si el cambio es relevante, te lo comunicaremos, y el uso continuado del servicio implica su aceptación.

## 11. Ley aplicable y jurisdicción

Estas condiciones se rigen por la ley española. Para cualquier controversia, las partes se someten a los juzgados y tribunales que correspondan conforme a la ley, respetando el fuero que corresponda a los consumidores.

## 12. Contacto

Para cualquier duda sobre estas condiciones, escribe a {email}.`;

const TERMS_EN = `## 1. Purpose

These terms govern the use of this installation of Pizarro, a team task and project management tool operated by {responsable}. By using the service you accept them.

## 2. Access and accounts

Only people whom {responsable} has registered or invited may use the service. You are responsible for keeping your credentials confidential and for activity carried out with your account; let us know as soon as possible at {email} if you suspect unauthorized use. You must provide truthful data and not share your account.

## 3. Acceptable use

You may not use the service for unlawful purposes, to infringe third-party rights, to send malware or spam, or to try to access other people's data or accounts, interfere with how the service works, or bypass security measures and established limits.

## 4. User content

The content you upload or write remains yours (or that of whoever licenses it to you or of your organization). You grant {responsable} the permission needed to store it, show it to the members of your projects and copy it into backups, solely to provide the service. You are responsible for having the right to upload it and for it not being unlawful, offensive or infringing third-party rights.

## 5. Availability and backups

The service is provided as is, with no guarantee of continuous availability; there may be interruptions for maintenance or faults. Backups are made periodically, but recovery of all content is not guaranteed: keep a copy of anything important.

## 6. Limitation of liability

To the extent permitted by law, {responsable} is not liable for indirect damages, loss of profit or loss of data arising from the use of, or inability to use, the service, except in cases of wilful misconduct or gross negligence. This does not limit rights that the law grants to consumers and that cannot be waived.

## 7. Suspension and termination

{responsable} may suspend or cancel accounts that breach these terms or put the security of the service at risk. You may ask for your account to be closed at any time by writing to {email}; your data will be handled according to the privacy policy.

## 8. Data protection

How your personal data is processed is described in this installation's privacy policy.

## 9. Software license

Pizarro is used under its own license, which you can read at [/licencia](/licencia?lang=en). Use for business or professional purposes requires a commercial license, and {responsable} is responsible for holding it for this installation.

## 10. Changes

We may amend these terms; the current version is the one published here. If a change is significant, we will let you know, and continued use of the service means acceptance.

## 11. Governing law and jurisdiction

These terms are governed by Spanish law. For any dispute, the parties submit to the courts that have jurisdiction under the law, respecting the forum that applies to consumers.

## 12. Contact

For any question about these terms, write to {email}.`;

export const LEGAL_DEFAULTS = {
  privacy: { es: PRIVACY_ES, en: PRIVACY_EN },
  terms: { es: TERMS_ES, en: TERMS_EN },
} as const;
