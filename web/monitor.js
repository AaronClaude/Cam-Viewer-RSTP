import './player.js';

/* ================================================================ helpers */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const ICON = {
    mute: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m23 9-6 6M17 9l6 6"/></svg>',
    sound: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
};

/* ================================================================ state */
const urlParams = new URLSearchParams(window.location.search);
const initialVcam = urlParams.get('vcam') === '1' || (localStorage.getItem('cv_vcam_active') === 'true');

const state = {
    cameras: [],
    currentCam: null,
    quality: 'hd',
    aspect: 'contain', // contain (FIT) | cover (FILL) | fill (STRETCH)
    muted: true,
    cleanMode: false,
    vcamActive: initialVcam,
    vcamDevice: 'CamViewer',
    currentStream: '',
    overlayVisible: true,
};

const el = {
    app: $('#monitorApp'),
    stage: $('#videoStage'),
    player: $('#camPlayer'),
    graphicOverlay: $('#monitorGraphicOverlay'),
    overlayImg: $('#monitorOverlayImg'),
    overlayBtn: $('#overlayBtn'),
    overlayLabel: $('#overlayLabel'),
    stateOverlay: $('#monitorState'),
    stateSpinner: $('#stateSpinner'),
    stateIcon: $('#stateIcon'),
    stateTitle: $('#stateTitle'),
    stateMsg: $('#stateMsg'),
    osdHud: $('#osdHud'),
    osdName: $('#osdName'),
    osdQuality: $('#osdQuality'),
    cleanBanner: $('#cleanBanner'),
    topDot: $('#topDot'),
    topName: $('#topName'),
    topSub: $('#topSub'),
    liveBadge: $('#liveBadge'),
    resBadge: $('#resBadge'),
    transBadge: $('#transBadge'),
    vcamStatus: $('#vcamStatus'),
    vcamLabel: $('#vcamLabel'),
    syncStatus: $('#syncStatus'),
    camSelect: $('#camSelect'),
    prevCamBtn: $('#prevCamBtn'),
    nextCamBtn: $('#nextCamBtn'),
    aspectBtn: $('#aspectBtn'),
    aspectLabel: $('#aspectLabel'),
    qualityBtn: $('#qualityBtn'),
    qualityLabel: $('#qualityLabel'),
    audioBtn: $('#audioBtn'),
    vcamBtn: $('#vcamBtn'),
    cleanBtn: $('#cleanBtn'),
    fullBtn: $('#fullBtn'),
};

let osdTimer = null;
let cleanBannerTimer = null;
let idleTimer = null;
let channel = null;
let heartbeatInterval = null;

/* ================================================================ OSD / HUD */
function showOsd(name, quality) {
    if (state.cleanMode) return;
    el.osdName.textContent = name || 'Camera';
    el.osdQuality.textContent = (quality || state.quality).toUpperCase();
    el.osdHud.classList.add('show');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
        el.osdHud.classList.remove('show');
    }, 2200);
}

function showCleanBanner() {
    el.cleanBanner.classList.add('show');
    clearTimeout(cleanBannerTimer);
    cleanBannerTimer = setTimeout(() => {
        el.cleanBanner.classList.remove('show');
    }, 2400);
}

/* ================================================================ Overlay */
let currentOverlayImage = null;

function updateMonitorOverlay(cam = state.currentCam) {
    if (!el.graphicOverlay || !el.overlayImg) return;
    const hasOverlay = Boolean(cam && cam.overlay && cam.overlay.enabled && state.overlayVisible);
    el.graphicOverlay.hidden = !hasOverlay;

    if (el.overlayBtn) {
        el.overlayBtn.classList.toggle('clean-active', hasOverlay);
        if (el.overlayLabel) {
            el.overlayLabel.textContent = hasOverlay ? 'OVERLAY: ON' : 'OVERLAY: OFF';
        }
    }

    const sig = hasOverlay
        ? `${cam.id}|${cam.overlay._v || 0}|${cam.overlay.file_path || ''}|${cam.overlay.opacity ?? 1}|${state.aspect || 'contain'}|${JSON.stringify(cam.overlay.text_values || {})}|${JSON.stringify(cam.overlay.custom_texts || [])}|${JSON.stringify(cam.overlay.element_styles || {})}`
        : 'off';

    if (hasOverlay) {
        el.overlayImg.style.opacity = cam.overlay.opacity ?? 1;
        el.overlayImg.style.objectFit = state.aspect || 'contain';

        if (el.overlayImg.dataset.ovlSig !== sig || !currentOverlayImage) {
            el.overlayImg.dataset.ovlSig = sig;
            const url = `/api/cameras/${cam.id}/overlay/render?t=${cam.overlay._v || Date.now()}`;
            el.overlayImg.src = url;

            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.src = url;
            img.onload = () => {
                if (el.overlayImg.dataset.ovlSig === sig) {
                    currentOverlayImage = img;
                }
            };
        }
    } else if (el.overlayImg.dataset.ovlSig !== 'off') {
        el.overlayImg.dataset.ovlSig = 'off';
        el.overlayImg.src = '';
        currentOverlayImage = null;
    }
    applyMonitorZoom({ smooth: false });
}

