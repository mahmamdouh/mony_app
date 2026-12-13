#!/bin/bash
# Run on the Raspberry Pi over SSH (phase 2).
set -euo pipefail

echo "Stopping old kiosk/containers..."
sudo systemctl stop nabd-kids-edu.service 2>/dev/null || true
sudo systemctl stop docker-compose.service 2>/dev/null || true
if command -v docker >/dev/null 2>&1; then
  docker ps -aq | xargs -r docker stop || true
  docker ps -aq | xargs -r docker rm || true
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

git fetch origin || true
git checkout Family_app_v2
git pull origin Family_app_v2 || true

export PLATFORMS_DIR="${PLATFORMS_DIR:-$(cd "$ROOT/.." && pwd)/platforms}"
echo "Using platforms at $PLATFORMS_DIR"

docker compose up -d --build
chmod +x "$ROOT/kiosk_start.sh"
echo "Hub should answer at http://localhost/ and http://<pi-ip>/"
echo "Then start kiosk_start.sh from the graphical session autostart."
