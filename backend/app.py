from fastapi import FastAPI, HTTPException, UploadFile, File, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
import os
import json
import http.client
import socket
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
import signal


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
    t5 = asyncio.create_task(apply_display_settings())
    yield
    t1.cancel(); t2.cancel(); t3.cancel(); t4.cancel(); t5.cancel()


app = FastAPI(title="Mony Hub", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def no_cache_app_shell(request, call_next):
    response = await call_next(request)
    path = request.url.path
    # index.html must always revalidate so the kiosk picks up new builds; hashed /assets/ may cache.
    if not path.startswith("/assets/"):
        response.headers["Cache-Control"] = "no-cache"
    return response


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
        conn.execute('''
            CREATE TABLE IF NOT EXISTS hub_settings (
                key   TEXT PRIMARY KEY,
                value TEXT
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
        "ALTER TABLE events ADD COLUMN alarm BOOLEAN DEFAULT 0",
        "ALTER TABLE events ADD COLUMN remind_minutes INTEGER DEFAULT 0",
        "ALTER TABLE events ADD COLUMN notes TEXT",
        """CREATE TABLE IF NOT EXISTS videos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            category TEXT DEFAULT '',
            filename TEXT NOT NULL,
            size INTEGER DEFAULT 0,
            created_at TEXT
        )""",
        "CREATE TABLE IF NOT EXISTS video_categories (name TEXT PRIMARY KEY)",
        """CREATE TABLE IF NOT EXISTS photos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            category TEXT DEFAULT '',
            filename TEXT NOT NULL,
            size INTEGER DEFAULT 0,
            created_at TEXT
        )""",
        "CREATE TABLE IF NOT EXISTS photo_categories (name TEXT PRIMARY KEY)",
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
priority_process: Optional[subprocess.Popen] = None
process_lock = threading.Lock()

# Bumped on every user play/stop so a Quran chain cannot restart the old surah.
playback_generation = 0
# Bumped when a new priority sound (azan/alarm) or a user play cancels the previous one.
priority_token = 0
priority_depth = 0
priority_active = False
# Original volume while Azan has raised a quiet speaker. Restored by the last priority sound.
azan_volume_saved: Optional[dict] = None
# When true, the current surah restarts instead of advancing to the next one.
quran_repeat = False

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


AUDIO_CARD = os.environ.get("AUDIO_CARD", "D188A")
VLC_LOG = os.path.join(DATA_BASE, "cache", "vlc.log")
PULSE_SOCKET = os.environ.get("PULSE_SOCKET", "/run/elmohtady/pulse")
AGENT_SOCKET = os.environ.get("AGENT_SOCKET", "/run/elmohtady/agent.sock")


def _alive(proc: Optional[subprocess.Popen]) -> bool:
    return proc is not None and proc.poll() is None


def _signal_tree(proc: subprocess.Popen, sig: int):
    """Signal cvlc and any child it spawned in its own session."""
    if os.name != "nt":
        try:
            os.killpg(proc.pid, sig)
            return
        except (ProcessLookupError, PermissionError, OSError):
            pass
    try:
        proc.send_signal(sig)
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _halt_proc(proc: Optional[subprocess.Popen]):
    """Stop a cvlc process, continuing it first if Azan had frozen it."""
    if not _alive(proc):
        return
    if hasattr(signal, "SIGCONT"):
        _signal_tree(proc, signal.SIGCONT)
    _signal_tree(proc, signal.SIGTERM)
    try:
        proc.wait(timeout=3)
        return
    except subprocess.TimeoutExpired:
        pass
    _signal_tree(proc, signal.SIGKILL)
    try:
        proc.wait(timeout=2)
    except subprocess.TimeoutExpired:
        pass


def _pause_proc(proc: Optional[subprocess.Popen]) -> bool:
    """Freeze playback in place so it can continue from the same moment."""
    if not _alive(proc) or not hasattr(signal, "SIGSTOP"):
        return False
    try:
        _signal_tree(proc, signal.SIGSTOP)
        return _alive(proc)
    except Exception as e:
        print(f"pause failed: {e}")
        return False


def _resume_proc(proc: Optional[subprocess.Popen]) -> bool:
    if not _alive(proc) or not hasattr(signal, "SIGCONT"):
        return False
    try:
        _signal_tree(proc, signal.SIGCONT)
        return _alive(proc)
    except Exception as e:
        print(f"resume failed: {e}")
        return False


def _stop_kiosk_video():
    """A new speaker sound replaces video on the kiosk. Defined later; safe at call time."""
    if screen_command.get("type") in ("video", "pauseMedia"):
        push_screen_command("stopVideo")


def kill_current():
    """Stop every speaker sound and cancel a Quran chain or an Azan resume."""
    _claim_playback({"type": "none", "data": None})


def _claim_playback(state: dict, interrupt_screen: bool = True) -> int:
    """One owner at a time: stop the previous cvlc, then publish the new state."""
    global current_process, priority_process, playback_generation, priority_token
    global priority_active, current_playing_state
    with process_lock:
        playback_generation += 1
        priority_token += 1
        priority_active = False
        gen = playback_generation
        old = current_process
        prio = priority_process
        current_process = None
        priority_process = None
        current_playing_state = dict(state)
        _halt_proc(old)
        _halt_proc(prio)
    if interrupt_screen:
        _stop_kiosk_video()
    return gen


def _start_owned(state: dict, cmd: list, interrupt_screen: bool = True,
                 generation: Optional[int] = None):
    """Start cvlc for this state. A newer play wins; the loser is stopped."""
    global current_process, current_playing_state
    if generation is None:
        gen = _claim_playback(state, interrupt_screen=interrupt_screen)
    else:
        gen = generation
        with process_lock:
            if gen != playback_generation or priority_active:
                return gen, None
            current_playing_state = dict(state)
    proc = _spawn_vlc(cmd)
    with process_lock:
        if gen != playback_generation or priority_active:
            reject = proc
            proc = None
        else:
            current_process = proc
            reject = None
    if reject is not None:
        _halt_proc(reject)
    return gen, proc

def _use_pulse() -> bool:
    return os.path.exists(PULSE_SOCKET)


def _vlc_base(play_and_exit: bool = False) -> list:
    """cvlc args: the host PipeWire (follows Bluetooth/USB routing) when shared, else the ALSA default."""
    if _use_pulse():
        cmd = ["cvlc", "--aout=pulse", "--no-video"]
    else:
        cmd = ["cvlc", "--aout=alsa", "--alsa-audio-device=default", "--no-video"]
    if play_and_exit:
        cmd.append("--play-and-exit")
    return cmd


def _spawn_vlc(cmd: list) -> subprocess.Popen:
    """Start VLC with stderr captured to /data/cache/vlc.log for diagnostics."""
    try:
        os.makedirs(os.path.dirname(VLC_LOG), exist_ok=True)
        log = open(VLC_LOG, "w", encoding="utf-8", errors="ignore")
    except OSError:
        log = subprocess.DEVNULL
    env = os.environ.copy()
    if _use_pulse():
        env["PULSE_SERVER"] = f"unix:{PULSE_SOCKET}"
    kwargs = {}
    if os.name != "nt":
        kwargs["start_new_session"] = True
    return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=log, env=env, **kwargs)


def _chime_path() -> str:
    """Soft two-tone chime WAV, generated once into the cache."""
    import math
    import struct
    import wave
    path = os.path.join(DATA_BASE, "cache", "chime.wav")
    if os.path.exists(path):
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    rate, frames = 22050, bytearray()
    for freq, dur in ((880, 0.35), (660, 0.35), (880, 0.35), (1046, 0.6)):
        n = int(rate * dur)
        for i in range(n):
            env = min(1.0, i / 400) * (1 - i / n) ** 1.5
            frames += struct.pack("<h", int(14000 * env * math.sin(2 * math.pi * freq * i / rate)))
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))
    return path


def _tts_file(text: str, voice: Optional[str] = None, lang: str = "ar") -> Optional[str]:
    """Speech file for text: edge-tts (cached mp3), else an espeak-ng wav."""
    cache_dir = os.path.join(DATA_BASE, "cache")
    os.makedirs(cache_dir, exist_ok=True)
    h = hashlib.md5(f"{voice}|{text}".encode("utf-8")).hexdigest()
    mp3 = os.path.join(cache_dir, f"tts_{h}.mp3")
    if os.path.exists(mp3) and os.path.getsize(mp3) > 0:
        return mp3
    cmd = ["edge-tts", "--text", text, "--write-media", mp3]
    if voice:
        cmd += ["--voice", voice]
    try:
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
        if res.returncode == 0 and os.path.exists(mp3) and os.path.getsize(mp3) > 0:
            return mp3
    except Exception as e:
        print(f"edge-tts failed: {e}")
    wav = os.path.join(cache_dir, f"tts_{h}.wav")
    try:
        subprocess.run(["espeak-ng", "-v", "ar" if lang == "ar" else "en", "-w", wav, text],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
        return wav if os.path.exists(wav) else None
    except Exception:
        return None


def play_file_bg(path: str, label: Optional[str] = None, interrupt_screen: bool = True):
    state = {"type": "song", "data": path, "label": label or os.path.basename(path)}
    cmd = _vlc_base(play_and_exit=True) + [path]
    _start_owned(state, cmd, interrupt_screen=interrupt_screen)

def play_tts_bg(text: str):
    """Generate and play TTS using edge-tts, falling back to espeak-ng."""
    path = _tts_file(text)
    if path:
        play_file_bg(path)

def stream_url_bg(url: str, kind: str = "radio", label: Optional[str] = None,
                  meta: Optional[dict] = None, interrupt_screen: bool = True):
    state = {"type": kind, "data": url, "label": label, **(meta or {})}
    cmd = _vlc_base(play_and_exit=(kind == "quran")) + [url]
    _start_owned(state, cmd, interrupt_screen=interrupt_screen)


def stream_radio_bg(url: str, label: Optional[str] = None):
    stream_url_bg(url, "radio", label)


def playback_state() -> dict:
    """Current playback, reset to idle once the VLC process has exited on its own."""
    global current_playing_state
    with process_lock:
        proc = current_process
        state = current_playing_state
        if state.get("type") not in ("none", "azan", "alarm") and (proc is None or proc.poll() is not None):
            current_playing_state = {"type": "none", "data": None}
            state = current_playing_state
        return dict(state)

def _remember_and_raise_volume():
    """Azan is heard: a quiet or muted speaker is raised to 70% until Azan ends."""
    global azan_volume_saved
    try:
        info = _volume_info()
        level = int(info.get("level") if info.get("level") is not None else 0)
        muted = bool(info.get("muted"))
    except Exception as e:
        print(f"Azan volume read failed: {e}")
        return
    with process_lock:
        if azan_volume_saved is None and (level < 70 or muted):
            azan_volume_saved = {"level": level, "muted": muted}
            should_raise = True
        else:
            should_raise = False
    if not should_raise:
        return
    result = _apply_volume(70, muted=False)
    print(f"Azan volume {level}% muted={muted} -> 70% ({result.get('status')})")


def _restore_saved_volume():
    """Put the speaker back. Nested Azan/alarm calls share one saved level."""
    global azan_volume_saved
    with process_lock:
        saved = azan_volume_saved
        azan_volume_saved = None
    if not saved:
        return
    result = _apply_volume(saved["level"], muted=saved.get("muted"))
    print(f"Volume restored to {saved['level']}% muted={saved.get('muted')} ({result.get('status')})")


def _restart_saved(prev: dict):
    """Start a saved radio, surah, or song again after a priority sound."""
    kind = prev.get("type")
    data = prev.get("data")
    if kind not in ("radio", "quran", "song") or not data:
        return
    if kind == "quran" and prev.get("reciter_id") and prev.get("surah"):
        threading.Thread(
            target=_play_quran_continuous,
            args=(str(prev["reciter_id"]), int(prev["surah"])),
            kwargs={"interrupt_screen": False, "repeat": bool(prev.get("repeat"))},
            daemon=True,
        ).start()
        return
    if kind in ("radio", "quran"):
        meta = {k: v for k, v in prev.items() if k not in ("type", "data", "label")}
        stream_url_bg(data, kind, prev.get("label"), meta, interrupt_screen=False)
        return
    if kind == "song" and os.path.exists(str(data)):
        play_file_bg(str(data), prev.get("label"), interrupt_screen=False)


def play_azan_and_resume(azan_path: str):
    """
    TOP PRIORITY — pauses whatever is playing, plays azan to completion, then resumes.
    A quiet speaker is raised to 70% for the azan and restored afterwards.
    Call this from a daemon thread (it blocks until the Azan file finishes).
    """
    play_priority_and_resume(
        [azan_path], "azan", os.path.splitext(os.path.basename(azan_path))[0], bump_volume=True,
    )


def ring_event_alarm(label: str):
    """Chime, spoken reminder, chime — preempting playback like the azan."""
    lang = _hub_settings().get("language", "ar")
    if lang == "ar":
        speech = _tts_file(f"تذكير. {label}", "ar-EG-SalmaNeural", "ar")
    else:
        speech = _tts_file(f"Reminder. {label}", "en-GB-SoniaNeural", "en")
    chime = _chime_path()
    play_priority_and_resume([p for p in (chime, speech, chime) if p], "alarm", label)


def play_priority_and_resume(paths: list, kind: str, label: str, bump_volume: bool = False):
    """Pause or stop current playback, play paths to completion, then resume what was playing."""
    global current_process, priority_process, current_playing_state
    global priority_token, priority_depth, priority_active, playback_generation

    if not paths:
        return

    my_token = None
    paused_proc = None
    azan_proc = None
    paused_video = False
    resume_state = {"type": "none", "data": None}
    try:
        if bump_volume:
            _remember_and_raise_volume()
        video_on = screen_command.get("type") == "video"
        if kind == "azan" and video_on:
            paused_video = True
            push_screen_command("pauseMedia")
        elif kind == "azan":
            push_screen_command("wake")

        with process_lock:
            priority_depth += 1
            priority_token += 1
            my_token = priority_token
            priority_active = True
            prev = dict(current_playing_state)
            if prev.get("type") not in ("radio", "quran", "song"):
                prev = {"type": "none", "data": None}
            resume_state = prev
            proc = current_process
            old_prio = priority_process
            priority_process = None
            current_playing_state = {"type": kind, "data": paths[0], "label": label}
            can_pause = prev.get("type") in ("quran", "song") and _alive(proc) and hasattr(signal, "SIGSTOP")

        print(f"{kind} preempting '{resume_state.get('type')}': {resume_state.get('data')}")
        _halt_proc(old_prio)

        if can_pause and _pause_proc(proc):
            paused_proc = proc
        elif _alive(proc):
            with process_lock:
                if current_process is proc:
                    current_process = None
                if resume_state.get("type") == "quran":
                    playback_generation += 1
            _halt_proc(proc)

        cmd = _vlc_base(play_and_exit=True) + list(paths)
        azan_proc = _spawn_vlc(cmd)
        with process_lock:
            if priority_token != my_token:
                superseded = True
            else:
                priority_process = azan_proc
                superseded = False
        if superseded:
            _halt_proc(azan_proc)
            return

        azan_proc.wait()

        with process_lock:
            if priority_token != my_token:
                give_up = True
            else:
                give_up = False
                if priority_process is azan_proc:
                    priority_process = None
                priority_active = False
                outer = priority_depth == 1
                resume_paused = paused_proc is not None and current_process is paused_proc and _alive(paused_proc)
        if give_up:
            return

        if outer:
            _restore_saved_volume()

        if paused_video and priority_token == my_token:
            push_screen_command("resumeMedia")

        if resume_paused and _resume_proc(paused_proc):
            with process_lock:
                if priority_token == my_token and current_process is paused_proc:
                    current_playing_state = dict(resume_state)
            print(f"{kind} finished. Resumed paused {resume_state.get('type')}")
        else:
            if paused_proc is not None:
                _halt_proc(paused_proc)
            with process_lock:
                if priority_token != my_token:
                    give_up = True
                else:
                    give_up = False
                    playback_generation += 1
                    if current_process is paused_proc:
                        current_process = None
                    current_playing_state = {"type": "none", "data": None}
            if give_up:
                return
            print(f"{kind} finished. Restarting {resume_state.get('type')}")
            _restart_saved(resume_state)

    finally:
        with process_lock:
            if my_token is not None:
                priority_depth = max(0, priority_depth - 1)
            if my_token is not None and priority_token == my_token:
                priority_active = False
                if priority_process is azan_proc:
                    priority_process = None
            idle = priority_depth == 0
        if idle:
            _restore_saved_volume()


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
    name: Optional[str] = None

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
    alarm: Optional[bool] = False
    remind_minutes: Optional[int] = 0
    notes: Optional[str] = None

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
                         args=(os.path.join(INTRO_DIR, sorted(files)[0]),)).start()
        return {"status": "ok", "method": "intro"}
    threading.Thread(target=play_file_bg, args=(_chime_path(), "Test"), daemon=True).start()
    return {"status": "ok", "method": "chime"}

# ── Radio ─────────────────────────────────────────────────────────────────────
@app.post("/api/radio")
def radio_control(req: RadioRequest):
    if req.action in ("pause", "stop"):
        kill_current()
        return {"status": "stopped"}
    if req.action == "play" and req.url:
        threading.Thread(target=stream_radio_bg, args=(req.url, req.name)).start()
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
    return launch_kids_app("gcompris")

# ── Volume ────────────────────────────────────────────────────────────────────
def _mixer_candidates():
    """(card args, control) pairs: the USB speaker by name first, then card defaults."""
    out = []
    for card in ([["-c", AUDIO_CARD]] if AUDIO_CARD else []) + [[]]:
        for control in ("PCM", "Master", "Speaker"):
            out.append((card, control))
    return out


def _read_volume() -> dict:
    import re
    for card, control in _mixer_candidates():
        try:
            res = subprocess.run(["amixer", "-M", *card, "sget", control], capture_output=True, text=True, timeout=3)
            m = re.search(r'\[(\d+)%\]', res.stdout or "")
            if res.returncode == 0 and m:
                muted = "[off]" in (res.stdout or "")
                return {"level": int(m.group(1)), "muted": muted, "control": control,
                        "card": card[1] if card else "default"}
        except Exception:
            continue
    return {"level": 50, "muted": False, "control": None, "card": None}


def _volume_info() -> dict:
    """Volume of the active output (PipeWire via the host agent), else the ALSA mixer."""
    info = agent_try("GET", "/audio", timeout=6)
    if info and info.get("sink"):
        return {"level": info.get("level", 50), "muted": info.get("muted", False),
                "output": info.get("output"), "outputName": info.get("outputName")}
    return {**_read_volume(), "output": "usb", "outputName": None}


@app.get("/api/volume")
def get_volume():
    return _volume_info()

def _apply_volume(level: int, muted: Optional[bool] = None) -> dict:
    """Set the speaker level. muted=None unmutes, matching the volume slider."""
    level = max(0, min(100, int(level)))
    body = {"level": level}
    if muted is not None:
        body["muted"] = bool(muted)
    info = agent_try("POST", "/audio/volume", body, timeout=6)
    if info and info.get("sink"):
        return {"status": "ok", "level": info.get("level", level), "muted": info.get("muted", False),
                "output": info.get("output")}
    verb = "mute" if muted else "unmute"
    for card, control in _mixer_candidates():
        try:
            res = subprocess.run(["amixer", "-M", *card, "sset", control, f"{level}%", verb],
                                 capture_output=True, text=True, timeout=3)
            if res.returncode != 0 and muted is None:
                res = subprocess.run(["amixer", "-M", *card, "sset", control, f"{level}%"],
                                     capture_output=True, text=True, timeout=3)
            if res.returncode == 0:
                return {"status": "ok", "level": level, "muted": bool(muted), "control": control,
                        "card": card[1] if card else "default"}
        except Exception:
            continue
    return {"status": "error", "level": level, "message": "No mixer control responded"}


@app.post("/api/volume")
def set_volume(req: VolumeRequest):
    return _apply_volume(req.level)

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
def get_events(start: Optional[str] = None, end: Optional[str] = None):
    """Events ordered by time; optional [start, end) range as YYYY-MM-DD."""
    sql, args = "SELECT * FROM events", []
    if start and end:
        sql += " WHERE datetime >= ? AND datetime < ?"
        args = [start, end]
    with get_db() as db:
        return [dict(r) for r in db.execute(sql + " ORDER BY datetime ASC", args).fetchall()]

@app.post("/api/events")
def add_event(event: EventModel):
    with get_db() as db:
        cur = db.execute(
            "INSERT INTO events (datetime, label, sound_file, use_tts, tts_text, notified, alarm, remind_minutes, notes) "
            "VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)",
            (event.datetime, event.label, event.sound_file, int(event.use_tts or False), event.tts_text,
             int(bool(event.alarm)), int(event.remind_minutes or 0), event.notes)
        )
        db.commit()
        return {"status": "ok", "id": cur.lastrowid}

@app.put("/api/events/{event_id}")
def update_event(event_id: int, event: EventModel):
    with get_db() as db:
        db.execute(
            "UPDATE events SET datetime=?, label=?, alarm=?, remind_minutes=?, notes=?, notified=0 WHERE id=?",
            (event.datetime, event.label, int(bool(event.alarm)), int(event.remind_minutes or 0), event.notes, event_id)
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

MOSQUES = [
    {
        "id": "arrahmaan",
        "slug": "moskee-arrahmaan-eindhoven-eindhoven-5612bt-netherlands",
        "nameAr": "مسجد الرحمن – أيندهوفن",
        "nameEn": "Moskee Arrahmaan Eindhoven",
    },
    {
        "id": "fourqaan",
        "slug": "al-fourqaan-moskee-eindhoven-eindhoven-5622-al-netherlands",
        "nameAr": "مسجد الفرقان – أيندهوفن",
        "nameEn": "Al-Fourqaan Moskee Eindhoven",
    },
]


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

    slug = raw.rstrip("/").split("/")[-1]
    conf = None
    for url in (f"https://mawaqit.net/en/m/{slug}", f"https://mawaqit.net/en/{slug}"):
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                html = resp.read().decode("utf-8", "ignore")
        except urllib.error.HTTPError:
            continue
        m = re.search(r"confData\s*=\s*(\{.*?\});", html)
        if m:
            conf = json.loads(m.group(1))
            break
    if conf is None:
        raise ValueError("Could not find confData on Mawaqit page")

    now = datetime.now()
    times = conf.get("times") or []
    shuruq = _clean_prayer_time(conf.get("shuruq"))

    # The page's "times" follow Mawaqit's server date; the calendar is indexed by our local date.
    try:
        day_row = conf["calendar"][now.month - 1][str(now.day)]
        if isinstance(day_row, list) and len(day_row) >= 6:
            shuruq = _clean_prayer_time(day_row[1])
            times = [day_row[0]] + day_row[2:6]
    except (KeyError, IndexError, TypeError):
        pass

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

    iqama = {}
    try:
        offsets = conf["iqamaCalendar"][now.month - 1][str(now.day)]
        for name, off in zip(["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"], offsets):
            base = parsed.get(name)
            off = str(off).strip()
            if off.startswith("+") and base:
                hh, mm = [int(x) for x in base.split(":")]
                t = datetime(2000, 1, 1, hh, mm) + timedelta(minutes=int(off[1:] or 0))
                iqama[name] = t.strftime("%H:%M")
            elif _clean_prayer_time(off):
                iqama[name] = _clean_prayer_time(off)
    except (KeyError, IndexError, TypeError, ValueError):
        pass

    return {
        "source": "mawaqit",
        "mosque_name": conf.get("name") or raw,
        "times": parsed,
        "iqama": iqama,
        "jumua": _clean_prayer_time(conf.get("jumua")),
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

    if slug is not None:
        use_slug = slug
    elif saved:
        use_slug = saved.get("mosque_slug") or ""
    else:
        use_slug = MOSQUES[0]["slug"]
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
    _last_prayer_sync.update({
        "source": result.get("source"),
        "mosque_name": result.get("mosque_name"),
        "city": use_city,
        "country": use_country,
        "mosque_slug": use_slug or None,
        "synced_at": datetime.now().isoformat(),
        "date": today,
        "iqama": result.get("iqama") or {},
        "jumua": result.get("jumua"),
    })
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
    """Every minute: ring the alarm of events whose reminder time has arrived."""
    print("Event scheduler started")
    while True:
        now = datetime.now()
        try:
            with get_db() as db:
                rows = [dict(r) for r in db.execute(
                    "SELECT * FROM events WHERE alarm = 1 AND notified = 0"
                ).fetchall()]

            for event in rows:
                try:
                    at = datetime.strptime(event["datetime"][:16], "%Y-%m-%dT%H:%M")
                except ValueError:
                    continue
                ring_at = at - timedelta(minutes=int(event.get("remind_minutes") or 0))
                if ring_at > now:
                    continue
                with get_db() as db:
                    db.execute("UPDATE events SET notified = 1 WHERE id = ?", (event["id"],))
                    db.commit()
                # Skip alarms missed while the hub was off (more than 5 minutes late).
                if (now - ring_at).total_seconds() > 300:
                    continue
                print(f"Event alarm: '{event['label']}'")
                push_screen_command("alarm", {
                    "id": event["id"], "label": event["label"], "datetime": event["datetime"],
                    "remind": int(event.get("remind_minutes") or 0),
                })
                threading.Thread(target=ring_event_alarm, args=(event["label"],), daemon=True).start()
        except Exception as e:
            print(f"Event scheduler error: {e}")

        await asyncio.sleep(max(1, 60 - datetime.now().second))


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
    56: "رذاذ متجمد", 57: "رذاذ متجمد كثيف", 66: "مطر متجمد", 67: "مطر متجمد غزير", 77: "حبيبات ثلج",
    80: "زخات مطر", 81: "زخات", 82: "زخات غزيرة", 85: "زخات ثلج", 86: "زخات ثلج كثيفة",
    95: "عاصفة رعدية", 96: "عاصفة رعدية مع برد", 99: "عاصفة رعدية مع برد كثيف",
}
WMO_EN = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Rime fog", 51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow",
    56: "Freezing drizzle", 57: "Dense freezing drizzle", 66: "Freezing rain", 67: "Heavy freezing rain",
    77: "Snow grains", 80: "Rain showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers",
    86: "Heavy snow showers", 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Severe hailstorm",
}

WEATHER_TTL = int(os.environ.get("WEATHER_TTL", "600"))
HUB_DEFAULTS = {
    "language": "ar",
    "mosque": MOSQUES[0]["id"],
    "publicUrl": os.environ.get("HUB_PUBLIC_URL", ""),
    "brightness": "100",
    "screenTimeout": "5",
}

_hijri_cache = {"date": None, "data": {}}
_weather_cache = {"ts": 0.0, "data": {}}
_quran_cache: dict = {}
_last_prayer_sync = {
    "source": None,
    "mosque_name": None,
    "city": None,
    "country": None,
    "mosque_slug": None,
    "synced_at": None,
}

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
    if _weather_cache["data"] and now_ts - _weather_cache["ts"] < WEATHER_TTL:
        return _weather_cache["data"]
    try:
        qs = urllib.parse.urlencode({
            "latitude": WEATHER_LAT,
            "longitude": WEATHER_LON,
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,"
                       "weather_code,is_day,precipitation",
            "hourly": "temperature_2m,weather_code,precipitation_probability,is_day",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,"
                     "sunrise,sunset",
            "forecast_days": 5,
            "timezone": "auto",
        })
        payload = _http_json(f"https://api.open-meteo.com/v1/forecast?{qs}")
        cur = payload.get("current") or {}
        code = int(cur.get("weather_code") or 0)

        hourly = payload.get("hourly") or {}
        h_times = hourly.get("time") or []
        cur_hour = (cur.get("time") or "")[:13]
        start = next((i for i, t in enumerate(h_times) if t[:13] >= cur_hour), 0) + 1
        hours = [
            {
                "time": h_times[i][11:16],
                "temperature": hourly["temperature_2m"][i],
                "code": hourly["weather_code"][i],
                "precip": (hourly.get("precipitation_probability") or [None] * len(h_times))[i],
                "isDay": bool(hourly["is_day"][i]),
            }
            for i in range(start, min(start + 8, len(h_times)))
        ]

        daily = payload.get("daily") or {}
        days = [
            {
                "date": d,
                "code": daily["weather_code"][i],
                "max": daily["temperature_2m_max"][i],
                "min": daily["temperature_2m_min"][i],
                "precip": (daily.get("precipitation_probability_max") or [None] * 9)[i],
            }
            for i, d in enumerate(daily.get("time") or [])
        ]

        result = {
            "temperature": cur.get("temperature_2m"),
            "feelsLike": cur.get("apparent_temperature"),
            "humidity": cur.get("relative_humidity_2m"),
            "wind": cur.get("wind_speed_10m"),
            "precipitation": cur.get("precipitation"),
            "isDay": bool(cur.get("is_day", 1)),
            "code": code,
            "descriptionEn": WMO_EN.get(code, "Weather"),
            "descriptionAr": WMO_AR.get(code, "الطقس"),
            "sunrise": ((daily.get("sunrise") or [""])[0] or "")[11:16],
            "sunset": ((daily.get("sunset") or [""])[0] or "")[11:16],
            "hourly": hours,
            "daily": days,
            "updatedAt": datetime.now().strftime("%H:%M"),
            "lat": WEATHER_LAT,
            "lon": WEATHER_LON,
        }
        _weather_cache["ts"] = now_ts
        _weather_cache["data"] = result
        return result
    except Exception as e:
        print(f"Weather fetch error: {e}")
        return _weather_cache["data"] or {}


def _load_quran_lists(force: bool = False, lang: str = "ar"):
    api_lang = "eng" if lang == "en" else "ar"
    cache = _quran_cache.setdefault(api_lang, {"ts": 0.0, "reciters": [], "surahs": []})
    now_ts = time_module.time()
    if not force and cache["reciters"] and now_ts - cache["ts"] < 21600:
        return cache
    cache_dir = os.path.join(DATA_BASE, "cache")
    os.makedirs(cache_dir, exist_ok=True)
    suffix = "" if api_lang == "ar" else f"_{api_lang}"
    reciters_path = os.path.join(cache_dir, f"quran_reciters{suffix}.json")
    surahs_path = os.path.join(cache_dir, f"quran_surahs{suffix}.json")
    reciters, surahs = [], []
    try:
        reciters_raw = _http_json(f"https://mp3quran.net/api/v3/reciters?language={api_lang}")
        reciters = reciters_raw.get("reciters") or []
        with open(reciters_path, "w", encoding="utf-8") as f:
            json.dump(reciters, f, ensure_ascii=False)
    except Exception as e:
        print(f"Quran reciters fetch error: {e}")
        if os.path.exists(reciters_path):
            with open(reciters_path, encoding="utf-8") as f:
                reciters = json.load(f)
    try:
        surahs_raw = _http_json(f"https://mp3quran.net/api/v3/suwar?language={api_lang}")
        surahs = surahs_raw.get("suwar") or []
        with open(surahs_path, "w", encoding="utf-8") as f:
            json.dump(surahs, f, ensure_ascii=False)
    except Exception as e:
        print(f"Quran surahs fetch error: {e}")
        if os.path.exists(surahs_path):
            with open(surahs_path, encoding="utf-8") as f:
                surahs = json.load(f)
    cache.update({"ts": now_ts, "reciters": reciters, "surahs": surahs})
    return cache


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


def _prayer_source_payload() -> dict:
    if _last_prayer_sync.get("source"):
        return dict(_last_prayer_sync)
    try:
        with get_db() as db:
            row = db.execute("SELECT * FROM mawaqit_settings ORDER BY id DESC LIMIT 1").fetchone()
            if row:
                row = dict(row)
                slug = row.get("mosque_slug") or ""
                city = row.get("city") or DEFAULT_CITY
                country = row.get("country") or DEFAULT_COUNTRY
                return {
                    "source": "mawaqit" if slug and not str(slug).startswith("aladhan:") else "aladhan",
                    "mosque_name": row.get("mosque_name") or (f"{city}, {country}" if city else None),
                    "city": city,
                    "country": country,
                    "mosque_slug": slug or None,
                    "synced_at": None,
                }
    except Exception:
        pass
    return {
        "source": "aladhan",
        "mosque_name": f"{DEFAULT_CITY}, {DEFAULT_COUNTRY}",
        "city": DEFAULT_CITY,
        "country": DEFAULT_COUNTRY,
        "mosque_slug": None,
        "synced_at": None,
    }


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
        "iqama": _last_prayer_sync.get("iqama") if _last_prayer_sync.get("date") == today else {},
        "jumua": _last_prayer_sync.get("jumua"),
        "nextPrayer": _next_prayer_payload(prayers),
        "prayerSource": _prayer_source_payload(),
        "weather": await asyncio.to_thread(_fetch_weather),
        "audio": playback_state(),
        "agenda": _agenda(now),
        "settings": _hub_settings(),
        "mosques": MOSQUES,
        "app": "Elmohtady Family",
    }


def _hub_settings() -> dict:
    out = dict(HUB_DEFAULTS)
    try:
        with get_db() as db:
            for row in db.execute("SELECT key, value FROM hub_settings").fetchall():
                out[row["key"]] = row["value"]
    except Exception as e:
        print(f"hub_settings read error: {e}")
    return out


def _save_hub_setting(key: str, value: str):
    with get_db() as db:
        db.execute("INSERT OR REPLACE INTO hub_settings (key, value) VALUES (?, ?)", (key, value))
        db.commit()


class HubSettingsRequest(BaseModel):
    language: Optional[str] = None


class MosqueSelectRequest(BaseModel):
    id: str


@app.get("/api/hub/settings")
def get_hub_settings():
    return _hub_settings()


@app.post("/api/hub/settings")
def save_hub_settings(req: HubSettingsRequest):
    if req.language:
        if req.language not in ("ar", "en"):
            raise HTTPException(status_code=400, detail="language must be 'ar' or 'en'")
        _save_hub_setting("language", req.language)
    return _hub_settings()


@app.get("/api/mosques")
def list_mosques():
    return {"mosques": MOSQUES, "selected": _hub_settings().get("mosque")}


@app.post("/api/mosques/select")
async def select_mosque(req: MosqueSelectRequest):
    mosque = next((m for m in MOSQUES if m["id"] == req.id), None)
    if not mosque:
        raise HTTPException(status_code=404, detail="Unknown mosque")
    _save_hub_setting("mosque", mosque["id"])
    with get_db() as db:
        row = db.execute("SELECT id FROM mawaqit_settings ORDER BY id DESC LIMIT 1").fetchone()
        if row:
            db.execute("UPDATE mawaqit_settings SET mosque_slug=?, mosque_name=? WHERE id=?",
                       (mosque["slug"], mosque["nameEn"], row["id"]))
        else:
            db.execute("INSERT INTO mawaqit_settings (mosque_slug, mosque_name, city, country, method) "
                       "VALUES (?, ?, ?, ?, ?)",
                       (mosque["slug"], mosque["nameEn"], DEFAULT_CITY, DEFAULT_COUNTRY, DEFAULT_METHOD))
        db.commit()
    res = await sync_prayer_times(slug=mosque["slug"])
    return {"status": res.get("status"), "mosque": mosque, "sync": res}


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
    return {**playback_state(), "volume": _volume_info(), "screen": screen_command}


@app.get("/api/audio/log")
def audio_log():
    try:
        with open(VLC_LOG, encoding="utf-8", errors="ignore") as f:
            return {"log": f.read()[-4000:]}
    except OSError:
        return {"log": ""}


class QuranPlayRequest(BaseModel):
    reciter_id: str
    surah: int
    action: str = "play"
    repeat: bool = False


class QuranRepeatRequest(BaseModel):
    repeat: bool


@app.get("/api/quran/reciters")
def quran_reciters(lang: str = "ar"):
    lists = _load_quran_lists(lang=lang)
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
def quran_surahs(lang: str = "ar"):
    lists = _load_quran_lists(lang=lang)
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
    global quran_repeat
    if req.action in ("pause", "stop"):
        kill_current()
        return {"status": "stopped"}
    url = _quran_audio_url(req.reciter_id, req.surah)
    if not url:
        raise HTTPException(status_code=404, detail="Audio not found")
    quran_repeat = bool(req.repeat)
    threading.Thread(
        target=_play_quran_continuous,
        args=(str(req.reciter_id), int(req.surah)),
        kwargs={"repeat": quran_repeat},
        daemon=True,
    ).start()
    return {"status": "playing", "url": url, "reciter_id": req.reciter_id, "surah": req.surah, "repeat": quran_repeat}


@app.post("/api/quran/repeat")
def quran_set_repeat(req: QuranRepeatRequest):
    """Apply repeat to the surah already playing, without starting it over."""
    global quran_repeat, current_playing_state
    with process_lock:
        quran_repeat = bool(req.repeat)
        if current_playing_state.get("type") == "quran":
            current_playing_state = {**current_playing_state, "repeat": quran_repeat}
    return {"repeat": quran_repeat}


def _play_quran_continuous(reciter_id: str, surah: int, interrupt_screen: bool = True, repeat: bool = False):
    """Play a surah. Repeat keeps that surah; otherwise continue through the following ones."""
    global quran_repeat, current_process, current_playing_state
    quran_repeat = bool(repeat)
    gen = None
    while True:
        url = _quran_audio_url(reciter_id, surah)
        if not url:
            print(f"Quran chain stopped: no audio for surah {surah}")
            return
        lists = _load_quran_lists()
        reciter_name = next((r.get("name") for r in lists["reciters"] if str(r.get("id")) == str(reciter_id)), "")
        surah_name = next((s.get("name") for s in lists["surahs"] if int(s.get("id") or 0) == int(surah)), "")
        label = " – ".join(x.strip() for x in (surah_name, reciter_name) if x)
        looping = bool(quran_repeat)
        state = {
            "type": "quran",
            "data": url,
            "label": label,
            "reciter_id": str(reciter_id),
            "surah": int(surah),
            "repeat": looping,
        }
        cmd = _vlc_base(play_and_exit=True) + [url]
        if gen is None:
            gen, proc = _start_owned(state, cmd, interrupt_screen=interrupt_screen)
        else:
            gen, proc = _start_owned(state, cmd, interrupt_screen=False, generation=gen)
        if proc is None:
            print(f"Quran chain stopped: surah {surah} was replaced before it started")
            return
        started = time_module.time()
        rc = proc.wait()
        played = time_module.time() - started
        with process_lock:
            # current_process / current_playing_state must stay global. Assigning
            # them without `global` made this thread crash at the end of every surah.
            replaced = gen != playback_generation or current_process is not proc
            if current_process is proc:
                current_process = None
            # A few seconds plus an error means the file never started. A finished
            # surah continues even when cvlc's exit code is non-zero.
            failed = played < 5 and rc != 0
            keep_looping = bool(quran_repeat)
            done = replaced or failed or (not keep_looping and surah >= 114)
            if done and not replaced and current_playing_state.get("type") == "quran":
                current_playing_state = {"type": "none", "data": None}
        print(
            f"Quran surah {surah} ended rc={rc} played={played:.1f}s "
            f"repeat={keep_looping} replaced={replaced} failed={failed}"
        )
        if done:
            return
        if not keep_looping:
            surah += 1


def _launch_local(app_id: str) -> dict:
    """Dev fallback when the host agent is not running."""
    cmd = NATIVE_LAUNCH[app_id][0]
    try:
        env = os.environ.copy()
        env.setdefault("DISPLAY", os.environ.get("DISPLAY", ":0"))
        subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"status": "ok", "app": app_id}
    except FileNotFoundError:
        return {"status": "not_installed", "app": app_id, "message": f"{cmd[0]} is not installed on the host"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@app.post("/api/launch/{app_id}")
def launch_kids_app(app_id: str):
    if app_id not in NATIVE_LAUNCH:
        raise HTTPException(status_code=404, detail="Unknown native app")
    # The hub runs in Docker, so the program has to start on the Pi desktop via the host agent.
    try:
        return agent_call("POST", "/launch", {"app": app_id}, timeout=15)
    except HTTPException as e:
        detail = str(e.detail)
        if "not installed" in detail.lower():
            return {"status": "not_installed", "app": app_id, "message": detail}
        if e.status_code == 503:
            return _launch_local(app_id)
        return {"status": "error", "message": detail}


# ── Host agent (Wi-Fi, Bluetooth, audio routing, backlight) ──────────────
class _AgentConnection(http.client.HTTPConnection):
    def __init__(self, timeout: float):
        super().__init__("localhost", timeout=timeout)

    def connect(self):
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(self.timeout)
        sock.connect(AGENT_SOCKET)
        self.sock = sock


def agent_call(method: str, path: str, body: Optional[dict] = None, timeout: float = 20) -> dict:
    if not os.path.exists(AGENT_SOCKET):
        raise HTTPException(status_code=503, detail="Host agent is not installed")
    conn = _AgentConnection(timeout)
    try:
        data = json.dumps(body).encode() if body is not None else None
        headers = {"Content-Type": "application/json"} if data is not None else {}
        conn.request(method, path, body=data, headers=headers)
        resp = conn.getresponse()
        payload = json.loads(resp.read() or b"{}")
    except (OSError, ValueError, http.client.HTTPException) as e:
        raise HTTPException(status_code=503, detail=f"Host agent unavailable: {e}")
    finally:
        conn.close()
    if resp.status >= 400:
        raise HTTPException(status_code=400 if resp.status < 500 else 502,
                            detail=payload.get("error") or "Host agent error")
    return payload


def agent_try(method: str, path: str, body: Optional[dict] = None, timeout: float = 10) -> Optional[dict]:
    try:
        return agent_call(method, path, body, timeout)
    except HTTPException:
        return None


class WifiConnectRequest(BaseModel):
    ssid: str
    password: Optional[str] = None


class BtDeviceRequest(BaseModel):
    mac: str


class DisplayRequest(BaseModel):
    brightness: Optional[int] = None
    on: Optional[bool] = None
    screenTimeout: Optional[int] = None


@app.get("/api/system/wifi")
def system_wifi_status():
    return agent_call("GET", "/wifi/status")


@app.get("/api/system/wifi/scan")
def system_wifi_scan():
    return agent_call("GET", "/wifi/scan", timeout=40)


@app.post("/api/system/wifi/connect")
def system_wifi_connect(req: WifiConnectRequest):
    return agent_call("POST", "/wifi/connect", {"ssid": req.ssid, "password": req.password or None}, timeout=90)


@app.post("/api/system/wifi/forget")
def system_wifi_forget(req: WifiConnectRequest):
    return agent_call("POST", "/wifi/forget", {"ssid": req.ssid})


@app.get("/api/system/bluetooth")
def system_bt_devices():
    devices = agent_call("GET", "/bt/devices", timeout=30)
    return {**devices, "audio": agent_try("GET", "/audio", timeout=6)}


@app.post("/api/system/bluetooth/scan")
def system_bt_scan():
    return agent_call("POST", "/bt/scan", {"seconds": 12}, timeout=60)


@app.post("/api/system/bluetooth/{action}")
def system_bt_action(action: str, req: BtDeviceRequest):
    if action not in ("connect", "disconnect", "remove"):
        raise HTTPException(status_code=404, detail="Unknown action")
    res = agent_call("POST", f"/bt/{action}", {"mac": req.mac}, timeout=120)
    return {**res, "audio": agent_try("GET", "/audio", timeout=6)}


@app.get("/api/system/display")
def system_display():
    settings = _hub_settings()
    status = agent_try("GET", "/display", timeout=5) or {"available": False, "on": True}
    return {**status, "brightness": int(settings.get("brightness") or 100),
            "screenTimeout": int(settings.get("screenTimeout") or 0)}


@app.post("/api/system/display")
def system_display_set(req: DisplayRequest):
    body = {}
    if req.brightness is not None:
        level = max(5, min(100, int(req.brightness)))
        _save_hub_setting("brightness", str(level))
        body["brightness"] = level
    if req.screenTimeout is not None:
        _save_hub_setting("screenTimeout", str(max(0, int(req.screenTimeout))))
    if req.on is not None:
        body["on"] = req.on
        if req.on:
            body.setdefault("brightness", int(_hub_settings().get("brightness") or 100))
    if body:
        agent_try("POST", "/display", body, timeout=5)
    return system_display()


async def apply_display_settings():
    """Restore the saved brightness once the host agent is reachable after boot."""
    for _ in range(30):
        level = int(_hub_settings().get("brightness") or 100)
        if await asyncio.to_thread(agent_try, "POST", "/display", {"brightness": level, "on": True}, 5):
            return
        await asyncio.sleep(10)


# ── Screen commands (phone → kiosk: cast video, alarms, wake) ────────────
screen_command: dict = {"id": 0, "type": None, "payload": None}


def push_screen_command(kind: str, payload: Optional[dict] = None):
    global screen_command
    screen_command = {"id": int(time_module.time() * 1000), "type": kind, "payload": payload or {}}


class ScreenCommandRequest(BaseModel):
    type: str
    videoId: Optional[int] = None
    photoId: Optional[int] = None
    ids: Optional[list] = None


@app.post("/api/screen/show")
def screen_show(req: ScreenCommandRequest):
    if req.type == "video":
        video = _video_row(req.videoId)
        if not video:
            raise HTTPException(status_code=404, detail="Video not found")
        kill_current()
        push_screen_command("video", video)
    elif req.type == "photos":
        photo = _photo_row(req.photoId)
        if not photo:
            raise HTTPException(status_code=404, detail="Photo not found")
        payload = dict(photo)
        if req.ids:
            payload["ids"] = [int(i) for i in req.ids]
        push_screen_command("photos", payload)
    elif req.type in ("stopVideo", "stopPhotos", "wake"):
        push_screen_command(req.type)
    else:
        raise HTTPException(status_code=400, detail="Unknown screen command")
    return {"status": "ok", "command": screen_command}


# ── Agenda ───────────────────────────────────────────────────────────────
def _agenda(now: datetime) -> list:
    """Events from today through the day after tomorrow."""
    start = now.strftime("%Y-%m-%d")
    end = (now + timedelta(days=3)).strftime("%Y-%m-%d")
    try:
        with get_db() as db:
            return [dict(r) for r in db.execute(
                "SELECT id, datetime, label, alarm, remind_minutes, notes FROM events "
                "WHERE datetime >= ? AND datetime < ? ORDER BY datetime ASC", (start, end)
            ).fetchall()]
    except Exception as e:
        print(f"agenda error: {e}")
        return []


# ── Videos ───────────────────────────────────────────────────────────────
VIDEOS_DIR = os.path.join(DATA_BASE, "videos")
VIDEO_EXTS = {".mp4", ".m4v", ".webm", ".mkv", ".mov", ".ogv"}
os.makedirs(VIDEOS_DIR, exist_ok=True)


def _video_payload(row) -> dict:
    v = dict(row)
    v["url"] = f"/media/videos/{urllib.parse.quote(v['filename'])}"
    return v


def _video_row(video_id: Optional[int]) -> Optional[dict]:
    if video_id is None:
        return None
    with get_db() as db:
        row = db.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
    return _video_payload(row) if row else None


def _add_category(db, name: str):
    if name:
        db.execute("INSERT OR IGNORE INTO video_categories (name) VALUES (?)", (name,))


class VideoUpdateRequest(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None


class CategoryRequest(BaseModel):
    name: str


@app.get("/api/videos")
def list_videos():
    with get_db() as db:
        videos = [_video_payload(r) for r in db.execute("SELECT * FROM videos ORDER BY id DESC").fetchall()]
        cats = [r["name"] for r in db.execute("SELECT name FROM video_categories ORDER BY name").fetchall()]
    for v in videos:
        if v["category"] and v["category"] not in cats:
            cats.append(v["category"])
    return {"videos": videos, "categories": cats}


@app.post("/api/videos/upload")
async def upload_video(request: Request, filename: str, title: str = "", category: str = ""):
    """Raw request body = the video file (streamed straight to disk, no multipart spooling)."""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in VIDEO_EXTS:
        raise HTTPException(status_code=400, detail="Unsupported video type")
    stored = f"{int(time_module.time() * 1000)}{ext}"
    dest = os.path.join(VIDEOS_DIR, stored)
    tmp = dest + ".part"
    size = 0
    try:
        with open(tmp, "wb") as f:
            async for chunk in request.stream():
                f.write(chunk)
                size += len(chunk)
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise HTTPException(status_code=400, detail="Upload interrupted")
    if size == 0:
        os.remove(tmp)
        raise HTTPException(status_code=400, detail="Empty file")
    os.replace(tmp, dest)
    title = title.strip() or os.path.splitext(os.path.basename(filename))[0]
    category = category.strip()
    with get_db() as db:
        cur = db.execute(
            "INSERT INTO videos (title, category, filename, size, created_at) VALUES (?, ?, ?, ?, ?)",
            (title, category, stored, size, datetime.now().isoformat(timespec="seconds")))
        _add_category(db, category)
        db.commit()
        video_id = cur.lastrowid
    return _video_row(video_id)


@app.patch("/api/videos/{video_id}")
def update_video(video_id: int, req: VideoUpdateRequest):
    if not _video_row(video_id):
        raise HTTPException(status_code=404, detail="Video not found")
    with get_db() as db:
        if req.title is not None and req.title.strip():
            db.execute("UPDATE videos SET title = ? WHERE id = ?", (req.title.strip(), video_id))
        if req.category is not None:
            db.execute("UPDATE videos SET category = ? WHERE id = ?", (req.category.strip(), video_id))
            _add_category(db, req.category.strip())
        db.commit()
    return _video_row(video_id)


@app.delete("/api/videos/{video_id}")
def delete_video(video_id: int):
    video = _video_row(video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    path = os.path.join(VIDEOS_DIR, video["filename"])
    if os.path.exists(path):
        os.remove(path)
    with get_db() as db:
        db.execute("DELETE FROM videos WHERE id = ?", (video_id,))
        db.commit()
    return {"status": "ok"}


@app.post("/api/videos/categories")
def add_video_category(req: CategoryRequest):
    name = req.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name required")
    with get_db() as db:
        _add_category(db, name)
        db.commit()
    return list_videos()


@app.delete("/api/videos/categories/{name}")
def delete_video_category(name: str):
    with get_db() as db:
        db.execute("DELETE FROM video_categories WHERE name = ?", (name,))
        db.execute("UPDATE videos SET category = '' WHERE category = ?", (name,))
        db.commit()
    return list_videos()


app.mount("/media/videos", StaticFiles(directory=VIDEOS_DIR), name="videos")


# ── Photos ───────────────────────────────────────────────────────────────
PHOTOS_DIR = os.path.join(DATA_BASE, "photos")
PHOTO_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}
os.makedirs(PHOTOS_DIR, exist_ok=True)


def _photo_payload(row) -> dict:
    p = dict(row)
    p["url"] = f"/media/photos/{urllib.parse.quote(p['filename'])}"
    return p


def _photo_row(photo_id: Optional[int]) -> Optional[dict]:
    if photo_id is None:
        return None
    with get_db() as db:
        row = db.execute("SELECT * FROM photos WHERE id = ?", (photo_id,)).fetchone()
    return _photo_payload(row) if row else None


def _add_photo_category(db, name: str):
    if name:
        db.execute("INSERT OR IGNORE INTO photo_categories (name) VALUES (?)", (name,))


@app.get("/api/photos")
def list_photos():
    with get_db() as db:
        photos = [_photo_payload(r) for r in db.execute("SELECT * FROM photos ORDER BY id DESC").fetchall()]
        cats = [r["name"] for r in db.execute("SELECT name FROM photo_categories ORDER BY name").fetchall()]
    for p in photos:
        if p["category"] and p["category"] not in cats:
            cats.append(p["category"])
    return {"photos": photos, "categories": cats}


@app.post("/api/photos/upload")
async def upload_photo(request: Request, filename: str, title: str = "", category: str = ""):
    ext = os.path.splitext(filename)[1].lower()
    if ext not in PHOTO_EXTS:
        raise HTTPException(status_code=400, detail="Unsupported photo type")
    stored = f"{int(time_module.time() * 1000)}{ext}"
    dest = os.path.join(PHOTOS_DIR, stored)
    tmp = dest + ".part"
    size = 0
    try:
        with open(tmp, "wb") as f:
            async for chunk in request.stream():
                f.write(chunk)
                size += len(chunk)
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise HTTPException(status_code=400, detail="Upload interrupted")
    if size == 0:
        os.remove(tmp)
        raise HTTPException(status_code=400, detail="Empty file")
    os.replace(tmp, dest)
    title = title.strip() or os.path.splitext(os.path.basename(filename))[0]
    category = category.strip()
    with get_db() as db:
        cur = db.execute(
            "INSERT INTO photos (title, category, filename, size, created_at) VALUES (?, ?, ?, ?, ?)",
            (title, category, stored, size, datetime.now().isoformat(timespec="seconds")))
        _add_photo_category(db, category)
        db.commit()
        photo_id = cur.lastrowid
    return _photo_row(photo_id)


@app.patch("/api/photos/{photo_id}")
def update_photo(photo_id: int, req: VideoUpdateRequest):
    if not _photo_row(photo_id):
        raise HTTPException(status_code=404, detail="Photo not found")
    with get_db() as db:
        if req.title is not None and req.title.strip():
            db.execute("UPDATE photos SET title = ? WHERE id = ?", (req.title.strip(), photo_id))
        if req.category is not None:
            db.execute("UPDATE photos SET category = ? WHERE id = ?", (req.category.strip(), photo_id))
            _add_photo_category(db, req.category.strip())
        db.commit()
    return _photo_row(photo_id)


@app.delete("/api/photos/{photo_id}")
def delete_photo(photo_id: int):
    photo = _photo_row(photo_id)
    if not photo:
        raise HTTPException(status_code=404, detail="Photo not found")
    path = os.path.join(PHOTOS_DIR, photo["filename"])
    if os.path.exists(path):
        os.remove(path)
    with get_db() as db:
        db.execute("DELETE FROM photos WHERE id = ?", (photo_id,))
        db.commit()
    return {"status": "ok"}


@app.post("/api/photos/categories")
def add_photo_category(req: CategoryRequest):
    name = req.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name required")
    with get_db() as db:
        _add_photo_category(db, name)
        db.commit()
    return list_photos()


@app.delete("/api/photos/categories/{name}")
def delete_photo_category(name: str):
    with get_db() as db:
        db.execute("DELETE FROM photo_categories WHERE name = ?", (name,))
        db.execute("UPDATE photos SET category = '' WHERE category = ?", (name,))
        db.commit()
    return list_photos()


app.mount("/media/photos", StaticFiles(directory=PHOTOS_DIR), name="photos")


# ── Serve frontend ───────────────────────────────────────────────────────
if os.path.exists("/app/static"):
    STATIC_DIR = "/app/static"
else:
    STATIC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "static"))

if os.path.exists(STATIC_DIR):
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
else:
    print(f"Warning: Static directory '{STATIC_DIR}' not found!")

