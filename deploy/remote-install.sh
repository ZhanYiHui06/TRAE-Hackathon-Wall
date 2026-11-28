#!/usr/bin/env bash
# Runs ON THE SERVER as root (invoked by deploy.sh via `workbench exec`). Idempotent.
# Usage: remote-install.sh <release-dir>
# Env: APP_DIR PUBLIC_HOST HTTP80_MODE(redirect|app) [ADMIN_PASSWORD only needed on first install]
set -euo pipefail

REL_DIR="$1"
APP_DIR="${APP_DIR:-/opt/trae-hackathon}"
PUBLIC_HOST="${PUBLIC_HOST:?PUBLIC_HOST required}"
HTTP80_MODE="${HTTP80_MODE:-redirect}"
DATA_DIR="$APP_DIR/shared/data"
ENV_FILE=/etc/trae-hackathon.env
CERT="${CERT:-/etc/lego/certificates/$PUBLIC_HOST.crt}"
KEY="${KEY:-/etc/lego/certificates/$PUBLIC_HOST.key}"
BACKUP_DIR=/root/backup
STAMP="$(date +%Y%m%d-%H%M%S)"
log() { printf '\033[1;34m[remote]\033[0m %s\n' "$*"; }

# ---------------------------------------------------------------- dirs + env
mkdir -p "$DATA_DIR/uploads" "$DATA_DIR/gallery" /var/www/acme "$BACKUP_DIR"
chown -R www-data:www-data "$APP_DIR/shared"
chmod 750 "$DATA_DIR"

if [[ ! -f "$ENV_FILE" ]]; then
  [[ -n "${ADMIN_PASSWORD:-}" ]] || { echo "first install: ADMIN_PASSWORD must be provided"; exit 2; }
  log "creating $ENV_FILE (mode 600)"
  umask 077
  cat > "$ENV_FILE" <<EOF
PORT=4100
HOST=127.0.0.1
DATA_DIR=$DATA_DIR
ADMIN_PASSWORD=$ADMIN_PASSWORD
PUBLIC_BASE_URL=https://$PUBLIC_HOST
UPLOAD_MAX_MB=5
EOF
  chmod 600 "$ENV_FILE"; chown root:root "$ENV_FILE"
fi

# ---------------------------------------------------------------- dependencies
PREV=""
[[ -L "$APP_DIR/current" ]] && PREV="$(readlink -f "$APP_DIR/current")"
cd "$REL_DIR/server"
if [[ -n "$PREV" && -d "$PREV/server/node_modules" ]] && cmp -s "$PREV/server/package-lock.json" package-lock.json; then
  log "package-lock unchanged → reusing node_modules from $(basename "$PREV")"
  cp -a "$PREV/server/node_modules" ./node_modules
else
  log "npm ci --omit=dev"
  npm ci --omit=dev --no-audit --no-fund
fi
node -e "require('better-sqlite3')(':memory:').prepare('select 1').get()" || { echo "better-sqlite3 failed to load"; exit 3; }
# keep previous hashed assets so already-open tabs can still lazy-load old chunks (never overwrite new ones)
if [[ -n "$PREV" && -d "$PREV/web/dist/assets" ]]; then
  cp -an "$PREV/web/dist/assets/." "$REL_DIR/web/dist/assets/" 2>/dev/null || true
fi
chown -R root:root "$REL_DIR"; chmod -R a+rX "$REL_DIR"

# ---------------------------------------------------------------- nginx (backup once, render, test)
if ! ls "$BACKUP_DIR"/nginx-pre-trae-*.tgz >/dev/null 2>&1; then
  log "backing up /etc/nginx → $BACKUP_DIR/nginx-pre-trae-$STAMP.tgz"
  tar czf "$BACKUP_DIR/nginx-pre-trae-$STAMP.tgz" -C /etc nginx
