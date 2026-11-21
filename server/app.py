"""CamViewer server.

- Stores cameras in data/cameras.json (passwords encrypted with Windows DPAPI).
- Runs go2rtc as a child process to relay RTSP -> WebRTC / MSE for the browser.
- Serves the web UI and proxies only the go2rtc WebSocket endpoint, so camera
  URLs and passwords never reach the browser.
"""
import asyncio
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path
from urllib.parse import quote

import aiohttp
from aiohttp import web
import yarl

import onvif_ptz
import overlay_manager
import rtsp_probe
import secret_store
import system_metrics
import virtual_cam

import webbrowser

# Directory layout — support both source execution and PyInstaller bundled .exe
IS_FROZEN = getattr(sys, "frozen", False)
if IS_FROZEN:
    EXE_DIR = Path(sys.executable).resolve().parent
    BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", EXE_DIR))
    DATA_DIR = EXE_DIR / "data"
    WEB_DIR = BUNDLE_DIR / "web" if (BUNDLE_DIR / "web").exists() else EXE_DIR / "web"
    BIN_DIR = EXE_DIR / "bin" if (EXE_DIR / "bin").exists() else BUNDLE_DIR / "bin"
else:
    ROOT = Path(__file__).resolve().parent.parent
    EXE_DIR = ROOT
    BUNDLE_DIR = ROOT
    DATA_DIR = ROOT / "data"
    WEB_DIR = ROOT / "web"
    BIN_DIR = ROOT / "bin"

CAMERAS_FILE = DATA_DIR / "cameras.json"
GO2RTC_CONFIG = DATA_DIR / "go2rtc.yaml"
GO2RTC_LOG = DATA_DIR / "go2rtc.log"
GO2RTC_BIN = BIN_DIR / ("go2rtc.exe" if sys.platform == "win32" else "go2rtc")
OVERLAYS_DIR = DATA_DIR / "overlays"
TEMPLATES_DIR = EXE_DIR / "templates"
TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
if IS_FROZEN and (BUNDLE_DIR / "templates").is_dir():
    for _tpl_f in (BUNDLE_DIR / "templates").iterdir():
        if _tpl_f.is_file() and not (TEMPLATES_DIR / _tpl_f.name).exists():
            try:
                shutil.copy2(_tpl_f, TEMPLATES_DIR / _tpl_f.name)
            except Exception:
                pass
CUSTOM_TEMPLATES_FILE = DATA_DIR / "templates.json"

def load_custom_templates() -> list[dict]:
    if not CUSTOM_TEMPLATES_FILE.is_file():
        return []
    try:
        return json.loads(CUSTOM_TEMPLATES_FILE.read_text(encoding="utf-8"))
    except Exception:
        return []

def save_custom_templates(templates: list[dict]):
    try:
        CUSTOM_TEMPLATES_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = CUSTOM_TEMPLATES_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(templates, indent=2), encoding="utf-8")
        tmp.replace(CUSTOM_TEMPLATES_FILE)
    except Exception as e:
        log.warning("Failed to save custom templates: %s", e)

APP_VERSION = "1.3"
HOST = os.environ.get("CAMVIEWER_HOST", "127.0.0.1")
PORT = int(os.environ.get("CAMVIEWER_PORT", "8080"))
GO2RTC_API = "http://127.0.0.1:1984"
WEBRTC_PORT = 8555
STATUS_INTERVAL = 15  # seconds between liveness checks

# Default RTSP paths and ONVIF ports for common brands: (main/HD stream, sub/SD stream, onvif_port)
BRAND_PRESETS = {
    "tapo": ("stream1", "stream2", 2020),
    "hikvision": ("Streaming/Channels/101", "Streaming/Channels/102", 80),
    "dahua": ("cam/realmonitor?channel=1&subtype=0", "cam/realmonitor?channel=1&subtype=1", 80),
    "reolink": ("h264Preview_01_main", "h264Preview_01_sub", 8000),
    "custom": ("", "", 2020),
}

log = logging.getLogger("camviewer")

_JOB_OBJECT = None


def setup_windows_job_cleanup():
    """Ensure child processes (go2rtc) are automatically killed by Windows if CamViewer exits or crashes."""
    global _JOB_OBJECT
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        from ctypes import wintypes
        kernel32 = ctypes.windll.kernel32
        job = kernel32.CreateJobObjectW(None, None)
        if not job:
            return None

        class JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
            _fields_ = [
                ("PerProcessUserTimeLimit", wintypes.LARGE_INTEGER),
                ("PerJobUserTimeLimit", wintypes.LARGE_INTEGER),
                ("LimitFlags", wintypes.DWORD),
                ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t),
                ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t),
                ("PriorityClass", wintypes.DWORD),
                ("SchedulingClass", wintypes.DWORD),
            ]

        class IO_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("ReadOperationCount", ctypes.c_uint64),
                ("WriteOperationCount", ctypes.c_uint64),
                ("OtherOperationCount", ctypes.c_uint64),
                ("ReadTransferCount", ctypes.c_uint64),
                ("WriteTransferCount", ctypes.c_uint64),
                ("OtherTransferCount", ctypes.c_uint64),
            ]

        class JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
            _fields_ = [
                ("BasicLimitInformation", JOBOBJECT_BASIC_LIMIT_INFORMATION),
                ("IoInfo", IO_COUNTERS),
                ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryLimit", ctypes.c_size_t),
                ("PeakJobMemoryLimit", ctypes.c_size_t),
            ]

        info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if kernel32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)):
            kernel32.AssignProcessToJobObject(job, kernel32.GetCurrentProcess())
            _JOB_OBJECT = job
            return job
    except Exception as e:
        log.warning("Could not configure Windows Job Object: %s", e)
    return None


# Configure job object as early as possible so all child processes are bound
setup_windows_job_cleanup()


# --------------------------------------------------------------------------- storage

class CameraStore:
    def __init__(self, path: Path):
        self.path = path
        self.cameras: list[dict] = []
        if path.exists():
            self.cameras = json.loads(path.read_text(encoding="utf-8")).get("cameras", [])

    def save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"cameras": self.cameras}, indent=2), encoding="utf-8")
        import time
        for attempt in range(5):
            try:
                tmp.replace(self.path)
                return
            except PermissionError:
                if attempt == 4:
                    raise
                time.sleep(0.05 * (attempt + 1))

    def get(self, cam_id: str) -> dict | None:
        return next((c for c in self.cameras if c["id"] == cam_id), None)


