#!/bin/sh
# Instalador de Pizarro con Docker Compose (POSIX sh, se puede repetir sin riesgo).

#   cd deploy && ./install.sh                  pregunta el dominio (o modo red local)
#   ./install.sh --domain pizarro.example.com  sin preguntas
#   ./install.sh --local                       solo red local, por HTTP (sin dominio)
#   ./install.sh --no-start                    solo prepara deploy/.env y el kit de recuperación
#   ./install.sh --version 1.47.0              fija esa versión de la imagen (ghcr.io/pla87/pizarro:1.47.0)
#   ./install.sh --unpin                       vuelve a seguir «latest» (quita una versión fijada antes)
#   ./install.sh --build                       construye la imagen aquí, desde el código, en vez de descargarla

# Qué hace: comprueba Docker, crea deploy/.env con secretos aleatorios fuertes (nunca pisa los que ya
# existen), arranca los contenedores, espera a que la app esté sana, muestra la URL y el código del
# asistente de configuración (/setup) y escribe deploy/recovery-kit.txt para guardarlo FUERA del servidor.
# Guía completa: docs/INSTALL.md.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
ENV_FILE="$DIR/.env"
EXAMPLE="$DIR/.env.example"
KIT="$DIR/recovery-kit.txt"

DOMAIN_ARG="${DOMAIN:-}"
LOCAL=0
START=1
VERSION_ARG=""
UNPIN=0
BUILD="${PIZARRO_BUILD:-0}"
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) [ $# -ge 2 ] || { echo "Falta el valor de --domain" >&2; exit 2; }; DOMAIN_ARG="$2"; shift ;;
    --domain=*) DOMAIN_ARG="${1#--domain=}" ;;
    --local) LOCAL=1 ;;
    --no-start) START=0 ;;
    --version) [ $# -ge 2 ] || { echo "Falta el valor de --version" >&2; exit 2; }; VERSION_ARG="$2"; shift ;;
    --version=*) VERSION_ARG="${1#--version=}" ;;
    --unpin) UNPIN=1 ;;
    --build) BUILD=1 ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $1 (prueba --help)" >&2; exit 2 ;;
  esac
  shift
done

VERSION_ARG="${VERSION_ARG#v}"
case "$VERSION_ARG" in
  "") ;;
  *[!0-9.]*|.*|*.|*..*) echo "La versión «$VERSION_ARG» no es válida (se espera X.Y.Z, p. ej. 1.47.0)." >&2; exit 2 ;;
  *.*.*) ;;
  *) echo "La versión «$VERSION_ARG» no es válida (se espera X.Y.Z, p. ej. 1.47.0)." >&2; exit 2 ;;
esac
[ "$BUILD" = 1 ] || BUILD=0

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# --- Requisitos ---------------------------------------------------------------
if [ "$START" = 1 ]; then
  command -v docker >/dev/null 2>&1 || die "Docker no está instalado. Instálalo (https://docs.docker.com/engine/install/) y vuelve a ejecutar este script."
  docker compose version >/dev/null 2>&1 || die "Falta el plugin «docker compose». Instálalo (paquete docker-compose-plugin) y vuelve a ejecutar este script."
  docker info >/dev/null 2>&1 || die "No se puede hablar con el demonio de Docker. ¿Está arrancado? ¿Tu usuario está en el grupo «docker» (o usas sudo)?"
fi

# --- Utilidades ---------------------------------------------------------------
# Aleatorios fuertes: openssl si existe; si no, /dev/urandom.
rand_hex() { # $1 = bytes
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex "$1"
  else od -An -N "$1" -tx1 /dev/urandom | tr -d ' \n'; echo; fi
}
rand_b64() { # $1 = bytes
  if command -v openssl >/dev/null 2>&1; then openssl rand -base64 "$1" | tr -d '\n'; echo
  else head -c "$1" /dev/urandom | base64 | tr -d '\n'; echo; fi
}

