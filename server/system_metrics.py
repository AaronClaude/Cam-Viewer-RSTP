"""System Metrics Collector for CamViewer (CPU, RAM, Storage).

Uses native Windows kernel32 APIs (GetSystemTimes, GlobalMemoryStatusEx)
and standard library shutil.disk_usage with zero external dependencies.
"""
import asyncio
import ctypes
import logging
import os
import shutil
import sys
import time
from pathlib import Path

log = logging.getLogger("camviewer.metrics")


class SystemMetricsCollector:
    def __init__(self, data_dir: Path | None = None):
        self.data_dir = str(data_dir) if data_dir else "."
        self._prev_idle = 0
        self._prev_kernel = 0
        self._prev_user = 0
        self._prev_time = 0.0
        self._cpu_percent = 0.0
        self._sampler_task: asyncio.Task | None = None

        if sys.platform == "win32":
            class FILETIME(ctypes.Structure):
                _fields_ = [("dwLowDateTime", ctypes.c_ulong), ("dwHighDateTime", ctypes.c_ulong)]

            self._FILETIME = FILETIME
            self._kernel32 = ctypes.windll.kernel32

            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            self._MEMORYSTATUSEX = MEMORYSTATUSEX
            self._sample_cpu()
        else:
            self._FILETIME = None
            self._kernel32 = None
            self._MEMORYSTATUSEX = None

    def start(self):
        """Start background sampling task."""
        if not self._sampler_task or self._sampler_task.done():
            self._sampler_task = asyncio.create_task(self._sampler_loop())

    def stop(self):
        if self._sampler_task and not self._sampler_task.done():
            self._sampler_task.cancel()

    async def _sampler_loop(self):
        while True:
            try:
                self._sample_cpu()
            except Exception as e:
                log.debug("CPU sample error: %s", e)
            await asyncio.sleep(1.0)

    def _to_int(self, ft) -> int:
        return (ft.dwHighDateTime << 32) | ft.dwLowDateTime

    def _sample_cpu(self):
        if sys.platform == "win32" and self._kernel32:
            idle = self._FILETIME()
            kern = self._FILETIME()
            user = self._FILETIME()
            if self._kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kern), ctypes.byref(user)):
                i = self._to_int(idle)
                k = self._to_int(kern)
                u = self._to_int(user)
                now = time.monotonic()
                if self._prev_time > 0:
                    idle_delta = i - self._prev_idle
                    kernel_delta = k - self._prev_kernel
                    user_delta = u - self._prev_user
                    total_delta = kernel_delta + user_delta
                    if total_delta > 0:
                        pct = ((total_delta - idle_delta) / total_delta) * 100.0
                        self._cpu_percent = max(0.0, min(100.0, pct))
                self._prev_idle = i
                self._prev_kernel = k
                self._prev_user = u
                self._prev_time = now
        else:
            try:
                # Unix fallback: 1-minute load average normalized to core count
                load = os.getloadavg()[0]
                cores = os.cpu_count() or 1
                self._cpu_percent = min(100.0, round((load / cores) * 100.0, 1))
            except Exception:
                self._cpu_percent = 0.0

    def get_metrics(self) -> dict:
        """Returns live CPU, RAM, and Storage utilization metrics."""
        # 1. CPU
        if time.monotonic() - self._prev_time >= 0.4:
            self._sample_cpu()
        cpu_val = round(self._cpu_percent, 1)

        # 2. RAM
        ram_percent = 0.0
        ram_total_gb = 0.0
        ram_used_gb = 0.0
        ram_free_gb = 0.0

        if sys.platform == "win32" and self._kernel32:
            try:
                mem = self._MEMORYSTATUSEX()
                mem.dwLength = ctypes.sizeof(self._MEMORYSTATUSEX)
                if self._kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
                    ram_percent = float(mem.dwMemoryLoad)
                    ram_total_gb = round(mem.ullTotalPhys / (1024**3), 1)
                    ram_used_gb = round((mem.ullTotalPhys - mem.ullAvailPhys) / (1024**3), 1)
                    ram_free_gb = round(mem.ullAvailPhys / (1024**3), 1)
            except Exception as e:
                log.debug("RAM sample error: %s", e)
        else:
            try:
                # Linux fallback
                with open("/proc/meminfo") as f:
                    lines = dict(line.split(":") for line in f if ":" in line)
                    total_kb = float(lines.get("MemTotal", "0").split()[0])
                    avail_kb = float(lines.get("MemAvailable", "0").split()[0])
                    if total_kb > 0:
                        ram_total_gb = round(total_kb / (1024**2), 1)
                        ram_free_gb = round(avail_kb / (1024**2), 1)
                        ram_used_gb = round((total_kb - avail_kb) / (1024**2), 1)
                        ram_percent = round(((total_kb - avail_kb) / total_kb) * 100.0, 1)
            except Exception:
                pass

        # 3. Storage
        disk_percent = 0.0
        disk_used_gb = 0.0
        disk_free_gb = 0.0
        disk_total_gb = 0.0

        try:
            du = shutil.disk_usage(self.data_dir)
            disk_total_gb = round(du.total / (1024**3), 1)
            disk_free_gb = round(du.free / (1024**3), 1)
            disk_used_gb = round(du.used / (1024**3), 1)
            disk_percent = round((du.used / du.total) * 100.0, 1) if du.total else 0.0
        except Exception as e:
            log.debug("Storage sample error: %s", e)

        return {
            "cpu": {
                "percent": cpu_val,
            },
            "ram": {
                "percent": ram_percent,
                "used_gb": ram_used_gb,
                "total_gb": ram_total_gb,
                "free_gb": ram_free_gb,
            },
            "storage": {
                "percent": disk_percent,
                "used_gb": disk_used_gb,
                "free_gb": disk_free_gb,
                "total_gb": disk_total_gb,
            },
            "timestamp": time.time(),
        }
