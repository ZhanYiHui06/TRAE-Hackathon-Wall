#!/usr/bin/env bash
# Build locally, ship a tarball through the Alibaba Cloud Workbench CLI, install + restart remotely.
#
#   INSTANCE_ID=i-xxx PUBLIC_HOST=1.2.3.4 deploy/deploy.sh            # deploy (default)
#   ... deploy/deploy.sh rollback                                     # point `current` at the previous release
#   ... deploy/deploy.sh status                                       # service/nginx/cert status
#   ... deploy/deploy.sh backup                                       # download a consistent sqlite + uploads backup
#   ... HTTP80_MODE=app deploy/deploy.sh                              # emergency: serve the app on plain HTTP too
#
# Env:
#   INSTANCE_ID    ECS instance id (required)
#   PUBLIC_HOST    public IP (or domain) users browse to (required; also the lego cert name)
#   APP_DIR        default /opt/trae-hackathon
#   HTTP80_MODE    redirect (default) | app
#   ADMIN_PASSWORD only needed on the FIRST deploy, to create /etc/trae-hackathon.env on the server.
#                  It is never written into the repo. Afterwards edit the env file on the server.
#   TRANSPORT      workbench (default) | ssh   (ssh uses SSH_HOST + rsync-free scp of the same tarball)
#   SSH_HOST       user@host for TRANSPORT=ssh
set -euo pipefail

CMD="${1:-deploy}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="${APP_DIR:-/opt/trae-hackathon}"
HTTP80_MODE="${HTTP80_MODE:-redirect}"
TRANSPORT="${TRANSPORT:-workbench}"
log() { printf '\033[1;32m[deploy]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[deploy]\033[0m %s\n' "$*" >&2; exit 1; }

: "${PUBLIC_HOST:?set PUBLIC_HOST (server public IP)}"
if [[ "$TRANSPORT" == workbench ]]; then
  : "${INSTANCE_ID:?set INSTANCE_ID (ECS instance id)}"
  command -v workbench >/dev/null || die "workbench CLI not installed"
else
  : "${SSH_HOST:?set SSH_HOST for TRANSPORT=ssh}"
fi

# remote_exec <timeout-seconds> <command>
remote_exec() {
  if [[ "$TRANSPORT" == workbench ]]; then workbench exec -i "$INSTANCE_ID" --timeout "$1" --command "$2"
  else ssh "$SSH_HOST" "$2"; fi
}
# remote_upload <local> <remote>   (remote path is always a fresh unique name → no overwrite prompt)
remote_upload() {
  if [[ "$TRANSPORT" == workbench ]]; then workbench upload "$1" "$2" --instance-id "$INSTANCE_ID"
  else scp -q "$1" "$SSH_HOST:$2"; fi
}
remote_download() {
  if [[ "$TRANSPORT" == workbench ]]; then workbench download "$1" "$2" --instance-id "$INSTANCE_ID"
  else scp -q "$SSH_HOST:$1" "$2"; fi
}

