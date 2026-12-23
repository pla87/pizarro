#!/bin/sh
# Punto de entrada del contenedor: migraciones, tareas de arranque y servidor.
set -e

# Sin los espacios ni las comillas que la rodeen (`docker --env-file` las deja dentro del valor); vacía, la de siempre.
UPLOAD_DIR=$(printf '%s' "${UPLOAD_DIR:-}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\\(.*\\)'\$/\\1/")
export UPLOAD_DIR="${UPLOAD_DIR:-/app/uploads}"

# Los volúmenes de Railway se montan como root: se ajusta el propietario y se
# vuelve a ejecutar este script como el usuario sin privilegios "node".
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$UPLOAD_DIR"
  # Solo la primera vez (o si cambió el dueño): recorrer todo el volumen en cada arranque es lento con muchos adjuntos.
  [ "$(stat -c %u "$UPLOAD_DIR")" = "$(id -u node)" ] || chown -R node:node "$UPLOAD_DIR"
  exec setpriv --reuid=node --regid=node --init-groups sh "$0" "$@"
fi

mkdir -p "$UPLOAD_DIR"

# Comprobación de variables imprescindibles, con un mensaje claro en los logs.
missing=""
[ -n "$DATABASE_URL" ] || missing="$missing DATABASE_URL"
[ ${#SESSION_SECRET} -ge 32 ] || missing="$missing SESSION_SECRET(>=32)"
# Opcionales, pero si se definen deben ser válidas (vacías = se usa SESSION_SECRET).
for v in TOKEN_SECRET ENCRYPTION_KEY TOKEN_SECRET_PREVIOUS ENCRYPTION_KEY_PREVIOUS; do
  eval "val=\${$v:-}"
  [ -z "$val" ] || [ ${#val} -ge 32 ] || missing="$missing $v(>=32)"
done
if [ -n "$missing" ]; then
  echo "[start] ERROR: faltan variables de entorno:$missing"
  echo "[start] Con Docker Compose: revisa el fichero .env junto a compose.yml (docs/INSTALL.md)."
  echo "[start] En Railway: servicio de la app -> Variables. DATABASE_URL debe ser \${{Postgres.DATABASE_URL}}"
  echo "[start] (usa el nombre exacto de tu servicio de base de datos) y aplica los cambios con «Deploy»."
  echo "[start] En Render: servicio de Pizarro -> Environment. En Fly.io: fly secrets list (y fly secrets set)."
  # Espera antes de salir para no reiniciar en bucle rápido.
  sleep 20
  exit 1
fi
# Sin APP_URL en Railway, Render o Fly.io se usa la dirección pública que da la plataforma (RAILWAY_PUBLIC_DOMAIN,
# RENDER_EXTERNAL_URL o https://<FLY_APP_NAME>.fly.dev; lo dice el log del servidor, src/lib/app-url.ts).
[ -n "$APP_URL" ] || [ -n "$RAILWAY_PUBLIC_DOMAIN" ] || [ -n "$RENDER_EXTERNAL_URL" ] || [ -n "$FLY_APP_NAME" ] || echo "[start] AVISO: APP_URL no está definida; los enlaces de los avisos y Google no funcionarán bien."

# Apagado (SIGTERM/SIGINT de Docker o Railway) mientras corren las migraciones o el arranque: este sh es el proceso 1 del
# contenedor y, sin trap, ignoraba la señal; Docker esperaba el plazo entero y lo mataba con SIGKILL a mitad de una
# migración (que quedaba «a medias», P3009). Ahora se deja terminar el paso en curso y se sale sin arrancar el servidor.
STOP=""
trap 'STOP=1; echo "[start] Apagado pedido: se termina el paso en curso y se sale."' TERM INT
# Ejecuta un paso en segundo plano y espera a que termine de verdad (wait vuelve antes si llega una señal).
run_step() {
  "$@" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do wait "$pid" || true; done
  wait "$pid"
}
stop_if_asked() { if [ -n "$STOP" ]; then exit 143; fi; }

# Espera a que PostgreSQL responda (hasta 3 min; sin espera si ya responde) y aplica las migraciones
# (migrator/). Si falla, explica en español qué comprobar (base caída, migración a medias: P3009).
if ! run_step node scripts/migrate.mjs; then
  stop_if_asked
  # Espera antes de salir para no reiniciar en bucle rápido.
  sleep 20
  exit 1
fi

# Sincroniza changelog.json → AppVersionLog y crea el admin inicial si no hay usuarios. Si falla (p. ej. SEED_ADMIN_PASSWORD
# demasiado corta), la misma espera que las migraciones: sin ella, Railway agotaba sus reintentos en segundos y Docker
# reiniciaba en bucle rápido.
stop_if_asked
if ! run_step node dist/boot.mjs; then
  stop_if_asked
  sleep 20
  exit 1
fi
stop_if_asked
trap - TERM INT

echo "[start] Arrancando servidor en el puerto ${PORT:-3000}"
# Apagado ordenado: Next.js no gestiona SIGTERM/SIGINT; lo hace src/instrumentation.ts (guarda los registros y espera a los emails).
export NEXT_MANUAL_SIG_HANDLE=1
# La página /setup dice dónde mirar el código del asistente: en el log del contenedor (o en el de Railway).
export PIZARRO_LAUNCHER=docker
# exec: node pasa a ser el proceso principal y recibe las señales de Docker/Railway directamente.
exec node server.js
