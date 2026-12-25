// Traducciones al inglés: cuentas y seguridad (acceso, enlaces por email, sesiones, avisos). Clave: texto exacto en español.
export const cuentas: Record<string, string> = {
  "Es la única persona activa de 1 proyecto privado: nadie podrá abrirlo mientras su cuenta y las de sus demás miembros sigan desactivadas.": "They are the only active person in 1 private project: nobody will be able to open it while their account and those of its other members are deactivated.",
  "Es la única persona activa de {n} proyectos privados: nadie podrá abrirlos mientras su cuenta y las de sus demás miembros sigan desactivadas.": "They are the only active person in {n} private projects: nobody will be able to open them while their account and those of their other members are deactivated.",
  "La cuenta está desactivada: actívala antes de forzar el cambio de contraseña.": "The account is deactivated: activate it before forcing the password change.",
  "Tu contraseña ha cambiado mientras tanto. Vuelve a entrar.": "Your password has changed in the meantime. Sign in again.",
  // Administración de usuarios
  // Filas de Logs de versiones anteriores (ahora va dentro de «Editó a «{name}»: {changes}»).
  "Quitó el rol de administrador a «{name}»; sin asignar en proyectos que ya no ve: {count}": "Removed the admin role from “{name}”; unassigned in projects they can no longer see: {count}",
  "Editó a «{name}»: {changes}": "Edited “{name}”: {changes}",
  "Guardó a «{name}» sin cambios": "Saved “{name}” without changes",
  "nombre (antes «{from}»)": "name (previously “{from}”)",
  "email": "email",
  "ahora es administrador": "now an admin",
  "ya no es administrador": "no longer an admin",
  "ya no es administrador (sin asignar en proyectos que ya no ve: {count})": "no longer an admin (unassigned in projects they can no longer see: {count})",
  "cuenta reactivada": "account reactivated",
  "cuenta desactivada": "account deactivated",
  "Tiene que elegir una contraseña nueva al entrar": "They must choose a new password when signing in",
  "Contraseña pendiente": "Password pending",
  "Forzar cambio de contraseña de {name}": "Force password change for {name}",
  "Forzar cambio de contraseña": "Force password change",
  "Usuario creado: le hemos enviado una invitación por email": "User created: we've emailed them an invitation",
  "Recibirá un enlace por email (válido 72 horas) para elegir su contraseña.": "They will get an email link (valid for 72 hours) to choose their password.",
  "Se avisará por email a la dirección antigua del cambio.": "The old address will be notified of the change by email.",
  "Cambio forzado: su contraseña ya no vale, se han cerrado sus sesiones y le hemos enviado un enlace por email":
    "Change forced: their password no longer works, their sessions were closed and we've emailed them a link",
  "Cambio forzado: su contraseña ya no vale y se han cerrado sus sesiones": "Change forced: their password no longer works and their sessions were closed",
  "Le hemos enviado otro enlace por email: el que ya tenía ha dejado de valer": "We've emailed them another link: the one they had no longer works",
  "El que ya tenía ha dejado de valer: solo sirve este.": "The one they had no longer works: only this one does.",
  "Ya se le pidió antes y aún tiene un enlace que vale. Si sigues, ese dejará de valer y solo servirá el nuevo.":
    "They were already asked to change it and still have a working link. If you continue, that one will stop working and only the new one will.",
  "Su contraseña dejará de valer al momento y se cerrarán sus sesiones.": "Their password will stop working right away and their sessions will be closed.",
  "Le llegará un enlace por email (válido 30 minutos) para elegir otra.": "They will get an email link (valid for 30 minutes) to choose another one.",
  "Sin email configurado: tendrás un enlace de un solo uso (válido 30 minutos) para pasárselo tú.": "Email is not set up: you will get a single-use link (valid for 30 minutes) to pass on to them.",
  "Podrá seguir entrando con Google, pero antes tendrá que elegir contraseña.": "They can keep signing in with Google, but first they will have to choose a password.",
  "Generar enlace": "Generate link",
  "Copiar enlace": "Copy link",
  "Copiar enlace en lugar de enviarlo": "Copy the link instead of sending it",
  "Enlace copiado": "Link copied",
  "Enlace de restablecimiento": "Reset link",
  "Enlace para {name}": "Link for {name}",
  "Con este enlace elegirá una contraseña nueva.": "With this link they will choose a new password.",
  "Envíaselo por un canal de confianza; caduca en 30 minutos y sirve una sola vez. No volverá a mostrarse.": "Send it through a trusted channel; it expires in 30 minutes and works only once. It won't be shown again.",
  "Forzar cambio": "Force change",
  // Perfil
  "Cambiar email": "Change email",
  "Tu email actual es {email}. El cambio se hace al confirmar el enlace que enviaremos a la dirección nueva.": "Your current email is {email}. The change happens when you confirm the link we'll send to the new address.",
  "Te hemos enviado un enlace a la dirección nueva para confirmar el cambio.": "We've sent a link to the new address to confirm the change.",
  "Email nuevo": "New email",
  "Enviar confirmación": "Send confirmation",
  "Te enviaremos un enlace por email para confirmar el cambio; al confirmarlo se cerrará la sesión en todos los dispositivos.":
    "We'll email you a link to confirm the change; once confirmed, all devices will be signed out.",
  "Te hemos enviado un email: confirma el cambio con el enlace (caduca en 30 minutos).": "We've sent you an email: confirm the change with the link (expires in 30 minutes).",
  "Has abierto Pizarro sin https y aquí el navegador no puede guardar la sesión: no podrás entrar. Ábrelo en":
    "You opened Pizarro without https, and the browser can't keep your session here: you won't be able to sign in. Open it at",
  "pizarro-codigos-de-recuperacion.txt": "pizarro-recovery-codes.txt",
  "Sesiones abiertas": "Open sessions",
  "Cerrar la sesión de {device}": "Sign out {device}",
  "Dispositivos en los que has iniciado sesión. Cierra los que no reconozcas.": "Devices where you are signed in. Close any you don't recognize.",
  "Se han cerrado las demás sesiones": "The other sessions were closed",
  "Cerrar las demás": "Close the others",
  "Esta sesión": "This session",
  "Última actividad: {date}": "Last activity: {date}",
  "Sesión cerrada": "Session closed",
  // Pantallas de acceso y enlaces
  "En este servidor se entra solo con Google: la contraseña no sirve para iniciar sesión, pero tienes que elegirla para continuar.": "This server only allows signing in with Google: the password cannot be used to sign in, but you must choose one to continue.",
  "Por seguridad, antes de seguir tienes que elegir una contraseña nueva, distinta de la actual.": "For security, before continuing you must choose a new password, different from the current one.",
  "Guardar contraseña": "Save password",
  "Elige una contraseña nueva": "Choose a new password",
  "Elige tu contraseña": "Choose your password",
  "Email actualizado. Úsalo la próxima vez que inicies sesión.": "Email updated. Use it the next time you sign in.",
  "Contraseña actualizada. Se han cerrado todas las sesiones: inicia sesión con la nueva.": "Password updated. All sessions were closed: sign in with the new one.",
  "Ir a mi perfil": "Go to my profile",
  "El email de tu cuenta de Pizarro pasará a ser {email}.": "The email of your Pizarro account will become {email}.",
  "Se aplicará la contraseña nueva que elegiste en tu perfil y se cerrarán todas las sesiones abiertas.":
    "The new password you chose in your profile will be applied and all open sessions will be closed.",
  "Confirmar": "Confirm",
  "Confirmar cambio": "Confirm change",
  "Enlace no válido": "Invalid link",
  "El enlace no es válido o ha caducado. Repite el cambio desde tu perfil.": "The link is invalid or has expired. Repeat the change from your profile.",
  "El enlace no es válido o ha caducado. Pide uno nuevo.": "The link is invalid or has expired. Request a new one.",
  "Pedir un enlace nuevo": "Request a new link",
  "Confirmar el nuevo email": "Confirm the new email",
  "Confirmar el cambio de contraseña": "Confirm the password change",
  "Si existe una cuenta con ese email, te hemos enviado un enlace para elegir una contraseña nueva. Caduca en 30 minutos.":
    "If an account exists with that email, we've sent you a link to choose a new password. It expires in 30 minutes.",
  "Escribe el email de tu cuenta y te enviaremos un enlace para elegir una contraseña nueva.": "Enter your account email and we'll send you a link to choose a new password.",
  "Enviar enlace": "Send link",
  "Recuperar contraseña": "Recover password",
  "¿Olvidaste tu contraseña?": "Forgot your password?",
  "Contraseña guardada. Por seguridad se han cerrado todas las sesiones: inicia sesión con la nueva.": "Password saved. For security all sessions were closed: sign in with the new one.",
  // Emails
  "Si no has sido tú, ignora este mensaje: no se cambiará nada.": "If this wasn't you, ignore this message: nothing will change.",
  "Restablece tu contraseña de Pizarro": "Reset your Pizarro password",
  "Hola, {name}:": "Hi {name},",
  "Usa este enlace para elegir una contraseña nueva. Caduca en {n} minutos y solo sirve una vez.": "Use this link to choose a new password. It expires in {n} minutes and works only once.",
  "Elegir contraseña nueva": "Choose a new password",
  "Te han invitado a Pizarro": "You've been invited to Pizarro",
  "{admin} te ha dado de alta en Pizarro. Usa este enlace para elegir tu contraseña. Caduca en {n} horas y solo sirve una vez.":
    "{admin} has created your Pizarro account. Use this link to choose your password. It expires in {n} hours and works only once.",
  "Elegir mi contraseña": "Choose my password",
  "Confirma el cambio de contraseña": "Confirm the password change",
  "Has pedido cambiar tu contraseña de Pizarro. Confirma el cambio con este enlace; caduca en {n} minutos y solo sirve una vez.":
    "You asked to change your Pizarro password. Confirm the change with this link; it expires in {n} minutes and works only once.",
  "Confirmar el cambio": "Confirm the change",
  "Si no has sido tú, ignora este mensaje: tu contraseña actual sigue igual. Te recomendamos cambiarla.":
    "If this wasn't you, ignore this message: your current password stays the same. We recommend changing it.",
  "Tu contraseña de Pizarro ha cambiado": "Your Pizarro password has changed",
  "La contraseña de tu cuenta se ha cambiado y se han cerrado tus sesiones abiertas.": "Your account password was changed and your open sessions were closed.",
  "Si no has sido tú, avisa a un administrador de inmediato.": "If this wasn't you, tell an administrator right away.",
  "Confirma tu nuevo email en Pizarro": "Confirm your new email in Pizarro",
  "Has pedido usar esta dirección como email de tu cuenta de Pizarro. Confírmalo con este enlace; caduca en {n} minutos y solo sirve una vez.":
    "You asked to use this address as the email of your Pizarro account. Confirm it with this link; it expires in {n} minutes and works only once.",
  "Confirmar el email": "Confirm the email",
  "Se ha pedido cambiar el email de tu cuenta": "A change of your account email was requested",
  "Se ha pedido cambiar el email de tu cuenta de Pizarro a {email}. El cambio solo se hará si se confirma desde esa dirección.":
    "A change of your Pizarro account email to {email} was requested. It will only happen if confirmed from that address.",
  "Si no has sido tú, cambia tu contraseña y avisa a un administrador.": "If this wasn't you, change your password and tell an administrator.",
  "El email de tu cuenta de Pizarro ha cambiado": "Your Pizarro account email has changed",
  "El email de tu cuenta de Pizarro ya no es este: ahora es {email}.": "Your Pizarro account email is no longer this one: it is now {email}.",
  "Nuevo inicio de sesión en Pizarro": "New sign-in to Pizarro",
  "Se ha iniciado sesión en tu cuenta desde un dispositivo que no habíamos visto antes.": "Your account was signed in from a device we hadn't seen before.",
  "Dispositivo": "Device",
  "IP": "IP",
  "Desconocida": "Unknown",
  "Si has sido tú, no tienes que hacer nada. Si no, cambia tu contraseña desde «Mi perfil» y cierra las demás sesiones.":
    "If it was you, you don't need to do anything. If not, change your password from “My profile” and close the other sessions.",
  "{browser} en {os}": "{browser} on {os}",
  "Dispositivo desconocido": "Unknown device",
  // Errores del servidor (AppError / validación)
  "Debes elegir una contraseña nueva antes de continuar.": "You must choose a new password before continuing.",
  "La contraseña es demasiado larga (máximo 72 bytes; las tildes y los emojis ocupan más de uno).":
    "The password is too long (maximum 72 bytes; accented letters and emojis take more than one).",
  "El envío de emails no está configurado.": "Email sending is not configured.",
  "El enlace no es válido o ha caducado.": "The link is invalid or has expired.",
  "La contraseña nueva debe ser distinta de la actual.": "The new password must be different from the current one.",
  "No se pudo enviar el email de confirmación. Inténtalo más tarde.": "The confirmation email could not be sent. Try again later.",
  "Ese ya es tu email.": "That is already your email.",
  "Esta es tu sesión actual: usa «Cerrar sesión».": "This is your current session: use “Sign out”.",
  "Para cambiar tu propia contraseña usa «Mi perfil».": "To change your own password use “My profile”.",

  // Google, verificación en dos pasos y modo «solo Google»
  "El acceso con contraseña está desactivado en este servidor. Entra con Google.":
    "Password sign-in is disabled on this server. Sign in with Google.",
  "Demasiados intentos. Vuelve a introducir tu contraseña.":
    "Too many attempts. Enter your password again.",
  "Ha cambiado la clave de cifrado del servidor y tu app de autenticación no se puede comprobar. Entra con un código de recuperación o pide a quien administra Pizarro que restablezca tu verificación en dos pasos.":
    "The server's encryption key has changed, so your authenticator app can't be checked. Sign in with a recovery code, or ask whoever runs Pizarro to reset your two-step verification.",
  "Código incorrecto o caducado.":
    "Incorrect or expired code.",
  "Tiene activada la verificación en dos pasos":
    "Has two-step verification enabled",
  "Desvincular Google de {name}": "Unlink Google from {name}",
  "Desvincular Google": "Unlink Google",
  "Desvincular": "Unlink",
  "Se cerrarán sus sesiones. Tendrá que entrar con su contraseña: entrar con Google con el mismo email no vuelve a vincular la cuenta hasta que use su contraseña o tú pulses «Permitir Google». Los documentos de Drive no se ven afectados.":
    "Their sessions will be closed. They will have to sign in with their password: signing in with Google using the same email will not link the account again until they use their password or you click \"Allow Google\". Drive documents are not affected.",
  "Google permitido: podrá volver a vincularse al entrar con Google": "Google allowed: it can be linked again when they sign in with Google",
  "Google desvinculado: no se vuelve a enlazar solo": "Google unlinked: it will not link again on its own",
  "Google bloqueado": "Google blocked",
  "Permitir Google a {name}": "Allow Google for {name}",
  "Permitir Google": "Allow Google",
  "Esa persona no tiene Google bloqueado.": "That person does not have Google blocked.",
  "Tu cuenta de Google está desvinculada. Entra con tu contraseña o pide a un administrador que la permita de nuevo.":
    "Your Google account is unlinked. Sign in with your password or ask an administrator to allow it again.",
  "Google desvinculado: se han cerrado sus sesiones": "Google unlinked: their sessions have been closed",
  "Esa persona no tiene una cuenta de Google vinculada.": "That person has no linked Google account.",
  "Se ha desvinculado tu cuenta de Google de Pizarro": "Your Google account has been unlinked from Pizarro",
  "Un administrador ha desvinculado tu cuenta de Google del acceso a Pizarro y se han cerrado tus sesiones. Entra con tu contraseña; después podrás volver a entrar con Google.":
    "An administrator has unlinked your Google account from Pizarro sign-in and your sessions have been closed. Sign in with your password; after that you can sign in with Google again.",
  "Si no esperabas este cambio, avisa a un administrador.": "If you were not expecting this change, tell an administrator.",
  "Ha entrado con Google":
    "Has signed in with Google",
  "Restablecer la verificación en dos pasos de {name}":
    "Reset two-step verification for {name}",
  "Restablecer la verificación en dos pasos":
    "Reset two-step verification",
  "Verificación en dos pasos restablecida":
    "Two-step verification reset",
  "Se borrarán su método y sus códigos de recuperación.": "Their method and recovery codes will be deleted.",
  "Obligatoria para administradores, también al entrar con Google.":
    "Required for administrators, also when signing in with Google.",
  "Añade un segundo código al entrar, con contraseña o con Google.": "Adds a second code when you sign in, with a password or with Google.",
  "He guardado los códigos":
    "I have saved the codes",
  "Activada":
    "Enabled",
  "App de autenticación":
    "Authenticator app",
  "Código por email":
    "Email code",
  "{n} códigos de recuperación sin usar":
    "{n} unused recovery codes",
  "Desactivada":
    "Disabled",
  "Cambiar de método":
    "Change method",
  "Activar":
    "Turn on",
  "Generar códigos de recuperación nuevos":
    "Generate new recovery codes",
  "Verificación en dos pasos desactivada.":
    "Two-step verification disabled.",
  "Generar":
    "Generate",
  "Iniciar sesión con Google":
    "Sign in with Google",
  "o con tu email":
    "or with your email",
  "Acceso de emergencia (administradores)":
    "Emergency access (administrators)",
  "La verificación ya está activada. Puedes generar códigos de recuperación nuevos en «Mi perfil».":
    "Verification is already enabled. You can generate new recovery codes in “My profile”.",
  "Los administradores deben activar la verificación en dos pasos antes de entrar.":
    "Administrators must turn on two-step verification before signing in.",
  "Volver":
    "Back",
  "Te hemos enviado un código a tu email.":
    "We've sent a code to your email.",
  "Escribe el código de 6 dígitos que te hemos enviado por email, o un código de recuperación.":
    "Enter the 6-digit code we emailed you, or a recovery code.",
  "Escribe el código de 6 dígitos de tu app de autenticación, o un código de recuperación.":
    "Enter the 6-digit code from your authenticator app, or a recovery code.",
  "Recordar este dispositivo 14 días":
    "Remember this device for 14 days",
  "Verificar":
    "Verify",
  "Código reenviado.":
    "Code sent again.",
  "Reenviar código":
    "Resend code",
  "Configura la verificación en dos pasos":
    "Set up two-step verification",
  "Elige cómo quieres recibir el segundo código al entrar con contraseña.":
    "Choose how you want to get the second code when signing in with a password.",
  "Añade esta cuenta en tu app de autenticación (Google Authenticator, Aegis, 1Password…) escaneando el código QR o con la clave, y escribe el código de 6 dígitos que te muestre.":
    "Add this account to your authenticator app (Google Authenticator, Aegis, 1Password…) by scanning the QR code or with the key, and enter the 6-digit code it shows.",
  "Clave secreta":
    "Secret key",
  "Copiar clave":
    "Copy key",
  "Abrir en la app":
    "Open in app",
  "Te hemos enviado un código de 6 dígitos a tu email. Escríbelo aquí.":
    "We've emailed you a 6-digit code. Enter it here.",
  "Pide un código a tu email.":
    "Request a code by email.",
  "Reenviar":
    "Resend",
  "Enviar código":
    "Send code",
  "Código de verificación":
    "Verification code",
  "Atrás":
    "Back",
  "Guarda estos códigos en un sitio seguro. Cada uno sirve una sola vez si pierdes el acceso a tu app o a tu email, y no volverán a mostrarse.":
    "Keep these codes somewhere safe. Each one works once if you lose access to your app or email, and they will not be shown again.",
  "Tu código de verificación de Pizarro: {code}":
    "Your Pizarro verification code: {code}",
  "Tu código de verificación es {code}. Caduca en {n} minutos y solo sirve una vez.":
    "Your verification code is {code}. It expires in {n} minutes and works only once.",
  "Si no has sido tú quien intenta entrar, cambia tu contraseña: alguien la conoce.":
    "If it wasn't you trying to sign in, change your password: someone knows it.",
  "Cambios en la verificación en dos pasos de tu cuenta":
    "Changes to your account's two-step verification",
  "Se ha activado o cambiado la verificación en dos pasos de tu cuenta de Pizarro.":
    "Two-step verification on your Pizarro account has been enabled or changed.",
  "Se ha desactivado la verificación en dos pasos de tu cuenta de Pizarro.":
    "Two-step verification on your Pizarro account has been disabled.",
  "Un administrador ha restablecido la verificación en dos pasos de tu cuenta de Pizarro.":
    "An administrator has reset two-step verification on your Pizarro account.",
  "Si no has sido tú, cambia tu contraseña y avisa a un administrador de inmediato.":
    "If it wasn't you, change your password and tell an administrator immediately.",
  "No hay ninguna cuenta con ese email de Google; pide a un administrador que te dé de alta.":
    "There is no account with that Google email; ask an administrator to add you.",
  "Google no ha verificado ese email.":
    "Google has not verified that email.",
  "El inicio de sesión con Google ha caducado o no es válido. Vuelve a intentarlo.":
    "Google sign-in has expired or is not valid. Try again.",
  "Has cancelado el inicio de sesión con Google.":
    "You canceled the Google sign-in.",
  "El inicio de sesión con Google no está configurado en el servidor.":
    "Google sign-in is not configured on the server.",
  "No se pudo iniciar sesión con Google. Inténtalo de nuevo.":
    "Could not sign in with Google. Try again.",
  "La verificación ha caducado. Vuelve a entrar.":
    "Verification has expired. Sign in again.",
  "Demasiados envíos. Espera unos minutos.":
    "Too many sends. Wait a few minutes.",
  "No se pudo enviar el código por email.":
    "The code could not be sent by email.",
  "El email de Pizarro no funciona y el código no ha salido. Inténtalo de nuevo; si sigue igual, quien instaló Pizarro debe corregir las variables SMTP_* del servidor (o quitarlas de momento) y reiniciarlo.":
    "Pizarro's email is not working and the code was not sent. Try again; if it keeps failing, whoever installed Pizarro must fix the server's SMTP_* variables (or remove them for now) and restart it.",
  "El email de Pizarro no funciona y el código no ha salido. Inténtalo de nuevo; si sigue igual, otro administrador puede corregirlo en Administración → Integraciones, o quien instaló Pizarro, con las variables SMTP_* del servidor.":
    "Pizarro's email is not working and the code was not sent. Try again; if it keeps failing, another administrator can fix it in Administration → Integrations, or whoever installed Pizarro, with the server's SMTP_* variables.",
  "La verificación en dos pasos es obligatoria para administradores. Puedes cambiar de método.":
    "Two-step verification is required for administrators. You can change method.",
  "Activa primero la verificación en dos pasos.":
    "Turn on two-step verification first.",
  "La configuración ha caducado. Empieza de nuevo.":
    "The setup has expired. Start again.",
  "Demasiados intentos. Empieza de nuevo.":
    "Too many attempts. Start again.",
  "Para cambiar tu propia verificación usa «Mi perfil».":
    "To change your own verification use “My profile”.",
  "Esa persona no tiene activada la verificación en dos pasos.":
    "That person doesn't have two-step verification enabled.",
  "Código enviado a tu email": "Code sent to your email",
  "Para confirmar que la cuenta es tuya, escribe también el código que te hemos enviado por email.": "To confirm the account is yours, also enter the code we sent you by email.",
  "El código del email no es correcto o ha caducado.": "The email code is incorrect or has expired.",
  "Código QR para añadir la cuenta en tu app de autenticación": "QR code to add the account in your authenticator app",
  "Este servidor no tiene configurado el envío de emails": "This server does not have email sending configured",
  "Por eso no podemos enviarte un enlace para elegir una contraseña nueva. Estas son las opciones:": "So we cannot send you a link to choose a new password. These are your options:",
  "Entra con tu cuenta de Google, si tu email está dado de alta.": "Sign in with your Google account, if your email is registered.",
  "Pide a un administrador que te genere un enlace para elegir una contraseña nueva (Administración → Usuarios → Forzar cambio de contraseña). Te lo pasará por otro canal; sirve una sola vez y caduca en 30 minutos.": "Ask an administrator to generate a link for you to choose a new password (Administration → Users → Force password change). They will pass it to you through another channel; it works only once and expires in 30 minutes.",
  "Si eres quien administra el servidor, genera el enlace desde su terminal:": "If you run the server, generate the link from its terminal:",
  "Sin email ni acceso con Google: quien olvide su contraseña tendrá que pedirte que le fuerces el cambio.": "No email or Google sign-in: anyone who forgets their password will have to ask you to force a change.",

  // Códigos de recuperación: contador con 1
  "1 código de recuperación sin usar": "1 unused recovery code",
  // Invitación completada: la cuenta es nueva, no hay sesiones que cerrar.
  "Contraseña guardada. Ya puedes iniciar sesión con tu email y la contraseña que acabas de elegir.": "Password saved. You can now sign in with your email and the password you just chose.",

  // Administración → Usuarios: invitación pendiente, reenviarla e idioma al dar de alta
  "Invitación pendiente": "Invitation pending",
  "Aún no ha entrado ni ha elegido su contraseña": "Has not signed in or chosen a password yet",
  "Reenviar invitación": "Resend invitation",
  "Reenviar invitación a {name}": "Resend invitation to {name}",
  "Invitación reenviada a {email}: el enlace anterior ya no vale": "Invitation resent to {email}: the previous link no longer works",
  "El de su interfaz y el de la invitación. Podrá cambiarlo en «Mi perfil».": "Used for their interface and the invitation. They can change it in “My profile”.",
  "El de su interfaz. Podrá cambiarlo en «Mi perfil».": "Used for their interface. They can change it in “My profile”.",
  "La cuenta está desactivada: actívala antes de reenviar la invitación.": "The account is deactivated: activate it before resending the invitation.",
  "Esta persona ya ha entrado alguna vez: usa «Forzar cambio de contraseña».": "This person has already signed in: use “Force password change”.",
  // Quitar el rol de administrador
  "Las tarjetas que tenga asignadas en proyectos de equipo en los que no trabaja quedarán sin asignar.": "Cards assigned to them in team projects they do not work on will be unassigned.",
  // Forzar cambio de contraseña: también desconecta lo que funciona sin sesión
  "También se desconectan su calendario suscrito, Telegram, WhatsApp y Google Drive.": "Their calendar subscription, Telegram, WhatsApp and Google Drive are also disconnected.",
  // Verificación en dos pasos al entrar: qué hacer si no tienes los códigos
  "¿Sin acceso a tus códigos? Pide a un administrador que restablezca tu verificación en dos pasos; si eres el único administrador, sigue la guía":
    "Can't get your codes? Ask an administrator to reset your two-step verification; if you are the only administrator, follow the guide",
  "«Nadie puede entrar como administrador»": "“No administrator can sign in”",
  // Miembros de un proyecto: aviso al añadir a alguien e invitación a un proyecto (emails y errores)
  "{admin} te ha invitado al proyecto «{project}» en Pizarro": "{admin} has invited you to the “{project}” project in Pizarro",
  "{admin} te ha invitado al proyecto «{project}» en el Pizarro de {org}": "{admin} has invited you to the “{project}” project in {org}’s Pizarro",
  "{admin} te ha dado de alta en Pizarro y te ha añadido al proyecto «{project}». Usa este enlace para elegir tu contraseña; después entrarás en su tablero. Caduca en {n} horas y solo sirve una vez.":
    "{admin} has created a Pizarro account for you and added you to the “{project}” project. Use this link to choose your password; then you'll go straight to its board. It expires in {n} hours and can only be used once.",
  "{admin} te ha dado de alta en el Pizarro de {org} y te ha añadido al proyecto «{project}». Usa este enlace para elegir tu contraseña; después entrarás en su tablero. Caduca en {n} horas y solo sirve una vez.": "{admin} has created an account for you in {org}’s Pizarro and added you to the “{project}” project. Use this link to choose your password; then you'll go straight to its board. It expires in {n} hours and can only be used once.",
  "{name} te ha añadido al proyecto «{project}»": "{name} has added you to the “{project}” project",
  "{name} te ha añadido al proyecto «{project}» de Pizarro. Ya puedes ver su tablero.": "{name} has added you to the “{project}” project in Pizarro. You can now see its board.",
  "Abrir el tablero": "Open the board",
  "Puedes elegir qué avisos te llegan por email en «Mi perfil → Avisos».": "You can choose which notifications you get by email in “My profile → Notifications”.",
  "Ya hay una cuenta con ese email: añádela con «Añadir miembro…».": "There is already an account with that email: add it with “Add member…”.",
  // Editar un usuario: otro administrador lo ha cambiado mientras tanto
  "Los datos han cambiado mientras tanto: recarga la página.": "The data has changed in the meantime: reload the page.",
  // Invitación con el nombre de la organización (ronda 59)
  "Te han invitado al Pizarro de {org}": "You've been invited to {org}'s Pizarro",
  "{admin} te ha dado de alta en el Pizarro de {org}. Usa este enlace para elegir tu contraseña. Caduca en {n} horas y solo sirve una vez.": "{admin} has created your account in {org}'s Pizarro. Use this link to choose your password. It expires in {n} hours and works only once.",
  // Invitar por email a un proyecto: el email es de una cuenta desactivada
  "Hay una cuenta desactivada con ese email: actívala en Administración → Usuarios.": "There is a deactivated account with that email: activate it in Administration → Users.",
  // Nombres reservados (imitan a Pizarro o a su administración)
  "Ese nombre está reservado porque podría confundirse con un mensaje de Pizarro. Elige otro.": "That name is reserved because it could be mistaken for a message from Pizarro. Choose another one.",
  // «Generar enlace de invitación nuevo» (sin email configurado; el anterior deja de valer, se confirma)
  "Generar enlace de invitación nuevo": "Generate new invitation link",
  "Generar enlace de invitación nuevo para {name}": "Generate a new invitation link for {name}",
  "Enlace de invitación nuevo: el anterior ya no vale": "New invitation link: the previous one no longer works",
  "Enlace de invitación de {name}": "Invitation link for {name}",
  "El enlace anterior ya no vale. Este no volverá a mostrarse: si lo pierdes, genera otro.": "The previous link no longer works. This one won't be shown again: if you lose it, generate another one.",
  "La cuenta está desactivada: actívala antes de generar otro enlace de invitación.": "The account is deactivated: activate it before generating another invitation link.",
  // «Generar enlace de invitación nuevo»: su título y la confirmación (el anterior deja de valer)
  "Genera un enlace de invitación nuevo; el anterior deja de valer": "Generates a new invitation link; the previous one stops working",
  "Se generará un enlace de invitación nuevo para {name}. El que ya le hayas pasado dejará de valer.": "A new invitation link will be generated for {name}. The one you already gave them will stop working.",
  "Generar enlace nuevo": "Generate new link",
  // Recuperar contraseña sin email (ronda 62): solo la orden de la instalación que corre (setupCodeSource)
  "Si eres quien administra el servidor, genera el enlace en la pestaña Console del servicio de Pizarro en Railway:": "If you run the server, generate the link in the Console tab of the Pizarro service on Railway:",
  "Si eres quien administra el servidor, genera el enlace desde una terminal en la carpeta de Pizarro:": "If you run the server, generate the link from a terminal in the Pizarro folder:",
  "(en Railway, en la pestaña Console del servicio de Pizarro:": "(on Railway, in the Console tab of the Pizarro service:",
  "También puedes configurar el envío de emails (SMTP).": "You can also set up email sending (SMTP).",
  // Recuperar contraseña sin email en Render y Fly.io (setupCodeSource)
  "Si eres quien administra el servidor, genera el enlace en la pestaña Shell del servicio de Pizarro en Render:": "If you run the server, generate the link in the Shell tab of the Pizarro service on Render:",
  "Si eres quien administra el servidor, genera el enlace desde tu terminal con flyctl:": "If you run the server, generate the link from your terminal with flyctl:",
  // «Nuevo usuario» siempre como invitación; enlace a la vista si no hay email o el envío falla (ronda 62)
  "Sin email configurado: al crearla verás un enlace (válido 72 horas) para pasárselo y que elija su contraseña.": "Email is not set up: once you create the account you'll see a link (valid for 72 hours) to share with them so they can choose their password.",
  "Este enlace no volverá a mostrarse; si lo pierdes, puedes generar otro desde su fila.": "This link won't be shown again; if you lose it, you can generate another one from their row.",
  "No se pudo enviar el email: pásale el enlace.": "The email could not be sent: share the link with them.",
  // Final de /reset con «solo Google» (AUTH_GOOGLE_ONLY): entra con Google, no con la contraseña
  "Contraseña guardada. En este servidor se entra con Google: pulsa «Iniciar sesión con Google» con {email}.": "Password saved. On this server you sign in with Google: click “Sign in with Google” and use {email}.",
  "Contraseña guardada. Por seguridad se han cerrado todas las sesiones. En este servidor se entra con Google: pulsa «Iniciar sesión con Google» con {email}.": "Password saved. For security, all sessions have been signed out. On this server you sign in with Google: click “Sign in with Google” and use {email}.",
  // Aviso del enlace recién creado con el email configurado (y caído): en su fila está «Reenviar invitación»
  "Este enlace no volverá a mostrarse; si lo pierdes, puedes reenviar la invitación desde su fila.": "This link won't be shown again; if you lose it, you can resend the invitation from their row.",
  // Forzar cambio de contraseña: el servidor también lo rechaza a una invitación pendiente
  "Esta persona aún no ha aceptado la invitación: reenvíasela en lugar de forzar el cambio.": "This person hasn't accepted the invitation yet: resend it instead of forcing a change.",
  // Segundo paso por email: el código no ha salido por el tope de envíos de la persona (la pantalla lo dice)
  "Escribe un código de recuperación o, pasados unos minutos, pulsa «Reenviar código» y escribe el de 6 dígitos del email.":
    "Enter a recovery code or, in a few minutes, click “Resend code” and enter the 6-digit code from the email.",

  // Aviso al quitar, desactivar o borrar a alguien del que dependen columnas o informes
  "Desactivar a {name}": "Deactivate {name}",
  "Desactivar usuario": "Deactivate user",
  "{a} y {b}": "{a} and {b}",
  "«{column}» ({project})": "“{column}” ({project})",
  "«{project}»": "“{project}”",
  "es la persona de la columna {columns}": "they're the person of the column {columns}",
  "es la persona de las columnas {columns}": "they're the person of the columns {columns}",
  "recibe el informe semanal de {projects}": "they receive the weekly report of {projects}",
  "programó el informe semanal de {projects}": "they scheduled the weekly report of {projects}",
  "eres la persona de la columna {columns}": "you're the person of the column {columns}",
  "eres la persona de las columnas {columns}": "you're the person of the columns {columns}",
  "recibes el informe semanal de {projects}": "you receive the weekly report of {projects}",
  "programaste el informe semanal de {projects}": "you scheduled the weekly report of {projects}",
  "tiene columnas o informes semanales en proyectos que no ves": "they have columns or weekly reports in projects you can't see",
  "tienes columnas o informes semanales en proyectos que no ves": "you have columns or weekly reports in projects you can't see",
  "{text} y en otros proyectos que no ves": "{text}, and in other projects you can't see",
  "Eso dejará de funcionar hasta que se vuelva a configurar.": "That will stop working until it's set up again.",
  "Tu email es el contacto público de la política de privacidad y seguirá publicado: cámbialo antes en Administración → Textos legales, o pídeselo a un administrador.":
    "Your email is the public contact of the privacy policy and will stay published: change it first in Administration → Legal texts, or ask an administrator to do it.",
  "Su email es el contacto público de la política de privacidad: si se va, cámbialo en Administración → Textos legales.":
    "Their email is the public contact of the privacy policy: if they're leaving, change it in Administration → Legal texts.",

  // «Nuevo usuario»: preguntar al cerrar con datos escritos
  "Has escrito los datos de una persona nueva y aún no la has creado. ¿Cerrar y descartarlos?": "You've filled in a new person's details and haven't created them yet. Close and discard them?",
  "Se ha cerrado la sesión de {name}, que estaba abierta en este navegador.": "Signed {name} out: their session was open in this browser.",
};
