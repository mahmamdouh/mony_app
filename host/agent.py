#!/usr/bin/env python3
"""
Elmohtady Family host agent.

Runs as root on the Raspberry Pi and does what the hub container cannot:
Wi-Fi (NetworkManager), Bluetooth speakers (BlueZ), audio output routing
(PipeWire via pactl, in the kiosk user's session) and the display backlight.

Serves a small JSON HTTP API on a unix socket that is bind-mounted into the
hub container. Python standard library only.
"""
import glob
import json
import os
import pwd
import re
import socketserver
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler

AGENT_DIR = os.environ.get("AGENT_DIR", "/run/elmohtady")
SOCK_PATH = os.path.join(AGENT_DIR, "agent.sock")
KIOSK_USER = os.environ.get("KIOSK_USER", "nabd")
KIOSK_UID = pwd.getpwnam(KIOSK_USER).pw_uid
WIFI_IFACE = os.environ.get("WIFI_IFACE", "wlan0")
USB_SINK_MATCH = os.environ.get("USB_SINK_MATCH", "usb").lower()
MAC_RE = re.compile(r"^([0-9A-F]{2}:){5}[0-9A-F]{2}$", re.I)


class AgentError(Exception):
    pass


def run(cmd, timeout=20, as_user=False):
    kwargs = {}
    if as_user:
        # Drop privileges directly (runuser would log a PAM session every few seconds).
        pw = pwd.getpwnam(KIOSK_USER)
        kwargs = {
            "user": pw.pw_uid,
            "group": pw.pw_gid,
            "extra_groups": os.getgrouplist(KIOSK_USER, pw.pw_gid),
            "env": {"XDG_RUNTIME_DIR": f"/run/user/{pw.pw_uid}", "HOME": pw.pw_dir, "PATH": "/usr/bin:/bin"},
        }
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, **kwargs)
    except subprocess.TimeoutExpired:
        return 124, "", "timeout"
    return p.returncode, p.stdout, p.stderr


def _nm_fields(line):
    parts = re.split(r"(?<!\\):", line)
    return [p.replace("\\:", ":").replace("\\\\", "\\") for p in parts]


def _clean_err(out, err):
    msg = (err or out or "").strip().splitlines()
    msg = msg[-1] if msg else "failed"
    return msg.replace("Error: ", "")


# ── Wi-Fi ────────────────────────────────────────────────────────────────────
def wifi_known():
    """Map SSID -> NetworkManager connection name (names often differ, e.g. 'preconfigured')."""
    known = {}
    _, out, _ = run(["nmcli", "-t", "-f", "NAME,TYPE", "con", "show"])
    for line in out.splitlines():
        f = _nm_fields(line)
        if len(f) >= 2 and f[1] == "802-11-wireless":
            _, ssid, _ = run(["nmcli", "-g", "802-11-wireless.ssid", "con", "show", f[0]])
            known[ssid.strip() or f[0]] = f[0]
    return known