def stream_names(cam: dict) -> dict:
    names = {"hd": f"cam_{cam['id']}_hd"}
    if cam.get("sub_path"):
        names["sd"] = f"cam_{cam['id']}_sd"
    return names


def has_unreadable_password(cam: dict) -> bool:
    """True if a stored password exists but cannot be decrypted on this machine/user."""
    raw = cam.get("password", "")
    return bool(raw) and not secret_store.decrypt(raw)


def stream_sources(cam: dict) -> dict:
    """Map go2rtc stream name -> RTSP source URL (with credentials)."""
    pwd = secret_store.decrypt(cam.get("password", ""))
    out = {}
    names = stream_names(cam)
    hd = rtsp_probe.build_url(cam["host"], cam["port"], cam["main_path"], cam["username"], pwd)
    if cam.get("brand") == "tapo" or "tapo" in cam.get("username", "").lower():
        hd += "#backchannel=0"
    out[names["hd"]] = hd
    if "sd" in names:
        sd = rtsp_probe.build_url(cam["host"], cam["port"], cam["sub_path"], cam["username"], pwd)
        if cam.get("brand") == "tapo" or "tapo" in cam.get("username", "").lower():
            sd += "#backchannel=0"
        out[names["sd"]] = sd
    return out


def public_camera(cam: dict, status: dict) -> dict:
    """Camera info safe to send to the browser (no password)."""
    return {
        "id": cam["id"],
        "name": cam["name"],
        "group": cam.get("group", ""),
        "brand": cam.get("brand", "custom"),
        "host": cam["host"],
        "port": cam["port"],
        "onvif_port": cam.get("onvif_port", 2020),
        "username": cam.get("username", ""),
        "has_password": bool(secret_store.decrypt(cam.get("password", ""))),
        "needs_password": has_unreadable_password(cam),
        "main_path": cam["main_path"],
        "sub_path": cam.get("sub_path", ""),
        "streams": stream_names(cam),
        "status": status.get(cam["id"], {"status": "unknown", "message": "Checking…"}),
        "overlay": cam.get("overlay"),
    }


# --------------------------------------------------------------------------- go2rtc

class Go2rtc:
    def __init__(self):
        self.proc: subprocess.Popen | None = None
        self.session: aiohttp.ClientSession | None = None

    def write_config(self):
        lines = [
            "# Generated by CamViewer on every start. Streams are registered in memory via API.",
            "api:",
            '  listen: "127.0.0.1:1984"',
            '  origin: "*"',
            "rtsp:",
            '  listen: ""',
            "webrtc:",
            f'  listen: ":{WEBRTC_PORT}"',
            "log:",
            "  level: info",
            "streams: {}",
        ]
        GO2RTC_CONFIG.parent.mkdir(parents=True, exist_ok=True)
        GO2RTC_CONFIG.write_text("\n".join(lines) + "\n", encoding="utf-8")

    async def start(self, store: CameraStore):
        if not GO2RTC_BIN.exists():
            raise SystemExit(f"go2rtc not found at {GO2RTC_BIN}. Run setup.ps1 first.")

        if self.session and not self.session.closed:
            await self.session.close()

        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(2)
            except subprocess.TimeoutExpired:
                self.proc.kill()
            await asyncio.sleep(0.2)

        self.write_config()
        with open(GO2RTC_LOG, "ab") as logf:
            flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
            self.proc = subprocess.Popen([str(GO2RTC_BIN), "-c", str(GO2RTC_CONFIG)],
                                         stdout=logf, stderr=subprocess.STDOUT, cwd=str(DATA_DIR),
                                         creationflags=flags)

        # Bind child process directly to Job Object as well
        if _JOB_OBJECT and hasattr(self.proc, "_handle"):
            try:
                import ctypes
                ctypes.windll.kernel32.AssignProcessToJobObject(_JOB_OBJECT, self.proc._handle)
            except Exception:
                pass

        self.session = aiohttp.ClientSession()
        for _ in range(50):
            try:
                async with self.session.get(f"{GO2RTC_API}/api") as r:
                    if r.status == 200:
                        log.info("go2rtc is up (pid %s)", self.proc.pid)
                        for cam in store.cameras:
                            for name, src in stream_sources(cam).items():
                                await self.put_stream(name, src)
                        return
            except aiohttp.ClientError:
                pass
            await asyncio.sleep(0.2)
        raise RuntimeError(f"go2rtc did not start; see {GO2RTC_LOG}")

    async def stop(self):
        if self.session:
            await self.session.close()
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()

    async def put_stream(self, name: str, src: str):
        await self.delete_stream(name)
        # Use yarl.URL(..., encoded=True) so percent-encoded characters like %40 are NOT double-encoded to %2540
        q = f"name={quote(name)}&src={quote(src, safe=':/@%#')}"
        url = yarl.URL(f"{GO2RTC_API}/api/streams?{q}", encoded=True)
        async with self.session.patch(url) as r:
            if r.status >= 400:
                log.warning("go2rtc PUT %s failed: %s", name, await r.text())

    async def delete_stream(self, name: str):
        q = f"src={quote(name)}"
        url = yarl.URL(f"{GO2RTC_API}/api/streams?{q}", encoded=True)
        async with self.session.delete(url) as r:
            pass


# --------------------------------------------------------------------------- helpers

IP_RE = re.compile(r"^[A-Za-z0-9.\-_:]+$")


def check_ws_origin(request: web.Request) -> bool:
    """Verify that WebSocket connection origin matches host/localhost (prevent CSWSH)."""
    origin = request.headers.get("Origin")
    if not origin:
        return True
    try:
        from urllib.parse import urlparse
        parsed = urlparse(origin)
        origin_host = parsed.hostname.lower() if parsed.hostname else ""
        req_host = request.host.split(":")[0].lower()
        return origin_host in ("localhost", "127.0.0.1", "::1", req_host, HOST.lower())
    except Exception:
        return False