# Valor de una variable del .env (sin comillas); vacío si no está.
get_var() {
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 | sed 's/^"//; s/"[[:space:]]*$//'
}

# Fija KEY="valor" en el .env (reemplaza la línea o la añade). Los valores van por el entorno de awk: sin problemas de escapes.
set_var() {
  tmp=$(mktemp)
  K="$1" V="$2" awk 'BEGIN { k = ENVIRON["K"]; v = ENVIRON["V"]; done = 0 }
    $0 ~ ("^" k "=") && !done { print k "=\"" v "\""; done = 1; next }
    { print }
    END { if (!done) print k "=\"" v "\"" }' "$ENV_FILE" >"$tmp"
  cat "$tmp" >"$ENV_FILE"
  rm -f "$tmp"
}

# Quita la variable del .env.
unset_var() {
  tmp=$(mktemp)
  grep -v "^$1=" "$ENV_FILE" >"$tmp" || true
  cat "$tmp" >"$ENV_FILE"
  rm -f "$tmp"
}

# Fija la variable solo si está vacía o no existe: nunca pisa un secreto que ya había.
set_if_empty() { # $1 = nombre, $2 = valor
  if [ -z "$(get_var "$1")" ]; then set_var "$1" "$2"; return 0; fi
  return 1
}

# Dirección del modo red local, tal como irá en APP_URL (http://…): un nombre o una IPv4 (servidor.local, 192.168.1.10)
# o una IPv6 entre corchetes ([fd00::1]), con :puerto opcional. Nada de espacios, comillas ni otros caracteres.
valid_local_host() { # $1 = dirección
  h=$1
  port=""
  case "$h" in
    \[*\]:*) port=${h##*\]:}; h=${h%\]:*}; h=${h#\[}; v6=1 ;;
    \[*\]) h=${h#\[}; h=${h%\]}; v6=1 ;;
    *:*) port=${h##*:}; h=${h%:*}; v6=0 ;;
    *) v6=0 ;;
  esac
  if [ -n "$port" ] || [ "$1" != "${1%:}" ]; then
    case "$port" in ""|*[!0-9]*|0*) return 1 ;; esac
    [ "${#port}" -le 5 ] && [ "$port" -le 65535 ] || return 1
  fi
  if [ "$v6" = 1 ]; then
    case "$h" in ""|*[!0-9a-f:.]*) return 1 ;; *:*) return 0 ;; *) return 1 ;; esac
  fi
  case "$h" in ""|*[!a-z0-9.-]*|.*|-*|*..*|*.|*-) return 1 ;; esac
  return 0
}

ask() { # $1 = pregunta, $2 = valor por defecto
  if [ -t 0 ]; then
    printf '%s [%s]: ' "$1" "$2" >&2
    read -r reply || reply=""
    printf '%s\n' "${reply:-$2}"
  else
    printf '%s\n' "$2"
  fi
}

# --- ¿Hay ya una base de datos de Pizarro en este servidor? ---------------------
# Sin la contraseña de PostgreSQL en .env se generaría una nueva, pero un volumen que ya existe conserva la suya: la app
# no podría entrar y, si es de otra instalación en marcha, se la dejaría parada (comparten nombre de proyecto). Se
# comprueba antes de crear nada.
if [ -z "$(get_var POSTGRES_PASSWORD)" ] && command -v docker >/dev/null 2>&1; then
  project="${COMPOSE_PROJECT_NAME:-pizarro}"
  if docker volume ls -q 2>/dev/null | grep -qx "${project}_pgdata"; then
    other=$(docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | grep -v "^$DIR\$" | head -n 1) || other=""
    if [ -n "$other" ] && [ -f "$other/.env" ]; then
      die "En este servidor ya hay un Pizarro, en $(dirname "$other"). No se ha tocado nada. Para actualizarlo, usa esa carpeta (--dir $(dirname "$other")); en un mismo servidor solo cabe una instalación."
    fi
    die "Este servidor ya tiene datos de Pizarro (volumen ${project}_pgdata), pero falta su contraseña en $ENV_FILE. No se ha tocado nada.
  Si quieres esos datos: recupera el deploy/.env de antes o sigue docs/INSTALL.md, sección 6.4 («He perdido deploy/.env»).
  Si quieres empezar de cero y perderlos para siempre: borra los contenedores que queden y el volumen (docker volume rm ${project}_pgdata ${project}_uploads) y repite."
  fi
