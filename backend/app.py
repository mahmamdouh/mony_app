from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
import os
import json
import subprocess
import threading
import asyncio
import sqlite3
import time as time_module
import urllib.parse
import urllib.request
from contextlib import contextmanager, asynccontextmanager
from datetime import datetime, timedelta
import hashlib


# ── Alarm Scheduler (defined early so lifespan can reference it) ───────────────
async def alarm_scheduler():
    """
    Background task: wakes every minute, fires any active alarm
    whose time matches now AND whose repeat days include today.
    """
    print("Alarm scheduler started")
    while True:
        now = datetime.now()
        current_time = now.strftime("%H:%M")   # e.g. "07:30"
        current_day  = now.strftime("%a")       # e.g. "Mon"

        try:
            with sqlite3.connect(DB_PATH) as conn:
                conn.row_factory = sqlite3.Row
                alarms = conn.execute(
                    "SELECT * FROM alarms WHERE active = 1"
                ).fetchall()

            for alarm in alarms:
                alarm = dict(alarm)
                if alarm["time"] != current_time:
                    continue

                # Check weekday — empty days = fire every day
                days_str = alarm.get("days") or ""
                day_list = [d.strip() for d in days_str.split(",") if d.strip()]
                if day_list and current_day not in day_list:
                    continue

                print(f"Alarm firing: '{alarm['label']}' at {current_time}")
                sound = alarm.get("sound_file")
                path  = resolve_sound_path(sound) if sound else None

                if path:
                    threading.Thread(target=play_file_bg, args=(path,), daemon=True).start()
                else:
                    label = alarm.get("label") or "Alarm"
                    def _speak(lbl=label):
                        subprocess.run(["espeak-ng", lbl],
                                       stdout=subprocess.DEVNULL,
                                       stderr=subprocess.DEVNULL)
                    threading.Thread(target=_speak, daemon=True).start()

        except Exception as e:
            print(f"Alarm scheduler error: {e}")

        # Sleep until start of next minute
        await asyncio.sleep(60 - datetime.now().second)


@asynccontextmanager
async def lifespan(app: FastAPI):
    t1 = asyncio.create_task(alarm_scheduler())
    t2 = asyncio.create_task(prayer_scheduler())
    t3 = asyncio.create_task(daily_prayer_sync())
    t4 = asyncio.create_task(event_scheduler())
    yield
    t1.cancel(); t2.cancel(); t3.cancel(); t4.cancel()