case "$CMD" in
# ======================================================================= deploy
deploy)
  REL="$(date +%Y%m%d-%H%M%S)"
  log "building web/"
  ( cd "$ROOT/web"
    if [[ -f package-lock.json ]]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
    npm run build )
  [[ -f "$ROOT/web/dist/index.html" ]] || die "web/dist/index.html missing after build"

  log "running server tests"
  ( cd "$ROOT/server" && npm test >/dev/null ) || die "server tests failed"

  STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
  mkdir -p "$STAGE/$REL/web" "$STAGE/$REL/server" "$STAGE/$REL/deploy"
  cp -R "$ROOT/web/dist" "$STAGE/$REL/web/dist"
  # server/ without node_modules, data, .env, tests
  tar -C "$ROOT/server" --exclude node_modules --exclude data --exclude .env --exclude test -cf - . | tar -C "$STAGE/$REL/server" -xf -
  cp "$ROOT"/deploy/{nginx.conf.template,nginx-app.conf.template,trae-hackathon.service,remote-install.sh} "$STAGE/$REL/deploy/"
  TGZ="$STAGE/trae-hackathon-$REL.tgz"
  COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -C "$STAGE" -czf "$TGZ" "$REL"
  log "package: $(du -h "$TGZ" | cut -f1)"

  REMOTE_TGZ="/tmp/trae-hackathon-$REL.tgz"
  log "uploading → $REMOTE_TGZ"
  remote_upload "$TGZ" "$REMOTE_TGZ"

  log "installing release $REL"
  ENVS="APP_DIR='$APP_DIR' PUBLIC_HOST='$PUBLIC_HOST' HTTP80_MODE='$HTTP80_MODE'"
  [[ -n "${ADMIN_PASSWORD:-}" ]] && ENVS="$ENVS ADMIN_PASSWORD='${ADMIN_PASSWORD//\'/}'"
  remote_exec 600 "set -e; mkdir -p '$APP_DIR/releases'; tar -C '$APP_DIR/releases' -xzf '$REMOTE_TGZ'; rm -f '$REMOTE_TGZ'; \
    $ENVS bash '$APP_DIR/releases/$REL/deploy/remote-install.sh' '$APP_DIR/releases/$REL'"
  log "deployed $REL → https://$PUBLIC_HOST/"
  ;;

# ======================================================================= rollback
rollback)
  remote_exec 60 "set -e; cd '$APP_DIR/releases'; cur=\$(basename \$(readlink -f '$APP_DIR/current')); \
    prev=\$(ls -1 | sort | awk -v c=\"\$cur\" '\$0<c' | tail -1); [ -n \"\$prev\" ] || { echo 'no previous release'; exit 1; }; \
    ln -sfn '$APP_DIR/releases/'\$prev '$APP_DIR/current.tmp' && mv -T '$APP_DIR/current.tmp' '$APP_DIR/current'; \
    systemctl restart trae-hackathon; sleep 1; echo \"rolled back \$cur → \$prev\"; curl -s http://127.0.0.1:4100/api/state"
  ;;

# ======================================================================= status
status)
  remote_exec 60 "echo '== release'; readlink -f '$APP_DIR/current'; ls -1 '$APP_DIR/releases' 2>/dev/null; \
    echo '== service'; systemctl is-active trae-hackathon nginx; systemctl show trae-hackathon -p MemoryCurrent; \
    echo '== api'; curl -s -m 3 http://127.0.0.1:4100/api/state; echo; \
    echo '== cert'; openssl x509 -in /etc/lego/certificates/$PUBLIC_HOST.crt -noout -enddate 2>&1; \
    systemctl list-timers lego-renew.timer --no-pager | head -3"
  ;;

# ======================================================================= backup
backup)
  STAMP="$(date +%Y%m%d-%H%M%S)"
  R="/root/backup/trae-hackathon-$STAMP.tgz"
  remote_exec 120 "set -e; mkdir -p /root/backup; T=\$(mktemp -d); cd '$APP_DIR/current/server'; \
    node -e \"require('better-sqlite3')('$APP_DIR/shared/data/hackathon.db',{readonly:true}).backup('\$T/hackathon.db').then(()=>console.log('sqlite backup ok'))\"; \
    cp -a '$APP_DIR/shared/data/uploads' \"\$T/uploads\"; tar -C \"\$T\" -czf '$R' .; rm -rf \"\$T\"; ls -la '$R'"
  LOCAL_DIR="${BACKUP_LOCAL_DIR:-$HOME/trae-hackathon-backups}"
  mkdir -p "$LOCAL_DIR"
  remote_download "$R" "$LOCAL_DIR/"
  log "backup saved to $LOCAL_DIR/$(basename "$R") (also kept on server at $R)"
  ;;

*) die "unknown command: $CMD (deploy|rollback|status|backup)";;
esac