function toggleOverlay() {
    state.overlayVisible = !state.overlayVisible;
    updateMonitorOverlay();
    showOsd(`Overlay: ${state.overlayVisible ? 'ON' : 'OFF'}`, state.quality);
}

/* ================================================================ Stream player */
function streamFor(cam, quality) {
    if (!cam || !cam.streams) return '';
    return cam.streams[quality] || cam.streams.hd || '';
}

function loadCamera(cam, quality = state.quality, { force = false } = {}) {
    if (!cam) return;
    const stream = streamFor(cam, quality);
    const camChanged = !state.currentCam || state.currentCam.id !== cam.id;
    if (camChanged) {
        state._fallbackTried = false;
    }

    state.currentCam = cam;
    state.quality = quality;

    updateHeaderUI();
    updateSelectorUI();
    updateMonitorOverlay(cam);
    notifyVcamCameraName(cam.name);

    if (!stream) {
        showState('error', cam.name, 'No RTSP stream available for this camera.');
        return;
    }

    // Do NOT tear down an active or connecting player for the exact same stream
    if (!force && stream === state.currentStream && el.player && el.player.state !== 'error') {
        return;
    }

    state.currentStream = stream;
    showOsd(cam.name, quality);
    showState('loading', `Connecting to ${cam.name}…`, 'Negotiating WebRTC stream');

    // Re-create player to cleanly drop previous peer connections, timers, and websocket
    if (el.player) {
        if (el.player._connectTimer) clearTimeout(el.player._connectTimer);
        if (el.player._bufferTimer) clearTimeout(el.player._bufferTimer);
        el.player.destroy();
        el.player = null;
    }

    const player = document.createElement('cam-player');
    player.id = 'camPlayer';
    player.background = true;
    player.visibilityCheck = false;
    player.setAttribute('background', '');
    player.setAttribute('fit', state.aspect);
    player._hasPlayed = false;
    el.player = player;
    el.stage.prepend(player);

    player.addEventListener('state', e => onPlayerState(player, e.detail));

    player.src = `/api/ws?src=${encodeURIComponent(stream)}`;
    if (player.video) {
        player.video.autoplay = true;
        player.video.playsInline = true;
        player.video.muted = state.muted;
        player.video.style.objectFit = state.aspect;
        player.video.play().catch(() => {});
    }
    applyMonitorZoom({ smooth: false });

    // Safety fallback timer if HD stream hangs or is rejected by camera
    if (quality === 'hd' && cam.streams?.sd && !state._fallbackTried) {
        player._connectTimer = setTimeout(() => {
            if (el.player !== player || state.currentCam?.id !== cam.id) return;
            if (player.state !== 'playing' && !state._fallbackTried) {
                state._fallbackTried = true;
                console.warn(`[DualMonitor] HD stream timeout for ${cam.name}, switching to SD...`);
                loadCamera(cam, 'sd', { force: true });
            }
        }, 5000);
    }
}

function onPlayerState(player, { state: s, message, transport, resolution }) {
    if (el.player !== player) return;

    if (s === 'playing') {
        if (player._connectTimer) clearTimeout(player._connectTimer);
        if (player._bufferTimer) clearTimeout(player._bufferTimer);
        player._hasPlayed = true;
        state._fallbackTried = false;
        el.stateOverlay.hidden = true;
        el.liveBadge.hidden = false;
        el.resBadge.textContent = resolution || '--';
        el.transBadge.textContent = transport || 'WebRTC';
        if (player.video) {
            player.video.muted = state.muted;
            player.video.style.objectFit = state.aspect;
        }
        applyMonitorZoom({ smooth: false });
    } else if (s === 'error' && state.quality === 'hd' && state.currentCam?.streams?.sd && !state._fallbackTried) {
        if (player._connectTimer) clearTimeout(player._connectTimer);
        if (player._bufferTimer) clearTimeout(player._bufferTimer);
        state._fallbackTried = true;
        console.warn(`[DualMonitor] HD stream failed for ${state.currentCam.name}, falling back to SD...`);
        loadCamera(state.currentCam, 'sd', { force: true });
        return;
    } else if (s === 'buffering') {
        // Avoid flashing the buffering overlay on brief transient jitter once playing
        if (player._hasPlayed) {
            if (!player._bufferTimer) {
                player._bufferTimer = setTimeout(() => {
                    player._bufferTimer = null;
                    if (el.player === player && player.state === 'buffering') {
                        el.liveBadge.hidden = true;
                        showState('loading', `Connecting to ${state.currentCam?.name || 'Camera'}…`, 'Buffering media stream…');
                    }
                }, 1500);
            }
        } else {
            el.liveBadge.hidden = true;
            showState('loading', `Connecting to ${state.currentCam?.name || 'Camera'}…`, 'Buffering media stream…');
        }
    } else if (s === 'loading') {
        if (!player._hasPlayed) {
            el.liveBadge.hidden = true;
            showState('loading', `Connecting to ${state.currentCam?.name || 'Camera'}…`, 'Buffering media stream…');
        }
    } else if (s === 'reconnecting') {
        if (player._bufferTimer) clearTimeout(player._bufferTimer);
        el.liveBadge.hidden = true;
        showState('loading', 'Reconnecting to stream…', 'Stream lost, attempting reconnect');
    } else if (s === 'error') {
        if (player._bufferTimer) clearTimeout(player._bufferTimer);
        el.liveBadge.hidden = true;
        showState('error', 'Can’t play stream', message || 'Check camera network connection');
    }
}