app = FastAPI(title="Mony Hub", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Database ─────────────────────────────────────────────────────────────────
if os.path.exists("/data") or os.environ.get("IN_DOCKER"):
    DB_PATH = "/data/mony.db"
else:
    DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "../data/mony.db"))


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS alarms (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                time TEXT NOT NULL,
                label TEXT,
                days TEXT,
                sound_file TEXT,
                active BOOLEAN DEFAULT 1
            )
        ''')
        conn.execute('''
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                datetime TEXT NOT NULL,
                label TEXT,
                sound_file TEXT,
                notified BOOLEAN DEFAULT 0
            )
        ''')
        conn.execute('''
            CREATE TABLE IF NOT EXISTS mawaqit_settings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mosque_uuid TEXT,
                mosque_name TEXT,
                fajr_adhan TEXT,
                dhuhr_adhan TEXT,
                asr_adhan TEXT,
                maghrib_adhan TEXT,
                isha_adhan TEXT
            )
        ''')
        conn.execute('''
            CREATE TABLE IF NOT EXISTS prayer_times (
                id      INTEGER PRIMARY KEY AUTOINCREMENT,
                date    TEXT NOT NULL,
                prayer  TEXT NOT NULL,
                time    TEXT NOT NULL,
                fired   BOOLEAN DEFAULT 0
            )
        ''')

    # Graceful column migrations for existing DBs
    migrations = [
        "ALTER TABLE alarms ADD COLUMN sound_file TEXT",
        "ALTER TABLE events ADD COLUMN sound_file TEXT",
        "ALTER TABLE events ADD COLUMN notified BOOLEAN DEFAULT 0",
        "ALTER TABLE alarms ADD COLUMN use_tts BOOLEAN DEFAULT 0",
        "ALTER TABLE alarms ADD COLUMN tts_text TEXT",
        "ALTER TABLE events ADD COLUMN use_tts BOOLEAN DEFAULT 0",
        "ALTER TABLE events ADD COLUMN tts_text TEXT",
        "ALTER TABLE mawaqit_settings ADD COLUMN mosque_slug TEXT",
        "ALTER TABLE mawaqit_settings ADD COLUMN city TEXT",
        "ALTER TABLE mawaqit_settings ADD COLUMN country TEXT",
        "ALTER TABLE mawaqit_settings ADD COLUMN method INTEGER DEFAULT 3",
    ]
    for sql in migrations:
        try:
            with sqlite3.connect(DB_PATH) as conn:
                conn.execute(sql)
        except sqlite3.OperationalError:
            pass  # Column already exists

init_db()

@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()

# ── Audio state ──────────────────────────────────────────────────────────────
current_process: Optional[subprocess.Popen] = None
process_lock = threading.Lock()

# Tracks what is currently playing so Azan can resume it afterwards
# { "type": "none" | "radio" | "song" | "azan" | "quran",  "data": url_or_path }
current_playing_state: dict = {"type": "none", "data": None}

if os.path.exists("/sounds"):
    SOUNDS_BASE = "/sounds"
    DATA_BASE = "/data"
else:
    PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    SOUNDS_BASE = os.path.join(PROJECT_ROOT, "sounds")
    DATA_BASE = os.path.join(PROJECT_ROOT, "data")

SONGS_DIR  = os.path.join(SOUNDS_BASE, "songs")
INTRO_DIR  = os.path.join(SOUNDS_BASE, "intro")
AZAN_DIR   = os.path.join(SOUNDS_BASE, "Azan")
MUSIC_DIR  = os.path.join(DATA_BASE, "music")
ADHIKR_DIR = os.path.join(SOUNDS_BASE, "Adhkar")
HADITH_DIR = os.path.join(SOUNDS_BASE, "Hadith")


def kill_current():
    global current_process, current_playing_state
    with process_lock:
        if current_process and current_process.poll() is None:
            current_process.terminate()
            try:
                current_process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                current_process.kill()
        current_process = None
    current_playing_state = {"type": "none", "data": None}

def play_file_bg(path: str):
    global current_process, current_playing_state
    kill_current()
    current_playing_state = {"type": "song", "data": path}
    cmd = ["cvlc", "--play-and-exit", "--quiet", path]
    with process_lock:
        current_process = subprocess.Popen(
            cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )

def play_tts_bg(text: str):
    """Generate and play TTS using edge-tts, falling back to espeak-ng."""
    cache_dir = "/data/cache"
    os.makedirs(cache_dir, exist_ok=True)
    h = hashlib.md5(text.encode('utf-8')).hexdigest()
    file_path = os.path.join(cache_dir, f"tts_{h}.mp3")
    
    if not os.path.exists(file_path):
        print(f"Generating TTS for: {text}")
        try:
            res = subprocess.run(["edge-tts", "--text", text, "--write-media", file_path],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            if res.returncode != 0:
                raise Exception("edge-tts command returned non-zero exit code")
        except Exception as e:
            print(f"edge-tts failed: {e}. Falling back to espeak-ng.")
            def _speak():
                subprocess.run(["espeak-ng", text], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            threading.Thread(target=_speak, daemon=True).start()
            return

    if os.path.exists(file_path):
        play_file_bg(file_path)

def stream_url_bg(url: str, kind: str = "radio"):
    global current_process, current_playing_state
    kill_current()
    current_playing_state = {"type": kind, "data": url}
    cmd = ["cvlc", "--quiet", url]
    with process_lock:
        current_process = subprocess.Popen(
            cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )


def stream_radio_bg(url: str):
    stream_url_bg(url, "radio")

def play_azan_and_resume(azan_path: str):
    """
    TOP PRIORITY — preempts everything, plays azan to completion, then resumes.
    Call this from a daemon thread (it blocks until the Azan MP3 finishes).
    """
    global current_process, current_playing_state

    # 1. Save what was playing BEFORE stopping it
    prev = current_playing_state.copy()
    print(f"Azan preempting '{prev['type']}': {prev['data']}")

    # 2. Hard-stop current playback (without resetting state via kill_current,
    #    so we manage state manually here)
    with process_lock:
        if current_process and current_process.poll() is None:
            current_process.terminate()
            try:
                current_process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                current_process.kill()
        current_process = None
    current_playing_state = {"type": "azan", "data": azan_path}

    # 3. Play Azan and WAIT (blocking) until it finishes
    cmd = ["cvlc", "--play-and-exit", "--quiet", azan_path]
    with process_lock:
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        current_process = proc
    proc.wait()  # block here until Azan MP3 ends

    current_playing_state = {"type": "none", "data": None}
    print(f"Azan finished. Resuming: {prev}")

    # 4. Resume previous playback
    if prev["type"] in ("radio", "quran") and prev["data"]:
        stream_url_bg(prev["data"], prev["type"])
    elif prev["type"] == "song" and prev["data"]:
        if os.path.exists(prev["data"]):
            play_file_bg(prev["data"])


def resolve_sound_path(sound_file: str) -> Optional[str]:
    """Resolve a sound_file string (e.g. 'songs/foo.mp3' or 'foo.mp3') to an absolute path."""
    if not sound_file:
        return None
    dir_map = {
        "songs": SONGS_DIR,
        "Azan":  AZAN_DIR,
        "intro": INTRO_DIR,
        "Adhkar": ADHIKR_DIR,
        "Hadith": HADITH_DIR,
    }
    if "/" in sound_file:
        folder, fname = sound_file.split("/", 1)
        base = dir_map.get(folder, MUSIC_DIR)
        path = os.path.join(base, fname)
    else:
        path = os.path.join(MUSIC_DIR, sound_file)
        if not os.path.exists(path):
            path = os.path.join(SONGS_DIR, sound_file)
        if not os.path.exists(path):
            path = os.path.join(ADHIKR_DIR, sound_file)
        if not os.path.exists(path):
            path = os.path.join(HADITH_DIR, sound_file)
    return path if os.path.exists(path) else None


# ── Models ───────────────────────────────────────────────────────────────────
class RadioRequest(BaseModel):
    url: str
    action: str  # play | pause/stop

class SongPlayRequest(BaseModel):
    filename: str
    action: str  # play | pause/stop

class VolumeRequest(BaseModel):
    level: int  # 0-100

class TTSRequest(BaseModel):
    text: str

class AlarmModel(BaseModel):
    time: str
    label: str
    days: str
    sound_file: Optional[str] = None
    active: bool = True
    use_tts: Optional[bool] = False
    tts_text: Optional[str] = None

class EventModel(BaseModel):
    datetime: str          # "2026-04-22T08:00"
    label: str
    sound_file: Optional[str] = None
    use_tts: Optional[bool] = False
    tts_text: Optional[str] = None

class MawaqitSettings(BaseModel):
    mosque_uuid: Optional[str] = None
    mosque_name: Optional[str] = None
    mosque_slug: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    method: Optional[int] = 3
    fajr_adhan: Optional[str] = None
    dhuhr_adhan: Optional[str] = None
    asr_adhan: Optional[str] = None
    maghrib_adhan: Optional[str] = None
    isha_adhan: Optional[str] = None

# ── Health ───────────────────────────────────────────────────────────────────
@app.get("/api/health")
def health():
    return {"status": "ok", "app": "Elmohtady Family"}

# ── Server Time (for clock sync) ──────────────────────────────────────────────────────
@app.get("/api/time")
def get_time():
    now = datetime.now()
    return {
        "iso":  now.isoformat(),
        "unix": time_module.time(),
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%H:%M:%S"),
    }

# ── Speaker test ─────────────────────────────────────────────────────────────
@app.get("/api/test_speaker")
def test_speaker():
    files = []
    if os.path.exists(INTRO_DIR):
        files = [f for f in os.listdir(INTRO_DIR) if f.endswith(('.mp3', '.wav'))]
    if files:
        threading.Thread(target=play_file_bg,
                         args=(os.path.join(INTRO_DIR, files[0]),)).start()
    else:
        def _speak():
            kill_current()
            subprocess.run(["espeak-ng", "Mony is online!"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        threading.Thread(target=_speak).start()
    return {"status": "ok"}

# ── Radio ─────────────────────────────────────────────────────────────────────
@app.post("/api/radio")
def radio_control(req: RadioRequest):
    if req.action in ("pause", "stop"):
        kill_current()
        return {"status": "stopped"}
    if req.action == "play" and req.url:
        threading.Thread(target=stream_radio_bg, args=(req.url,)).start()
    return {"status": "ok"}

# ── Music / Songs ─────────────────────────────────────────────────────────────
@app.get("/api/music")
def list_music():
    music_dirs = [MUSIC_DIR, AZAN_DIR, INTRO_DIR, SONGS_DIR, ADHIKR_DIR, HADITH_DIR]
    files = []
    for d in music_dirs:
        if os.path.exists(d):
            for f in os.listdir(d):
                if f.endswith(('.mp3', '.wav', '.webm')):
                    label = f"{os.path.basename(d)}/{f}" if d != MUSIC_DIR else f
                    files.append(label)
    return files

@app.get("/api/songs")
def list_songs():
    if not os.path.exists(SONGS_DIR):
        return []
    return sorted([f for f in os.listdir(SONGS_DIR) if f.endswith(('.mp3', '.wav'))])

@app.post("/api/songs/play")
def play_song(req: SongPlayRequest):
    if req.action in ("pause", "stop"):
        kill_current()
        return {"status": "stopped"}
    path = resolve_sound_path(req.filename)
    if not path:
        raise HTTPException(status_code=404, detail="File not found")
    threading.Thread(target=play_file_bg, args=(path,)).start()
    return {"status": "playing", "file": req.filename}

@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    os.makedirs(MUSIC_DIR, exist_ok=True)
    dest = os.path.join(MUSIC_DIR, file.filename)
    content = await file.read()
    with open(dest, "wb") as f:
        f.write(content)
    return {"info": f"Saved '{file.filename}'"}

@app.post("/api/download_resources")
def download_resources_endpoint():
    try:
        from download_resources import run_download
        threading.Thread(target=run_download, daemon=True).start()
        return {"status": "started"}
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.get("/api/download_status")
def get_download_status():
    try:
        from download_resources import STATUS
        return STATUS
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.post("/api/launch_gcompris")
def launch_gcompris():
    try:
        env = os.environ.copy()
        env["WAYLAND_DISPLAY"] = "wayland-0"
        env["XDG_RUNTIME_DIR"] = "/run/user/1000"
        subprocess.Popen(["gcompris-qt"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"status": "ok"}
    except Exception as e:
        return {"status": "error", "message": str(e)}

# ── Volume ────────────────────────────────────────────────────────────────────
@app.get("/api/volume")
def get_volume():
    try:
        import re
        res = subprocess.run(["amixer", "sget", "PCM"], capture_output=True, text=True)
        m = re.search(r'\[(\d+)%\]', res.stdout)
        if m:
            return {"level": int(m.group(1))}
    except Exception:
        pass
    return {"level": 50}

@app.post("/api/volume")
def set_volume(req: VolumeRequest):
    level = max(0, min(100, req.level))
    subprocess.run(["amixer", "sset", "PCM", f"{level}%"],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {"status": "ok", "level": level}

@app.post("/api/tts")
def play_tts_endpoint(req: TTSRequest):
    threading.Thread(target=play_tts_bg, args=(req.text,), daemon=True).start()
    return {"status": "ok", "text": req.text}

@app.post("/api/stop")
def stop_all():
    kill_current()
    return {"status": "stopped"}

# ── Alarms ────────────────────────────────────────────────────────────────────
@app.get("/api/alarms")
def get_alarms():
    with get_db() as db:
        return [dict(r) for r in db.execute("SELECT * FROM alarms ORDER BY time").fetchall()]

@app.post("/api/alarms")
def add_alarm(alarm: AlarmModel):
    with get_db() as db:
        db.execute(
            "INSERT INTO alarms (time, label, days, sound_file, active, use_tts, tts_text) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (alarm.time, alarm.label, alarm.days, alarm.sound_file, alarm.active, int(alarm.use_tts or False), alarm.tts_text)
        )
        db.commit()
    return {"status": "ok"}

@app.delete("/api/alarms/{alarm_id}")
def delete_alarm(alarm_id: int):
    with get_db() as db:
        db.execute("DELETE FROM alarms WHERE id = ?", (alarm_id,))
        db.commit()
    return {"status": "ok"}

@app.patch("/api/alarms/{alarm_id}/toggle")
def toggle_alarm(alarm_id: int):
    with get_db() as db:
        db.execute("UPDATE alarms SET active = NOT active WHERE id = ?", (alarm_id,))
        db.commit()
    return {"status": "ok"}

# ── Events ────────────────────────────────────────────────────────────────────
@app.get("/api/events")
def get_events():
    with get_db() as db:
        return [dict(r) for r in db.execute(
            "SELECT * FROM events ORDER BY datetime ASC"
        ).fetchall()]

@app.post("/api/events")
def add_event(event: EventModel):
    with get_db() as db:
        db.execute(
            "INSERT INTO events (datetime, label, sound_file, use_tts, tts_text, notified) VALUES (?, ?, ?, ?, ?, 0)",
            (event.datetime, event.label, event.sound_file, int(event.use_tts or False), event.tts_text)
        )
        db.commit()
    return {"status": "ok"}

@app.delete("/api/events/{event_id}")
def delete_event(event_id: int):
    with get_db() as db:
        db.execute("DELETE FROM events WHERE id = ?", (event_id,))
        db.commit()
    return {"status": "ok"}

@app.get("/api/events/due")
def get_due_events():
    """Events whose datetime falls within the current minute, not yet notified."""
    current_minute = datetime.now().strftime("%Y-%m-%dT%H:%M")
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM events WHERE datetime LIKE ? AND notified = 0",
            (f"{current_minute}%",)
        ).fetchall()
        due = [dict(r) for r in rows]
        if due:
            ids = ",".join(str(r["id"]) for r in due)
            db.execute(f"UPDATE events SET notified = 1 WHERE id IN ({ids})")
            db.commit()
    return due

# ── Mawaqit & Prayer Settings ─────────────────────────────────────────────────
@app.get("/api/mawaqit/settings")
def get_mawaqit_settings():
    with get_db() as db:
        res = db.execute("SELECT * FROM mawaqit_settings ORDER BY id DESC LIMIT 1").fetchone()
        return dict(res) if res else {}

@app.post("/api/mawaqit/settings")
async def save_mawaqit_settings(settings: MawaqitSettings):
    with get_db() as db:
        res = db.execute("SELECT id FROM mawaqit_settings ORDER BY id DESC LIMIT 1").fetchone()
        if res:
            db.execute('''
                UPDATE mawaqit_settings
                SET mosque_uuid=?, mosque_name=?, mosque_slug=?, city=?, country=?, method=?,
                    fajr_adhan=?, dhuhr_adhan=?, asr_adhan=?, maghrib_adhan=?, isha_adhan=?
                WHERE id=?
            ''', (settings.mosque_uuid, settings.mosque_name, settings.mosque_slug,
                  settings.city, settings.country, settings.method or 3,
                  settings.fajr_adhan, settings.dhuhr_adhan,
                  settings.asr_adhan, settings.maghrib_adhan,
                  settings.isha_adhan, res['id']))
        else:
            db.execute('''
                INSERT INTO mawaqit_settings
                (mosque_uuid, mosque_name, mosque_slug, city, country, method,
                 fajr_adhan, dhuhr_adhan, asr_adhan, maghrib_adhan, isha_adhan)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (settings.mosque_uuid, settings.mosque_name, settings.mosque_slug,
                  settings.city, settings.country, settings.method or 3,
                  settings.fajr_adhan, settings.dhuhr_adhan,
                  settings.asr_adhan, settings.maghrib_adhan,
                  settings.isha_adhan))
        db.commit()
    sync_result = await sync_prayer_times()
    return {"status": "ok", "sync": sync_result}

