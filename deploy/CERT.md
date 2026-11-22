# HTTPS certificate for a bare IP (8.133.236.193)

There is no domain, so the site is served at `https://<public IP>/`. Let's Encrypt issues
**IP-address certificates only with the `shortlived` profile (about 6 days)**. Renewal must be
automatic and frequent. Nobody renews these by hand.

## Current state (inspected 2026-11-10, read-only)

| Item | Value |
|---|---|
| Client | **lego v5.6.0**, `/usr/local/bin/lego` |
| Cert | `/etc/lego/certificates/8.133.236.193.crt` (full chain), key `.key` (EC256) |
| Issuer / profile | Let's Encrypt `YE2`, profile `shortlived`, SAN `IP Address:8.133.236.193` |
| Validity | 2026-11-09 01:51 → **2026-11-15 17:51 UTC** |
| Renewal | `lego-renew.timer` runs `lego-renew.service` at 03:17 and 15:17 daily (±30 min, `Persistent=true`) |
| Challenge | http-01 via webroot **`/var/www/acme`**, deploy hook `systemctl reload nginx` |

lego renews when about 1/2 of the lifetime is left. For this cert that is from roughly
**2026-11-12 17:51 UTC**. The journal shows the timer firing correctly and logging "Skip renewal".

> ✅ Since 2026-11-10 a temporary nginx site (`/etc/nginx/sites-available/trae-hackathon-acme`)
> serves `/.well-known/acme-challenge/` from `/var/www/acme` on :80 (everything else → 301 https),
> and a "coming soon" page on :443 with the lego cert. The first real deploy (`remote-install.sh`)
> disables it in favour of `trae-hackathon`, which serves the same challenge path. Keep the
> challenge path un-redirected on :80 in any future config, or renewal breaks.

## Plan: keep lego (it already works)

Nothing to install. The existing unit is correct for the IP scenario:

```ini
# /etc/systemd/system/lego-renew.service (existing)
ExecStart=/usr/local/bin/lego run --accept-tos --path /etc/lego --domains 8.133.236.193 \
  --profile shortlived --http --http.webroot /var/www/acme --deploy-hook "systemctl reload nginx"
```

(`lego run` re-uses the existing cert and skips until renewal is due, so calling it twice a day is safe.)

nginx points straight at lego's files, so a reload is enough after each renewal:

```nginx
ssl_certificate     /etc/lego/certificates/8.133.236.193.crt;
ssl_certificate_key /etc/lego/certificates/8.133.236.193.key;
```

Optional tightening, since a 6-day cert gives little slack if one run fails: renew 4×/day.

```bash
sudo systemctl edit lego-renew.timer      # add:
# [Timer]
# OnCalendar=
# OnCalendar=*-*-* 03,09,15,21:17:00
sudo systemctl daemon-reload && systemctl list-timers lego-renew.timer
```

### Verify

```bash
# 1. challenge path reachable over plain HTTP from outside (expect 404 from nginx, NOT a 301 redirect)
curl -i http://8.133.236.193/.well-known/acme-challenge/test
# 2. timer is scheduled
systemctl list-timers lego-renew.timer
# 3. renewal actually works end-to-end (staging CA, does not touch the real cert)
sudo lego --server https://acme-staging-v02.api.letsencrypt.org/directory --accept-tos \
  --path /tmp/lego-staging --domains 8.133.236.193 --profile shortlived \
  --http --http.webroot /var/www/acme run
# 4. force a real renewal now (e.g. right after installing the site, to get a fresh 6 days before the event)
sudo lego --accept-tos --path /etc/lego --domains 8.133.236.193 --profile shortlived \
  --http --http.webroot /var/www/acme run --renew-force --deploy-hook "systemctl reload nginx"
#    (if this lego build rejects --renew-force, use: ... renew --force ...)
# 5. what browsers see
echo | openssl s_client -connect 8.133.236.193:443 2>/dev/null | openssl x509 -noout -dates -issuer
journalctl -u lego-renew.service -n 20 --no-pager
```

Monitoring tip: `deploy/deploy.sh status` prints the cert end date and the timer. Check it on event day.

## Alternative A: acme.sh (if lego ever breaks)

acme.sh supports LE profiles and IP identifiers (recent versions):

```bash
curl https://get.acme.sh | sh -s email=you@example.com       # installs ~/.acme.sh + a daily cron
~/.acme.sh/acme.sh --upgrade
~/.acme.sh/acme.sh --issue --server letsencrypt -d 8.133.236.193 \
  --certificate-profile shortlived -w /var/www/acme --keylength ec-256
mkdir -p /etc/nginx/ssl
~/.acme.sh/acme.sh --install-cert -d 8.133.236.193 --ecc \
  --fullchain-file /etc/nginx/ssl/ip.fullchain.pem --key-file /etc/nginx/ssl/ip.key \
  --reloadcmd "systemctl reload nginx"
# then redeploy with CERT=/etc/nginx/ssl/ip.fullchain.pem KEY=/etc/nginx/ssl/ip.key (env of remote-install.sh)
# and disable lego:  systemctl disable --now lego-renew.timer
# verify:  crontab -l | grep acme ;  ~/.acme.sh/acme.sh --cron --force   (renews now)
```

acme.sh's cron runs daily and renews on its own schedule. For 6-day certs, make sure it renews
at about 3 days. Use `--days 3` on `--issue` if your version doesn't do that automatically for
short-lived certs.

## Alternative B: certbot

certbot ≥ 5.x supports IP identifiers and `--preferred-profile shortlived`. Ubuntu 24.04's apt
certbot (2.9) does **not**. If you need certbot, use the snap:

```bash
sudo snap install --classic certbot
sudo certbot certonly --webroot -w /var/www/acme --ip-address 8.133.236.193 \
  --preferred-profile shortlived --deploy-hook "systemctl reload nginx"
sudo certbot renew --dry-run
systemctl list-timers | grep certbot
```

## Fallback: HTTPS fails on event day

1. Serve plain HTTP as well, without redirecting: `HTTP80_MODE=app deploy/deploy.sh`
   (no HSTS is sent, so browsers can still reach `http://8.133.236.193/`).
2. Set `PUBLIC_BASE_URL=http://8.133.236.193` in `/etc/trae-hackathon.env` and run
   `systemctl restart trae-hackathon`, so new judge links use http.
3. Fix renewal, then redeploy with the default `HTTP80_MODE=redirect`.
