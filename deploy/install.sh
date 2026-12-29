#!/bin/bash
# Run on the pilot as root after installing Java 21, Node 24 and Caddy.
set -euo pipefail
host=${1:?Pass the Azure DNS hostname}
[[ "$host" =~ ^[a-z0-9.-]+\.cloudapp\.azure\.com$ ]] || exit 2
getent passwd secureher >/dev/null
install -d -m 755 /opt/secureher
install -d -m 750 -o root -g secureher /etc/secureher
install -d -m 750 -o secureher -g secureher /var/lib/secureher
install -m 755 "$(dirname "$0")/release.py" "$(dirname "$0")/database_ready.py" /opt/secureher/
cat > /etc/systemd/system/secureher.service <<'UNIT'
[Unit]
Description=SecureHerAI API
After=network-online.target
Wants=network-online.target
ConditionPathExists=/opt/secureher/current/api.jar
ConditionPathExists=/etc/secureher/api.env

[Service]
User=secureher
WorkingDirectory=/opt/secureher/current
EnvironmentFile=/etc/secureher/api.env
ExecCondition=/usr/bin/python3 -B /opt/secureher/database_ready.py
ExecStart=/usr/bin/java -XX:MaxRAMPercentage=45 -jar api.jar
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/secureher
Restart=on-failure
RestartSec=60
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/secureher-release.service <<'UNIT'
[Unit]
Description=Check successful SecureHerAI main builds
After=network-online.target
Wants=network-online.target
ConditionPathExists=/etc/secureher/api.env
ConditionPathExists=/etc/secureher/web.json

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -B /opt/secureher/release.py
TimeoutStartSec=12min
ProtectSystem=strict
ReadWritePaths=/opt/secureher
PrivateTmp=yes
NoNewPrivileges=yes
ProtectHome=yes
UNIT
cat > /etc/systemd/system/secureher-release.timer <<'UNIT'
[Unit]
Description=Check for the latest verified pilot release on boot and every five minutes

[Timer]
OnBootSec=45s
OnUnitInactiveSec=5min
AccuracySec=10s

[Install]
WantedBy=timers.target
UNIT
cat > /etc/caddy/Caddyfile <<CADDY
$host {
    tls {
        issuer acme {
            disable_tlsalpn_challenge
        }
    }
    handle /preview-health {
        rewrite * /api/isOk
        reverse_proxy 127.0.0.1:8080 {
            header_up -Origin
            header_up -Cookie
            header_up -Authorization
            header_down Access-Control-Allow-Origin https://secureherai-bd.expo.app
            header_down Cache-Control no-store
        }
    }
    @backend path /api/* /ws/emergency
    handle @backend {
        reverse_proxy 127.0.0.1:8080
    }
    handle {
        root * /opt/secureher/current/web
        try_files {path}.html {path} {path}/index.html =404
        file_server
    }
    handle_errors 502 503 {
        respond "SecureHerAI pilot temporarily offline" 503
    }
}
CADDY
caddy fmt --overwrite /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable secureher.service secureher-release.timer caddy
systemctl reload-or-restart caddy
systemctl start secureher-release.timer