def clean_camera_input(body: dict, existing: dict | None = None) -> dict:
    name = str(body.get("name", "")).strip()
    host = str(body.get("host", "")).strip()
    if not name:
        raise web.HTTPBadRequest(text="Camera name is required.")
    if not host or not IP_RE.match(host):
        raise web.HTTPBadRequest(text="A valid IP address or hostname is required.")
    try:
        port = int(body.get("port") or 554)
        assert 1 <= port <= 65535
    except (ValueError, AssertionError):
        raise web.HTTPBadRequest(text="Port must be between 1 and 65535.")

    brand = body.get("brand", "custom")
    if brand not in BRAND_PRESETS:
        brand = "custom"
    main_default, sub_default, onvif_default = BRAND_PRESETS[brand]
    raw_main = body.get("main_path")
    if raw_main is not None and str(raw_main).strip():
        main_path = str(raw_main).strip().lstrip("/")
    elif existing and existing.get("main_path"):
        main_path = existing["main_path"]
    else:
        main_path = main_default.strip().lstrip("/")

    raw_sub = body.get("sub_path")
    if raw_sub is not None:
        sub_path = str(raw_sub).strip().lstrip("/")
    elif existing and existing.get("sub_path") is not None:
        sub_path = existing["sub_path"]
    else:
        sub_path = sub_default.strip().lstrip("/")
    if not main_path:
        raise web.HTTPBadRequest(text="Stream path is required.")

    # On edit, an empty password field means "keep the saved one" unless clear_password is set.
    # Trim leading/trailing whitespace to avoid accidental spaces from copy-paste
    password = str(body.get("password") or "").strip()
    if not password and existing and not body.get("clear_password"):
        enc = existing.get("password", "")
    else:
        enc = secret_store.encrypt(password)

    try:
        onvif_raw = body.get("onvif_port")
        if onvif_raw is not None and str(onvif_raw).strip():
            onvif_port = int(onvif_raw)
        elif existing and existing.get("onvif_port"):
            onvif_port = int(existing["onvif_port"])
        else:
            onvif_port = onvif_default
        assert 1 <= onvif_port <= 65535
    except (ValueError, AssertionError):
        raise web.HTTPBadRequest(text="ONVIF port must be between 1 and 65535.")

    return {
        "id": existing["id"] if existing else uuid.uuid4().hex[:8],
        "name": name[:60],
        "group": str(body.get("group", "")).strip()[:40],
        "brand": brand,
        "host": host,
        "port": port,
        "onvif_port": onvif_port,
        "username": str(body.get("username", "")).strip(),
        "password": enc,
        "main_path": main_path,
        "sub_path": sub_path,
        "overlay": existing.get("overlay") if existing else body.get("overlay"),
    }


# --------------------------------------------------------------------------- app

routes = web.RouteTableDef()


@routes.get("/")
async def index(request):
    return web.FileResponse(WEB_DIR / "index.html")


@routes.get("/monitor")
@routes.get("/dual")
async def monitor(request):
    return web.FileResponse(WEB_DIR / "monitor.html")


@routes.get("/overlay-editor")
@routes.get("/editor")
async def overlay_editor(request):
    return web.FileResponse(WEB_DIR / "overlay-editor.html")


@routes.get("/api/version")
async def get_version(request):
    return web.json_response({"version": APP_VERSION, "pid": os.getpid()})


@routes.get("/api/system/stats")
async def system_stats(request):
    """Serve real-time live CPU, RAM, and Storage utilization metrics."""
    metrics: system_metrics.SystemMetricsCollector = request.app["metrics"]
    return web.json_response(metrics.get_metrics())


@routes.get("/api/cameras")
async def list_cameras(request):
    app = request.app
    return web.json_response({
        "cameras": [public_camera(c, app["status"]) for c in app["store"].cameras],
        "presets": {k: {"main": v[0], "sub": v[1], "onvif_port": v[2]} for k, v in BRAND_PRESETS.items()},
    })


@routes.post("/api/cameras")
async def add_camera(request):
    app = request.app
    cam = clean_camera_input(await request.json())
    app["store"].cameras.append(cam)
    app["store"].save()
    for name, src in stream_sources(cam).items():
        await app["go2rtc"].put_stream(name, src)
    await refresh_status(app, cam, full=True)
    return web.json_response(public_camera(cam, app["status"]), status=201)


@routes.put("/api/cameras/{id}")
async def update_camera(request):
    app = request.app
    store: CameraStore = app["store"]
    old = store.get(request.match_info["id"])
    if not old:
        raise web.HTTPNotFound(text="Camera not found.")
    cam = clean_camera_input(await request.json(), old)
    onvif_ptz.clear_cache(old.get("host", ""), int(old.get("onvif_port", 2020)))
    onvif_ptz.clear_cache(cam.get("host", ""), int(cam.get("onvif_port", 2020)))
    for name in stream_names(old).values():
        await app["go2rtc"].delete_stream(name)
    store.cameras[store.cameras.index(old)] = cam
    store.save()
    for name, src in stream_sources(cam).items():
        await app["go2rtc"].put_stream(name, src)
    await refresh_status(app, cam, full=True)
    return web.json_response(public_camera(cam, app["status"]))


def _cleanup_camera_overlays(cam: dict):
    ovl = cam.get("overlay")
    if ovl and ovl.get("file_path"):
        target_path = OVERLAYS_DIR / ovl["file_path"]
        if target_path.is_file():
            try:
                target_path.unlink()
            except Exception:
                pass
    try:
        for f in OVERLAYS_DIR.glob(f"{cam['id']}_*"):
            if f.is_file():
                f.unlink(missing_ok=True)
    except Exception:
        pass


@routes.delete("/api/cameras")
async def reset_cameras(request):
    """Clear all saved cameras, streams, and status to start fresh."""
    app = request.app
    store: CameraStore = app["store"]
    for cam in list(store.cameras):
        for name in stream_names(cam).values():
            await app["go2rtc"].delete_stream(name)
        onvif_ptz.clear_cache(cam.get("host", ""), int(cam.get("onvif_port", 2020)))
        _cleanup_camera_overlays(cam)
    store.cameras.clear()
    store.save()
    app["status"].clear()
    return web.json_response({"ok": True})


@routes.delete("/api/cameras/{id}")
async def delete_camera(request):
    app = request.app
    store: CameraStore = app["store"]
    cam = store.get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")
    for name in stream_names(cam).values():
        await app["go2rtc"].delete_stream(name)
    store.cameras.remove(cam)
    store.save()
    app["status"].pop(cam["id"], None)
    _cleanup_camera_overlays(cam)
    return web.json_response({"ok": True})


@routes.post("/api/cameras/reorder")
async def reorder_cameras(request):
    store: CameraStore = request.app["store"]
    try:
        payload = await request.json()
        order = payload.get("order", []) if isinstance(payload, dict) else []
    except Exception:
        order = []
    rank = {cid: i for i, cid in enumerate(order)}
    store.cameras.sort(key=lambda c: rank.get(c["id"], len(rank)))
    store.save()
    return web.json_response({"ok": True})