fi
NGX_TMP="$(mktemp -d)"
cp -a /etc/nginx/sites-available/trae-hackathon /etc/nginx/snippets/trae-hackathon-*.conf "$NGX_TMP"/ 2>/dev/null || true
restore_nginx() {
  log "nginx -t failed → restoring previous site config"
  rm -f /etc/nginx/snippets/trae-hackathon-*.conf /etc/nginx/sites-available/trae-hackathon
  cp -a "$NGX_TMP"/trae-hackathon /etc/nginx/sites-available/ 2>/dev/null || rm -f /etc/nginx/sites-enabled/trae-hackathon
  cp -a "$NGX_TMP"/trae-hackathon-*.conf /etc/nginx/snippets/ 2>/dev/null || true
  # first deploy: bring back the temporary :80/:443 placeholder site so HTTPS + ACME keep working
  if [[ ! -e /etc/nginx/sites-enabled/trae-hackathon && -f /etc/nginx/sites-available/trae-hackathon-acme ]]; then
    ln -sfn /etc/nginx/sites-available/trae-hackathon-acme /etc/nginx/sites-enabled/trae-hackathon-acme
  fi
}

if [[ ! -s "$CERT" || ! -s "$KEY" ]]; then
  log "WARNING: certificate $CERT not found → using snakeoil cert and HTTP fallback mode"
  CERT=/etc/ssl/certs/ssl-cert-snakeoil.pem; KEY=/etc/ssl/private/ssl-cert-snakeoil.key; HTTP80_MODE=app
fi
render() { sed -e "s#__SERVER_NAME__#_#g" -e "s#__CERT__#$CERT#g" -e "s#__KEY__#$KEY#g" \
  -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__DATA_DIR__#$DATA_DIR#g" -e "s#__HTTP80_MODE__#$HTTP80_MODE#g" "$1"; }
render "$REL_DIR/deploy/nginx-app.conf.template" > /etc/nginx/snippets/trae-hackathon-app.conf
render "$REL_DIR/deploy/nginx.conf.template"     > /etc/nginx/sites-available/trae-hackathon
printf 'location / {\n    return 301 https://$host$request_uri;\n}\n' > /etc/nginx/snippets/trae-hackathon-http80-redirect.conf
printf 'include /etc/nginx/snippets/trae-hackathon-app.conf;\n' > /etc/nginx/snippets/trae-hackathon-http80-app.conf
ln -sfn /etc/nginx/sites-available/trae-hackathon /etc/nginx/sites-enabled/trae-hackathon
rm -f /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/trae-hackathon-acme  # temp :80 ACME-only site (superseded)
if ! nginx -t 2>&1; then restore_nginx; nginx -t && systemctl reload nginx || true; exit 4; fi

# ---------------------------------------------------------------- systemd unit
sed -e "s#__APP_DIR__#$APP_DIR#g" "$REL_DIR/deploy/trae-hackathon.service" > /etc/systemd/system/trae-hackathon.service
systemctl daemon-reload
systemctl enable trae-hackathon >/dev/null 2>&1

# ---------------------------------------------------------------- switch + restart + health check
ln -sfn "$REL_DIR" "$APP_DIR/current.tmp" && mv -T "$APP_DIR/current.tmp" "$APP_DIR/current"
log "restarting service on $(basename "$REL_DIR")"
systemctl restart trae-hackathon
ok=0
for _ in $(seq 1 20); do
  if curl -fsS -m 2 http://127.0.0.1:4100/api/state >/dev/null 2>&1; then ok=1; break; fi
  sleep 0.5
done
if [[ $ok != 1 ]]; then
  log "health check FAILED"; journalctl -u trae-hackathon -n 30 --no-pager || true
  if [[ -n "$PREV" ]]; then
    log "rolling back to $(basename "$PREV")"
    ln -sfn "$PREV" "$APP_DIR/current.tmp" && mv -T "$APP_DIR/current.tmp" "$APP_DIR/current"
    systemctl restart trae-hackathon
  fi
  exit 5
fi
systemctl reload nginx
log "healthy: $(curl -s http://127.0.0.1:4100/api/state)"

# ---------------------------------------------------------------- keep last 5 releases
ls -1dt "$APP_DIR"/releases/*/ 2>/dev/null | tail -n +6 | while read -r old; do
  [[ "$(readlink -f "$old")" == "$(readlink -f "$APP_DIR/current")" ]] || rm -rf "$old"
done
log "done (http80=$HTTP80_MODE, cert=$CERT)"