function showState(kind, title, msg) {
    el.stateOverlay.hidden = false;
    el.stateTitle.textContent = title;
    el.stateMsg.textContent = msg;
    if (kind === 'loading') {
        el.stateSpinner.hidden = false;
        el.stateIcon.hidden = true;
    } else {
        el.stateSpinner.hidden = true;
        el.stateIcon.hidden = false;
    }
}

function updateHeaderUI() {
    const cam = state.currentCam;
    if (!cam) return;
    el.topName.textContent = cam.name || 'Live Output';
    el.topSub.textContent = [cam.host, cam.group].filter(Boolean).join(' · ') || 'Dual Monitor Output';
    const status = cam.status?.status || 'online';
    el.topDot.className = `dot ${status}`;
    el.qualityLabel.textContent = state.quality.toUpperCase();
}

function updateSelectorUI() {
    if (!state.cameras.length && state.currentCam) {
        state.cameras = [state.currentCam];
    }
    el.camSelect.innerHTML = state.cameras.map(c =>
        `<option value="${esc(c.id)}" ${state.currentCam && state.currentCam.id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`
    ).join('');
}

/* ================================================================ Controls */
function toggleAspect() {
    const modes = ['contain', 'cover', 'fill'];
    const labels = { contain: 'FIT', cover: 'FILL', fill: 'STRETCH' };
    const nextIdx = (modes.indexOf(state.aspect) + 1) % modes.length;
    state.aspect = modes[nextIdx];
    el.aspectLabel.textContent = labels[state.aspect];
    if (el.player?.video) {
        el.player.video.style.objectFit = state.aspect;
    }
    if (el.overlayImg) {
        el.overlayImg.style.objectFit = state.aspect;
    }
    showOsd(`${state.currentCam?.name || 'Camera'} [${labels[state.aspect]}]`, state.quality);
}

function toggleQuality() {
    if (!state.currentCam) return;
    const nextQuality = state.quality === 'hd' ? 'sd' : 'hd';
    if (!state.currentCam.streams[nextQuality]) {
        // SD not configured on camera
        showOsd(`${state.currentCam.name} (Only ${state.quality.toUpperCase()} available)`, state.quality);
        return;
    }
    loadCamera(state.currentCam, nextQuality, { force: true });
}

function toggleMute() {
    state.muted = !state.muted;
    if (el.player?.video) {
        el.player.video.muted = state.muted;
        if (!state.muted) el.player.video.play().catch(() => {});
    }
    el.audioBtn.innerHTML = state.muted ? ICON.mute : ICON.sound;
    showOsd(state.muted ? 'Audio Muted' : 'Audio Unmuted', state.quality);
}

function toggleCleanMode() {
    state.cleanMode = !state.cleanMode;
    document.body.classList.toggle('clean-mode', state.cleanMode);
    el.cleanBtn.classList.toggle('clean-active', state.cleanMode);
    if (state.cleanMode) {
        showCleanBanner();
    }
}

function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
    } else {
        document.exitFullscreen().catch(() => {});
    }
}

function stepCamera(delta) {
    if (!state.cameras.length || !state.currentCam) return;
    const idx = state.cameras.findIndex(c => c.id === state.currentCam.id);
    const nextIdx = (idx + delta + state.cameras.length) % state.cameras.length;
    const nextCam = state.cameras[nextIdx];
    switchCameraById(nextCam.id);
}

function switchCameraById(id) {
    const cam = state.cameras.find(c => c.id === id);
    if (!cam) return;
    loadCamera(cam, state.quality);

    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Broadcast change back to main window so main window follows
    if (channel) {
        try {
            channel.postMessage({ type: 'SWITCH_CAMERA', id: cam.id, msgId });
        } catch {}
    }
    try {
        localStorage.setItem('cv_monitor_switch_cam', JSON.stringify({ id: cam.id, msgId, time: Date.now() }));
    } catch {}
}

/* ================================================================ Background & Unfocused Keep-Alive */
let wakeLock = null;
async function requestWakeLock() {
    if ('wakeLock' in navigator) {
        try {
            wakeLock = await navigator.wakeLock.request('screen');
        } catch {}
    }
}

