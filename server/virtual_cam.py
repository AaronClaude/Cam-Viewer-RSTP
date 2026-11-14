"""Virtual Camera output for CamViewer (Zoom / Teams / Meet / OBS integration).

- Automatically registers "CamViewer" in the DirectShow Video Input Device category
  (overriding the OBS Virtual Camera filter name in HKCU and HKLM where permitted)
  so Zoom, Teams, Meet, and browsers show "CamViewer" in their camera source list.
- Runs a background thread that continuously feeds 1280x720 @ 30fps frames to pyvirtualcam,
  ensuring the DirectShow output pin is always active, valid, and selectable in Zoom.
- Feeds live CCTV frames when Dual Monitor is open, and seamlessly displays a crisp branded
  standby screen when idle so Zoom never drops or disables the camera source.
"""
import atexit
import io
import logging
import queue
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
    rf"\{OBS_CLSID}"
)
LEGACY_INSTANCE_KEY = (
    r"SOFTWARE\Classes\CLSID\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\Instance"
    r"\{A3FCE0F5-3493-419F-958A-ABA1250EC20C}"
)


def ensure_virtual_camera_registered() -> str:
    """Register temporary 'CamViewer' alias in HKCU if OBS Virtual Camera is installed."""
    if sys.platform != "win32":
        return "CamViewer"
    try:
        import winreg
        clsid_key_path = rf"SOFTWARE\Classes\CLSID\{OBS_CLSID}"
        found_hklm = False

        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            # Clean up legacy test key if present
            try:
                winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, LEGACY_INSTANCE_KEY, view, 0)
            except OSError:
                pass

            # Only proceed if OBS Virtual Camera is actually installed in HKLM
            clsid = OBS_CLSID
            fdata = None
            ftype = winreg.REG_BINARY
            try:
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, OBS_INSTANCE_KEY, 0, winreg.KEY_READ | view) as src:
                    clsid, _ = winreg.QueryValueEx(src, "CLSID")
                    fdata, ftype = winreg.QueryValueEx(src, "FilterData")
                    found_hklm = True
            except OSError:
                continue

            if found_hklm:
                # 1. Register temporary alias under HKCU DirectShow Video Input Device Category
                try:
                    with winreg.CreateKeyEx(
                        winreg.HKEY_CURRENT_USER, OBS_INSTANCE_KEY, 0, winreg.KEY_WRITE | view
                    ) as dst:
                        winreg.SetValueEx(dst, "CLSID", 0, winreg.REG_SZ, clsid)
                        winreg.SetValueEx(dst, "FriendlyName", 0, winreg.REG_SZ, "CamViewer")
                        if fdata is not None:
                            winreg.SetValueEx(dst, "FilterData", 0, ftype, fdata)
                except OSError as e:
                    log.debug("HKCU view %s instance register failed: %s", view, e)

                # 2. Register FriendlyName under HKCU CLSID root
                try:
                    with winreg.CreateKeyEx(
                        winreg.HKEY_CURRENT_USER, clsid_key_path, 0, winreg.KEY_WRITE | view
                    ) as dst_clsid:
                        winreg.SetValueEx(dst_clsid, "", 0, winreg.REG_SZ, "CamViewer")
                except OSError as e:
                    log.debug("HKCU view %s clsid register failed: %s", view, e)

        # Broadcast WM_DEVICECHANGE so running apps (Zoom, Teams, Meet) reload camera lists
        if found_hklm:
            try:
                import ctypes
                HWND_BROADCAST = 0xFFFF
                WM_DEVICECHANGE = 0x0219
                DBT_DEVNODES_CHANGED = 0x0007
                ctypes.windll.user32.SendMessageTimeoutW(
                    HWND_BROADCAST, WM_DEVICECHANGE, DBT_DEVNODES_CHANGED, 0, 2, 500, ctypes.byref(ctypes.c_ulong())
                )
            except Exception:
                pass
            return "CamViewer"
    except Exception as e:
        log.debug("Could not register CamViewer alias: %s", e)
    return "OBS Virtual Camera"


def restore_virtual_camera_registered():
    """Clean up HKCU override on exit so the original OBS Virtual Camera name is restored."""
    if sys.platform != "win32":
        return
    try:
        import winreg
        clsid_key_path = rf"SOFTWARE\Classes\CLSID\{OBS_CLSID}"
        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            try:
                winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, OBS_INSTANCE_KEY, view, 0)
            except OSError:
                pass
            try:
                winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, clsid_key_path, view, 0)
            except OSError:
                pass
            try:
                winreg.DeleteKeyEx(winreg.HKEY_CURRENT_USER, LEGACY_INSTANCE_KEY, view, 0)
            except OSError:
                pass

        try:
            import ctypes
            HWND_BROADCAST = 0xFFFF
            WM_DEVICECHANGE = 0x0219
            DBT_DEVNODES_CHANGED = 0x0007
            ctypes.windll.user32.SendMessageTimeoutW(
                HWND_BROADCAST, WM_DEVICECHANGE, DBT_DEVNODES_CHANGED, 0, 2, 500, ctypes.byref(ctypes.c_ulong())
            )
        except Exception:
            pass
    except Exception as e:
        log.debug("Could not restore virtual camera registry: %s", e)


if sys.platform == "win32":
    atexit.register(restore_virtual_camera_registered)


