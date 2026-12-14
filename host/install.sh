#!/bin/bash
# Installs the Elmohtady Family host agent on the Pi. Run as root: sudo bash host/install.sh
set -euo pipefail

KIOSK_USER="${KIOSK_USER:-nabd}"
KUID="$(id -u "$KIOSK_USER")"
HERE="$(cd "$(dirname "$0")" && pwd)"
RUNTIME="/run/user/${KUID}"

install -d /opt/elmohtady
install -m 755 "$HERE/agent.py" /opt/elmohtady/agent.py

# Shared runtime dir: agent socket (root) + PipeWire pulse socket (kiosk user), mounted into the hub.
cat > /etc/tmpfiles.d/elmohtady.conf <<EOF
d /run/elmohtady 0755 ${KIOSK_USER} ${KIOSK_USER} -
EOF
systemd-tmpfiles --create /etc/tmpfiles.d/elmohtady.conf

cat > /etc/systemd/system/elmohtady-agent.service <<EOF
[Unit]
Description=Elmohtady Family host agent (Wi-Fi, Bluetooth, audio routing, display)
After=NetworkManager.service bluetooth.service
Wants=bluetooth.service

[Service]
Environment=KIOSK_USER=${KIOSK_USER}
Environment=WIFI_IFACE=wlan0
ExecStart=/usr/bin/python3 /opt/elmohtady/agent.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

# Extra pulse socket for the hub container (the default one lives in a user-only directory).
PW_DIR="/home/${KIOSK_USER}/.config/pipewire/pipewire-pulse.conf.d"
install -d -o "$KIOSK_USER" -g "$KIOSK_USER" "/home/${KIOSK_USER}/.config/pipewire" "$PW_DIR"
cat > "${PW_DIR}/50-elmohtady.conf" <<'EOF'
pulse.properties = {
    server.address = [
        "unix:native"
        "unix:/run/elmohtady/pulse"
    ]
}
EOF
chown "$KIOSK_USER:$KIOSK_USER" "${PW_DIR}/50-elmohtady.conf"

as_user() {
  runuser -u "$KIOSK_USER" -- env XDG_RUNTIME_DIR="$RUNTIME" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=${RUNTIME}/bus" "$@"
}
as_user systemctl --user enable pipewire-pulse.service >/dev/null 2>&1 || true
as_user systemctl --user restart pipewire-pulse.service || true

systemctl daemon-reload
systemctl enable elmohtady-agent.service >/dev/null
systemctl restart elmohtady-agent.service

sleep 3
ls -la /run/elmohtady
echo "Host agent installed."