let audioContext = null;
function ensureMediaAwake() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!audioContext && AudioCtx) {
            audioContext = new AudioCtx();
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            gain.gain.value = 0.00001; // Silent inaudible keep-alive to mark page as active media
            osc.connect(gain);
            gain.connect(audioContext.destination);
            osc.start();
        }
        if (audioContext && audioContext.state === 'suspended') {
            audioContext.resume().catch(() => {});
        }
    } catch {}
}

function createWorkerInterval(fn, intervalMs) {
    try {
        const blob = new Blob([`
            let timer = null;
            self.onmessage = function(e) {
                if (e.data === 'start') {
                    timer = setInterval(() => self.postMessage('tick'), ${intervalMs});
                } else if (e.data === 'stop') {
                    clearInterval(timer);
                }
            };
        `], { type: 'application/javascript' });
        const worker = new Worker(URL.createObjectURL(blob));
        worker.onmessage = () => fn();
        worker.postMessage('start');
        return {
            stop: () => {
                try { worker.postMessage('stop'); worker.terminate(); } catch {}
            }
        };
    } catch (e) {
        const id = setInterval(fn, intervalMs);
        return { stop: () => clearInterval(id) };
    }
}

let backgroundWatchdog = null;
let vcamWorker = null;
let vcamWs = null;
let vcamEncoding = false;
const vcamCanvas = document.createElement('canvas');
vcamCanvas.width = 1280;
vcamCanvas.height = 720;
const vcamCtx = vcamCanvas.getContext('2d', { alpha: false });

function updateVcamUI(active, deviceName = state.vcamDevice) {
    state.vcamActive = active;
    if (deviceName) state.vcamDevice = deviceName;
    if (el.vcamStatus) {
        el.vcamStatus.hidden = !active;
        if (el.vcamLabel) el.vcamLabel.textContent = `${state.vcamDevice} (Zoom)`;
    }
    if (el.vcamBtn) {
        el.vcamBtn.classList.toggle('clean-active', active);
    }
}

function notifyVcamCameraName(name) {
    if (vcamWs && vcamWs.readyState === WebSocket.OPEN) {
        try {
            vcamWs.send(JSON.stringify({ type: 'camera', name: name || 'CamViewer' }));
        } catch {}
    }
}