@app.get("/api/mawaqit/scan")
async def scan_nearest_mosques():
    """Detect current city via IP geolocation and return ready-to-use location presets."""
    import urllib.request
    import json

    city, country = "Eindhoven", "Netherlands"
    try:
        def _geolocate():
            req = urllib.request.Request("http://ip-api.com/json/", headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                return json.loads(resp.read().decode("utf-8", "ignore"))
        ip_data = await asyncio.to_thread(_geolocate)
        if ip_data.get("city"):
            city = ip_data["city"]
        if ip_data.get("country"):
            country = ip_data["country"]
    except Exception as e:
        print(f"IP geolocation fallback: {e}")

    results = [
        {
            "uuid": f"aladhan:{city}:{country}",
            "name": f"{city}, {country} (Aladhan Auto)",
            "city": f"{city}, {country}",
            "slug": "",
            "aladhan_city": city,
            "aladhan_country": country,
        }
    ]
    if city.lower() != "eindhoven":
        results.append({
            "uuid": "aladhan:Eindhoven:Netherlands",
            "name": "Eindhoven, Netherlands (Aladhan)",
            "city": "Eindhoven, Netherlands",
            "slug": "",
            "aladhan_city": "Eindhoven",
            "aladhan_country": "Netherlands",
        })
    return {"results": results}

@app.get("/api/mawaqit/sync")
async def sync_mawaqit_mosque(slug: str = "", city: Optional[str] = None, country: Optional[str] = None):
    """Sync prayer times using a Mawaqit public mosque slug or Aladhan city/country."""
    try:
        res = await sync_prayer_times(
            slug=slug.strip() if slug else None,
            city=city,
            country=country,
        )
        if res.get("status") != "ok":
            return {"status": "error", "message": res.get("message", "Failed to sync prayer times")}
        times_dict = res["times"]
        ordered = [times_dict.get(label, "") for label in PRAYER_LABELS]
        return {
            "status": "ok",
            "source": res.get("source"),
            "mosque_name": res.get("mosque_name"),
            "calendar": [],
            "times": ordered,
            "prayers": times_dict,
        }
    except Exception as e:
        print("Sync error:", e)
        return {"status": "error", "message": str(e)}

# ── Alarm Scheduler ──────────────────────────────────────────────────────────
async def alarm_scheduler():
    """
    Background task: runs forever, wakes every minute, fires any active alarm
    whose time matches now AND whose repeat days include today.
    """
    print("Alarm scheduler started")
    while True:
        now = datetime.now()
        current_time = now.strftime("%H:%M")          # e.g. "07:30"
        current_day  = now.strftime("%a")              # e.g. "Mon"

        try:
            with get_db() as db:
                alarms = db.execute(
                    "SELECT * FROM alarms WHERE active = 1"
                ).fetchall()

            for alarm in alarms:
                alarm = dict(alarm)
                if alarm["time"] != current_time:
                    continue

                # Check weekday — if days is empty/None, fire every day
                days_str = alarm.get("days") or ""
                day_list = [d.strip() for d in days_str.split(",") if d.strip()]
                if day_list and current_day not in day_list:
                    continue

                print(f"Alarm firing: '{alarm['label']}' at {current_time}")

                use_tts = alarm.get("use_tts", 0)
                tts_text = alarm.get("tts_text") or alarm.get("label") or "Alarm"
                sound = alarm.get("sound_file")
                path  = resolve_sound_path(sound) if sound else None

                if use_tts:
                    threading.Thread(target=play_tts_bg, args=(tts_text,), daemon=True).start()
                elif path:
                    threading.Thread(target=play_file_bg, args=(path,), daemon=True).start()
                else:
                    threading.Thread(target=play_tts_bg, args=(tts_text,), daemon=True).start()

        except Exception as e:
            print(f"Alarm scheduler error: {e}")

        # Sleep until the start of the next minute
        await asyncio.sleep(60 - datetime.now().second)


# ── Prayer Sync & Azan Scheduler ───────────────────────────────────────────
PRAYER_LABELS = ["Fajr", "Shuruq", "Dhuhr", "Asr", "Maghrib", "Isha"]
DEFAULT_CITY = os.environ.get("PRAYER_CITY", "Eindhoven")
DEFAULT_COUNTRY = os.environ.get("PRAYER_COUNTRY", "Netherlands")
DEFAULT_METHOD = int(os.environ.get("PRAYER_METHOD", "3"))  # 3 = Muslim World League


def _clean_prayer_time(val: Optional[str]) -> Optional[str]:
    """Normalize a time string like '06:18 (CET)' -> '06:18'."""
    if not val:
        return None
    import re
    m = re.search(r"(\d{1,2}:\d{2})", str(val))
    if not m:
        return None
    hh, mm = m.group(1).split(":")
    return f"{int(hh):02d}:{int(mm):02d}"


def _fetch_mawaqit_public(slug_or_url: str) -> Optional[dict]:
    """
    Fetch today's prayer times from a public Mawaqit mosque web page
    without requiring Mawaqit account authentication.
    Accepts either a slug ('masjid-lsayda-zayneb-caire-00000-egypt')
    or a full Mawaqit URL ('https://mawaqit.net/en/...').
    """
    import urllib.request
    import re
    import json

    raw = (slug_or_url or "").strip()
    if not raw or raw.startswith("aladhan:"):
        return None

    if raw.startswith("http://") or raw.startswith("https://"):
        url = raw
    else:
        slug = raw.strip("/").split("/")[-1]
        url = f"https://mawaqit.net/en/{slug}"

    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        html = resp.read().decode("utf-8", "ignore")

    m = re.search(r"confData\s*=\s*(\{.*?\});", html)
    if not m:
        raise ValueError("Could not find confData on Mawaqit page")

    conf = json.loads(m.group(1))
    times = conf.get("times") or []
    shuruq = _clean_prayer_time(conf.get("shuruq"))

    parsed = {}
    if isinstance(times, list) and len(times) == 5:
        parsed = {
            "Fajr":    _clean_prayer_time(times[0]),
            "Shuruq":  shuruq,
            "Dhuhr":   _clean_prayer_time(times[1]),
            "Asr":     _clean_prayer_time(times[2]),
            "Maghrib": _clean_prayer_time(times[3]),
            "Isha":    _clean_prayer_time(times[4]),
        }
    elif isinstance(times, list) and len(times) >= 6:
        for i, label in enumerate(PRAYER_LABELS):
            parsed[label] = _clean_prayer_time(times[i])
    else:
        raise ValueError(f"Unexpected Mawaqit times format: {times}")

    parsed = {k: v for k, v in parsed.items() if v}
    if len(parsed) < 5:
        raise ValueError(f"Incomplete Mawaqit times: {parsed}")

    return {
        "source": "mawaqit",
        "mosque_name": conf.get("name") or raw,
        "times": parsed,
    }


def _fetch_aladhan_times(city: str = DEFAULT_CITY, country: str = DEFAULT_COUNTRY, method: int = DEFAULT_METHOD) -> dict:
    """
    Fetch today's prayer times from the public Aladhan API (no credentials required).
    """
    import urllib.request
    import urllib.parse
    import json

    today_str = datetime.now().strftime("%d-%m-%Y")
    params = urllib.parse.urlencode({
        "city": city,
        "country": country,
        "method": method,
    })
    url = f"https://api.aladhan.com/v1/timingsByCity/{today_str}?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": "MonyHub/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        payload = json.loads(resp.read().decode("utf-8", "ignore"))

    timings = (payload.get("data") or {}).get("timings") or {}
    mapping = {
        "Fajr":    timings.get("Fajr"),
        "Shuruq":  timings.get("Sunrise"),
        "Dhuhr":   timings.get("Dhuhr"),
        "Asr":     timings.get("Asr"),
        "Maghrib": timings.get("Maghrib"),
        "Isha":    timings.get("Isha"),
    }
    parsed = {k: _clean_prayer_time(v) for k, v in mapping.items()}
    parsed = {k: v for k, v in parsed.items() if v}
    if len(parsed) < 5:
        raise ValueError(f"Incomplete Aladhan timings: {timings}")

    return {
        "source": "aladhan",
        "mosque_name": f"{city}, {country}",
        "times": parsed,
    }


def _save_prayer_times(today: str, times_dict: dict):
    """Store today's prayer times in SQLite, preserving fired flags for already-fired prayers."""
    with sqlite3.connect(DB_PATH) as conn:
        conn.row_factory = sqlite3.Row
        existing = {
            r["prayer"]: r["fired"]
            for r in conn.execute(
                "SELECT prayer, fired FROM prayer_times WHERE date = ?", (today,)
            ).fetchall()
        }
        conn.execute("DELETE FROM prayer_times WHERE date = ?", (today,))
        for label in PRAYER_LABELS:
            t = times_dict.get(label)
            if t:
                fired = existing.get(label, 0)
                conn.execute(
                    "INSERT INTO prayer_times (date, prayer, time, fired) VALUES (?, ?, ?, ?)",
                    (today, label, t, fired),
                )
        conn.commit()


def _resolve_azan_file(prayer: str) -> Optional[str]:
    """
    Resolve the audio file to play for a prayer:
    1. Custom ringtone configured in mawaqit_settings (fajr_adhan, dhuhr_adhan, ...)
    2. Default /sounds/Azan/<Prayer>.mp3 (using AZAN_DIR)
    """
    col_map = {
        "Fajr":    "fajr_adhan",
        "Dhuhr":   "dhuhr_adhan",
        "Asr":     "asr_adhan",
        "Maghrib": "maghrib_adhan",
        "Isha":    "isha_adhan",
    }
    col = col_map.get(prayer)
    if col:
        try:
            with sqlite3.connect(DB_PATH) as conn:
                conn.row_factory = sqlite3.Row
                row = conn.execute(
                    "SELECT * FROM mawaqit_settings ORDER BY id DESC LIMIT 1"
                ).fetchone()
                if row and row[col]:
                    custom = resolve_sound_path(row[col])
                    if custom and os.path.exists(custom):
                        return custom
        except Exception as e:
            print(f"Custom adhan lookup error: {e}")

    default_path = os.path.join(AZAN_DIR, f"{prayer}.mp3")
    if os.path.exists(default_path):
        return default_path
    return None


async def sync_prayer_times(
    slug: Optional[str] = None,
    city: Optional[str] = None,
    country: Optional[str] = None,
    method: Optional[int] = None,
) -> dict:
    """
    Fetch today's prayer times and store them in DB.
    Tries public Mawaqit page first if a mosque slug is configured,
    then falls back automatically to the zero-auth Aladhan API.
    """
    today = datetime.now().strftime("%Y-%m-%d")
    print(f"Syncing prayer times for {today}...")

    # Load saved settings as defaults
    saved = {}
    try:
        with get_db() as db:
            row = db.execute("SELECT * FROM mawaqit_settings ORDER BY id DESC LIMIT 1").fetchone()
            if row:
                saved = dict(row)
    except Exception as e:
        print(f"Could not read mawaqit_settings: {e}")

    use_slug = slug if slug is not None else (saved.get("mosque_slug") or "")
    use_city = city or saved.get("city") or DEFAULT_CITY
    use_country = country or saved.get("country") or DEFAULT_COUNTRY
    use_method = method or saved.get("method") or DEFAULT_METHOD

    result = None
    last_error = None

    # 1. Try public Mawaqit page if a slug/URL is configured
    if use_slug and not use_slug.startswith("aladhan:"):
        try:
            result = await asyncio.to_thread(_fetch_mawaqit_public, use_slug)
        except Exception as e:
            last_error = f"Mawaqit error: {e}"
            print(f"Mawaqit public fetch failed ({use_slug}): {e}. Falling back to Aladhan API...")

    # 2. Fallback / primary: Aladhan API (always works, no auth needed)
    if not result:
        try:
            result = await asyncio.to_thread(_fetch_aladhan_times, use_city, use_country, int(use_method))
        except Exception as e:
            last_error = f"Aladhan error: {e}"
            print(f"Prayer sync error (Aladhan): {e}")

    if not result:
        return {"status": "error", "message": last_error or "Failed to fetch prayer times"}

    _save_prayer_times(today, result["times"])
    print(f"Prayer times synced ({result['source']} - {result['mosque_name']}): {result['times']}")
    return {
        "status": "ok",
        "source": result["source"],
        "mosque_name": result["mosque_name"],
        "date": today,
        "times": result["times"],
    }


async def prayer_scheduler():
    """Every minute: check if any prayer time has arrived and play its Azan."""
    print("Prayer scheduler started")
    while True:
        now          = datetime.now()
        today        = now.strftime("%Y-%m-%d")
        current_time = now.strftime("%H:%M")

        try:
            with sqlite3.connect(DB_PATH) as conn:
                conn.row_factory = sqlite3.Row
                rows = conn.execute(
                    "SELECT * FROM prayer_times WHERE date = ? AND time = ? AND fired = 0",
                    (today, current_time)
                ).fetchall()

            for row in rows:
                prayer = row["prayer"]
                azan   = _resolve_azan_file(prayer)
                print(f"Azan time: {prayer} at {current_time} -> {azan}")

                # Mark as fired before playing
                with sqlite3.connect(DB_PATH) as conn:
                    conn.execute("UPDATE prayer_times SET fired = 1 WHERE id = ?", (row["id"],))
                    conn.commit()

                # PRIORITY: preempt everything, play azan to completion, then resume
                if azan and os.path.exists(azan):
                    threading.Thread(
                        target=play_azan_and_resume, args=(azan,), daemon=True
                    ).start()
                else:
                    print(f"Azan file not found for {prayer}: {azan}")

        except Exception as e:
            print(f"Prayer scheduler error: {e}")

        await asyncio.sleep(max(1, 60 - datetime.now().second))


async def daily_prayer_sync():
    """Sync prayer times at startup (with retry if offline), then re-sync every day just after midnight."""
    while True:
        res = await sync_prayer_times()
        if res.get("status") == "ok":
            now = datetime.now()
            # Seconds until 00:00:05 next day
            seconds_to_midnight = (
                (24 - now.hour - 1) * 3600
                + (60 - now.minute - 1) * 60
                + (60 - now.second)
                + 5
            )
            await asyncio.sleep(max(60, seconds_to_midnight))
        else:
            # Retry in 2 minutes if network/API was temporarily unavailable
            print("Prayer sync failed, retrying in 120s...")
            await asyncio.sleep(120)

async def event_scheduler():
    """Background task: wakes every minute, fires any due event, plays sound or TTS."""
    print("Event scheduler started")
    while True:
        now = datetime.now()
        current_minute = now.strftime("%Y-%m-%dT%H:%M")
        try:
            with get_db() as db:
                rows = db.execute(
                    "SELECT * FROM events WHERE datetime LIKE ? AND notified = 0",
                    (f"{current_minute}%",)
                ).fetchall()
                due = [dict(r) for r in rows]

            for event in due:
                print(f"Event firing: '{event['label']}'")
                with get_db() as db:
                    db.execute("UPDATE events SET notified = 1 WHERE id = ?", (event["id"],))
                    db.commit()

                use_tts = event.get("use_tts", 0)
                tts_text = event.get("tts_text") or event.get("label") or "Event"
                sound = event.get("sound_file")
                path  = resolve_sound_path(sound) if sound else None

                if use_tts:
                    threading.Thread(target=play_tts_bg, args=(tts_text,), daemon=True).start()
                elif path:
                    threading.Thread(target=play_file_bg, args=(path,), daemon=True).start()
                else:
                    threading.Thread(target=play_tts_bg, args=(tts_text,), daemon=True).start()
        except Exception as e:
            print(f"Event scheduler error: {e}")

        await asyncio.sleep(60 - datetime.now().second)


# ── Prayer API ─────────────────────────────────────────────────────────────────
@app.get("/api/prayers")
async def get_prayers():
    today = datetime.now().strftime("%Y-%m-%d")
    with sqlite3.connect(DB_PATH) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT prayer, time FROM prayer_times WHERE date = ? ORDER BY time",
            (today,)
        ).fetchall()
    if not rows:
        res = await sync_prayer_times()
        if res.get("status") == "ok":
            return res["times"]
        return {}
    return {r["prayer"]: r["time"] for r in rows}