@routes.post("/api/test")
async def test_connection(request):
    """Test a camera's settings before saving. Accepts the same body as add/edit."""
    body = await request.json()
    existing = request.app["store"].get(body.get("id", "")) if body.get("id") else None
    cam = clean_camera_input(body, existing)
    if has_unreadable_password(cam):
        return web.json_response({
            "status": "auth",
            "message": "Saved password is from another PC — please enter your camera password.",
        })
    pwd = secret_store.decrypt(cam["password"])
    result = await rtsp_probe.probe(cam["host"], cam["port"], cam["main_path"], cam["username"], pwd)
    if result.get("status") == "auth":
        result = await resolve_auth_result(cam, pwd, result)
    if result["status"] == "online" and cam["sub_path"]:
        sub = await rtsp_probe.probe(cam["host"], cam["port"], cam["sub_path"], cam["username"], pwd)
        result["sub"] = sub
    return web.json_response(result)


@routes.post("/api/cameras/{id}/ptz")
async def camera_ptz(request):
    app = request.app
    store: CameraStore = app["store"]
    cam = store.get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")

    body = await request.json()
    action = body.get("action", "step")
    direction = body.get("direction", "")
    speed = float(body.get("speed", 0.6))
    step_val = float(body.get("step", 0.08))

    pwd = secret_store.decrypt(cam.get("password", ""))
    user = cam.get("username", "")
    host = cam.get("host", "")
    onvif_port = int(cam.get("onvif_port", 2020))

    dx, dy, dz = 0.0, 0.0, 0.0
    if direction == "up":
        dy = 1.0   # ONVIF +Y is elevation (tilt up)
    elif direction == "down":
        dy = -1.0  # ONVIF -Y is depression (tilt down)
    elif direction == "left":
        dx = -1.0
    elif direction == "right":
        dx = 1.0
    elif direction in ("zoom_in", "in"):
        dz = 1.0   # ONVIF +Z is zoom in (tele)
    elif direction in ("zoom_out", "out"):
        dz = -1.0  # ONVIF -Z is zoom out (wide)

    ok = False
    if action == "stop":
        ok = await onvif_ptz.stop(host, user, pwd, onvif_port)
    elif action == "move":
        ok = await onvif_ptz.continuous_move(host, user, pwd, dx * speed, dy * speed, dz * speed, onvif_port)
    elif action == "step":
        ok = await onvif_ptz.relative_move(host, user, pwd, dx * step_val, dy * step_val, dz * step_val, onvif_port)

    return web.json_response({"ok": ok})


@routes.post("/api/cameras/{id}/reboot")
async def camera_reboot(request):
    """Trigger an ONVIF SystemReboot on the camera and reset its go2rtc streams."""
    app = request.app
    store: CameraStore = app["store"]
    cam = store.get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")

    host = cam.get("host") or ""
    user = cam.get("username") or ""
    pwd = secret_store.decrypt(cam.get("password") or "")
    onvif_port = int(cam.get("onvif_port") or 2020)

    if not user or not pwd:
        raise web.HTTPBadRequest(text="Camera username and password are required for ONVIF reboot.")

    ok, msg = await onvif_ptz.reboot_device(host, user, pwd, port=onvif_port)
    if not ok:
        raise web.HTTPBadGateway(text=msg)

    # Clear active go2rtc relay sessions so they reconnect cleanly once the camera boots back up
    for name, src in stream_sources(cam).items():
        await app["go2rtc"].delete_stream(name)
        await app["go2rtc"].put_stream(name, src)

    app["status"][cam["id"]] = {"status": "offline", "message": "Rebooting camera…"}
    return web.json_response({"ok": True, "message": msg})


# --------------------------------------------------------------------------- overlays

@routes.get("/api/overlays/presets")
async def list_presets(request):
    """List detected local vMix GT Title templates and shared user templates."""
    presets = await asyncio.to_thread(overlay_manager.list_vmix_presets, TEMPLATES_DIR)
    return web.json_response({"presets": presets})