function drawVideoToVcamCanvas(v) {
    const cw = vcamCanvas.width;
    const ch = vcamCanvas.height;
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    if (!vw || !vh) return false;

    vcamCtx.fillStyle = '#000';
    vcamCtx.fillRect(0, 0, cw, ch);

    const isZoomed = monitorZoom.zoom > 1.02;
    if (isZoomed) {
        vcamCtx.save();
        const cx = cw / 2;
        const cy = ch / 2;
        const rect = el.stage?.getBoundingClientRect();
        const rw = rect?.width || cw;
        const rh = rect?.height || ch;
        let ratioX = cw / rw;
        let ratioY = ch / rh;
        if (state.aspect === 'cover') {
            const cssScale = Math.max(rw / vw, rh / vh);
            const vcamScale = Math.max(cw / vw, ch / vh);
            ratioX = ratioY = (vcamScale / cssScale) || 1;
        } else if (state.aspect !== 'fill') {
            const cssScale = Math.min(rw / vw, rh / vh);
            const vcamScale = Math.min(cw / vw, ch / vh);
            ratioX = ratioY = (vcamScale / cssScale) || 1;
        }
        vcamCtx.translate(cx, cy);
        vcamCtx.translate(monitorZoom.panX * ratioX, monitorZoom.panY * ratioY);
        vcamCtx.scale(monitorZoom.zoom, monitorZoom.zoom);
        vcamCtx.translate(-cx, -cy);
    }

    if (state.aspect === 'fill') {
        vcamCtx.drawImage(v, 0, 0, cw, ch);
    } else if (state.aspect === 'cover') {
        const scale = Math.max(cw / vw, ch / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        vcamCtx.drawImage(v, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    } else {
        // contain (FIT)
        const scale = Math.min(cw / vw, ch / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        vcamCtx.drawImage(v, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    }

    if (isZoomed) {
        vcamCtx.restore();
    }

    if (state.currentCam?.overlay?.enabled && state.overlayVisible && currentOverlayImage && currentOverlayImage.complete && currentOverlayImage.naturalWidth > 0) {
        vcamCtx.save();
        vcamCtx.globalAlpha = state.currentCam.overlay.opacity ?? 1.0;
        vcamCtx.drawImage(currentOverlayImage, 0, 0, cw, ch);
        vcamCtx.restore();
    }

    return true;
}

function startVirtualCamera() {
    if (vcamWs && (vcamWs.readyState === WebSocket.OPEN || vcamWs.readyState === WebSocket.CONNECTING)) {
        return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    vcamWs = new WebSocket(`${proto}//${location.host}/api/vcam/ws`);
    vcamWs.binaryType = 'arraybuffer';

    vcamWs.onopen = () => {
        if (state.currentCam?.name) notifyVcamCameraName(state.currentCam.name);
    };

    vcamWs.onmessage = ev => {
        if (typeof ev.data === 'string') {
            try {
                const msg = JSON.parse(ev.data);
                if (msg.type === 'status') {
                    updateVcamUI(Boolean(msg.active), msg.device);
                }
            } catch {}
        }
    };

    vcamWs.onclose = () => {
        vcamWs = null;
        if (state.vcamActive) {
            setTimeout(() => { if (state.vcamActive) startVirtualCamera(); }, 2000);
        }
    };

    if (!vcamWorker) {
        vcamWorker = createWorkerInterval(() => {
            if (!state.vcamActive || !vcamWs || vcamWs.readyState !== WebSocket.OPEN) return;
            if (vcamEncoding || vcamWs.bufferedAmount > 0) return;
            const v = el.player?.video;
            if (!v || !v.videoWidth) return;

            vcamEncoding = true;
            try {
                if (drawVideoToVcamCanvas(v)) {
                    vcamCanvas.toBlob(blob => {
                        vcamEncoding = false;
                        if (blob && vcamWs && vcamWs.readyState === WebSocket.OPEN && vcamWs.bufferedAmount === 0) {
                            blob.arrayBuffer().then(buf => {
                                if (vcamWs && vcamWs.readyState === WebSocket.OPEN) vcamWs.send(buf);
                            }).catch(() => {});
                        }
                    }, 'image/jpeg', 0.82);
                } else {
                    vcamEncoding = false;
                }
            } catch {
                vcamEncoding = false;
            }
        }, 50); // 20 FPS capture fed into 30 FPS Virtual Camera repeater
    }
}

async function stopVirtualCamera() {
    state.vcamActive = false;
    updateVcamUI(false);
    if (vcamWorker) {
        vcamWorker.stop();
        vcamWorker = null;
    }
    if (vcamWs) {
        try { vcamWs.close(); } catch {}
        vcamWs = null;
    }
    try {
        await fetch('/api/vcam/stop', { method: 'POST', keepalive: true });
    } catch {}
}

function toggleVirtualCamera() {
    if (state.vcamActive) {
        stopVirtualCamera();
        try { localStorage.setItem('cv_vcam_active', 'false'); } catch {}
        showOsd('Zoom Virtual Camera Off', state.quality);
    } else {
        state.vcamActive = true;
        try { localStorage.setItem('cv_vcam_active', 'true'); } catch {}
        startVirtualCamera();
        showOsd(`Zoom Camera On: ${state.vcamDevice}`, state.quality);
    }
}

function setupBackgroundKeepAlive() {
    requestWakeLock();
    ensureMediaAwake();

    // Use Web Worker timer so background throttling NEVER stops the stream or heartbeat
    backgroundWatchdog = createWorkerInterval(() => {
        sendHeartbeat();

        // Ensure video is playing and not paused by browser power saving
        if (el.player?.video) {
            if (el.player.video.paused && (el.player.state === 'playing' || el.player.state === 'buffering')) {
                el.player.video.play().catch(() => {});
            }
        }
    }, 1500);

    window.addEventListener('blur', () => {
        if (el.player?.video) el.player.video.play().catch(() => {});
        ensureMediaAwake();
    });

    window.addEventListener('focus', () => {
        requestWakeLock();
        ensureMediaAwake();
        if (el.player?.video) el.player.video.play().catch(() => {});
    });

    document.addEventListener('visibilitychange', () => {
        if (el.player?.video) el.player.video.play().catch(() => {});
        ensureMediaAwake();
        if (document.visibilityState === 'visible') requestWakeLock();
    });

    ['click', 'keydown', 'pointerdown'].forEach(ev => {
        window.addEventListener(ev, ensureMediaAwake, { once: true });
    });
}

/* ================================================================ Sync with Main */
function setupSync() {
    if ('BroadcastChannel' in window) {
        try {
            channel = new BroadcastChannel('camviewer_dual_monitor');
            channel.onmessage = e => handleSyncMessage(e.data);
        } catch (err) {
            console.warn('BroadcastChannel error:', err);
        }
    }

    // Storage fallback for cross-process / iframe sync
    window.addEventListener('storage', e => {
        if (e.key === 'cv_dual_current_camera' && e.newValue) {
            try {
                const data = JSON.parse(e.newValue);
                if (data.camera) {
                    handleSyncMessage({
                        type: 'ACTIVE_STATE',
                        msgId: data.msgId,
                        isInitialSync: Boolean(data.isInitialSync),
                        includeQuality: Boolean(data.includeQuality),
                        camera: data.camera,
                        quality: data.quality || 'hd',
                        zoom: data.zoom || null,
                        allCameras: state.cameras,
                    });
                }
            } catch {}
        }
    });

    // Request active state on load
    requestStateFromMain();

    // Setup worker background keep-alive for uninterrupted OBS/vMix/Zoom streaming
    setupBackgroundKeepAlive();
    if (state.vcamActive) {
        startVirtualCamera();
    } else {
        updateVcamUI(false);
    }

    window.addEventListener('beforeunload', () => {
        if (backgroundWatchdog) backgroundWatchdog.stop();
        stopVirtualCamera();
        if (channel) {
            try { channel.postMessage({ type: 'MONITOR_CLOSING' }); } catch {}
        }
    });
}

function requestStateFromMain() {
    if (channel) {
        try { channel.postMessage({ type: 'REQUEST_STATE' }); } catch {}
    }
    try {
        localStorage.setItem('cv_monitor_request_state', String(Date.now()));
    } catch {}
}

function sendHeartbeat() {
    if (channel) {
        try { channel.postMessage({ type: 'HEARTBEAT' }); } catch {}
    }
}

const seenSyncMsgIds = new Set();
function isDuplicateSyncMsg(msgId) {
    if (!msgId) return false;
    if (seenSyncMsgIds.has(msgId)) return true;
    seenSyncMsgIds.add(msgId);
    if (seenSyncMsgIds.size > 50) {
        const first = seenSyncMsgIds.values().next().value;
        seenSyncMsgIds.delete(first);
    }
    return false;
}

function handleSyncMessage(data) {
    if (!data) return;
    if (isDuplicateSyncMsg(data.msgId)) return;

    if (data.type === 'CAMERA_LIST_UPDATE') {
        if (data.allCameras && Array.isArray(data.allCameras)) {
            state.cameras = data.allCameras;
            updateSelectorUI();
            if (state.currentCam) {
                const updated = state.cameras.find(c => c.id === state.currentCam.id);
                if (updated) {
                    state.currentCam = updated;
                    updateHeaderUI();
                    updateMonitorOverlay(updated);
                    notifyVcamCameraName(updated.name);
                } else if (state.cameras.length === 0) {
                    state.currentCam = null;
                    state.currentStream = '';
                    if (el.player) {
                        if (el.player._connectTimer) clearTimeout(el.player._connectTimer);
                        if (el.player._bufferTimer) clearTimeout(el.player._bufferTimer);
                        el.player.destroy();
                        el.player = null;
                    }
                    updateHeaderUI();
                    updateMonitorOverlay(null);
                    showState('error', 'No cameras configured', 'Add a camera in CamViewer to start streaming');
                }
            }
        }
        return;
    }

    if (data.type === 'ACTIVE_STATE') {
        if (data.allCameras && Array.isArray(data.allCameras)) {
            state.cameras = data.allCameras;
            updateSelectorUI();
        }
        // Ignore initial-sync replies if we already have an active camera (prevents multi-tab fighting)
        if (data.isInitialSync && state.currentCam) {
            return;
        }
        let camChanged = false;
        if (data.camera) {
            camChanged = !state.currentCam || state.currentCam.id !== data.camera.id;
            const targetQuality = (camChanged || data.includeQuality)
                ? (data.quality || state.quality)
                : state.quality;
            loadCamera(data.camera, targetQuality);
        } else if (state.cameras.length === 0) {
            state.currentCam = null;
            state.currentStream = '';
            if (el.player) {
                if (el.player._connectTimer) clearTimeout(el.player._connectTimer);
                if (el.player._bufferTimer) clearTimeout(el.player._bufferTimer);
                el.player.destroy();
                el.player = null;
            }
            updateHeaderUI();
            updateMonitorOverlay(null);
            showState('error', 'No cameras configured', 'Add a camera in CamViewer to start streaming');
        }
        if (data.zoom && (camChanged || data.zoom.syncZoom === true)) {
            const rect = el.stage?.getBoundingClientRect();
            const sw = rect?.width || 1280;
            const sh = rect?.height || 720;
            monitorZoom.zoom = Number(data.zoom.zoom) || 1.0;
            monitorZoom.panX = (data.zoom.panRatioX != null) ? (Number(data.zoom.panRatioX) * sw) : (Number(data.zoom.panX) || 0);
            monitorZoom.panY = (data.zoom.panRatioY != null) ? (Number(data.zoom.panRatioY) * sh) : (Number(data.zoom.panY) || 0);
            clampMonitorPan();
            applyMonitorZoom({ smooth: false });
        }
    }
}

/* ================================================================ Idle mouse detection */
function resetIdleTimer() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        document.body.classList.add('idle');
    }, 2500);
}

window.addEventListener('mousemove', resetIdleTimer);
window.addEventListener('mousedown', resetIdleTimer);
window.addEventListener('keydown', resetIdleTimer);
resetIdleTimer();

/* ================================================================ Event Listeners */
el.aspectBtn.addEventListener('click', toggleAspect);
el.qualityBtn.addEventListener('click', toggleQuality);
el.audioBtn.addEventListener('click', toggleMute);
el.overlayBtn?.addEventListener('click', toggleOverlay);
el.vcamBtn?.addEventListener('click', toggleVirtualCamera);
el.cleanBtn.addEventListener('click', toggleCleanMode);
el.fullBtn.addEventListener('click', toggleFullscreen);
$('#zoomInBtn')?.addEventListener('click', () => stepMonitorZoom('in'));
$('#zoomOutBtn')?.addEventListener('click', () => stepMonitorZoom('out'));

el.prevCamBtn.addEventListener('click', () => stepCamera(-1));
el.nextCamBtn.addEventListener('click', () => stepCamera(1));
el.camSelect.addEventListener('change', e => switchCameraById(e.target.value));

/* ================================================================ Monitor Zoom & Pan */
const monitorZoom = { zoom: 1.0, panX: 0, panY: 0 };
let isPanningMonitor = false;
let monitorPanStartX = 0, monitorPanStartY = 0;
let monitorPanStartPanX = 0, monitorPanStartPanY = 0;
let monitorDragDist = 0;

function clampMonitorPan() {
    if (monitorZoom.zoom <= 1.02) {
        monitorZoom.panX = 0;
        monitorZoom.panY = 0;
        return;
    }
    const rect = el.stage.getBoundingClientRect();
    const w = rect.width || 1280;
    const h = rect.height || 720;
    const maxPanX = (w * (monitorZoom.zoom - 1)) / 2;
    const maxPanY = (h * (monitorZoom.zoom - 1)) / 2;
    monitorZoom.panX = Math.max(-maxPanX, Math.min(maxPanX, monitorZoom.panX));
    monitorZoom.panY = Math.max(-maxPanY, Math.min(maxPanY, monitorZoom.panY));
}

function applyMonitorZoom({ smooth = false } = {}) {
    const video = el.player?.video || $('video', el.stage);
    if (smooth) {
        if (el.player) el.player.style.transition = 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
        if (video) video.style.transition = 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
        setTimeout(() => {
            if (el.player) el.player.style.transition = '';
            if (video) video.style.transition = '';
        }, 240);
    }
    if (el.graphicOverlay) {
        el.graphicOverlay.style.transform = '';
        el.graphicOverlay.style.transformOrigin = '';
        el.graphicOverlay.style.transition = '';
    }
    if (monitorZoom.zoom <= 1.02) {
        monitorZoom.zoom = 1.0;
        monitorZoom.panX = 0;
        monitorZoom.panY = 0;
        if (el.player?.setTransform) {
            el.player.setTransform('');
        } else {
            if (el.player) { el.player.style.transform = ''; el.player.style.transformOrigin = ''; }
            if (video) { video.style.transform = ''; video.style.transformOrigin = ''; }
        }
        el.stage?.classList.remove('is-zoomed');
    } else {
        const t = `translate(${monitorZoom.panX.toFixed(1)}px, ${monitorZoom.panY.toFixed(1)}px) scale(${monitorZoom.zoom.toFixed(3)})`;
        if (el.player?.setTransform) {
            el.player.setTransform(t);
        } else {
            if (el.player) {
                el.player.style.transform = '';
                el.player.style.transformOrigin = '';
            }
            if (video) {
                video.style.transform = t;
                video.style.transformOrigin = 'center center';
            }
        }
        el.stage?.classList.add('is-zoomed');
    }
}

function resetMonitorZoom(smooth = true) {
    monitorZoom.zoom = 1.0;
    monitorZoom.panX = 0;
    monitorZoom.panY = 0;
    applyMonitorZoom({ smooth });
    showOsd('Zoom: 1.0× (Reset)', state.quality);
}

function stepMonitorZoom(direction = 'in', factor = 1.25) {
    let newZoom = direction === 'in' ? monitorZoom.zoom * factor : monitorZoom.zoom / factor;
    newZoom = Math.max(1.0, Math.min(8.0, newZoom));
    if (newZoom <= 1.03) {
        resetMonitorZoom(true);
    } else {
        monitorZoom.zoom = newZoom;
        clampMonitorPan();
        applyMonitorZoom({ smooth: true });
        showOsd(`Zoom: ${monitorZoom.zoom.toFixed(1)}×`, state.quality);
    }

    if (state.currentCam?.id) {
        const onvifDir = direction === 'in' ? 'zoom_in' : 'zoom_out';
        fetch(`/api/cameras/${state.currentCam.id}/ptz`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'step', direction: onvifDir, speed: 0.4, step: 0.08 })
        }).catch(() => {});
    }
}