@app.post("/api/prayers/sync")
async def trigger_prayer_sync():
    """Manual re-sync button — awaits sync and returns updated prayer times."""
    return await sync_prayer_times()


# ── Elmohtady Family hub (weather, hijri, quran, apps) ─────────────────────
PRAYER_ORDER = ["Fajr", "Shuruq", "Dhuhr", "Asr", "Maghrib", "Isha"]
WEATHER_LAT = float(os.environ.get("WEATHER_LAT", "51.4416"))
WEATHER_LON = float(os.environ.get("WEATHER_LON", "5.4697"))
WMO_AR = {
    0: "صافي", 1: "غالباً صافي", 2: "غائم جزئياً", 3: "غائم",
    45: "ضباب", 48: "ضباب متجمد", 51: "رذاذ خفيف", 53: "رذاذ", 55: "رذاذ كثيف",
    61: "مطر خفيف", 63: "مطر", 65: "مطر غزير", 71: "ثلج خفيف", 73: "ثلج", 75: "ثلج كثيف",
    80: "زخات مطر", 81: "زخات", 82: "زخات غزيرة", 95: "عاصفة رعدية",
}
WMO_EN = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Rime fog", 51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow",
    80: "Rain showers", 81: "Showers", 82: "Heavy showers", 95: "Thunderstorm",
}

