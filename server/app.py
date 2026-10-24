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
import subprocess
import sys
import uuid
from pathlib import Path

import aiohttp
from aiohttp import web

import onvif_ptz
import rtsp_probe
import secret_store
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

HOST = os.environ.get("CAMVIEWER_HOST", "127.0.0.1")
PORT = int(os.environ.get("CAMVIEWER_PORT", "8080"))
GO2RTC_API = "http://127.0.0.1:1984"
WEBRTC_PORT = 8555
STATUS_INTERVAL = 15  # seconds between liveness checks

# Default RTSP paths for common brands: (main/HD stream, sub/SD stream)
BRAND_PRESETS = {
    "tapo": ("stream1", "stream2"),
    "hikvision": ("Streaming/Channels/101", "Streaming/Channels/102"),
    "dahua": ("cam/realmonitor?channel=1&subtype=0", "cam/realmonitor?channel=1&subtype=1"),
    "reolink": ("h264Preview_01_main", "h264Preview_01_sub"),
    "custom": ("", ""),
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
        tmp.replace(self.path)

    def get(self, cam_id: str) -> dict | None:
        return next((c for c in self.cameras if c["id"] == cam_id), None)


def stream_names(cam: dict) -> dict:
    names = {"hd": f"cam_{cam['id']}_hd"}
    if cam.get("sub_path"):
        names["sd"] = f"cam_{cam['id']}_sd"
    return names


def stream_sources(cam: dict) -> dict:
    """Map go2rtc stream name -> RTSP source URL (with credentials)."""
    pwd = secret_store.decrypt(cam.get("password", ""))
    out = {}
    names = stream_names(cam)
    out[names["hd"]] = rtsp_probe.build_url(cam["host"], cam["port"], cam["main_path"], cam["username"], pwd)
    if "sd" in names:
        out[names["sd"]] = rtsp_probe.build_url(cam["host"], cam["port"], cam["sub_path"], cam["username"], pwd)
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
        "username": cam.get("username", ""),
        "has_password": bool(secret_store.decrypt(cam.get("password", ""))),
        "main_path": cam["main_path"],
        "sub_path": cam.get("sub_path", ""),
        "streams": stream_names(cam),
        "status": status.get(cam["id"], {"status": "unknown", "message": "Checking…"}),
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

        # Clean up any lingering orphaned go2rtc processes holding ports 1984/8555
        if sys.platform == "win32":
            try:
                subprocess.run(["taskkill", "/F", "/T", "/IM", "go2rtc.exe"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            except Exception:
                pass
            await asyncio.sleep(0.3)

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
        # Use PATCH /api/streams to add/update dynamic streams without YAML body errors
        async with self.session.patch(f"{GO2RTC_API}/api/streams", params={"name": name, "src": src}) as r:
            if r.status >= 400:
                log.warning("go2rtc PUT %s failed: %s", name, await r.text())

    async def delete_stream(self, name: str):
        async with self.session.delete(f"{GO2RTC_API}/api/streams", params={"src": name}) as r:
            pass


# --------------------------------------------------------------------------- helpers

IP_RE = re.compile(r"^[A-Za-z0-9.\-]+$")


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
    main_default, sub_default = BRAND_PRESETS[brand]
    main_path = str(body.get("main_path") or main_default).strip().lstrip("/")
    sub_path = str(body.get("sub_path") if body.get("sub_path") is not None else sub_default).strip().lstrip("/")
    if not main_path:
        raise web.HTTPBadRequest(text="Stream path is required.")

    # On edit, an empty password field means "keep the saved one" unless clear_password is set.
    # Trim leading/trailing whitespace to avoid accidental spaces from copy-paste
    password = str(body.get("password") or "").strip()
    if not password and existing and not body.get("clear_password"):
        enc = existing.get("password", "")
    else:
        enc = secret_store.encrypt(password)

    onvif_port = int(body.get("onvif_port") or (existing.get("onvif_port") if existing else 2020) or 2020)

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


@routes.get("/api/cameras")
async def list_cameras(request):
    app = request.app
    return web.json_response({
        "cameras": [public_camera(c, app["status"]) for c in app["store"].cameras],
        "presets": {k: {"main": v[0], "sub": v[1]} for k, v in BRAND_PRESETS.items()},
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
    for name in stream_names(old).values():
        await app["go2rtc"].delete_stream(name)
    store.cameras[store.cameras.index(old)] = cam
    store.save()
    for name, src in stream_sources(cam).items():
        await app["go2rtc"].put_stream(name, src)
    await refresh_status(app, cam, full=True)
    return web.json_response(public_camera(cam, app["status"]))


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
    return web.json_response({"ok": True})


@routes.post("/api/cameras/reorder")
async def reorder_cameras(request):
    store: CameraStore = request.app["store"]
    order = (await request.json()).get("order", [])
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
    pwd = secret_store.decrypt(cam["password"])
    result = await rtsp_probe.probe(cam["host"], cam["port"], cam["main_path"], cam["username"], pwd)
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

    dx, dy = 0.0, 0.0
    if direction == "up":
        dy = -1.0
    elif direction == "down":
        dy = 1.0
    elif direction == "left":
        dx = -1.0
    elif direction == "right":
        dx = 1.0

    ok = False
    if action == "stop":
        ok = await onvif_ptz.stop(host, user, pwd, onvif_port)
    elif action == "move":
        ok = await onvif_ptz.continuous_move(host, user, pwd, dx * speed, dy * speed, onvif_port)
    elif action == "step":
        ok = await onvif_ptz.relative_move(host, user, pwd, dx * step_val, dy * step_val, onvif_port)

    return web.json_response({"ok": ok})


@routes.get("/api/ws")
async def ws_proxy(request):
    """Proxy the browser's player WebSocket to go2rtc for a known stream name only."""
    app = request.app
    src = request.query.get("src", "")
    valid = {n for c in app["store"].cameras for n in stream_names(c).values()}
    if src not in valid:
        raise web.HTTPNotFound(text="Unknown stream.")

    client = web.WebSocketResponse(max_msg_size=0, heartbeat=20)
    await client.prepare(request)
    try:
        async with app["go2rtc"].session.ws_connect(f"{GO2RTC_API}/api/ws", params={"src": src},
                                                    max_msg_size=0) as upstream:
            async def pump(a, b):
                async for msg in a:
                    if msg.type == aiohttp.WSMsgType.TEXT:
                        await b.send_str(msg.data)
                    elif msg.type == aiohttp.WSMsgType.BINARY:
                        await b.send_bytes(msg.data)
                    else:
                        break
                await b.close()

            t1 = asyncio.create_task(pump(client, upstream))
            t2 = asyncio.create_task(pump(upstream, client))
            done, pending = await asyncio.wait({t1, t2}, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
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
    vcam: virtual_cam.VirtualCameraOutput = request.app["vcam"]
    ws = web.WebSocketResponse(max_msg_size=4 * 1024 * 1024, heartbeat=20)
    await ws.prepare(request)

    if not vcam.active:
        await asyncio.to_thread(vcam.start)
    await ws.send_json({"type": "status", **vcam.status()})

    try:
        async for msg in ws:
            if msg.type == aiohttp.WSMsgType.BINARY:
                vcam.update_jpeg_frame(msg.data)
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
    return ws


# --------------------------------------------------------------------------- status monitor

async def refresh_status(app, cam: dict, full: bool = False):
    status = app["status"]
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
    if cam.get("password") and not pwd and res.get("status") == "auth":
        res["message"] = "Saved password could not be decrypted on this PC — please re-enter it."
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
    while True:
        # Watchdog: restart go2rtc if it died unexpectedly
        go2rtc = app.get("go2rtc")
        if go2rtc and go2rtc.proc and go2rtc.proc.poll() is not None:
            log.warning("go2rtc process terminated (code %s); auto-restarting...", go2rtc.proc.poll())
            try:
                await go2rtc.start(app["store"])
            except Exception as e:
                log.error("Failed to auto-restart go2rtc: %s", e)

        cams = list(app["store"].cameras)
        await asyncio.gather(*(refresh_status(app, c) for c in cams), return_exceptions=True)
        await asyncio.sleep(STATUS_INTERVAL)


async def on_startup(app):
    await app["go2rtc"].start(app["store"])
    app["status_task"] = asyncio.create_task(status_loop(app))
    # Auto-start Virtual Camera output so Zoom / Teams can detect and select it immediately
    asyncio.create_task(asyncio.to_thread(app["vcam"].start))
    if not os.environ.get("CAMVIEWER_NO_BROWSER"):
        asyncio.create_task(open_browser(f"http://localhost:{PORT}"))


async def on_cleanup(app):
    app["status_task"].cancel()
    await asyncio.to_thread(app["vcam"].stop)
    await app["go2rtc"].stop()


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    if request.path.startswith("/api/") or request.path.endswith((".js", ".css", ".html", "/")):
        resp.headers["Cache-Control"] = "no-store"
    return resp


def create_app() -> web.Application:
    app = web.Application(middlewares=[no_cache])
    app["store"] = CameraStore(CAMERAS_FILE)
    app["status"] = {}
    app["go2rtc"] = Go2rtc()
    app["vcam"] = virtual_cam.VirtualCameraOutput()
    app.add_routes(routes)
    app.router.add_static("/", WEB_DIR)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    return app


def check_already_running(port: int) -> bool:
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/cameras", timeout=0.8) as resp:
            if resp.status == 200:
                return True
    except Exception:
        pass
    return False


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

    # If CamViewer is already running, open the browser and exit cleanly
    if check_already_running(PORT):
        print(f"\n  ========================================================")
        print(f"   CamViewer is already active on http://localhost:{PORT}!")
        print(f"   Opening your browser now...")
        print(f"  ========================================================\n")
        launch_browser(f"http://localhost:{PORT}")
        time.sleep(1.5)
        sys.exit(0)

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

     CamViewer v.1.1 — CCTV Camera Network Streamer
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