// Double click anywhere on stage toggles fullscreen (or resets zoom if zoomed)
el.stage.addEventListener('dblclick', e => {
    if (monitorZoom.zoom > 1.05) {
        e.stopPropagation();
        resetMonitorZoom(true);
        return;
    }
    if (state.cleanMode) {
        toggleCleanMode();
    } else {
        toggleFullscreen();
    }
});

// Interactive digital zoom (mouse wheel)
el.stage.addEventListener('wheel', e => {
    e.preventDefault();
    const rect = el.stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const mx = e.clientX - cx;
    const my = e.clientY - cy;

    const oldZoom = monitorZoom.zoom;
    const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
    let newZoom = Math.max(1.0, Math.min(8.0, oldZoom * factor));

    if (newZoom <= 1.03) {
        resetMonitorZoom(true);
        return;
    }

    const scaleRatio = newZoom / oldZoom;
    monitorZoom.panX = (monitorZoom.panX - mx) * scaleRatio + mx;
    monitorZoom.panY = (monitorZoom.panY - my) * scaleRatio + my;
    monitorZoom.zoom = newZoom;

    clampMonitorPan();
    applyMonitorZoom();
    showOsd(`Zoom: ${monitorZoom.zoom.toFixed(1)}×`, state.quality);
}, { passive: false });

