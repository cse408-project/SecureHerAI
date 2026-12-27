#!/bin/bash
set -euo pipefail
source_dir=${1:?Provide the secureherai-api/speech directory}
install -d -m 755 /opt/secureher/speech
install -m 644 "$source_dir/app.py" "$source_dir/requirements.txt" /opt/secureher/speech/
cd /opt/secureher/speech
python3 -m venv venv
venv/bin/pip install --disable-pip-version-check -q -r requirements.txt
cat > /etc/systemd/system/secureher-speech.service <<'UNIT'
[Unit]
Description=Private multilingual transcription worker
After=network-online.target
Wants=network-online.target

[Service]
DynamicUser=yes
WorkingDirectory=/opt/secureher/speech
Environment=HF_HOME=/var/cache/secureher-speech
Environment=WHISPER_MODEL=small
Environment=HF_HUB_DISABLE_TELEMETRY=1
Environment=HF_HUB_DISABLE_XET=1
Environment=OMP_NUM_THREADS=2
CacheDirectory=secureher-speech
ExecStart=/opt/secureher/speech/venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8090 --no-access-log
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
NoNewPrivileges=yes
MemoryMax=1500M
Nice=10
Restart=on-failure
RestartSec=120

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now secureher-speech
