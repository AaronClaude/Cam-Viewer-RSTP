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
const state = {
    cameras: [],
    currentCam: null,
    quality: 'hd',
    qualityOverridden: false,
    aspect: 'contain', // contain (FIT) | cover (FILL) | fill (STRETCH)
    muted: true,
    cleanMode: false,
    currentStream: '',
};

const el = {
    app: $('#monitorApp'),
    stage: $('#videoStage'),
    player: $('#camPlayer'),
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
    syncStatus: $('#syncStatus'),
    syncLabel: $('#syncLabel'),
    camSelect: $('#camSelect'),
    prevCamBtn: $('#prevCamBtn'),
    nextCamBtn: $('#nextCamBtn'),
    aspectBtn: $('#aspectBtn'),
    aspectLabel: $('#aspectLabel'),
    qualityBtn: $('#qualityBtn'),
    qualityLabel: $('#qualityLabel'),
    audioBtn: $('#audioBtn'),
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

    if (!stream) {
        showState('error', cam.name, 'No RTSP stream available for this camera.');
        return;
    }

    // Do NOT destroy and recreate player if the stream is already active and assigned to this player
    if (!force && stream === state.currentStream && el.player) {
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
}

function onPlayerState({ state: s, message, transport, resolution }) {
    const isReady = el.player?.classList.contains('ready');
    if (s === 'playing') {
        el.player?.classList.add('ready');
        el.stateOverlay.hidden = true;
        el.liveBadge.hidden = false;
        el.resBadge.textContent = resolution || '--';
        el.transBadge.textContent = transport || 'WebRTC';
        if (el.player?.video) {
            el.player.video.muted = state.muted;
            el.player.video.style.objectFit = state.aspect;
        }
    } else if (s === 'buffering') {
        if (!isReady) {
            el.liveBadge.hidden = true;
            showState('loading', `Connecting to ${state.currentCam?.name || 'Camera'}…`, 'Buffering media stream…');
        }
    } else if (s === 'loading') {
        if (!isReady) {
            el.liveBadge.hidden = true;
            showState('loading', `Connecting to ${state.currentCam?.name || 'Camera'}…`, 'Buffering media stream…');
        }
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

let lastCamListKey = '';

function updateSelectorUI() {
    if (!state.cameras.length && state.currentCam) {
        state.cameras = [state.currentCam];
    }

    // Fingerprint camera list structure (count, IDs, names)
    const listKey = state.cameras.map(c => `${c.id}:${c.name}`).join('|');

    // Only rebuild DOM options if the camera list actually changed
    if (listKey !== lastCamListKey) {
        if (document.activeElement !== el.camSelect) {
            lastCamListKey = listKey;
            el.camSelect.innerHTML = state.cameras.map(c =>
                `<option value="${esc(c.id)}">${esc(c.name)}</option>`
            ).join('');
        }
    }

    // Keep selected camera value in sync without destroying options or interrupting user interaction
    if (state.currentCam && document.activeElement !== el.camSelect) {
        if (el.camSelect.value !== state.currentCam.id) {
            el.camSelect.value = state.currentCam.id;
        }
    }
}

/* ================================================================ Controls */
function toggleAspect() {
    const modes = ['contain', 'cover', 'fill'];
    const labels = { contain: 'FIT', cover: 'FILL', fill: 'STRETCH' };
    const nextIdx = (modes.indexOf(state.aspect) + 1) % modes.length;
    state.aspect = modes[nextIdx];
    localStorage.setItem('cv_monitor_aspect', state.aspect);
    el.aspectLabel.textContent = labels[state.aspect];
    if (el.player?.video) {
        el.player.video.style.objectFit = state.aspect;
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
    state.qualityOverridden = true;
    loadCamera(state.currentCam, nextQuality, { force: true });
}

function toggleMute() {
    state.muted = !state.muted;
    localStorage.setItem('cv_monitor_muted', state.muted);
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

let syncTimer = null;

function setSyncStatus(synced) {
    clearTimeout(syncTimer);
    if (!el.syncStatus) return;

    if (synced) {
        el.syncStatus.classList.remove('disconnected');
        if (el.syncLabel) el.syncLabel.textContent = 'Synced';
        el.syncStatus.title = 'Synchronized with CamViewer main window';

        // Revert to Standalone if no heartbeat / sync message is received for > 4.5s
        syncTimer = setTimeout(() => {
            setSyncStatus(false);
        }, 4500);
    } else {
        el.syncStatus.classList.add('disconnected');
        if (el.syncLabel) el.syncLabel.textContent = 'Standalone';
        el.syncStatus.title = 'Main window disconnected or running standalone (OBS source)';
    }
}

/* ================================================================ Sync with Main */
function setupSync() {
    setSyncStatus(false);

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

    // Setup worker background keep-alive for uninterrupted OBS/vMix streaming
    setupBackgroundKeepAlive();

    window.addEventListener('beforeunload', () => {
        if (backgroundWatchdog) backgroundWatchdog.stop();
        if (channel) {
            try { channel.postMessage({ type: 'MONITOR_CLOSING' }); } catch {}
        }
        if (el.player) {
            try { el.player.destroy(); } catch {}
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
    if (data.type === 'MAIN_CLOSING') {
        setSyncStatus(false);
        return;
    }
    if (data.type === 'HEARTBEAT_ACK') {
        setSyncStatus(true);
        return;
    }
    if (data.type === 'ACTIVE_STATE') {
        setSyncStatus(true);
        if (data.allCameras && Array.isArray(data.allCameras)) {
            state.cameras = data.allCameras;
            updateSelectorUI();
        }
        if (data.camera) {
            const isDifferentCam = !state.currentCam || state.currentCam.id !== data.camera.id;
            const targetQuality = state.qualityOverridden ? state.quality : (data.quality || state.quality);

            if (isDifferentCam) {
                loadCamera(data.camera, targetQuality);
            } else {
                // Same camera: update metadata without reloading stream
                state.currentCam = data.camera;
                updateHeaderUI();
                // If main window quality changed and monitor quality was not explicitly overridden locally, follow main:
                if (!state.qualityOverridden && data.quality && data.quality !== state.quality) {
                    loadCamera(data.camera, data.quality);
                }
            }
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
        case 'm':
            toggleMute();
            break;
        case 'h':
            toggleQuality();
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
        state.qualityOverridden = true;
    }

    const validAspects = ['contain', 'cover', 'fill'];
    const aspectParam = params.get('aspect');
    if (aspectParam && validAspects.includes(aspectParam)) {
        state.aspect = aspectParam;
    } else {
        const savedAspect = localStorage.getItem('cv_monitor_aspect');
        if (savedAspect && validAspects.includes(savedAspect)) {
            state.aspect = savedAspect;
        }
    }
    const aspectLabels = { contain: 'FIT', cover: 'FILL', fill: 'STRETCH' };
    if (el.aspectLabel) el.aspectLabel.textContent = aspectLabels[state.aspect] || 'FIT';

    if (params.get('audio') === '1' || params.get('muted') === '0') {
        state.muted = false;
    } else if (params.get('muted') === '1') {
        state.muted = true;
    } else {
        const savedMuted = localStorage.getItem('cv_monitor_muted');
        if (savedMuted !== null) state.muted = savedMuted === 'true';
    }
    if (el.audioBtn) el.audioBtn.innerHTML = state.muted ? ICON.mute : ICON.sound;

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