el.stage.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('button, input, select, .monitor-bar')) return;
    if (monitorZoom.zoom <= 1.02) return;

    isPanningMonitor = true;
    monitorPanStartX = e.clientX;
    monitorPanStartY = e.clientY;
    monitorPanStartPanX = monitorZoom.panX;
    monitorPanStartPanY = monitorZoom.panY;
    monitorDragDist = 0;
    el.stage.classList.add('is-panning');
    el.stage.setPointerCapture?.(e.pointerId);
});

window.addEventListener('pointermove', e => {
    if (!isPanningMonitor) return;
    const dx = e.clientX - monitorPanStartX;
    const dy = e.clientY - monitorPanStartY;
    monitorDragDist += Math.hypot(dx, dy);
    monitorZoom.panX = monitorPanStartPanX + dx;
    monitorZoom.panY = monitorPanStartPanY + dy;
    clampMonitorPan();
    applyMonitorZoom();
});

window.addEventListener('pointerup', e => {
    if (!isPanningMonitor) return;
    isPanningMonitor = false;
    el.stage.classList.remove('is-panning');
    el.stage.releasePointerCapture?.(e.pointerId);
});

/* ================================================================ Keyboard */
document.addEventListener('keydown', e => {
    if (e.target.matches('input, select, textarea')) return;

    switch (e.key.toLowerCase()) {
        case '+':
        case '=':
            stepMonitorZoom('in');
            break;
        case '-':
        case '_':
            stepMonitorZoom('out');
            break;
        case '0':
            resetMonitorZoom(true);
            break;
        case 'f':
            toggleFullscreen();
            break;
        case 'c':
            toggleCleanMode();
            break;
        case 'v':
            toggleVirtualCamera();
            break;
        case 'm':
            toggleMute();
            break;
        case 'h':
            toggleQuality();
            break;
        case 'l':
            toggleOverlay();
            break;
        case 'a':
            toggleAspect();
            break;
        case 'arrowleft':
            stepCamera(-1);
            break;
        case 'arrowright':
            stepCamera(1);
            break;
        case 'escape':
            if (state.cleanMode) toggleCleanMode();
            break;
        default:
            if (/^[1-9]$/.test(e.key)) {
                const idx = +e.key - 1;
                if (state.cameras[idx]) switchCameraById(state.cameras[idx].id);
            }
            return;
    }
    e.preventDefault();
});