_hijri_cache = {"date": None, "data": {}}
_weather_cache = {"ts": 0.0, "data": {}}
_quran_cache = {"ts": 0.0, "reciters": [], "surahs": []}

KIDS_APPS = [
    {"id": "gcompris", "nameEn": "GCompris", "nameAr": "جي كومبريس", "kind": "native", "port": None, "color": "#FF6B35"},
    {"id": "sugarizer", "nameEn": "Sugarizer", "nameAr": "سوجارايزر", "kind": "web", "port": 8103, "color": "#2EC4B6"},
    {"id": "feedthemonster", "nameEn": "Feed the Monster", "nameAr": "أطعم الوحش", "kind": "web", "port": 8105, "color": "#7B2D8B"},
    {"id": "tuxpaint", "nameEn": "Tux Paint", "nameAr": "تكس بينت", "kind": "native", "port": None, "color": "#06D6A0"},
    {"id": "kiwix", "nameEn": "Kiwix", "nameAr": "كيويكس", "kind": "web", "port": 8109, "color": "#3A86FF"},
    {"id": "scratch3", "nameEn": "Scratch 3", "nameAr": "سكراتش 3", "kind": "web", "port": 8110, "color": "#FF6B6B"},
    {"id": "phet", "nameEn": "PhET Simulations", "nameAr": "فيت للمحاكاة", "kind": "web", "port": 8111, "color": "#4ECDC4"},
    {"id": "tuxmath", "nameEn": "TuxMath", "nameAr": "تكس ماث", "kind": "native", "port": None, "color": "#45B7D1"},
    {"id": "tuxtyping", "nameEn": "Tux Typing", "nameAr": "تكس تايبنج", "kind": "native", "port": None, "color": "#96CEB4"},
    {"id": "phoniebox", "nameEn": "Phoniebox", "nameAr": "فونيبوكس", "kind": "web", "port": 8114, "color": "#FFEAA7"},
]