fi

# --- .env ---------------------------------------------------------------------
umask 077
if [ ! -f "$ENV_FILE" ]; then
  [ -f "$EXAMPLE" ] || die "No encuentro $EXAMPLE. Ejecuta el script desde el repositorio completo."
  cp "$EXAMPLE" "$ENV_FILE"
  say "Creado $ENV_FILE a partir de .env.example."
else
  say "Ya existe $ENV_FILE: se conservan sus valores y solo se rellena lo que falte."
fi
chmod 600 "$ENV_FILE"

# Dominio y URL: solo se preguntan si todavía no están definidos con un valor real.
cur_domain=$(get_var DOMAIN)
cur_url=$(get_var APP_URL)
case "$cur_domain" in ""|pizarro.example.com) cur_domain="" ;; esac
case "$cur_url" in ""|https://pizarro.example.com) cur_url="" ;; esac

if [ -z "$cur_domain" ] || [ -z "$cur_url" ]; then
  if [ "$LOCAL" = 1 ]; then
    mode=local
  elif [ -n "$DOMAIN_ARG" ]; then
    mode=domain
  elif [ -t 0 ]; then
    say ""
    say "¿Cómo se va a acceder a Pizarro?"
    say "  1) Con un dominio público (HTTPS automático; el DNS ya debe apuntar a este servidor)"
    say "  2) Solo en red local, por HTTP y sin dominio"
    choice=$(ask "Elige 1 o 2" 1)
    if [ "$choice" = 2 ]; then mode=local; else mode=domain; fi
  else
    die "Sin terminal no puedo preguntar el dominio: usa --domain pizarro.example.com o --local."
  fi

  if [ "$mode" = local ]; then
    ip=$(hostname -I 2>/dev/null | awk '{print $1}') || ip=""
    host=$(ask "Dirección con la que se entrará (IP o nombre del servidor)" "${ip:-localhost}")
    # Como el dominio: sin http:// ni ruta y en minúsculas. Una IPv6 sin corchetes (la de hostname -I) se pone entre ellos.
    host=$(printf '%s' "$host" | tr 'A-Z' 'a-z' | sed 's#^https\{0,1\}://##; s#/.*$##')
    case "$host" in \[*) ;; *:*:*) host="[$host]" ;; esac
    valid_local_host "$host" || die "La dirección «$host» no es válida: escribe una IP (192.168.1.10 o [fd00::1]) o el nombre del servidor (servidor.local), con :puerto si hace falta."
    set_var DOMAIN ":80"
    set_var APP_URL "http://$host"
  else
    dom="$DOMAIN_ARG"
    [ -n "$dom" ] || dom=$(ask "Dominio de Pizarro (p. ej. pizarro.miempresa.com)" "")
    dom=$(printf '%s' "$dom" | tr 'A-Z' 'a-z' | sed 's#^https\{0,1\}://##; s#/.*$##')
    case "$dom" in
      ""|*[!a-z0-9.-]*|.*|*..*|-*|*-) die "El dominio «$dom» no es válido." ;;
      *[!0-9.]*.*|*.*[!0-9.]*) ;;
      *.*) die "«$dom» es una dirección IP, no un dominio: para una IP no hay certificado HTTPS y el navegador daría error. Usa un dominio que apunte a este servidor o, si es solo para tu red local, --local." ;;
      *) die "El dominio «$dom» no es válido (falta el sufijo, p. ej. .com)." ;;
    esac
    set_var DOMAIN "$dom"
    set_var APP_URL "https://$dom"
  fi
fi