/* ================================================================ Init */
(async function init() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('clean') === '1' || params.has('clean')) {
        state.cleanMode = true;
        document.body.classList.add('clean-mode');
        el.cleanBtn.classList.add('clean-active');
    }
    if (params.get('quality')) {
        state.quality = params.get('quality');
    }

    setupSync();

    // Fetch camera list directly from API as fallback/initialization
    try {
        const res = await fetch('/api/cameras');
        if (res.ok) {
            const data = await res.json();
            state.cameras = data.cameras || [];
            updateSelectorUI();

            // Check if specific cam param requested or saved in localStorage
            const reqId = params.get('cam');
            if (reqId) {
                const found = state.cameras.find(c => c.id === reqId);
                if (found) loadCamera(found, state.quality);
            } else if (!state.currentCam) {
                // Check localStorage
                const saved = localStorage.getItem('cv_dual_current_camera');
                if (saved) {
                    try {
                        const parsed = JSON.parse(saved);
                        if (parsed.camera) {
                            if (parsed.zoom) {
                                monitorZoom.zoom = Number(parsed.zoom.zoom) || 1.0;
                                monitorZoom.panX = Number(parsed.zoom.panX) || 0;
                                monitorZoom.panY = Number(parsed.zoom.panY) || 0;
                            }
                            loadCamera(parsed.camera, parsed.quality || state.quality);
                        }
                    } catch {}
                }
                if (!state.currentCam && state.cameras.length > 0) {
                    loadCamera(state.cameras[0], state.quality);
                }
            }
        }
    } catch (err) {
        console.warn('Failed to fetch initial camera list:', err);
    }
})();