NATIVE_LAUNCH = {
    "gcompris": (["gcompris-qt", "-f"],),
    "tuxpaint": (["tuxpaint", "--fullscreen=yes"],),
    "tuxmath": (["tuxmath", "-f"],),
    "tuxtyping": (["tuxtype", "-f"],),
}


def _http_json(url: str, timeout: int = 12):
    req = urllib.request.Request(url, headers={"User-Agent": "ElmohtadyFamily/2.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _seconds_until(hhmm: str) -> int:
    now = datetime.now()
    try:
        hour, minute = [int(x) for x in hhmm.split(":")[:2]]
    except Exception:
        return 0
    target = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if target <= now:
        target += timedelta(days=1)
    return int((target - now).total_seconds())


def _next_prayer_payload(times: dict) -> Optional[dict]:
    now = datetime.now().strftime("%H:%M")
    for name in PRAYER_ORDER:
        t = times.get(name)
        if t and str(t)[:5] > now:
            hhmm = str(t)[:5]
            return {"name": name, "time": hhmm, "seconds": _seconds_until(hhmm)}
    fajr = times.get("Fajr")
    if fajr:
        hhmm = str(fajr)[:5]
        return {"name": "Fajr", "time": hhmm, "seconds": _seconds_until(hhmm), "tomorrow": True}
    return None


def _fetch_hijri(today: str) -> dict:
    if _hijri_cache["date"] == today and _hijri_cache["data"]:
        return _hijri_cache["data"]
    try:
        dt = datetime.strptime(today, "%Y-%m-%d")
        payload = _http_json(f"https://api.aladhan.com/v1/gToH/{dt.strftime('%d-%m-%Y')}")
        data = payload.get("data") or {}
        hijri = data.get("hijri") or {}
        month = hijri.get("month") or {}
        weekday = hijri.get("weekday") or {}
        result = {
            "date": hijri.get("date"),
            "day": hijri.get("day"),
            "year": hijri.get("year"),
            "weekday": weekday.get("ar"),
            "month": month.get("ar"),
            "monthEn": month.get("en"),
            "formattedAr": f"{weekday.get('ar', '')} {hijri.get('day')} {month.get('ar', '')} {hijri.get('year')}".strip(),
        }
        _hijri_cache["date"] = today
        _hijri_cache["data"] = result
        return result
    except Exception as e:
        print(f"Hijri fetch error: {e}")
        return _hijri_cache["data"] or {}


def _fetch_weather() -> dict:
    now_ts = time_module.time()
    if _weather_cache["data"] and now_ts - _weather_cache["ts"] < 900:
        return _weather_cache["data"]
    try:
        qs = urllib.parse.urlencode({
            "latitude": WEATHER_LAT,
            "longitude": WEATHER_LON,
            "current": "temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m",
            "timezone": "auto",
        })
        payload = _http_json(f"https://api.open-meteo.com/v1/forecast?{qs}")
        cur = payload.get("current") or {}
        code = int(cur.get("weather_code") or 0)
        result = {
            "temperature": cur.get("temperature_2m"),
            "humidity": cur.get("relative_humidity_2m"),
            "wind": cur.get("wind_speed_10m"),
            "code": code,
            "descriptionEn": WMO_EN.get(code, "Weather"),
            "descriptionAr": WMO_AR.get(code, "الطقس"),
            "lat": WEATHER_LAT,
            "lon": WEATHER_LON,
        }
        _weather_cache["ts"] = now_ts
        _weather_cache["data"] = result
        return result
    except Exception as e:
        print(f"Weather fetch error: {e}")
        return _weather_cache["data"] or {}


def _load_quran_lists(force: bool = False):
    now_ts = time_module.time()
    if not force and _quran_cache["reciters"] and now_ts - _quran_cache["ts"] < 21600:
        return _quran_cache
    cache_dir = os.path.join(DATA_BASE, "cache")
    os.makedirs(cache_dir, exist_ok=True)
    reciters_path = os.path.join(cache_dir, "quran_reciters.json")
    surahs_path = os.path.join(cache_dir, "quran_surahs.json")
    reciters, surahs = [], []
    try:
        reciters_raw = _http_json("https://mp3quran.net/api/v3/reciters?language=ar")
        reciters = reciters_raw.get("reciters") or []
        with open(reciters_path, "w", encoding="utf-8") as f:
            json.dump(reciters, f, ensure_ascii=False)
    except Exception as e:
        print(f"Quran reciters fetch error: {e}")
        if os.path.exists(reciters_path):
            with open(reciters_path, encoding="utf-8") as f:
                reciters = json.load(f)
    try:
        surahs_raw = _http_json("https://mp3quran.net/api/v3/suwar?language=ar")
        surahs = surahs_raw.get("suwar") or []
        with open(surahs_path, "w", encoding="utf-8") as f:
            json.dump(surahs, f, ensure_ascii=False)
    except Exception as e:
        print(f"Quran surahs fetch error: {e}")
        if os.path.exists(surahs_path):
            with open(surahs_path, encoding="utf-8") as f:
                surahs = json.load(f)
    _quran_cache["ts"] = now_ts
    _quran_cache["reciters"] = reciters
    _quran_cache["surahs"] = surahs
    return _quran_cache


def _quran_audio_url(reciter_id: str, surah: int) -> Optional[str]:
    lists = _load_quran_lists()
    rid = str(reciter_id)
    for reciter in lists["reciters"]:
        if str(reciter.get("id")) != rid:
            continue
        moshafs = reciter.get("moshaf") or []
        if not moshafs:
            continue
        moshaf = moshafs[0]
        server = (moshaf.get("server") or "").rstrip("/") + "/"
        allowed = str(moshaf.get("surah_list") or "")
        if allowed and str(surah) not in allowed.split(","):
            continue
        return f"{server}{int(surah):03d}.mp3"
    return f"https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy/{int(surah)}.mp3"


async def _todays_prayers() -> dict:
    today = datetime.now().strftime("%Y-%m-%d")
    with sqlite3.connect(DB_PATH) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT prayer, time FROM prayer_times WHERE date = ? ORDER BY time",
            (today,),
        ).fetchall()
    if rows:
        return {r["prayer"]: r["time"] for r in rows}
    res = await sync_prayer_times()
    return res.get("times") or {}


@app.get("/api/now")
async def hub_now():
    now = datetime.now()
    today = now.strftime("%Y-%m-%d")
    prayers = await _todays_prayers()
    weekday_en = now.strftime("%A")
    weekday_ar = {
        "Monday": "الاثنين", "Tuesday": "الثلاثاء", "Wednesday": "الأربعاء",
        "Thursday": "الخميس", "Friday": "الجمعة", "Saturday": "السبت", "Sunday": "الأحد",
    }.get(weekday_en, weekday_en)
    month_ar = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
                "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"][now.month - 1]
    return {
        "iso": now.isoformat(),
        "unix": time_module.time(),
        "clock": now.strftime("%H:%M:%S"),
        "gregorian": {
            "date": today,
            "day": now.day,
            "year": now.year,
            "month": now.month,
            "monthName": now.strftime("%B"),
            "monthNameAr": month_ar,
            "weekday": weekday_en,
            "weekdayAr": weekday_ar,
        },
        "hijri": _fetch_hijri(today),
        "prayers": prayers,
        "nextPrayer": _next_prayer_payload(prayers),
        "weather": _fetch_weather(),
        "audio": current_playing_state,
        "app": "Elmohtady Family",
    }


