# Runbook: TRAE on Campus @南通大学

Server: Alibaba Cloud ECS `i-uf6gudesfhevjric9y3b` (cn-shanghai), Ubuntu 24.04, 2C / 1.7 GB + 4 GB swap,
public IP **8.133.236.193** (no domain). Access goes through the **Workbench CLI** (`workbench exec/upload/download`).
nginx 1.24 and Node 24.21 are already installed. HTTPS certs come from lego; see `CERT.md`.

```
/opt/trae-hackathon/
  releases/<yyyymmdd-hhmmss>/{web/dist,server,deploy}   # last 5 kept
  current -> releases/<latest>                           # nginx root + systemd WorkingDirectory
  shared/data/{hackathon.db*,uploads/}                   # DATA_DIR, owned by www-data, survives releases
/etc/trae-hackathon.env            # PORT, HOST, DATA_DIR, ADMIN_PASSWORD, PUBLIC_BASE_URL (root, 600)
/etc/nginx/sites-available/trae-hackathon + snippets/trae-hackathon-*.conf
/etc/systemd/system/trae-hackathon.service
/root/backup/                      # nginx-pre-trae-*.tgz (taken once), data backups
```

Common env for every command:

```bash
export INSTANCE_ID=i-uf6gudesfhevjric9y3b PUBLIC_HOST=8.133.236.193
```

## First-time setup

```bash
ADMIN_PASSWORD='<the admin password>' deploy/deploy.sh
```

The first run:

- backs up `/etc/nginx`
- creates `/etc/trae-hackathon.env` (mode 600) with that password and `PUBLIC_BASE_URL=https://$PUBLIC_HOST`
- installs the nginx site and the systemd unit
- runs `npm ci --omit=dev` on the server (npmjs.org and GitHub are reachable from it)
- runs a health check, then reloads nginx

The password is passed once on the command line and never stored in the repo. To change it later:
`workbench exec -i $INSTANCE_ID -c "sed -i 's/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=NEW/' /etc/trae-hackathon.env && systemctl restart trae-hackathon"`.

Then follow the **Verify** list in `CERT.md`. It confirms that the ACME challenge path works over plain HTTP.

## Deploy an update

```bash
deploy/deploy.sh           # builds web/, runs server tests, uploads tarball, installs, restarts, health-checks
deploy/deploy.sh status    # release, service, API state, cert expiry, renewal timer
```

If the health check fails, the installer automatically switches back to the previous release.
If `nginx -t` fails, the previous site config is restored.

## Back up the SQLite database

```bash
deploy/deploy.sh backup    # online-consistent sqlite .backup() + uploads → /root/backup and ~/trae-hackathon-backups/
```

Back up before the event, after the draw, and after judging. Restore like this: stop the
service, untar into `/opt/trae-hackathon/shared/data/`, delete any stale `hackathon.db-wal` and
`hackathon.db-shm`, run `chown -R www-data:www-data`, then start the service.

## Roll back

```bash
deploy/deploy.sh rollback  # current → previous release, restart (data dir untouched)
```

nginx config restore, if ever needed:
`tar xzf /root/backup/nginx-pre-trae-*.tgz -C /etc && nginx -t && systemctl reload nginx`.

## Reset before the event

Option 1: admin UI → Reset (`POST /api/admin/reset {confirm:"RESET"}`). This clears participants,
teams, invites, submissions, scores and uploads. It keeps keywords and criteria, and keeps judges
unless `keepJudges:false` is sent. Settings return to their defaults.

Option 2: full wipe, which also re-seeds keywords and criteria from `server/seed/*.json`:

```bash
deploy/deploy.sh backup
workbench exec -i $INSTANCE_ID -c "systemctl stop trae-hackathon && rm -rf /opt/trae-hackathon/shared/data/hackathon.db* /opt/trae-hackathon/shared/data/uploads/* && systemctl start trae-hackathon"
```

## Event-day checklist

- `deploy/deploy.sh status`: the cert must have at least 2 days left, and the timer must be scheduled.
- Open `https://8.133.236.193/` on a phone using campus Wi-Fi and on 4G.
- Admin: set the phase switches, create judges, and copy their links. Judge links use `PUBLIC_BASE_URL`.
- To watch logs: `workbench exec -i $INSTANCE_ID -c "journalctl -u trae-hackathon -n 100 --no-pager"`.