@routes.get("/api/overlays/preset-thumb")
async def preset_thumb(request):
    """Serve embedded thumbnail for a vMix preset or generate a sample preview SVG."""
    path_param = request.query.get("path", "")
    preset_path = overlay_manager.find_preset_by_path(path_param, TEMPLATES_DIR, OVERLAYS_DIR)
    data = None
    if preset_path:
        data = await asyncio.to_thread(overlay_manager.get_gtzip_thumbnail, preset_path)
    if not data:
        title = Path(path_param).stem if path_param else "Title Template"
        category = Path(path_param).parent.name if path_param else "Title"
        svg = overlay_manager.generate_sample_template_svg(title, category)
        return web.Response(
            body=svg.encode("utf-8"),
            content_type="image/svg+xml",
            headers={"Cache-Control": "public, max-age=86400"},
        )
    return web.Response(body=data, content_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@routes.get("/api/overlays/templates")
async def list_custom_templates(request):
    """List saved user overlay templates."""
    tpls = await asyncio.to_thread(load_custom_templates)
    return web.json_response({"templates": tpls})


@routes.post("/api/overlays/templates")
async def create_custom_template(request):
    """Save current overlay configuration as a named reusable template."""
    import time
    body = await request.json()
    name = str(body.get("name", "")).strip() or "Untitled Template"
    tpl_id = f"tpl_{int(time.time() * 1000)}"
    ovl_t = body.get("type", "custom")
    raw_p = str(body.get("preset_path", "")).strip()
    preset_p = raw_p if ovl_t != "custom" else ""
    clean_p = re.sub(r"^[0-9a-fA-F]{8}_", "", preset_p) if preset_p else ""
    raw_fn = str(body.get("filename", "")).strip()
    clean_fn = re.sub(r"^[0-9a-fA-F]{8}_", "", raw_fn) if raw_fn else ""

    # Generate or extract accurate preview SVG for the template
    preview_svg = str(body.get("preview_svg", "")).strip()
    if not preview_svg:
        ovl_config = {
            "type": ovl_t,
            "file_path": preset_p or clean_p,
            "filename": clean_fn or raw_fn,
            "text_values": body.get("text_values", {}),
            "element_styles": body.get("element_styles", {}),
            "custom_texts": body.get("custom_texts", []),
            "opacity": float(body.get("opacity", 1.0)),
        }
        try:
            rendered = overlay_manager.render_overlay(ovl_config, OVERLAYS_DIR, TEMPLATES_DIR)
            if rendered and "svg" in rendered[1]:
                preview_svg = rendered[0].decode("utf-8", errors="ignore")
        except Exception as e:
            log.warning("Could not pre-render template preview: %s", e)

    new_tpl = {
        "id": tpl_id,
        "name": name,
        "category": str(body.get("category", "")).strip() or "Custom",
        "type": ovl_t,
        "filename": clean_fn or raw_fn,
        "preset_path": clean_p or preset_p,
        "text_values": body.get("text_values", {}),
        "element_styles": body.get("element_styles", {}),
        "custom_texts": body.get("custom_texts", []),
        "opacity": float(body.get("opacity", 1.0)),
        "preview_svg": preview_svg,
        "created_at": time.time(),
    }
    tpls = await asyncio.to_thread(load_custom_templates)
    tpls.insert(0, new_tpl)
    await asyncio.to_thread(save_custom_templates, tpls)
    return web.json_response(new_tpl, status=201)


@routes.get("/api/overlays/templates/{id}/thumb")
async def custom_template_thumb(request):
    """Serve the accurate rendered preview SVG or thumbnail for a saved template."""
    tpl_id = request.match_info["id"]
    tpls = await asyncio.to_thread(load_custom_templates)
    tpl = next((t for t in tpls if t.get("id") == tpl_id), None)
    if not tpl:
        raise web.HTTPNotFound(text="Template not found.")

    svg = tpl.get("preview_svg")
    if not svg:
        ovl_config = {
            "type": tpl.get("type", "custom"),
            "file_path": tpl.get("preset_path", ""),
            "filename": tpl.get("filename", ""),
            "text_values": tpl.get("text_values", {}),
            "element_styles": tpl.get("element_styles", {}),
            "custom_texts": tpl.get("custom_texts", []),
            "opacity": float(tpl.get("opacity", 1.0)),
        }
        try:
            rendered = await asyncio.to_thread(overlay_manager.render_overlay, ovl_config, OVERLAYS_DIR, TEMPLATES_DIR)
            if rendered and "svg" in rendered[1]:
                svg = rendered[0].decode("utf-8", errors="ignore")
                tpl["preview_svg"] = svg
                await asyncio.to_thread(save_custom_templates, tpls)
        except Exception as e:
            log.warning("Could not render thumbnail for template %s: %s", tpl_id, e)

    if svg:
        return web.Response(
            body=svg.encode("utf-8"),
            content_type="image/svg+xml",
            headers={"Cache-Control": "no-cache"},
        )

    fallback = overlay_manager.generate_sample_template_svg(tpl.get("name", "Template"), tpl.get("category", "Custom"))
    return web.Response(body=fallback.encode("utf-8"), content_type="image/svg+xml")


@routes.delete("/api/overlays/templates/{id}")
async def delete_custom_template(request):
    """Delete a saved custom template."""
    tpl_id = request.match_info["id"]
    tpls = await asyncio.to_thread(load_custom_templates)
    tpls = [t for t in tpls if t.get("id") != tpl_id]
    await asyncio.to_thread(save_custom_templates, tpls)
    return web.json_response({"ok": True})


@routes.get("/api/cameras/{id}/overlay")
async def get_camera_overlay(request):
    cam = request.app["store"].get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")
    ovl = cam.get("overlay")
    if ovl and ovl.get("type") == "gtzip" and ovl.get("file_path"):
        target_path = overlay_manager.find_preset_by_path(ovl["file_path"], TEMPLATES_DIR, OVERLAYS_DIR)
        if target_path and target_path.is_file():
            try:
                fresh_elems = await asyncio.to_thread(overlay_manager.extract_gtzip_text_elements, target_path)
                if fresh_elems:
                    # Update values from current text_values
                    for fe in fresh_elems:
                        if ovl.get("text_values") and fe["name"] in ovl["text_values"]:
                            fe["value"] = ovl["text_values"][fe["name"]]
                    ovl["text_elements"] = fresh_elems
            except Exception:
                pass
    return web.json_response({"overlay": ovl})


@routes.post("/api/cameras/{id}/overlay")
async def upload_camera_overlay(request):
    app = request.app
    store: CameraStore = app["store"]
    cam = store.get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")

    overlay = None
    if request.content_type.startswith("multipart/"):
        reader = await request.multipart()
        field = await reader.next()
        if field and field.name == "file":
            filename = field.filename or "overlay.gtzip"
            content = await field.read()
            if not content:
                raise web.HTTPBadRequest(text="Uploaded file is empty.")
            overlay = await asyncio.to_thread(
                overlay_manager.save_uploaded_overlay, cam["id"], filename, content, OVERLAYS_DIR, TEMPLATES_DIR
            )
        else:
            raise web.HTTPBadRequest(text="No file uploaded.")
    else:
        try:
            body = await request.json()
        except Exception:
            body = {}
        preset_path_str = str(body.get("preset_path", "")).strip()
        ovl_type = str(body.get("type", "")).strip().lower()

        # Check if this is a custom text overlay without a graphic file
        is_custom_overlay = (
            ovl_type == "custom"
            or preset_path_str.lower() in ("", "custom", "custom text overlay")
            or (not preset_path_str and ("custom_texts" in body or ovl_type == "custom"))
        )

        preset_path = None
        if not is_custom_overlay and preset_path_str:
            preset_path = overlay_manager.find_preset_by_path(preset_path_str, TEMPLATES_DIR, OVERLAYS_DIR)
            if not preset_path:
                alt_str = body.get("filename", "")
                if alt_str and alt_str != preset_path_str:
                    preset_path = overlay_manager.find_preset_by_path(alt_str, TEMPLATES_DIR, OVERLAYS_DIR)
            if not preset_path:
                # If custom_texts are present, cleanly fall back to custom text overlay instead of failing
                if body.get("custom_texts") or ovl_type == "custom":
                    is_custom_overlay = True
                else:
                    raise web.HTTPBadRequest(text=f"Preset file not found or invalid: {preset_path_str}")

        if not is_custom_overlay and preset_path:
            overlay = await asyncio.to_thread(
                overlay_manager.load_preset_overlay, cam["id"], preset_path, OVERLAYS_DIR
            )
            if overlay:
                if "text_values" in body and isinstance(body["text_values"], dict):
                    overlay.setdefault("text_values", {})
                    overlay["text_values"].update(body["text_values"])
                    if "text_elements" in overlay:
                        for elem in overlay["text_elements"]:
                            if elem["name"] in overlay["text_values"]:
                                elem["value"] = overlay["text_values"][elem["name"]]
                if "element_styles" in body and isinstance(body["element_styles"], dict):
                    overlay["element_styles"] = body["element_styles"]
                if "custom_texts" in body and isinstance(body["custom_texts"], list):
                    overlay["custom_texts"] = body["custom_texts"]
                if "opacity" in body:
                    try:
                        overlay["opacity"] = max(0.0, min(1.0, float(body["opacity"])))
                    except (ValueError, TypeError):
                        pass
        else:
            overlay = {
                "enabled": True,
                "filename": body.get("filename", "Custom Text Overlay"),
                "file_path": "",
                "type": "custom",
                "opacity": float(body.get("opacity", 1.0)),
                "text_values": body.get("text_values", {}),
                "text_elements": [],
                "element_styles": body.get("element_styles", {}),
                "custom_texts": body.get("custom_texts", []),
            }

    if overlay:
        old_ovl = cam.get("overlay")
        if old_ovl and old_ovl.get("file_path") and old_ovl.get("file_path") != overlay.get("file_path"):
            old_path = OVERLAYS_DIR / old_ovl["file_path"]
            if old_path.is_file():
                try:
                    old_path.unlink()
                except Exception:
                    pass
        overlay["_v"] = int(time.time() * 1000)

    cam["overlay"] = overlay
    store.save()
    return web.json_response(overlay, status=201)


@routes.put("/api/cameras/{id}/overlay")
async def update_camera_overlay(request):
    app = request.app
    store: CameraStore = app["store"]
    cam = store.get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")
    ovl = cam.get("overlay")
    if not ovl:
        # Initialize default custom overlay if none exists
        ovl = {
            "enabled": True,
            "filename": "Custom Text Overlay",
            "file_path": "",
            "type": "custom",
            "opacity": 1.0,
            "text_values": {},
            "text_elements": [],
            "element_styles": {},
            "custom_texts": [],
        }

    body = await request.json()
    if "enabled" in body:
        ovl["enabled"] = bool(body["enabled"])
    if "opacity" in body:
        try:
            ovl["opacity"] = max(0.0, min(1.0, float(body["opacity"])))
        except (ValueError, TypeError):
            pass
    if "text_values" in body and isinstance(body["text_values"], dict):
        ovl.setdefault("text_values", {})
        for k, v in body["text_values"].items():
            ovl["text_values"][str(k)] = str(v)
        if "text_elements" in ovl:
            for elem in ovl["text_elements"]:
                if elem["name"] in ovl["text_values"]:
                    elem["value"] = ovl["text_values"][elem["name"]]
    if "element_styles" in body and isinstance(body["element_styles"], dict):
        ovl["element_styles"] = body["element_styles"]
    if "custom_texts" in body and isinstance(body["custom_texts"], list):
        ovl["custom_texts"] = body["custom_texts"]

    ovl["_v"] = int(time.time() * 1000)
    cam["overlay"] = ovl
    store.save()
    return web.json_response(ovl)


@routes.delete("/api/cameras/{id}/overlay")
async def delete_camera_overlay(request):
    app = request.app
    store: CameraStore = app["store"]
    cam = store.get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")

    ovl = cam.get("overlay")
    if ovl and ovl.get("file_path"):
        target_path = OVERLAYS_DIR / ovl["file_path"]
        if target_path.is_file():
            try:
                target_path.unlink()
            except Exception:
                pass
    try:
        for f in OVERLAYS_DIR.glob(f"{cam['id']}_*"):
            if f.is_file():
                f.unlink(missing_ok=True)
    except Exception:
        pass

    cam["overlay"] = None
    store.save()
    return web.json_response({"ok": True})


@routes.get("/api/cameras/{id}/overlay/render")
async def render_camera_overlay(request):
    app = request.app
    cam = app["store"].get(request.match_info["id"])
    if not cam or not cam.get("overlay"):
        raise web.HTTPNotFound(text="No overlay found for this camera.")

    rendered = await asyncio.to_thread(overlay_manager.render_overlay, cam["overlay"], OVERLAYS_DIR, TEMPLATES_DIR)
    if not rendered:
        raise web.HTTPNotFound(text="Overlay could not be rendered.")

    data, mime = rendered
    return web.Response(
        body=data,
        content_type=mime,
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@routes.post("/api/cameras/{id}/overlay/preview")
async def preview_camera_overlay(request):
    app = request.app
    cam = app["store"].get(request.match_info["id"])
    if not cam:
        raise web.HTTPNotFound(text="Camera not found.")

    try:
        body = await request.json()
    except Exception:
        body = {}

    base_ovl = cam.get("overlay") or {
        "enabled": True,
        "filename": "Custom Text Overlay",
        "file_path": "",
        "type": "custom",
        "opacity": 1.0,
        "text_values": {},
        "text_elements": [],
        "element_styles": {},
        "custom_texts": [],
    }

    ovl = dict(base_ovl)
    if "text_values" in body:
        ovl["text_values"] = body["text_values"]
    if "element_styles" in body:
        ovl["element_styles"] = body["element_styles"]
    if "custom_texts" in body:
        ovl["custom_texts"] = body["custom_texts"]
    if "opacity" in body:
        try:
            ovl["opacity"] = float(body["opacity"])
        except Exception:
            pass

    rendered = await asyncio.to_thread(overlay_manager.render_overlay, ovl, OVERLAYS_DIR, TEMPLATES_DIR)
    if not rendered:
        raise web.HTTPNotFound(text="Overlay could not be rendered.")

    data, mime = rendered
    return web.Response(
        body=data,
        content_type=mime,
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@routes.get("/api/ws")
async def ws_proxy(request):
    """Proxy the browser's player WebSocket to go2rtc for a known stream name only."""
    if not check_ws_origin(request):
        raise web.HTTPForbidden(text="Cross-origin WebSocket connection forbidden.")

    app = request.app
    src = request.query.get("src", "")
    valid = {n for c in app["store"].cameras for n in stream_names(c).values()}
    if src not in valid:
        raise web.HTTPNotFound(text="Unknown stream.")

    session = app["go2rtc"].session
    if not session or session.closed:
        raise web.HTTPServiceUnavailable(text="Video relay is initializing.")

    client = web.WebSocketResponse(max_msg_size=0, heartbeat=20)
    await client.prepare(request)
    try:
        async with session.ws_connect(f"{GO2RTC_API}/api/ws", params={"src": src},
                                      max_msg_size=0) as upstream:
            async def pump(a, b):
                try:
                    async for msg in a:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            await b.send_str(msg.data)
                        elif msg.type == aiohttp.WSMsgType.BINARY:
                            await b.send_bytes(msg.data)
                        else:
                            break
                finally:
                    try:
                        await b.close()
                    except Exception:
                        pass

            t1 = asyncio.create_task(pump(client, upstream))
            t2 = asyncio.create_task(pump(upstream, client))
            done, pending = await asyncio.wait({t1, t2}, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            for t in done:
                if not t.cancelled():
                    t.exception()
    except (aiohttp.ClientError, ConnectionResetError) as e:
        log.debug("ws proxy closed: %s", e)
    finally:
        await client.close()
    return client


# --------------------------------------------------------------------------- virtual camera (Zoom / Teams / OBS)

@routes.get("/api/vcam/status")
async def vcam_status(request):
    vcam: virtual_cam.VirtualCameraOutput = request.app["vcam"]
    return web.json_response(vcam.status())


@routes.post("/api/vcam/start")
async def vcam_start(request):
    vcam: virtual_cam.VirtualCameraOutput = request.app["vcam"]
    try:
        body = await request.json()
    except Exception:
        body = {}
    cam_name = str(body.get("camera_name", "")).strip()
    status = await asyncio.to_thread(vcam.start, cam_name)
    return web.json_response(status)


@routes.post("/api/vcam/stop")
async def vcam_stop(request):
    vcam: virtual_cam.VirtualCameraOutput = request.app["vcam"]
    # Revert to standby screen instead of killing DirectShow feed,
    # so Zoom / Teams keeps the camera connection alive and healthy.
    vcam.reset_to_standby()
    return web.json_response(vcam.status())


@routes.get("/api/vcam/ws")
async def vcam_ws(request):
    """Receive live video frames from Dual Monitor / Main UI and push to Virtual Camera."""
    if not check_ws_origin(request):
        raise web.HTTPForbidden(text="Cross-origin WebSocket connection forbidden.")

    vcam: virtual_cam.VirtualCameraOutput = request.app["vcam"]
    ws = web.WebSocketResponse(max_msg_size=4 * 1024 * 1024, heartbeat=20)
    await ws.prepare(request)

    if not vcam.active:
        await asyncio.to_thread(vcam.start)
    await ws.send_json({"type": "status", **vcam.status()})

    try:
        async for msg in ws:
            if msg.type == aiohttp.WSMsgType.BINARY:
                vcam.push_jpeg_frame(msg.data)
            elif msg.type == aiohttp.WSMsgType.TEXT:
                try:
                    data = json.loads(msg.data)
                    if data.get("type") == "camera":
                        vcam.set_camera_title(str(data.get("name", "")))
                except Exception:
                    pass
            else:
                break
    except (aiohttp.ClientError, ConnectionResetError):
        pass
    finally:
        await ws.close()
        vcam.reset_to_standby()
    return ws


# --------------------------------------------------------------------------- status monitor

async def resolve_auth_result(cam: dict, pwd: str, rtsp_res: dict) -> dict:
    """Allow cameras whose credentials verify over ONVIF or sub-stream instead of blocking on RTSP 401."""
    username = cam.get("username", "")
    onvif_port = int(cam.get("onvif_port", 2020) or 2020)

    if username and pwd:
        try:
            if await onvif_ptz.verify_credentials(cam["host"], username, pwd, onvif_port):
                return {"status": "online", "message": "Connected · ONVIF credentials verified"}
        except Exception:
            pass

    if cam.get("sub_path"):
        sub_res = await rtsp_probe.probe(cam["host"], cam["port"], cam["sub_path"], username, pwd)
        if sub_res.get("status") == "online":
            return sub_res

    return {
        "status": "auth",
        "message": rtsp_res.get("message", "Wrong username or password."),
    }


async def refresh_status(app, cam: dict, full: bool = False):
    status = app["status"]
    if has_unreadable_password(cam):
        status[cam["id"]] = {
            "status": "auth",
            "message": "Saved password could not be decrypted on this PC — click Edit to re-enter it or Reset.",
        }
        return
    prev = status.get(cam["id"], {}).get("status")
    if not full:
        alive = await rtsp_probe.tcp_alive(cam["host"], cam["port"])
        if alive and prev == "online":
            return  # keep online result; re-probe if auth/error so corrected passwords take effect
        if not alive:
            status[cam["id"]] = {"status": "offline", "message": f"{cam['host']} is not reachable."}
            return
    pwd = secret_store.decrypt(cam.get("password", ""))
    res = await rtsp_probe.probe(cam["host"], cam["port"], cam["main_path"], cam["username"], pwd)
    if res.get("status") == "auth":
        res = await resolve_auth_result(cam, pwd, res)
    status[cam["id"]] = res


def launch_browser(url: str):
    if sys.platform == "win32" and hasattr(os, "startfile"):
        try:
            os.startfile(url)
            return True
        except Exception:
            pass
    try:
        import webbrowser
        return webbrowser.open(url)
    except Exception:
        return False


async def open_browser(url: str, delay: float = 0.8):
    await asyncio.sleep(delay)
    launch_browser(url)


async def status_loop(app):
    cycle = 0
    while True:
        # Watchdog: restart go2rtc if it died unexpectedly
        go2rtc = app.get("go2rtc")
        if go2rtc and go2rtc.proc and go2rtc.proc.poll() is not None:
            log.warning("go2rtc process terminated (code %s); auto-restarting...", go2rtc.proc.poll())
            try:
                await go2rtc.start(app["store"])
            except Exception as e:
                log.error("Failed to auto-restart go2rtc: %s", e)

        cycle += 1
        # Periodically force full verification (every ~3 min) so dead streams or credential changes are detected
        force_full = (cycle % 12 == 0)
        cams = list(app["store"].cameras)
        await asyncio.gather(*(refresh_status(app, c, full=force_full) for c in cams), return_exceptions=True)
        await asyncio.sleep(STATUS_INTERVAL)


async def on_startup(app):
    OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
    await app["go2rtc"].start(app["store"])
    app["metrics"].start()
    app["status_task"] = asyncio.create_task(status_loop(app))
    # Auto-start Virtual Camera output so Zoom / Teams can detect and select it immediately
    asyncio.create_task(asyncio.to_thread(app["vcam"].start))
    if not os.environ.get("CAMVIEWER_NO_BROWSER"):
        asyncio.create_task(open_browser(f"http://localhost:{PORT}"))


async def on_cleanup(app):
    app["status_task"].cancel()
    app["metrics"].stop()
    await asyncio.to_thread(app["vcam"].stop)
    await asyncio.to_thread(virtual_cam.restore_virtual_camera_registered)
    await app["go2rtc"].stop()


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    if request.path.startswith("/api/") or request.path.endswith((".js", ".css", ".html", "/")):
        resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        resp.headers["Pragma"] = "no-cache"
        resp.headers["Expires"] = "0"
    return resp


def create_app() -> web.Application:
    app = web.Application(middlewares=[no_cache])
    app["store"] = CameraStore(CAMERAS_FILE)
    app["status"] = {}
    app["go2rtc"] = Go2rtc()
    app["vcam"] = virtual_cam.VirtualCameraOutput()
    app["metrics"] = system_metrics.SystemMetricsCollector(DATA_DIR)
    app.add_routes(routes)
    app.router.add_static("/", WEB_DIR)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    return app


def inspect_running_instance(port: int) -> dict | None:
    """Return {'version': str|None, 'pid': int|None} if CamViewer is listening on port, else None."""
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/cameras", timeout=0.8) as resp:
            if resp.status != 200:
                return None
            data = json.loads(resp.read().decode())
            if not (isinstance(data, dict) and "cameras" in data and "presets" in data):
                return None
    except Exception:
        return None

    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/version", timeout=0.8) as resp:
            if resp.status == 200:
                vdata = json.loads(resp.read().decode())
                if isinstance(vdata, dict):
                    return {"version": vdata.get("version"), "pid": vdata.get("pid")}
    except Exception:
        pass
    return {"version": None, "pid": None}


def _find_listening_pids_win32(ports: list[int]) -> set[int]:
    """Find Windows PIDs listening on any of the given TCP ports via netstat."""
    pids: set[int] = set()
    if sys.platform != "win32":
        return pids
    try:
        out = subprocess.check_output(
            ["netstat", "-ano", "-p", "TCP"],
            text=True,
            stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        port_strs = {f":{p}" for p in ports}
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 5 and parts[0] == "TCP" and parts[3] == "LISTENING":
                local_addr = parts[1]
                if any(local_addr.endswith(ps) for ps in port_strs):
                    try:
                        pid = int(parts[4])
                        if pid > 0 and pid != os.getpid():
                            pids.add(pid)
                    except ValueError:
                        pass
    except Exception:
        pass
    return pids


def _is_port_free(port: int) -> bool:
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((HOST, port))
            return True
        except OSError:
            return False


def stop_old_instance(port: int, running_info: dict) -> bool:
    """Terminate an older running CamViewer instance (and its go2rtc child) so this version can take over."""
    pids: set[int] = set()
    known_pid = running_info.get("pid")
    if isinstance(known_pid, int) and known_pid > 0 and known_pid != os.getpid():
        pids.add(known_pid)

    pids |= _find_listening_pids_win32([port, 1984])

    if sys.platform == "win32":
        for pid in pids:
            try:
                subprocess.run(
                    ["taskkill", "/PID", str(pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                    timeout=5,
                )
            except Exception:
                pass
    else:
        import signal
        for pid in pids:
            try:
                os.kill(pid, signal.SIGTERM)
            except Exception:
                pass

    deadline = time.monotonic() + 4.0
    while time.monotonic() < deadline:
        if _is_port_free(port) and _is_port_free(1984):
            return True
        time.sleep(0.2)
    return _is_port_free(port)


def find_available_port(start_port: int, max_tries: int = 10) -> int:
    import socket
    for p in range(start_port, start_port + max_tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((HOST, p))
                return p
            except OSError:
                continue
    return start_port


if __name__ == "__main__":
    import time
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    setup_windows_job_cleanup()

    # Check if CamViewer is already running on PORT
    running = inspect_running_instance(PORT)
    if running is not None:
        running_ver = running.get("version")
        if running_ver == APP_VERSION:
            print(f"\n  ========================================================")
            print(f"   CamViewer v{APP_VERSION} is already active on http://localhost:{PORT}!")
            print(f"   Opening your browser now...")
            print(f"  ========================================================\n")
            launch_browser(f"http://localhost:{PORT}")
            time.sleep(1.5)
            sys.exit(0)
        else:
            old_label = f"v{running_ver}" if running_ver else "older version"
            print(f"\n  [!] Detected {old_label} running on port {PORT}.")
            print(f"  [*] Stopping old CamViewer instance to launch v{APP_VERSION}...")
            if stop_old_instance(PORT, running):
                print(f"  [+] Old instance stopped. Starting CamViewer v{APP_VERSION}...\n")
            else:
                log.warning("Could not free port %d from old instance; will pick next available port.", PORT)

    # Check port availability; if 8080 is used by another app, find next free port
    chosen_port = find_available_port(PORT)
    if chosen_port != PORT:
        log.warning("Port %d in use; switching to port %d", PORT, chosen_port)
        PORT = chosen_port

    print(f"""
  ======================================================
     ____                 __     ___
    / ___|__ _ _ __ ___   \\ \\   / (_) _____      _____ _ __
   | |   / _` | '_ ` _ \\   \\ \\ / /| |/ _ \\ \\ /\\ / / _ \\ '__|
   | |__| (_| | | | | | |   \\ V / | |  __/\\ V  V /  __/ |
    \\____\\__,_|_| |_| |_|    \\_/  |_|\\___| \\_/\\_/ \\___|_|

     CamViewer v.{APP_VERSION} — CCTV Camera Network Streamer
     Local Web UI : http://localhost:{PORT}
  ======================================================

  [+] Streaming engine initializing...
  [+] Opening browser automatically...
  
  (Keep this window open while watching cameras. Press Ctrl+C to stop.)
""")

    try:
        web.run_app(create_app(), host=HOST, port=PORT, print=None)
    except Exception as e:
        print(f"\n[ERROR] CamViewer failed to start: {e}\n")
        import traceback
        traceback.print_exc()
        input("\nPress Enter to exit...")
