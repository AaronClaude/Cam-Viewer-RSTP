"""Virtual Camera output for CamViewer (Zoom / Teams / Meet / OBS integration).

- Automatically registers "CamViewer" in the current user's DirectShow
  Video Input Device category (overriding the OBS Virtual Camera filter name in HKCU)
  so Zoom, Teams, Meet, and browsers show "CamViewer" in their camera source list
  without requiring Admin rights.
- Runs a background thread that feeds 1280x720 @ 30fps frames to pyvirtualcam,
  repeating the latest CCTV frame smoothly or displaying a clean standby card while connecting.
"""
import io
import logging
import sys
import threading
import time
import numpy as np
from PIL import Image, ImageDraw, ImageFont

log = logging.getLogger("camviewer")

VCAM_WIDTH = 1280
VCAM_HEIGHT = 720
VCAM_FPS = 30

OBS_CLSID = "{A3FCE0F5-3493-419F-958A-ABA1250EC20B}"
OBS_INSTANCE_KEY = (
    r"SOFTWARE\Classes\CLSID\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\Instance"
    r"\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}"
)
LEGACY_INSTANCE_KEY = (
    r"SOFTWARE\Classes\CLSID\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\Instance"
    r"\{A3FCE0F5-3493-419F-958A-ABA1250EC20C}"
)


def ensure_virtual_camera_registered() -> str:
    """Register 'CamViewer' in HKCU DirectShow Video Capture category if OBS Virtual Camera is present."""
    if sys.platform != "win32":
        return "CamViewer"
    try:
        import winreg
        registered = False
        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            # Clean up legacy test key if present
            try:
                winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, LEGACY_INSTANCE_KEY, view, 0)
            except OSError:
                pass

            try:
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, OBS_INSTANCE_KEY, 0, winreg.KEY_READ | view) as src:
                    clsid, _ = winreg.QueryValueEx(src, "CLSID")
                    fdata, ftype = winreg.QueryValueEx(src, "FilterData")
                with winreg.CreateKeyEx(
                    winreg.HKEY_CURRENT_USER, OBS_INSTANCE_KEY, 0, winreg.KEY_WRITE | view
                ) as dst:
                    winreg.SetValueEx(dst, "CLSID", 0, winreg.REG_SZ, clsid)
                    winreg.SetValueEx(dst, "FriendlyName", 0, winreg.REG_SZ, "CamViewer")
                    winreg.SetValueEx(dst, "FilterData", 0, ftype, fdata)
                registered = True
            except OSError as e:
                log.debug("View %s register failed: %s", view, e)
                continue
        if registered:
            return "CamViewer"
    except Exception as e:
        log.debug("Could not register CamViewer alias: %s", e)
    return "CamViewer"


def _make_standby_frame(title: str = "CamViewer", subtitle: str = "Waiting for CCTV video stream...") -> np.ndarray:
    """Create a 1280x720 RGB numpy array standby screen."""
    img = Image.new("RGB", (VCAM_WIDTH, VCAM_HEIGHT), (11, 15, 23))
    draw = ImageDraw.Draw(img)

    cx, cy = VCAM_WIDTH // 2, VCAM_HEIGHT // 2 - 30
    draw.ellipse([cx - 56, cy - 56, cx + 56, cy + 56], fill=(18, 26, 39), outline=(34, 211, 238), width=3)
    draw.ellipse([cx - 22, cy - 22, cx + 22, cy + 22], fill=(34, 211, 238))

    try:
        font_lg = ImageFont.truetype("segoeui.ttf", 32)
        font_sm = ImageFont.truetype("segoeui.ttf", 20)
    except Exception:
        font_lg = ImageFont.load_default()
        font_sm = ImageFont.load_default()

    tb1 = draw.textbbox((0, 0), title, font=font_lg)
    w1 = tb1[2] - tb1[0]
    draw.text(((VCAM_WIDTH - w1) // 2, cy + 80), title, fill=(230, 237, 246), font=font_lg)

    tb2 = draw.textbbox((0, 0), subtitle, font=font_sm)
    w2 = tb2[2] - tb2[0]
    draw.text(((VCAM_WIDTH - w2) // 2, cy + 126), subtitle, fill=(138, 151, 171), font=font_sm)

    return np.asarray(img, dtype=np.uint8)


class VirtualCameraOutput:
    def __init__(self):
        self.device_name = ensure_virtual_camera_registered()
        self.active = False
        self.error: str | None = None
        self.camera_title: str = "CamViewer"
        self._lock = threading.Lock()
        self._latest_frame: np.ndarray = _make_standby_frame()
        self._last_frame_ts: float = 0.0
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self, camera_name: str = "") -> dict:
        if camera_name:
            self.camera_title = camera_name
        if self.active and self._thread and self._thread.is_alive():
            return self.status()

        self.error = None
        self._stop_event.clear()
        with self._lock:
            if self._last_frame_ts == 0.0:
                self._latest_frame = _make_standby_frame(
                    f"CamViewer — {self.camera_title}", "Connecting live CCTV feed for Zoom..."
                )

        ready_event = threading.Event()
        self._thread = threading.Thread(target=self._run_loop, args=(ready_event,), daemon=True)
        self._thread.start()
        ready_event.wait(timeout=3.0)
        return self.status()

    def stop(self) -> dict:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        self.active = False
        self._last_frame_ts = 0.0
        return self.status()

    def update_jpeg_frame(self, jpeg_bytes: bytes):
        """Decode a JPEG frame from the Dual Monitor canvas and store it as the latest RGB frame."""
        try:
            with Image.open(io.BytesIO(jpeg_bytes)) as im:
                rgb = im.convert("RGB")
                if rgb.size != (VCAM_WIDTH, VCAM_HEIGHT):
                    rgb = rgb.resize((VCAM_WIDTH, VCAM_HEIGHT), Image.Resampling.BILINEAR)
                arr = np.asarray(rgb, dtype=np.uint8)
            with self._lock:
                self._latest_frame = arr
                self._last_frame_ts = time.monotonic()
        except Exception as e:
            log.debug("Failed to decode virtual camera frame: %s", e)

    def set_camera_title(self, camera_name: str):
        self.camera_title = camera_name or "CamViewer Camera"
        with self._lock:
            if time.monotonic() - self._last_frame_ts > 2.5:
                self._latest_frame = _make_standby_frame(
                    f"CamViewer — {self.camera_title}", "Switching CCTV stream..."
                )

    def status(self) -> dict:
        return {
            "active": self.active,
            "device": self.device_name,
            "error": self.error,
            "width": VCAM_WIDTH,
            "height": VCAM_HEIGHT,
            "fps": VCAM_FPS,
        }

    def _run_loop(self, ready_event: threading.Event):
        try:
            import pyvirtualcam
            with pyvirtualcam.Camera(
                width=VCAM_WIDTH, height=VCAM_HEIGHT, fps=VCAM_FPS, fmt=pyvirtualcam.PixelFormat.RGB
            ) as cam:
                self.active = True
                log.info("Virtual Camera started (%s, %dx%d @ %dfps)", self.device_name, VCAM_WIDTH, VCAM_HEIGHT, VCAM_FPS)
                ready_event.set()
                while not self._stop_event.is_set():
                    with self._lock:
                        frame = self._latest_frame
                    cam.send(frame)
                    cam.sleep_until_next_frame()
        except Exception as e:
            self.error = str(e)
            log.warning("Virtual Camera unavailable: %s", e)
        finally:
            self.active = False
            ready_event.set()
            log.info("Virtual Camera stopped")