def wifi_status():
    _, out, _ = run(["nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "dev"])
    status = {"device": WIFI_IFACE, "state": "unavailable", "ssid": None, "ip": None}
    for line in out.splitlines():
        f = _nm_fields(line)
        if len(f) >= 4 and f[1] == "wifi" and f[0] == WIFI_IFACE:
            status["state"] = f[2]
            if f[2].startswith("connected"):
                _, ssid, _ = run(["nmcli", "-t", "-f", "ACTIVE,SSID", "dev", "wifi", "list", "ifname", WIFI_IFACE, "--rescan", "no"])
                for l2 in ssid.splitlines():
                    g = _nm_fields(l2)
                    if g[0] == "yes":
                        status["ssid"] = g[1]
                        break
                status["ssid"] = status["ssid"] or f[3]
    _, ip, _ = run(["nmcli", "-g", "IP4.ADDRESS", "dev", "show", WIFI_IFACE])
    status["ip"] = (ip.strip().split("|")[0].split("/")[0] or None) if ip.strip() else None
    return status


def wifi_scan():
    run(["nmcli", "dev", "wifi", "rescan", "ifname", WIFI_IFACE], timeout=15)
    time.sleep(3)
    _, out, _ = run(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list",
                     "ifname", WIFI_IFACE, "--rescan", "no"])
    known = wifi_known()
    nets = {}
    for line in out.splitlines():
        f = _nm_fields(line)
        if len(f) < 4 or not f[1]:
            continue
        ssid = f[1]
        signal = int(f[2] or 0)
        cur = nets.get(ssid)
        if cur and cur["signal"] >= signal and not f[0].strip():
            continue
        nets[ssid] = {
            "ssid": ssid,
            "signal": signal,
            "secure": bool(f[3].strip() and f[3].strip() != "--"),
            "security": f[3].strip(),
            "inUse": f[0].strip() == "*" or bool(cur and cur.get("inUse")),
            "known": ssid in known,
        }
    return sorted(nets.values(), key=lambda n: (not n["inUse"], -n["signal"]))


def wifi_connect(ssid, password=None):
    if not ssid:
        raise AgentError("ssid required")
    known = wifi_known()
    if not password and ssid in known:
        rc, out, err = run(["nmcli", "con", "up", "id", known[ssid]], timeout=60)
    else:
        if ssid in known:
            run(["nmcli", "con", "delete", "id", known[ssid]])
        cmd = ["nmcli", "dev", "wifi", "connect", ssid, "ifname", WIFI_IFACE]
        if password:
            cmd += ["password", password]
        rc, out, err = run(cmd, timeout=60)
    if rc != 0:
        raise AgentError(_clean_err(out, err))
    return wifi_status()


def wifi_forget(ssid):
    known = wifi_known()
    if ssid not in known:
        raise AgentError("unknown network")
    rc, out, err = run(["nmcli", "con", "delete", "id", known[ssid]])
    if rc != 0:
        raise AgentError(_clean_err(out, err))
    return {"ok": True}


# ── Bluetooth ────────────────────────────────────────────────────────────────
def _bt_info(mac):
    _, out, _ = run(["bluetoothctl", "info", mac], timeout=8)
    info = {"mac": mac}
    for line in out.splitlines():
        line = line.strip()
        for key in ("Name", "Alias", "Paired", "Connected", "Trusted", "Icon"):
            if line.startswith(f"{key}:"):
                info[key.lower()] = line.split(":", 1)[1].strip()
    return {
        "mac": mac,
        "name": info.get("alias") or info.get("name") or mac,
        "paired": info.get("paired") == "yes",
        "connected": info.get("connected") == "yes",
        "trusted": info.get("trusted") == "yes",
        "icon": info.get("icon", ""),
        "audio": info.get("icon", "").startswith("audio") or info.get("icon", "") == "",
    }


def bt_devices():
    run(["bluetoothctl", "power", "on"], timeout=8)
    _, out, _ = run(["bluetoothctl", "devices"], timeout=8)
    devices = []
    for line in out.splitlines():
        parts = line.split(" ", 2)
        if len(parts) < 2 or parts[0] != "Device" or not MAC_RE.match(parts[1]):
            continue
        d = _bt_info(parts[1])
        named = not MAC_RE.match(d["name"].replace("-", ":"))
        if d["paired"] or named:
            devices.append(d)
    return sorted(devices, key=lambda d: (not d["connected"], not d["paired"], d["name"].lower()))


def bt_scan(seconds=10):
    run(["bluetoothctl", "power", "on"], timeout=8)
    run(["bluetoothctl", "--timeout", str(seconds), "scan", "on"], timeout=seconds + 8)
    return bt_devices()


def bt_connect(mac):
    if not MAC_RE.match(mac or ""):
        raise AgentError("invalid device")
    info = _bt_info(mac)
    scan = None
    try:
        if not info["paired"]:
            scan = subprocess.Popen(["bluetoothctl", "--timeout", "40", "scan", "on"],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(4)
            rc, out, err = run(["bluetoothctl", "--agent", "NoInputNoOutput", "pair", mac], timeout=45)
            if rc != 0 and "AlreadyExists" not in out + err and not _bt_info(mac)["paired"]:
                raise AgentError(_clean_err(out, err))
        run(["bluetoothctl", "trust", mac], timeout=10)
        rc, out, err = run(["bluetoothctl", "connect", mac], timeout=35)
        if not _bt_info(mac)["connected"]:
            raise AgentError(_clean_err(out, err))
    finally:
        if scan and scan.poll() is None:
            scan.terminate()
    time.sleep(2)
    route_audio()
    return bt_devices()


def bt_disconnect(mac):
    run(["bluetoothctl", "disconnect", mac], timeout=15)
    time.sleep(1)
    route_audio()
    return bt_devices()


def bt_remove(mac):
    run(["bluetoothctl", "remove", mac], timeout=15)
    route_audio()
    return bt_devices()


# ── Audio routing (PipeWire, kiosk user's session) ───────────────────────────
_audio_lock = threading.Lock()


def _sinks():
    _, out, _ = run(["pactl", "list", "short", "sinks"], timeout=6, as_user=True)
    names = [line.split("\t")[1] for line in out.splitlines() if "\t" in line]
    _, default, _ = run(["pactl", "get-default-sink"], timeout=6, as_user=True)
    return names, default.strip()


def _desired_sink(names):
    bt = [n for n in names if n.startswith("bluez_output.")]
    if bt:
        return bt[0]
    usb = [n for n in names if USB_SINK_MATCH in n.lower()]
    return usb[0] if usb else None


def route_audio():
    """Bluetooth speaker when connected, otherwise the USB speaker."""
    with _audio_lock:
        names, default = _sinks()
        want = _desired_sink(names)
        if want and want != default:
            run(["pactl", "set-default-sink", want], timeout=6, as_user=True)
            default = want
        return names, default


def audio_status():
    names, default = route_audio()
    _, vol, _ = run(["pactl", "get-sink-volume", "@DEFAULT_SINK@"], timeout=6, as_user=True)
    _, mute, _ = run(["pactl", "get-sink-mute", "@DEFAULT_SINK@"], timeout=6, as_user=True)
    m = re.search(r"(\d+)%", vol)
    output = "bluetooth" if default.startswith("bluez_output.") else ("usb" if USB_SINK_MATCH in default.lower() else "other")
    name = None
    if output == "bluetooth":
        mac = default.split(".")[1].replace("_", ":") if "." in default else ""
        name = _bt_info(mac)["name"] if MAC_RE.match(mac) else None
    return {
        "level": int(m.group(1)) if m else 50,
        "muted": "yes" in mute,
        "output": output,
        "outputName": name,
        "sink": default,
        "sinks": names,
    }


def audio_set_volume(level, muted=None):
    level = max(0, min(100, int(level)))
    route_audio()
    run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{level}%"], timeout=6, as_user=True)
    # The slider always unmutes. Azan restore passes the previous mute state.
    mute_arg = "0" if muted is None or not muted else "1"
    run(["pactl", "set-sink-mute", "@DEFAULT_SINK@", mute_arg], timeout=6, as_user=True)
    return audio_status()


def audio_loop():
    while True:
        try:
            route_audio()
        except Exception as e:  # keep routing even if PipeWire restarts
            print(f"audio routing error: {e}", flush=True)
        time.sleep(4)


# ── Display backlight ────────────────────────────────────────────────────────
def _backlight():
    paths = sorted(glob.glob("/sys/class/backlight/*"))
    return paths[0] if paths else None


def _read(path):
    with open(path) as f:
        return int(f.read().strip() or 0)


def _write(path, value):
    with open(path, "w") as f:
        f.write(str(value))


def display_status():
    bl = _backlight()
    if not bl:
        return {"available": False, "brightness": 100, "on": True}
    mx = _read(f"{bl}/max_brightness") or 255
    on = True
    if os.path.exists(f"{bl}/bl_power"):
        on = _read(f"{bl}/bl_power") == 0
    return {"available": True, "brightness": round(_read(f"{bl}/brightness") * 100 / mx), "on": on}


def display_set(brightness=None, on=None):
    bl = _backlight()
    if not bl:
        raise AgentError("no backlight")
    if brightness is not None:
        mx = _read(f"{bl}/max_brightness") or 255
        pct = max(5, min(100, int(brightness)))
        _write(f"{bl}/brightness", max(1, round(mx * pct / 100)))
    if on is not None and os.path.exists(f"{bl}/bl_power"):
        _write(f"{bl}/bl_power", 0 if on else 4)
    return display_status()


# ── Native apps on the kiosk display ────────────────────────────────────────
NATIVE_APPS = {
    "gcompris": ["gcompris-qt", "-f"],
    "tuxpaint": ["tuxpaint", "--fullscreen=yes"],
    "tuxmath": ["tuxmath", "-f"],
    "tuxtyping": ["tuxtype", "-f"],
}


def _gui_env():
    """Environment of the logged-in kiosk session (labwc / Xwayland)."""
    pw = pwd.getpwnam(KIOSK_USER)
    runtime = f"/run/user/{pw.pw_uid}"
    env = {
        "HOME": pw.pw_dir,
        "USER": KIOSK_USER,
        "LOGNAME": KIOSK_USER,
        "SHELL": "/bin/bash",
        "LANG": "en_GB.UTF-8",
        "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/games:/usr/games",
        "XDG_RUNTIME_DIR": runtime,
        "DBUS_SESSION_BUS_ADDRESS": f"unix:path={runtime}/bus",
        "XDG_SESSION_TYPE": "wayland",
    }
    # GCompris on this Pi is Qt with the xcb plugin only, shown by labwc's Xwayland.
    if os.path.exists("/tmp/.X11-unix/X0"):
        env["DISPLAY"] = ":0"
        env["QT_QPA_PLATFORM"] = "xcb"
        auth = os.path.join(pw.pw_dir, ".Xauthority")
        if os.path.exists(auth):
            env["XAUTHORITY"] = auth
    elif os.path.exists(os.path.join(runtime, "wayland-0")):
        env["WAYLAND_DISPLAY"] = "wayland-0"
        env["QT_QPA_PLATFORM"] = "wayland"
    return pw, env


def _resolve_bin(name, path_env):
    for directory in path_env.split(":"):
        candidate = os.path.join(directory, name)
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def launch_native(app_id):
    """Start a host program on the touchscreen. The hub container cannot see the display."""
    cmd = NATIVE_APPS.get(app_id)
    if not cmd:
        raise AgentError("unknown app")
    pw, env = _gui_env()
    binary = _resolve_bin(cmd[0], env["PATH"])
    if not binary:
        raise AgentError(f"{cmd[0]} is not installed")
    log = open("/tmp/elmohtady-launch.log", "ab")
    try:
        proc = subprocess.Popen(
            [binary, *cmd[1:]],
            env=env,
            user=pw.pw_uid,
            group=pw.pw_gid,
            extra_groups=os.getgrouplist(KIOSK_USER, pw.pw_gid),
            stdout=log,
            stderr=log,
            start_new_session=True,
        )
    finally:
        log.close()
    threading.Thread(target=proc.wait, daemon=True).start()
    return {"status": "ok", "app": app_id}


# ── HTTP over unix socket ────────────────────────────────────────────────────
ROUTES = {
    ("GET", "/wifi/status"): lambda b: wifi_status(),
    ("GET", "/wifi/scan"): lambda b: {"status": wifi_status(), "networks": wifi_scan()},
    ("POST", "/wifi/connect"): lambda b: wifi_connect(b.get("ssid"), b.get("password")),
    ("POST", "/wifi/forget"): lambda b: wifi_forget(b.get("ssid")),
    ("GET", "/bt/devices"): lambda b: {"devices": bt_devices()},
    ("POST", "/bt/scan"): lambda b: {"devices": bt_scan(int(b.get("seconds", 10)))},
    ("POST", "/bt/connect"): lambda b: {"devices": bt_connect(b.get("mac"))},
    ("POST", "/bt/disconnect"): lambda b: {"devices": bt_disconnect(b.get("mac"))},
    ("POST", "/bt/remove"): lambda b: {"devices": bt_remove(b.get("mac"))},
    ("GET", "/audio"): lambda b: audio_status(),
    ("POST", "/audio/volume"): lambda b: audio_set_volume(b.get("level", 50), b.get("muted")),
    ("GET", "/display"): lambda b: display_status(),
    ("POST", "/display"): lambda b: display_set(b.get("brightness"), b.get("on")),
    ("POST", "/launch"): lambda b: launch_native((b or {}).get("app") or ""),
    ("GET", "/health"): lambda b: {"ok": True},
}


class Handler(BaseHTTPRequestHandler):
    def _handle(self, method):
        route = ROUTES.get((method, self.path.split("?")[0]))
        if not route:
            return self._send(404, {"error": "not found"})
        body = {}
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            try:
                body = json.loads(self.rfile.read(length) or b"{}")
            except json.JSONDecodeError:
                return self._send(400, {"error": "bad json"})
        try:
            self._send(200, route(body))
        except AgentError as e:
            self._send(400, {"error": str(e)})
        except Exception as e:
            self._send(500, {"error": str(e)})

    def _send(self, code, payload):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")

    def address_string(self):
        return "hub"

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def main():
    os.makedirs(AGENT_DIR, exist_ok=True)
    if os.path.exists(SOCK_PATH):
        os.unlink(SOCK_PATH)
    threading.Thread(target=audio_loop, daemon=True).start()
    with Server(SOCK_PATH, Handler) as srv:
        os.chmod(SOCK_PATH, 0o666)
        print(f"Elmohtady agent listening on {SOCK_PATH}", flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