@app.get("/api/weather")
def get_weather():
    return _fetch_weather()


@app.get("/api/hijri")
def get_hijri():
    return _fetch_hijri(datetime.now().strftime("%Y-%m-%d"))


@app.get("/api/apps")
def list_kids_apps():
    return KIDS_APPS


@app.get("/api/audio/status")
def audio_status():
    return current_playing_state


class QuranPlayRequest(BaseModel):
    reciter_id: str
    surah: int
    action: str = "play"


@app.get("/api/quran/reciters")
def quran_reciters():
    lists = _load_quran_lists()
    out = []
    for reciter in lists["reciters"]:
        moshafs = reciter.get("moshaf") or []
        first = moshafs[0] if moshafs else {}
        out.append({
            "id": reciter.get("id"),
            "name": reciter.get("name"),
            "letter": reciter.get("letter"),
            "moshaf": first.get("name"),
            "surah_total": first.get("surah_total"),
        })
    return out


@app.get("/api/quran/surahs")
def quran_surahs():
    lists = _load_quran_lists()
    return [
        {
            "id": s.get("id"),
            "name": s.get("name"),
            "start_page": s.get("start_page"),
            "end_page": s.get("end_page"),
            "makkia": s.get("makkia"),
        }
        for s in lists["surahs"]
    ]


