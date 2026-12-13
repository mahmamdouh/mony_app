# Elmohtady Family — Raspberry Pi deploy

Branch: `Family_app_v2`  
Stack: Docker Compose on Pi 4B. Chromium kiosk → `http://localhost/`  
Remote control: open `http://<PI_LAN_IP>/` from a phone (audio plays on the Pi speaker).

## First deploy (after SSH)

```bash
# stop old kiosk / containers
sudo systemctl stop nabd-kids-edu.service 2>/dev/null || true
sudo systemctl stop mony.service 2>/dev/null || true
docker ps -aq | xargs -r docker stop
docker ps -aq | xargs -r docker rm

cd ~/mony_app   # or wherever this repo lives
git fetch origin
git checkout Family_app_v2
git pull origin Family_app_v2

# kids web apps live in the parent Nabd platforms folder
export PLATFORMS_DIR="${PLATFORMS_DIR:-$HOME/Nabd_kids_edu/platforms}"

docker compose up -d --build

# kiosk autostart (labwc / X11)
chmod +x kiosk_start.sh
```

Point the session autostart at `kiosk_start.sh` (no local venv). The hub listens on port **80**.

## Useful checks

```bash
curl -s http://localhost/api/health
curl -s http://localhost/api/now
docker compose logs -f hub
```

Native GCompris / Tux* still need host packages (`gcompris-qt`, `tuxpaint`, `tuxmath`, `tuxtype`). Web apps are served from Docker on ports 8103–8114.