# Imagen: por defecto la publicada (ghcr.io/pla87/pizarro:latest). --version la fija; --unpin vuelve a «latest».
# Solo se toca un valor que ponga este script (ghcr.io/pla87/pizarro:…): un registro propio se respeta.
IMAGE_REPO="ghcr.io/pla87/pizarro"
if [ -n "$VERSION_ARG" ]; then
  set_var PIZARRO_IMAGE "$IMAGE_REPO:$VERSION_ARG"
  say "Imagen fijada a $IMAGE_REPO:$VERSION_ARG."
elif [ "$UNPIN" = 1 ]; then
  case "$(get_var PIZARRO_IMAGE)" in "$IMAGE_REPO":*) unset_var PIZARRO_IMAGE ;; esac
fi
# Construir en este servidor = añadir compose.build.yml a la lista de ficheros de Compose (queda en .env, así
# «docker compose up -d --build» funciona después sin más). Sin --build se quita esa marca si la puso este script.
cur_cf=$(get_var COMPOSE_FILE)
if [ "$BUILD" = 1 ]; then
  cf="compose.yml:compose.build.yml"
  [ ! -f "$DIR/compose.override.yml" ] || cf="$cf:compose.override.yml"
  set_var COMPOSE_FILE "$cf"
  # Con la imagen publicada fijada no tiene sentido construir: se construye con el nombre local.
  case "$(get_var PIZARRO_IMAGE)" in "$IMAGE_REPO":*) unset_var PIZARRO_IMAGE ;; esac
else
  case "$cur_cf" in compose.yml:compose.build.yml|compose.yml:compose.build.yml:compose.override.yml) unset_var COMPOSE_FILE ;; esac
fi

# Secretos: solo los que faltan.
created=""
if set_if_empty POSTGRES_PASSWORD "$(rand_hex 24)"; then
  created="$created POSTGRES_PASSWORD"
  # Base de datos nueva: la app usa un rol sin superusuario (deploy/postgres-init). En una instalación
  # existente no se toca: su base ya se creó sin ese rol (migración manual en docs/INSTALL.md, sección 8).
  set_if_empty APP_DB_USER "pizarro_app" || true
  set_if_empty APP_DB_PASSWORD "$(rand_hex 24)" && created="$created APP_DB_PASSWORD"
fi
fresh=0
set_if_empty SESSION_SECRET "$(rand_b64 48)" && created="$created SESSION_SECRET" && fresh=1
set_if_empty BACKUP_KEY "$(rand_b64 32)" && created="$created BACKUP_KEY"
# Claves separadas solo en una instalación nueva: en una existente, crearlas ahora dejaría ilegibles los
# secretos del segundo paso ya cifrados con SESSION_SECRET (para separarlas, ver docs/MANUAL.md 4.4).
if [ "$fresh" = 1 ]; then
  set_if_empty TOKEN_SECRET "$(rand_b64 48)" && created="$created TOKEN_SECRET"
  set_if_empty ENCRYPTION_KEY "$(rand_b64 48)" && created="$created ENCRYPTION_KEY"
fi
if [ -n "$created" ]; then say "Secretos generados:$created"; else say "Los secretos ya existían: no se ha cambiado ninguno."; fi

for v in POSTGRES_PASSWORD SESSION_SECRET BACKUP_KEY DOMAIN APP_URL; do
  [ -n "$(get_var "$v")" ] || die "Falta $v en $ENV_FILE."
done

# Docker Compose sustituye $algo dentro de los valores (vacío si no existe): una contraseña con «$» llega recortada a la
# app y solo se nota en que el correo o las copias externas no conectan. Entre comillas simples va tal cual.
dollar=$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$ENV_FILE" | grep -vE "^[^=]*='" | sed 's/\$\$//g; s/[[:space:]]#.*$//' | grep -F '$' | sed 's/=.*//' | tr '\n' ' ') || true
if [ -n "$dollar" ]; then
  say "AVISO: hay un «\$» en ${dollar% } ($ENV_FILE). Docker lo tomaría por una variable y recortaría el valor: ponlo entre comillas simples, como VARIABLE='va\$lor'."