@app.get("/api/quran/audio")
def quran_audio(reciter_id: str, surah: int):
    url = _quran_audio_url(reciter_id, surah)
    if not url:
        raise HTTPException(status_code=404, detail="Audio not found")
    return {"url": url, "reciter_id": reciter_id, "surah": surah}


@app.post("/api/quran/play")
def quran_play(req: QuranPlayRequest):
    if req.action in ("pause", "stop"):
        kill_current()
        return {"status": "stopped"}
    url = _quran_audio_url(req.reciter_id, req.surah)
    if not url:
        raise HTTPException(status_code=404, detail="Audio not found")
    threading.Thread(target=stream_url_bg, args=(url, "quran"), daemon=True).start()
    return {"status": "playing", "url": url, "reciter_id": req.reciter_id, "surah": req.surah}


@app.post("/api/launch/{app_id}")
def launch_kids_app(app_id: str):
    spec = NATIVE_LAUNCH.get(app_id)
    if not spec:
        raise HTTPException(status_code=404, detail="Unknown native app")
    cmd = spec[0]
    try:
        env = os.environ.copy()
        env.setdefault("DISPLAY", ":0")
        subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"status": "ok", "app": app_id}
    except FileNotFoundError:
        return {"status": "not_installed", "app": app_id, "message": f"{cmd[0]} is not installed on the host"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


# ── Serve frontend ───────────────────────────────────────────────────────
if os.path.exists("/app/static"):
    STATIC_DIR = "/app/static"
else:
    STATIC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "static"))

if os.path.exists(STATIC_DIR):
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
else:
    print(f"Warning: Static directory '{STATIC_DIR}' not found!")

