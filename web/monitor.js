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

    if (hasOverlay) {
        const url = `/api/cameras/${cam.id}/overlay/render?t=${cam.overlay._v || Date.now()}`;
        el.overlayImg.src = url;
        el.overlayImg.style.opacity = cam.overlay.opacity ?? 1;
        el.overlayImg.style.objectFit = state.aspect || 'contain';

        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        img.onload = () => {
            currentOverlayImage = img;
        };
    } else {
        el.overlayImg.src = '';
        currentOverlayImage = null;
    }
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
    const qualityChanged = state.quality !== quality;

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

    if (!force && stream === state.currentStream && el.player && el.player.state === 'playing') {
        return;
    }

    state.currentStream = stream;
    showOsd(cam.name, quality);
    showState('loading', `Connecting to ${cam.name}…`, 'Negotiating WebRTC stream');

    // Re-create player to cleanly drop previous peer connections and websocket
    if (el.player) {
        el.player.destroy();
        el.player = null;
    }

    const player = document.createElement('cam-player');
    player.id = 'camPlayer';
    player.background = true;
    player.visibilityCheck = false;
    player.setAttribute('background', '');
    player.setAttribute('fit', state.aspect);
    el.player = player;
    el.stage.prepend(player);

    player.addEventListener('state', e => onPlayerState(e.detail));

    player.src = `/api/ws?src=${encodeURIComponent(stream)}`;
    if (player.video) {
        player.video.autoplay = true;
        player.video.playsInline = true;
        player.video.muted = state.muted;
        player.video.style.objectFit = state.aspect;
        player.video.play().catch(() => {});
    }

    // Safety fallback timer if HD stream hangs or is rejected by camera
    if (quality === 'hd' && cam.streams?.sd && !state._fallbackTried) {
        player._connectTimer = setTimeout(() => {
            if (player.state !== 'playing' && !state._fallbackTried) {
                state._fallbackTried = true;
                console.warn(`[DualMonitor] HD stream timeout for ${cam.name}, switching to SD...`);
                playStream(cam, 'sd', true);
            }
        }, 5000);
    }
}

function onPlayerState({ state: s, message, transport, resolution }) {
    if (s === 'playing') {
        if (el.player?._connectTimer) clearTimeout(el.player._connectTimer);
        state._fallbackTried = false;
        el.stateOverlay.hidden = true;
        el.liveBadge.hidden = false;
        el.resBadge.textContent = resolution || '--';
        el.transBadge.textContent = transport || 'WebRTC';
        if (el.player?.video) {
            el.player.video.muted = state.muted;
            el.player.video.style.objectFit = state.aspect;
        }
    } else if (s === 'error' && state.quality === 'hd' && state.currentCam?.streams?.sd && !state._fallbackTried) {
        if (el.player?._connectTimer) clearTimeout(el.player._connectTimer);
        state._fallbackTried = true;
        console.warn(`[DualMonitor] HD stream failed for ${state.currentCam.name}, falling back to SD...`);
        playStream(state.currentCam, 'sd', true);
        return;
    } else if (s === 'buffering' || s === 'loading') {
        el.liveBadge.hidden = true;
        showState('loading', `Connecting to ${state.currentCam?.name || 'Camera'}…`, 'Buffering media stream…');
    } else if (s === 'reconnecting') {
        el.liveBadge.hidden = true;
        showState('loading', 'Reconnecting to stream…', 'Stream lost, attempting reconnect');
    } else if (s === 'error') {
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

    // Broadcast change back to main window so main window follows
    if (channel) {
        try {
            channel.postMessage({ type: 'SWITCH_CAMERA', id: cam.id });
        } catch {}
    }
    try {
        localStorage.setItem('cv_monitor_switch_cam', JSON.stringify({ id: cam.id, time: Date.now() }));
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
                        camera: data.camera,
                        quality: data.quality || 'hd',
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

function handleSyncMessage(data) {
    if (!data) return;
    if (data.type === 'ACTIVE_STATE') {
        if (data.allCameras && Array.isArray(data.allCameras)) {
            state.cameras = data.allCameras;
        }
        if (data.camera) {
            loadCamera(data.camera, data.quality || state.quality);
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

el.prevCamBtn.addEventListener('click', () => stepCamera(-1));
el.nextCamBtn.addEventListener('click', () => stepCamera(1));
el.camSelect.addEventListener('change', e => switchCameraById(e.target.value));

// Double click anywhere on stage toggles fullscreen (or exits clean mode)
el.stage.addEventListener('dblclick', () => {
    if (state.cleanMode) {
        toggleCleanMode();
    } else {
        toggleFullscreen();
    }
});

/* ================================================================ Keyboard */
document.addEventListener('keydown', e => {
    if (e.target.matches('input, select, textarea')) return;

    switch (e.key.toLowerCase()) {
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
                        if (parsed.camera) loadCamera(parsed.camera, parsed.quality || state.quality);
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