fi

# --- Kit de recuperación --------------------------------------------------------
# Opciones de get.sh para preparar el servidor nuevo: las de esta instalación (dominio o red local, y carpeta).
kit_get_opts() {
  case "$(get_var DOMAIN)" in :*|"") o="--local" ;; *) o="--domain $(get_var DOMAIN)" ;; esac
  [ "$(dirname "$DIR")" = /opt/pizarro ] || o="$o --dir $(dirname "$DIR")"
  echo "$o --no-start"
}

write_kit() {
  {
    echo "KIT DE RECUPERACIÓN DE PIZARRO"
    echo "Generado el $(date '+%Y-%m-%d %H:%M') en $(hostname 2>/dev/null || echo servidor)"
    echo
    echo "GUARDA ESTE FICHERO FUERA DEL SERVIDOR (gestor de contraseñas, USB cifrado, otro equipo)."
    echo "Quien lo tenga puede leer tus copias de seguridad. No lo envíes por email ni lo subas a un repositorio."
    echo
    echo "Dirección:          $(get_var APP_URL)"
    echo "Dominio:            $(get_var DOMAIN)"
    echo
    echo "SESSION_SECRET=\"$(get_var SESSION_SECRET)\""
    if [ -n "$(get_var TOKEN_SECRET)" ]; then echo "TOKEN_SECRET=\"$(get_var TOKEN_SECRET)\""; else echo "TOKEN_SECRET: no definida (se deriva de SESSION_SECRET)"; fi
    if [ -n "$(get_var ENCRYPTION_KEY)" ]; then echo "ENCRYPTION_KEY=\"$(get_var ENCRYPTION_KEY)\""; else echo "ENCRYPTION_KEY: no definida (se deriva de SESSION_SECRET)"; fi
    echo "BACKUP_KEY=\"$(get_var BACKUP_KEY)\""
    echo
    echo "Para qué sirve cada uno:"
    echo "  BACKUP_KEY         Descifra las copias de seguridad diarias. Sin ella las copias no se pueden leer."
    echo "  SESSION_SECRET     Firma las sesiones. Si se pierde o cambia, todo el mundo tiene que volver a entrar."
    echo "  TOKEN_SECRET       Firma los enlaces de los emails y los códigos de recuperación."
    echo "  ENCRYPTION_KEY     Cifra los secretos de la verificación en dos pasos y las conexiones con Google."
    echo "                     Si se pierde, todos tienen que configurar de nuevo su segundo paso y reconectar Google."
    echo
    echo "La contraseña de PostgreSQL no hace falta: el servidor nuevo crea la suya y la copia se carga en esa base."
    echo
    echo "Si pierdes el servidor (necesitas este kit y tu destino externo de copias):"
    echo "  1. Prepara el servidor nuevo sin arrancar Pizarro (instala Docker si falta):"
    echo "       curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/pla87/pizarro/stable/deploy/get.sh | sh -s -- $(kit_get_opts)"
    echo "  2. En $DIR/.env, sustituye SESSION_SECRET, TOKEN_SECRET, ENCRYPTION_KEY y BACKUP_KEY por las de arriba"
    echo "     (si alguna pone «no definida», borra su línea) y añade las variables BACKUP_S3_* de tu destino externo"
    echo "     (o BACKUP_EXTERNAL_DIR, si es una carpeta: móntala también con compose.override.yml, docs/INSTALL.md, sección 4.2)."
    echo "  3. Restaura y arranca (docs/INSTALL.md, sección 6.3; con una carpeta, external:latest en vez de s3:latest):"
    echo "       cd $DIR"
    echo "       docker compose up -d --wait postgres"
    echo "       docker compose run --rm --no-deps app node dist/restore.mjs s3:latest --files"
    echo "       docker compose up -d"
  } >"$KIT"
  chmod 600 "$KIT"
}
write_kit
say "Kit de recuperación escrito en $KIT (permisos 600)."

