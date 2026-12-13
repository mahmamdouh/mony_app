#!/bin/bash
# Elmohtady Family kiosk: one Chromium window on the Pi touchscreen.
set -uo pipefail

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
HUB_URL="${HUB_URL:-http://localhost/}"

# Only one kiosk loop may run; a second loop would keep re-opening windows (screen "blinking").
exec 9>"${XDG_RUNTIME_DIR}/elmohtady-kiosk.lock"
if ! flock -n 9; then
  echo "Kiosk already running."
  exit 0
fi

echo "Waiting for the desktop session..."
for _ in $(seq 1 90); do
  if [ -S "${XDG_RUNTIME_DIR}/${WAYLAND_DISPLAY:-wayland-0}" ] || [ -n "${DISPLAY:-}" ]; then
    break
  fi
  sleep 2
done

if [ -S "${XDG_RUNTIME_DIR}/${WAYLAND_DISPLAY:-wayland-0}" ]; then
  export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
  PLATFORM_FLAGS=(--ozone-platform=wayland --enable-wayland-ime)
else
  export DISPLAY="${DISPLAY:-:0}"
  xset s off -dpms s noblank 2>/dev/null || true
  PLATFORM_FLAGS=(--ozone-platform=x11)
fi

if [ "${KIOSK_GPU:-1}" = "0" ]; then
  PLATFORM_FLAGS+=(--disable-gpu --disable-gpu-compositing)
fi

echo "Waiting for Elmohtady Family at ${HUB_URL}..."
for _ in $(seq 1 90); do
  curl -fsS "${HUB_URL}api/health" >/dev/null 2>&1 && break
  sleep 2
done

if command -v chromium >/dev/null 2>&1; then
  CHROME_BIN="chromium"
elif command -v chromium-browser >/dev/null 2>&1; then
  CHROME_BIN="chromium-browser"
else
  echo "Error: Chromium not found"
  exit 1
fi

PROFILE_DIR="${HOME}/.config/elmohtady-kiosk"
pkill -u "$(id -u)" -f -- "--user-data-dir=${PROFILE_DIR}" 2>/dev/null || true
sleep 1

while true; do
  PREFS_FILE="${PROFILE_DIR}/Default/Preferences"
  if [ -f "$PREFS_FILE" ]; then
    sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"Crashed"/"exit_type":"Normal"/' "$PREFS_FILE"
  fi

  started=$(date +%s)
  "$CHROME_BIN" \
    --user-data-dir="${PROFILE_DIR}" \
    --kiosk "$HUB_URL" \
    "${PLATFORM_FLAGS[@]}" \
    --noerrdialogs \
    --disable-infobars \
    --no-first-run \
    --no-default-browser-check \
    --password-store=basic \
    --autoplay-policy=no-user-gesture-required \
    --touch-events=enabled \
    --disable-pinch \
    --overscroll-history-navigation=0 \
    --disable-features=Translate,TranslateUI,BackForwardCache \
    --lang=ar \
    --check-for-update-interval=31536000 \
    || true

  # Back off when Chromium exits immediately so the screen never flickers in a tight loop.
  if [ $(( $(date +%s) - started )) -lt 20 ]; then
    sleep 15
  else
    sleep 3
  fi
done
