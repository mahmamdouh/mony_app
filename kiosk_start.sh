#!/bin/bash
set -euo pipefail

xset s off || true
xset -dpms || true
xset s noblank || true

if command -v unclutter >/dev/null 2>&1; then
  unclutter -idle 0.5 -root &
fi

HUB_URL="${HUB_URL:-http://localhost/}"

echo "Waiting for Elmohtady Family at ${HUB_URL}..."
for _ in $(seq 1 60); do
  if command -v curl >/dev/null 2>&1 && curl -fsS "${HUB_URL}api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if command -v chromium-browser >/dev/null 2>&1; then
  CHROME_BIN="chromium-browser"
elif command -v chromium >/dev/null 2>&1; then
  CHROME_BIN="chromium"
else
  echo "Error: Chromium not found"
  exit 1
fi

while true; do
  PREFS_FILE="$HOME/.config/chromium/Default/Preferences"
  if [ -f "$PREFS_FILE" ]; then
    sed -i 's/"exited_cleanly":false/"exited_cleanly":true/' "$PREFS_FILE"
    sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/' "$PREFS_FILE"
  fi

  "$CHROME_BIN" --noerrdialogs --disable-infobars --kiosk "$HUB_URL" \
    --autoplay-policy=no-user-gesture-required --no-sandbox --password-store=basic || true
  sleep 5
done
