# CamViewer

A simple, modern web viewer for RTSP/IP CCTV cameras (Tapo, Hikvision, Dahua, Reolink, generic).

## Quick Start (Standalone Executable)

Simply double-click **[`CamViewer_v.1.3.exe`](file:///c:/Users/MCGI%20CAINTA/Documents/GitHub/Cam-Viewer-RSTP/CamViewer_v.1.3.exe)**!
- It will start the background video relay.
- It automatically opens your default web browser to <http://localhost:8080>.
- To exit, close the console window or press `Ctrl + C`.

*(Optional)* You can also create a desktop shortcut to `CamViewer_v.1.3.exe` for one-click access.

## Run from Source (Developers)

Double-click **`start.bat`** (first run installs virtualenv requirements), or run:
```powershell
.\.venv\Scripts\python.exe server\app.py
```

## How it works

```
Browser ──WebSocket──▶ server/app.py (aiohttp :8080) ──▶ go2rtc (127.0.0.1:1984) ──RTSP──▶ cameras
          ◀── WebRTC media (UDP/TCP :8555) ───────────────┘
```

- **go2rtc** turns RTSP into WebRTC (low latency) with MSE as a fallback.
- **server/app.py** stores cameras, encrypts passwords with Windows DPAPI, checks camera status,
  and proxies only the player WebSocket, so passwords never reach the browser.
- **web/** contains the UI (plain HTML/CSS/JS, no build step).

## Tapo cameras

RTSP needs the **Camera Account**, not your TP-Link cloud login:
Tapo app → camera → ⚙ → Advanced Settings → Camera Account.
`stream1` = HD and `stream2` = SD (used in grid view).

## Features
- **Camera Image & GTZIP Title Overlays:** Click the overlay button on any camera or press **`L`** to attach a graphics overlay to that specific camera.
  - **Full vMix GTZIP Support:** Upload `.gtzip` title templates or select from 160+ built-in vMix GT titles (Scoreboards, Lower Thirds, Titles, Banners).
  - **Dynamic Text Editing:** Automatically parses all text elements (`TextBlock`) in the GTZIP and provides real-time live editing of titles, names, scores, and headlines with live preview.
  - **Standard Image Formats:** Also supports PNG, JPG, SVG, WebP, and GIF overlays with opacity control.
  - **Broadcast Integration:** Overlays render automatically in Single View, Grid View, Dual Monitor OBS/vMix Output window, Zoom/Teams Virtual Camera feeds, and downloaded snapshots.
- **Dual Monitor / Output Window (OBS & vMix):** Click the dual-monitor button or press **`O`** to pop out a clean, dedicated output window (like Zoom Dual Monitors) that shows only the current camera from the main window.
  - **OBS Studio & vMix Ready:** Perfectly sized and titled (`CamViewer — Dual Monitor Output`) for seamless Window Capture or direct OBS Browser Source (`http://localhost:8080/monitor`).
  - **Live Synchronization:** Automatically tracks whatever camera is active on the main screen (including manual switching, tour mode cycles, and keys `1`–`9`).
  - **Clean Capture Mode (`C`):** Completely suppresses all on-screen overlays and mouse cursor for broadcast-quality clean capture.
  - **Aspect Ratio Control (`A`):** Quickly toggle between Fit (Letterbox), Fill (Crop), and Stretch (16:9).
- **Live Pan / Tilt (PTZ) Controls:** Click the camera-move button or press **`P`** to display a minimalist floating glass D-pad. Supports click-to-nudge, hold-to-pan, and keyboard navigation (**`W` `A` `S` `D`**).
- **Switching cameras:** click in the sidebar or the thumbnail strip, or use keys `1`–`9` and `←`/`→`.
- **Layouts:** single view or 2×2 and 3×3 grids. Grids use the lower-quality stream to save bandwidth, and you can toggle HD/SD in single view.
- **Adding cameras:** brand presets for Tapo, Hikvision, Dahua and Reolink. You can also paste an RTSP URL and it fills in the form.
- **Status:** green/amber/red dots, a notification when a camera goes offline or comes back, and automatic reconnecting.
- **Extras:** snapshot, fullscreen, mute, tour mode (cycles cameras every 10 seconds), drag to reorder, groups, search, and a phone-friendly layout.

| Path | Purpose |
|---|---|
| `data/cameras.json` | Saved cameras (passwords encrypted) |
| `data/go2rtc.yaml` | Generated at runtime, contains credentials, do not share |
| `data/go2rtc.log` | Relay log, check here when a stream won't play |