if [ "$START" = 0 ]; then
  say "Opción --no-start: no se arrancan los contenedores. Cuando quieras: cd $DIR && docker compose up -d$([ "$BUILD" = 1 ] && echo " --build")"
  exit 0
fi

# --- Arranque -----------------------------------------------------------------
cd "$DIR"
say ""
# Se descargan todas las imágenes, no solo la de Pizarro. Caddy y PostgreSQL van fijadas por digest en compose.yml
# (caddy:2-alpine@sha256:… y postgres:16-alpine@sha256:…): «pull» descarga exactamente esa, y sus actualizaciones
# llegan con el compose.yml de cada versión de Pizarro (sin cambiar de versión mayor).
if [ "$BUILD" = 1 ]; then
  say "Descargando las imágenes de Caddy y PostgreSQL..."
  docker compose pull caddy postgres || say "AVISO: no se pudieron descargar las imágenes de Caddy y PostgreSQL; se usan las que ya hay."
  say "Arrancando Pizarro (construye la imagen aquí: unos minutos)..."
  docker compose up -d --build
else
  say "Descargando las imágenes de Pizarro, Caddy y PostgreSQL..."
  if ! docker compose pull; then
    die "No se pudieron descargar las imágenes (Pizarro: $(get_var PIZARRO_IMAGE | grep . || echo "$IMAGE_REPO:latest")). Comprueba la conexión y la versión, o construye la imagen de Pizarro aquí con:  ./install.sh --build"
  fi
  say "Arrancando Pizarro..."
  docker compose up -d
fi
# Caddyfile va montado como fichero suelto: al cambiarlo, Compose no ve nada nuevo y el contenedor de Caddy sigue con el
# de antes. Se reinicia solo si no es el mismo (un instante sin servicio).
if [ -f Caddyfile ] && caddy_has=$(docker compose exec -T caddy cat /etc/caddy/Caddyfile 2>/dev/null </dev/null) \
   && [ -n "$caddy_has" ] && [ "$caddy_has" != "$(cat Caddyfile)" ]; then
  say "El Caddyfile ha cambiado: se reinicia Caddy para que lo use."
  docker compose restart caddy
fi

say "Esperando a que la app esté lista..."
i=0
status=""
while [ "$i" -lt 90 ]; do
  cid=$(docker compose ps -q app 2>/dev/null || true)
  if [ -n "$cid" ]; then
    status=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo "")
    [ "$status" = healthy ] && break
  fi
  i=$((i + 1))
  sleep 4
done
if [ "$status" != healthy ]; then
  say "La app no ha llegado a «healthy» en 6 minutos. Revisa:  cd $DIR && docker compose logs --tail 80 app" >&2
  exit 1
fi

url=$(get_var APP_URL)
code=$(docker compose logs app 2>&1 | grep 'introduce el código:' | tail -n 1 | sed 's/.*código: //' | tr -d '\r' || true)

say ""
say "Pizarro está en marcha."
say ""
say "  Dirección:  $url"
if [ -n "$code" ]; then
  say "  Asistente:  $url/setup"
  say "  Código:     $code      (caduca en 24 horas; se renueva si se reinicia la app)"
  say ""
  say "Abre la dirección del asistente, escribe el código y crea el primer administrador."
else
  say "  La instalación ya estaba configurada: entra con tu usuario."
fi

cat <<EOF

#############################################################################
#  ATENCIÓN: GUARDA EL KIT DE RECUPERACIÓN FUERA DE ESTE SERVIDOR
#
#  Fichero:  $KIT
#
#  Sin BACKUP_KEY las copias de seguridad NO se pueden leer, y sin
#  ENCRYPTION_KEY todos pierden la verificación en dos pasos. Si el
#  servidor se pierde, el kit es lo único que salva tus datos.
#  Cópialo ahora a un gestor de contraseñas o a otro equipo y después
#  bórralo de aquí (rm) si no quieres dejarlo en el servidor.
#############################################################################
EOF