def _make_standby_frame(
    title: str = "CamViewer",
    subtitle: str = "Live CCTV Output",
    hint: str = "Open Dual Monitor in CamViewer to stream CCTV video feed",
) -> np.ndarray:
    """Create a 1280x720 RGB numpy array standby screen."""
    img = Image.new("RGB", (VCAM_WIDTH, VCAM_HEIGHT), (11, 15, 23))
    draw = ImageDraw.Draw(img)

    cx, cy = VCAM_WIDTH // 2, VCAM_HEIGHT // 2 - 35
    draw.ellipse([cx - 56, cy - 56, cx + 56, cy + 56], fill=(18, 26, 39), outline=(34, 211, 238), width=3)
    draw.ellipse([cx - 24, cy - 24, cx + 24, cy + 24], fill=(34, 211, 238))
    draw.ellipse([cx - 12, cy - 12, cx - 4, cy - 4], fill=(255, 255, 255))

    try:
        font_lg = ImageFont.truetype("segoeui.ttf", 34)
        font_sm = ImageFont.truetype("segoeui.ttf", 20)
        font_sub = ImageFont.truetype("segoeui.ttf", 16)
    except Exception:
        font_lg = ImageFont.load_default()
        font_sm = ImageFont.load_default()
        font_sub = ImageFont.load_default()

    tb1 = draw.textbbox((0, 0), title, font=font_lg)
    w1 = tb1[2] - tb1[0]
    draw.text(((VCAM_WIDTH - w1) // 2, cy + 75), title, fill=(230, 237, 246), font=font_lg)

    tb2 = draw.textbbox((0, 0), subtitle, font=font_sm)
    w2 = tb2[2] - tb2[0]
    draw.text(((VCAM_WIDTH - w2) // 2, cy + 125), subtitle, fill=(34, 211, 238), font=font_sm)

    if hint:
        tb3 = draw.textbbox((0, 0), hint, font=font_sub)
        w3 = tb3[2] - tb3[0]
        draw.text(((VCAM_WIDTH - w3) // 2, cy + 165), hint, fill=(138, 151, 171), font=font_sub)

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
        self._decode_thread: threading.Thread | None = None
        self._queue: queue.Queue = queue.Queue(maxsize=1)

    def start(self, camera_name: str = "") -> dict:
        """Start the background streaming and decode threads if not running."""
        if camera_name:
            self.camera_title = camera_name
        if self.active and self._thread and self._thread.is_alive():
            return self.status()

        self.error = None
        self._stop_event.clear()
        with self._lock:
            if self._last_frame_ts == 0.0:
                self._latest_frame = _make_standby_frame(
                    f"CamViewer — {self.camera_title}" if self.camera_title != "CamViewer" else "CamViewer",
                    "Virtual Camera Active for Zoom",
                    "Open Dual Monitor in CamViewer to stream live video",
                )

        if not self._decode_thread or not self._decode_thread.is_alive():
            self._decode_thread = threading.Thread(target=self._decode_loop, daemon=True)
            self._decode_thread.start()

        ready_event = threading.Event()
        self._thread = threading.Thread(target=self._run_loop, args=(ready_event,), daemon=True)
        self._thread.start()
        ready_event.wait(timeout=3.0)
        return self.status()

    def stop(self) -> dict:
        """Completely terminate the virtual camera loop (called on application exit)."""
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        if self._decode_thread and self._decode_thread.is_alive():
            self._decode_thread.join(timeout=1.0)
        self.active = False
        self._last_frame_ts = 0.0
        return self.status()

    def reset_to_standby(self, subtitle: str = "Virtual Camera Ready for Zoom"):
        """Revert the output frame to standby screen without stopping the DirectShow stream."""
        with self._lock:
            self._latest_frame = _make_standby_frame(
                "CamViewer",
                subtitle,
                "Open Dual Monitor in CamViewer to stream live video",
            )
            self._last_frame_ts = 0.0

    def push_jpeg_frame(self, jpeg_bytes: bytes):
        """Non-blocking: pushes raw JPEG bytes into a size-1 queue for asynchronous worker decoding."""
        try:
            self._queue.put_nowait(jpeg_bytes)
        except queue.Full:
            try:
                self._queue.get_nowait()
            except queue.Empty:
                pass
            try:
                self._queue.put_nowait(jpeg_bytes)
            except queue.Full:
                pass

    def update_jpeg_frame(self, jpeg_bytes: bytes):
        """Backward-compatible alias for push_jpeg_frame."""
        self.push_jpeg_frame(jpeg_bytes)

    def _decode_loop(self):
        """Background thread: consumes raw JPEG bytes, decodes, resizes, and updates latest frame."""
        while not self._stop_event.is_set():
            try:
                jpeg_bytes = self._queue.get(timeout=0.2)
            except queue.Empty:
                continue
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
                    f"CamViewer — {self.camera_title}",
                    "Switching CCTV stream...",
                    "Stream is loading",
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
                log.info(
                    "Virtual Camera active (%s, %dx%d @ %dfps) — ready for Zoom / Teams / Meet",
                    self.device_name,
                    VCAM_WIDTH,
                    VCAM_HEIGHT,
                    VCAM_FPS,
                )
                ready_event.set()
                while not self._stop_event.is_set():
                    with self._lock:
                        if self._last_frame_ts > 0.0 and (time.monotonic() - self._last_frame_ts > 3.0):
                            self._latest_frame = _make_standby_frame(
                                f"CamViewer — {self.camera_title}",
                                "Stream Inactive",
                                "Open Dual Monitor in CamViewer to stream live video",
                            )
                            self._last_frame_ts = 0.0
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
