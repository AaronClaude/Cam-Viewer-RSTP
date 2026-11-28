import './player.js';

/* ================================================================ helpers */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem('cv_' + k)) ?? d; } catch { return d; } },
    set: (k, v) => {
        try {
            localStorage.setItem('cv_' + k, JSON.stringify(v));
        } catch (e) {
            // QuotaExceededError: purge thumbnail caches and retry once
            try {
                for (let i = localStorage.length - 1; i >= 0; i--) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('cv_thumb_')) {
                        localStorage.removeItem(key);
                    }
                }
                localStorage.setItem('cv_' + k, JSON.stringify(v));
            } catch {
                // If storage is full or disabled, gracefully degrade without breaking UI
            }
        }
    },
};

async function api(path, opts = {}) {
    const res = await fetch(path, {
        headers: {'Content-Type': 'application/json'},
        ...opts,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    return res.json();
}

const ICON = {
    cam: '<svg viewBox="0 0 24 24"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m23 9-6 6M17 9l6 6"/></svg>',
    sound: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
    snap: '<svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    alert: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    left: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    ptz: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m12 6 2.5 2.5h-5L12 6zM12 18l2.5-2.5h-5L12 18zM6 12l2.5-2.5v5L6 12zM18 12l-2.5-2.5v5L18 12z"/><circle cx="12" cy="12" r="1.5"/></svg>',
    zoomIn: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35M11 8v6M8 11h6"/></svg>',
    reboot: '<svg viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>',
    zoomOut: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35M8 11h6"/></svg>',
    overlay: '<svg viewBox="0 0 24 24"><path d="m12 2 10 5-10 5L2 7l10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>',
};

const BRAND_HINTS = {
    tapo: 'Use the <b>Camera Account</b> created in the Tapo app → Camera Settings → Advanced Settings → Camera Account (not your TP-Link cloud login).',
    hikvision: 'Use the camera or NVR <b>admin</b> login. Channel 101 = HD, 102 = SD.',
    dahua: 'Use the camera or NVR <b>admin</b> login. subtype=0 = HD, subtype=1 = SD.',
    reolink: 'Use the Reolink device login. Enable RTSP in the Reolink app if needed.',
    custom: 'Enter the RTSP path under <b>Advanced</b>. Check your camera manual for the exact URL.',
};

/* ================================================================ state */
const state = {
    cameras: [],
    presets: {},
    selectedId: store.get('selected', null),
    layout: store.get('layout', 1),
    quality: store.get('quality', 'hd'),
    muted: true,
    page: 0,
    filter: '',
    tourTimer: 0,
    loaded: false,
};

const el = {
    app: $('#app'), stage: $('#stage'), list: $('#camList'),
    title: $('#viewTitle'), subtitle: $('#viewSubtitle'),
    search: $('#search'), toasts: $('#toasts'),
};

const camById = id => state.cameras.find(c => c.id === id);
const selected = () => camById(state.selectedId) || state.cameras[0] || null;
const thumbOf = id => store.get('thumb_' + id, null);

/* ================================================================ toasts */
function toast(msg, kind = '') {
    const t = document.createElement('div');
    t.className = 'toast';
    const dot = kind ? `<span class="dot ${kind}"></span>` : '';
    t.innerHTML = `${dot}<span>${msg}</span>`;
    el.toasts.append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3500);
}

/* ================================================================ sidebar */
function renderSidebar() {
    const resetBtn = $('#resetCamsBtn');
    if (resetBtn) resetBtn.hidden = state.cameras.length === 0;

    const q = state.filter.toLowerCase();
    const cams = state.cameras.filter(c =>
        !q || c.name.toLowerCase().includes(q) || c.host.includes(q) || (c.group || '').toLowerCase().includes(q));

    if (!state.cameras.length) {
        el.list.innerHTML = `<div class="sidebar-empty">No cameras yet.</div>`;
        return;
    }
    if (!cams.length) {
        el.list.innerHTML = `<div class="sidebar-empty">No match for “${esc(state.filter)}”.</div>`;
        return;
    }

    const groups = new Map();
    for (const c of cams) {
        const g = c.group || 'Cameras';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(c);
    }

    const sel = selected();
    let html = '';
    for (const [g, list] of groups) {
        const online = list.filter(c => c.status.status === 'online').length;
        html += `<div class="group-label"><span>${esc(g)}</span><span>${online}/${list.length}</span></div>`;
        for (const c of list) {
            const idx = state.cameras.indexOf(c);
            const thumb = thumbOf(c.id);
            html += `
            <div class="cam-item ${sel && sel.id === c.id ? 'active' : ''}" data-id="${c.id}" draggable="true" role="button" tabindex="0">
                <div class="cam-thumb">${thumb ? `<img src="${thumb}" alt="">` : ICON.cam}</div>
                <div class="cam-meta">
                    <div class="cam-name">${esc(c.name)}</div>
                    <div class="cam-sub"><span class="dot ${c.status.status}"></span>${esc(c.host)}</div>
                </div>
                ${idx < 9 ? `<span class="cam-key">${idx + 1}</span>` : ''}
                <button class="cam-edit" data-edit="${c.id}" title="Edit camera">${ICON.edit}</button>
            </div>`;
        }
    }
    el.list.innerHTML = html;
}

el.list.addEventListener('click', e => {
    const edit = e.target.closest('[data-edit]');
    if (edit) { e.stopPropagation(); openModal(camById(edit.dataset.edit)); return; }
    const item = e.target.closest('.cam-item');
    if (item) { selectCamera(item.dataset.id, {fromList: true}); el.app.classList.remove('menu-open'); }
});
el.list.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.classList.contains('cam-item')) selectCamera(e.target.dataset.id);
});

// drag to reorder
let dragId = null;
el.list.addEventListener('dragstart', e => {
    const item = e.target.closest('.cam-item');
    if (!item) return;
    dragId = item.dataset.id;
    item.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
});
el.list.addEventListener('dragover', e => {
    const item = e.target.closest('.cam-item');
    if (!dragId || !item) return;
    e.preventDefault();
    $$('.drop-before', el.list).forEach(x => x.classList.remove('drop-before'));
    if (item.dataset.id !== dragId) item.classList.add('drop-before');
});
el.list.addEventListener('dragend', () => {
    dragId = null;
    $$('.dragging, .drop-before', el.list).forEach(x => x.classList.remove('dragging', 'drop-before'));
});
el.list.addEventListener('drop', async e => {
    const item = e.target.closest('.cam-item');
    if (!dragId || !item || item.dataset.id === dragId) return;
    e.preventDefault();
    const moving = camById(dragId);
    state.cameras.splice(state.cameras.indexOf(moving), 1);
    state.cameras.splice(state.cameras.indexOf(camById(item.dataset.id)), 0, moving);
    renderSidebar();
    renderStage();
    api('/api/cameras/reorder', {method: 'POST', body: {order: state.cameras.map(c => c.id)}}).catch(() => {});
});

el.search.addEventListener('input', () => { state.filter = el.search.value.trim(); renderSidebar(); });

/* ================================================================ tiles */
function streamFor(cam, quality) {
    return cam.streams[quality] || cam.streams.hd;
}

function createTile(cam, {quality = 'hd', single = false} = {}) {
    const tile = document.createElement('div');
    const ovlActive = Boolean(cam.overlay && cam.overlay.enabled);
    tile.className = 'tile' + (ovlActive ? ' has-graphic-overlay' : '');
    tile.dataset.id = cam.id;
    const ovlUrl = ovlActive ? `/api/cameras/${cam.id}/overlay/render?t=${cam.overlay._v || Date.now()}` : '';
    const ovlOpacity = cam.overlay?.opacity ?? 1;

    tile.innerHTML = `
        <div class="cam-graphic-overlay ${ovlActive ? '' : 'hidden'}" data-overlay-id="${cam.id}">
            ${ovlActive ? `<img src="${ovlUrl}" crossorigin="anonymous" style="opacity: ${ovlOpacity}" alt="Overlay">` : ''}
        </div>
        <div class="tile-state"></div>
        <div class="tile-overlay">
            <div class="tile-top">
                <span class="dot ${cam.status.status}"></span>
                <span class="tile-name">${esc(cam.name)}</span>
                <div class="tile-info">
                    <button type="button" class="badge zoom-badge" hidden title="Zoom active (Click to reset 1×)">🔍 <span class="zoom-level">1.0×</span></button>
                    <span class="badge meta" hidden></span>
                    <span class="badge live" hidden>LIVE</span>
                </div>
            </div>
            <div class="tile-bottom">
                <div class="controls">
                    <button class="ctrl" data-act="ptz" title="Pan / Tilt controls (P)">${ICON.ptz}</button>
                    <button class="ctrl" data-act="zoom-in" title="Zoom In (+)">${ICON.zoomIn}</button>
                    <button class="ctrl" data-act="zoom-out" title="Zoom Out (−)">${ICON.zoomOut}</button>
                    <button class="ctrl zoom-reset-ctrl" data-act="zoom-reset" title="Reset Zoom to 1.0× (0)" hidden><span class="zoom-level-text">1.0×</span></button>
                    <button class="ctrl ${ovlActive ? 'has-overlay' : ''}" data-act="overlay" title="Camera Overlay (GTZIP / Image) (L)">${ICON.overlay}</button>
                    <button class="ctrl" data-act="reboot" title="Reboot camera (ONVIF)">${ICON.reboot}</button>
                    ${single ? `
                    <button class="ctrl" data-act="mute" title="Mute / unmute (M)">${state.muted ? ICON.mute : ICON.sound}</button>
                    ${cam.streams.sd ? `<button class="ctrl" data-act="quality" title="Toggle HD / SD (H)">${quality.toUpperCase()}</button>` : ''}
                    <button class="ctrl" data-act="snap" title="Snapshot (C)">${ICON.snap}</button>
                    <button class="ctrl" data-act="edit" title="Camera settings">${ICON.gear}</button>
                    ` : ''}
                    <button class="ctrl" data-act="full" title="Fullscreen (F)">${ICON.full}</button>
                </div>
            </div>
        </div>`;
    attachPlayer(tile, cam, quality);
    applyTileZoom(tile);
    return tile;
}

function attachPlayer(tile, cam, quality, { force = false } = {}) {
    const old = $('cam-player', tile);
    if (old) old.destroy();
    if (tile._connectTimer) clearTimeout(tile._connectTimer);
    tile.classList.remove('playing');
    tile.dataset.quality = quality;

    const thumb = thumbOf(cam.id);
    tile.style.background = thumb
        ? `linear-gradient(rgba(5,8,13,.55), rgba(5,8,13,.55)), url(${thumb}) center/cover #05080d`
        : '';

    const player = document.createElement('cam-player');
    player.addEventListener('state', e => onPlayerState(tile, cam, player, e.detail));
    tile.prepend(player);
    player.src = `/api/ws?src=${encodeURIComponent(streamFor(cam, quality))}`;
    if (player.video) player.video.muted = state.muted;

    // If attempting HD and SD is available, set a safety fallback timer in case HD encoder is busy/hung
    if (quality === 'hd' && cam.streams?.sd && !tile._fallbackTried) {
        tile._connectTimer = setTimeout(() => {
            if (!tile.classList.contains('playing') && !tile._fallbackTried) {
                tile._fallbackTried = true;
                console.warn(`[CamViewer] HD stream timeout for ${cam.name}, switching to SD...`);
                attachPlayer(tile, cam, 'sd');
            }
        }, 5000);
    }

    return player;
}

function onPlayerState(tile, cam, player, {state: s, message, transport, resolution}) {
    if (s === 'playing') {
        if (tile._connectTimer) clearTimeout(tile._connectTimer);
        tile._fallbackTried = false;
    } else if (s === 'error' && tile.dataset.quality === 'hd' && cam.streams?.sd && !tile._fallbackTried) {
        if (tile._connectTimer) clearTimeout(tile._connectTimer);
        tile._fallbackTried = true;
        console.warn(`[CamViewer] HD stream error for ${cam.name}, falling back to SD...`);
        attachPlayer(tile, cam, 'sd');
        return;
    }

    const live = $('.badge.live', tile);
    const meta = $('.badge.meta', tile);
    const playing = s === 'playing' || (s === 'buffering' && player.classList.contains('ready'));

    tile.classList.toggle('playing', playing);
    player.classList.toggle('ready', playing);
    live.hidden = !playing;
    if (s === 'playing' && player.video && tile.closest('.single')) player.video.muted = state.muted;
    if (playing) applyTileZoom(tile);

    const info = [transport, resolution].filter(Boolean).join(' · ');
    meta.textContent = info;
    meta.hidden = !playing || !info;

    if (playing) {
        if (!player._thumbTimer) {
            const save = () => saveThumb(cam.id, player);
            setTimeout(save, 1500);
            player._thumbTimer = setInterval(save, 60000);
        }
        if (player.video && 'requestVideoFrameCallback' in player.video && !player.video._rvfcHooked) {
            player.video._rvfcHooked = true;
            const onFrame = () => {
                player.video._renderedFrames = (player.video._renderedFrames || 0) + 1;
                if (player.isConnected && !player.video.paused) {
                    player.video.requestVideoFrameCallback(onFrame);
                } else {
                    player.video._rvfcHooked = false;
                }
            };
            player.video.requestVideoFrameCallback(onFrame);
        }
    }
    renderTileState(tile, cam, s, message);
}

function renderTileState(tile, cam, s, message = '') {
    const box = $('.tile-state', tile);
    const status = camById(cam.id)?.status || cam.status;
    if (s === 'playing' || s === 'buffering') { box.innerHTML = ''; return; }

    // If fallback was just triggered, show loading instead of error box
    if (tile._fallbackTried && s !== 'error') {
        box.innerHTML = `<div class="box"><div class="spinner"></div><div class="msg">Connecting to SD stream…</div></div>`;
        return;
    }

    // Prefer the backend's diagnosis (wrong password, offline...) over a generic spinner.
    const problem = ['auth', 'offline', 'notfound'].includes(status.status);
    if (s === 'error' || status.status === 'offline') {
        const isAuth = status.status === 'auth';
        const title = isAuth ? 'Login failed' : status.status === 'offline' ? 'Camera offline' : 'Can’t play stream';
        const msg = problem ? status.message : (message || 'The stream could not be started.');
        box.innerHTML = `
            <div class="box">
                <div class="state-icon ${isAuth ? 'warn' : ''}">${isAuth ? ICON.lock : ICON.alert}</div>
                <div class="title">${title}</div>
                <div class="msg">${esc(msg || 'The stream could not be started.')}</div>
                <div class="actions">
                    <button class="btn btn-ghost" data-act="retry">Retry</button>
                    <button class="btn btn-ghost" data-act="reboot">Reboot</button>
                    <button class="btn btn-ghost" data-act="edit">Edit camera</button>
                </div>
            </div>`;
        return;
    }
    const label = s === 'reconnecting' ? 'Reconnecting…' : `Connecting to ${esc(cam.name)}…`;
    box.innerHTML = `<div class="box"><div class="spinner"></div><div class="msg">${label}</div></div>`;
}

function saveThumb(id, player) {
    const data = player.snapshot(320, 0.7);
    if (!data) return;
    try { store.set('thumb_' + id, data); } catch { /* quota */ }
    $$(`.cam-item[data-id="${id}"] .cam-thumb`).forEach(t => t.innerHTML = `<img src="${data}" alt="">`);
    $$(`.strip-item[data-id="${id}"]`).forEach(t => {
        const img = $('img', t);
        if (img) img.src = data; else t.insertAdjacentHTML('afterbegin', `<img src="${data}" alt="">`);
    });
}

function snapshot(tile) {
    const player = $('cam-player', tile);
    const cam = camById(tile.dataset.id);
    const video = player?.video;

    if (!video || !video.videoWidth) {
        const data = player?.snapshot();
        if (!data) { toast('No video frame yet.'); return; }
        const a = document.createElement('a');
        const ts = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
        a.href = data;
        a.download = `${cam.name.replace(/[^\w\-]+/g, '_')}_${ts}.jpg`;
        a.click();
        toast(`Snapshot saved: ${esc(cam.name)}`, 'online');
        return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');

    const zs = getZoomState(cam?.id);
    const isZoomed = zs && zs.zoom > 1.01;
    if (isZoomed) {
        const rect = tile.getBoundingClientRect();
        const renderScale = Math.min(rect.width / canvas.width, rect.height / canvas.height) || 1;
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.translate(zs.panX / renderScale, zs.panY / renderScale);
        ctx.scale(zs.zoom, zs.zoom);
        ctx.translate(-cx, -cy);
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    if (isZoomed) {
        ctx.restore();
    }

    const overlayImg = $('.cam-graphic-overlay img', tile);
    if (overlayImg && cam?.overlay?.enabled && overlayImg.complete && overlayImg.naturalWidth > 0) {
        try {
            ctx.save();
            ctx.globalAlpha = cam.overlay.opacity ?? 1.0;
            ctx.drawImage(overlayImg, 0, 0, canvas.width, canvas.height);
            ctx.restore();
        } catch (e) {
            console.warn('Could not draw overlay onto snapshot canvas:', e);
        }
    }

    let data;
    try {
        data = canvas.toDataURL('image/jpeg', 0.92);
    } catch (err) {
        console.warn('Canvas export tainted by overlay, falling back to clean video snapshot:', err);
        const cleanCanvas = document.createElement('canvas');
        cleanCanvas.width = video.videoWidth;
        cleanCanvas.height = video.videoHeight;
        const cCtx = cleanCanvas.getContext('2d');
        if (isZoomed) {
            const rect = tile.getBoundingClientRect();
            const renderScale = Math.min(rect.width / cleanCanvas.width, rect.height / cleanCanvas.height) || 1;
            const cx = cleanCanvas.width / 2;
            const cy = cleanCanvas.height / 2;
            cCtx.save();
            cCtx.translate(cx, cy);
            cCtx.translate(zs.panX / renderScale, zs.panY / renderScale);
            cCtx.scale(zs.zoom, zs.zoom);
            cCtx.translate(-cx, -cy);
        }
        cCtx.drawImage(video, 0, 0);
        if (isZoomed) cCtx.restore();
        data = cleanCanvas.toDataURL('image/jpeg', 0.92);
    }

    const a = document.createElement('a');
    const ts = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    a.href = data;
    a.download = `${cam.name.replace(/[^\w\-]+/g, '_')}_${ts}.jpg`;
    a.click();
    toast(`Snapshot saved: ${esc(cam.name)}`, 'online');
}

function toggleFullscreen(tile) {
    if (document.fullscreenElement) document.exitFullscreen();
    else tile?.requestFullscreen?.();
}

function setMuted(muted) {
    state.muted = muted;
    $$('cam-player').forEach(p => { if (p.video) p.video.muted = true; });
    const tile = $('.single .tile');
    const p = tile && $('cam-player', tile);
    if (p?.video) { p.video.muted = muted; if (!muted) p.video.play().catch(() => {}); }
    const btn = tile && $('[data-act="mute"]', tile);
    if (btn) btn.innerHTML = muted ? ICON.mute : ICON.sound;
}

/* ================================================================ CCTV Zoom & Pan */
const camZoomState = new Map();

function getZoomState(camId) {
    if (!camId) return { zoom: 1.0, panX: 0, panY: 0 };
    if (!camZoomState.has(camId)) {
        camZoomState.set(camId, { zoom: 1.0, panX: 0, panY: 0 });
    }
    return camZoomState.get(camId);
}

function clampPan(tile, zs) {
    if (zs.zoom <= 1.02) {
        zs.panX = 0;
        zs.panY = 0;
        return;
    }
    const rect = tile.getBoundingClientRect();
    const w = rect.width || 640;
    const h = rect.height || 360;
    const maxPanX = (w * (zs.zoom - 1)) / 2;
    const maxPanY = (h * (zs.zoom - 1)) / 2;
    zs.panX = Math.max(-maxPanX, Math.min(maxPanX, zs.panX));
    zs.panY = Math.max(-maxPanY, Math.min(maxPanY, zs.panY));
}

function applyTileZoom(tile, { smooth = false, sync = true } = {}) {
    if (!tile) return;
    const camId = tile.dataset.id;
    const zs = getZoomState(camId);
    const player = $('cam-player', tile);
    const video = player?.video || $('video', tile);
    const overlay = $('.cam-graphic-overlay', tile);

    if (smooth) {
        tile.classList.add('zoom-animating');
        if (video) video.style.transition = 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
        clearTimeout(tile._zoomAnimTimer);
        tile._zoomAnimTimer = setTimeout(() => {
            tile.classList.remove('zoom-animating');
            if (video) video.style.transition = '';
        }, 240);
    } else {
        tile.classList.remove('zoom-animating');
        if (video) video.style.transition = '';
    }

    if (zs.zoom <= 1.02) {
        zs.zoom = 1.0;
        zs.panX = 0;
        zs.panY = 0;
        if (player?.setTransform) {
            player.setTransform('');
        } else {
            if (player) { player.style.transform = ''; player.style.transformOrigin = ''; }
            if (video) { video.style.transform = ''; video.style.transformOrigin = ''; }
        }
        if (overlay) { overlay.style.transform = ''; overlay.style.transformOrigin = ''; }
        tile.classList.remove('is-zoomed');
    } else {
        const transformStr = `translate(${zs.panX.toFixed(1)}px, ${zs.panY.toFixed(1)}px) scale(${zs.zoom.toFixed(3)})`;
        if (player?.setTransform) {
            player.setTransform(transformStr);
        } else {
            if (player) {
                player.style.transform = '';
                player.style.transformOrigin = '';
            }
            if (video) {
                video.style.transform = transformStr;
                video.style.transformOrigin = 'center center';
            }
        }
        if (overlay) {
            overlay.style.transform = '';
            overlay.style.transformOrigin = '';
        }
        tile.classList.add('is-zoomed');
    }

    // Sync zoom state with dual monitor if this camera is selected
    if (sync && tile.dataset.id === selected()?.id) {
        sendStateToMonitor(false, { syncZoom: true });
    }

    // Update zoom badge in tile header
    const badge = $('.zoom-badge', tile);
    if (badge) {
        if (zs.zoom > 1.02) {
            badge.hidden = false;
            const lvl = $('.zoom-level', badge);
            if (lvl) lvl.textContent = `${zs.zoom.toFixed(1)}×`;
        } else {
            badge.hidden = true;
        }
    }

    // Update zoom reset pill in tile controls dock
    const resetCtrl = $('.zoom-reset-ctrl', tile);
    if (resetCtrl) {
        if (zs.zoom > 1.02) {
            resetCtrl.hidden = false;
            const txt = $('.zoom-level-text', resetCtrl);
            if (txt) txt.textContent = `${zs.zoom.toFixed(1)}×`;
        } else {
            resetCtrl.hidden = true;
        }
    }

    // Update PTZ pad reset button if open
    const ptzPad = $('.ptz-pad', tile);
    if (ptzPad) {
        const resetBtn = $('[data-zoom="reset"]', ptzPad);
        if (resetBtn) {
            resetBtn.textContent = zs.zoom > 1.02 ? `${zs.zoom.toFixed(1)}×` : '1×';
            resetBtn.classList.toggle('active', zs.zoom > 1.02);
        }
    }
}

function resetTileZoom(tile, smooth = true) {
    if (!tile) return;
    const camId = tile.dataset.id;
    const zs = getZoomState(camId);
    zs.zoom = 1.0;
    zs.panX = 0;
    zs.panY = 0;
    applyTileZoom(tile, { smooth });
}

function stepTileZoom(tile, direction = 'in', stepFactor = 1.25, { sendPtzZoom = true } = {}) {
    if (!tile) return;
    const camId = tile.dataset.id;
    const zs = getZoomState(camId);
    let newZoom = direction === 'in' ? zs.zoom * stepFactor : zs.zoom / stepFactor;
    newZoom = Math.max(1.0, Math.min(8.0, newZoom));
    if (newZoom <= 1.03) {
        resetTileZoom(tile, true);
    } else {
        zs.zoom = newZoom;
        clampPan(tile, zs);
        applyTileZoom(tile, { smooth: true });
    }

    // Send ONVIF PTZ zoom command if camera supports optical zoom
    if (camId && sendPtzZoom) {
        const onvifDir = direction === 'in' ? 'zoom_in' : 'zoom_out';
        sendPtz(camId, 'step', onvifDir, 0.4).catch(() => {});
    }
}

function onTileWheel(tile, e) {
    if (e.target.closest('.ptz-pad, .controls, .modal-body, .strip, input, select')) return;
    e.preventDefault();

    const camId = tile.dataset.id;
    const zs = getZoomState(camId);
    const rect = tile.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const mx = e.clientX - cx;
    const my = e.clientY - cy;

    const oldZoom = zs.zoom;
    const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
    let newZoom = Math.max(1.0, Math.min(8.0, oldZoom * factor));

    if (newZoom <= 1.03) {
        resetTileZoom(tile, true);
        return;
    }

    const scaleRatio = newZoom / oldZoom;
    zs.panX = (zs.panX - mx) * scaleRatio + mx;
    zs.panY = (zs.panY - my) * scaleRatio + my;
    zs.zoom = newZoom;

    clampPan(tile, zs);
    applyTileZoom(tile);
}

let isPanningTile = false;
let panStartX = 0, panStartY = 0;
let panStartPanX = 0, panStartPanY = 0;
let panDragDistance = 0;
let activePanTile = null;

function onTilePointerDown(tile, e) {
    if (e.button !== 0) return;
    if (e.target.closest('button, input, a, .controls, .ptz-pad, [data-act]')) return;
    const zs = getZoomState(tile.dataset.id);
    if (zs.zoom <= 1.02) return;

    isPanningTile = true;
    activePanTile = tile;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panStartPanX = zs.panX;
    panStartPanY = zs.panY;
    panDragDistance = 0;
    tile.classList.add('is-panning');
    tile.setPointerCapture?.(e.pointerId);
}

function onTilePointerMove(tile, e) {
    if (!isPanningTile || activePanTile !== tile) return;
    const dx = e.clientX - panStartX;
    const dy = e.clientY - panStartY;
    panDragDistance += Math.hypot(dx, dy);
    const zs = getZoomState(tile.dataset.id);
    zs.panX = panStartPanX + dx;
    zs.panY = panStartPanY + dy;
    clampPan(tile, zs);
    applyTileZoom(tile);
}

function onTilePointerUp(tile, e) {
    if (!isPanningTile) return;
    isPanningTile = false;
    activePanTile = null;
    tile.classList.remove('is-panning');
    tile.releasePointerCapture?.(e.pointerId);
    if (tile.dataset.id === selected()?.id) {
        sendStateToMonitor(true, { syncZoom: true });
    }
}

/* ================================================================ PTZ */
function togglePtz(tile) {
    if (!tile) return;
    const existing = $('.ptz-pad', tile);
    if (existing) {
        existing.remove();
        $('[data-act="ptz"]', tile)?.classList.remove('on');
        return;
    }
    $$('.ptz-pad').forEach(p => {
        const t = p.closest('.tile');
        $('[data-act="ptz"]', t)?.classList.remove('on');
        p.remove();
    });

    const camId = tile.dataset.id;
    const pad = document.createElement('div');
    pad.className = 'ptz-pad';
    pad.dataset.cam = camId;
    pad.innerHTML = `
        <button class="ptz-pad-close" data-ptz="close" title="Close controls">${ICON.x}</button>
        <div class="ptz-dpad">
            <button class="ptz-btn up" data-dir="up" title="Tilt Up (W / ↑)">
                <svg viewBox="0 0 24 24"><path d="m18 15-6-6-6 6"/></svg>
            </button>
            <button class="ptz-btn down" data-dir="down" title="Tilt Down (S / ↓)">
                <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <button class="ptz-btn left" data-dir="left" title="Pan Left (A / ←)">
                <svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>
            </button>
            <button class="ptz-btn right" data-dir="right" title="Pan Right (D / →)">
                <svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>
            </button>
            <div class="ptz-center">
                <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>
            </div>
        </div>
        <div class="ptz-zoom-strip">
            <button type="button" class="ptz-zoom-btn" data-zoom="in" title="Zoom In (+)">
                ${ICON.zoomIn}
            </button>
            <button type="button" class="ptz-zoom-btn reset" data-zoom="reset" title="Reset Zoom (1× / 0)">1×</button>
            <button type="button" class="ptz-zoom-btn" data-zoom="out" title="Zoom Out (−)">
                ${ICON.zoomOut}
            </button>
        </div>
    `;
    tile.append(pad);
    const zs = getZoomState(camId);
    const resetBtn = $('[data-zoom="reset"]', pad);
    if (resetBtn && zs.zoom > 1.02) {
        resetBtn.textContent = `${zs.zoom.toFixed(1)}×`;
        resetBtn.classList.add('active');
    }
    $('[data-act="ptz"]', tile)?.classList.add('on');
}

let ptzMoving = false;
let ptzHoldTimer = null;
let activePtzCamId = null;

function sendPtz(camId, action, direction, speed = 0.6) {
    if (!camId) return Promise.resolve();
    return api(`/api/cameras/${camId}/ptz`, {
        method: 'POST',
        body: { action, direction, speed, step: 0.08 }
    }).catch(() => {});
}

function startPtz(camId, dir, btn = null, pad = null) {
    if (!camId || !dir) return;
    activePtzCamId = camId;
    if (btn) btn.classList.add('active');
    if (pad) pad.classList.add('moving');
    ptzMoving = true;

    sendPtz(camId, 'step', dir);

    clearTimeout(ptzHoldTimer);
    ptzHoldTimer = setTimeout(() => {
        if (ptzMoving) {
            sendPtz(camId, 'move', dir, 0.6);
        }
    }, 280);
}

function startPtzMove(btn) {
    const pad = btn.closest('.ptz-pad');
    if (!pad) return;
    startPtz(pad.dataset.cam, btn.dataset.dir, btn, pad);
}

function stopPtzMove(btn) {
    clearTimeout(ptzHoldTimer);
    if (!ptzMoving) return;
    ptzMoving = false;
    const pad = btn?.closest('.ptz-pad') || $('.ptz-pad');
    const camId = activePtzCamId || pad?.dataset?.cam;
    if (pad) {
        pad.classList.remove('moving');
    }
    if (camId) {
        sendPtz(camId, 'stop');
    }
    activePtzCamId = null;
    $$('.ptz-btn.active').forEach(b => b.classList.remove('active'));
}

document.addEventListener('pointerdown', e => {
    const btn = e.target.closest('.ptz-btn');
    if (btn) {
        e.stopPropagation();
        e.preventDefault();
        startPtzMove(btn);
    }
});

document.addEventListener('pointerup', e => {
    if (ptzMoving) {
        e.stopPropagation();
        stopPtzMove(e.target.closest('.ptz-btn'));
    }
});

document.addEventListener('pointercancel', e => {
    if (ptzMoving) stopPtzMove();
});

window.addEventListener('blur', () => {
    if (ptzMoving) stopPtzMove();
});

el.stage.addEventListener('click', e => {
    if (panDragDistance > 6) {
        panDragDistance = 0;
        return;
    }
    const tile = e.target.closest('.tile');
    if (e.target.closest('[data-ptz="close"]')) {
        e.stopPropagation();
        if (ptzMoving) stopPtzMove();
        const p = e.target.closest('.ptz-pad');
        const t = p?.closest('.tile');
        $('[data-act="ptz"]', t)?.classList.remove('on');
        p?.remove();
        return;
    }
    const zoomBadge = e.target.closest('.zoom-badge');
    if (zoomBadge && tile) {
        e.stopPropagation();
        resetTileZoom(tile, true);
        toast('Zoom reset (1.0×)');
        return;
    }
    const zoomBtn = e.target.closest('.ptz-zoom-btn');
    if (zoomBtn && tile) {
        e.stopPropagation();
        const zAct = zoomBtn.dataset.zoom;
        if (zAct === 'in') {
            stepTileZoom(tile, 'in');
        } else if (zAct === 'out') {
            stepTileZoom(tile, 'out');
        } else if (zAct === 'reset') {
            resetTileZoom(tile, true);
            toast('Zoom reset (1.0×)');
        }
        return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) {
        e.stopPropagation();
        const cam = tile && camById(tile.dataset.id);
        switch (act) {
            case 'ptz': togglePtz(tile); break;
            case 'zoom-in':
            case 'zoom_in':
                stepTileZoom(tile, 'in');
                break;
            case 'zoom-out':
            case 'zoom_out':
                stepTileZoom(tile, 'out');
                break;
            case 'zoom-reset':
            case 'zoom_reset':
                resetTileZoom(tile, true);
                toast('Zoom reset (1.0×)');
                break;
            case 'overlay': openOverlayModal(cam); break;
            case 'mute': setMuted(!state.muted); break;
            case 'quality': toggleQuality(); break;
            case 'snap': snapshot(tile); break;
            case 'full': toggleFullscreen(tile); break;
            case 'edit': openModal(cam); break;
            case 'reboot': rebootCamera(cam); break;
            case 'retry': attachPlayer(tile, cam, tile.dataset.quality, { force: true }); break;
            case 'add': openModal(); break;
            case 'prev': changePage(-1); break;
            case 'next': changePage(1); break;
        }
        return;
    }
    // grid tile → open in single view
    if (tile && tile.closest('.grid') && tile.dataset.id) {
        state.selectedId = tile.dataset.id;
        store.set('selected', state.selectedId);
        setLayout(1);
    }
    const strip = e.target.closest('.strip-item');
    if (strip) selectCamera(strip.dataset.id);
});
el.stage.addEventListener('dblclick', e => {
    const tile = e.target.closest('.tile');
    if (!tile || e.target.closest('.controls, .ptz-pad')) return;
    const zs = getZoomState(tile.dataset.id);
    if (zs.zoom > 1.05) {
        e.stopPropagation();
        resetTileZoom(tile, true);
        toast('Zoom reset (1.0×)');
        return;
    }
    if (tile.closest('.single')) {
        toggleFullscreen(tile);
    }
});

// Interactive digital zoom (mouse wheel) and click-and-drag pan
el.stage.addEventListener('wheel', e => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    onTileWheel(tile, e);
}, { passive: false });

el.stage.addEventListener('pointerdown', e => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    onTilePointerDown(tile, e);
});

window.addEventListener('pointermove', e => {
    if (activePanTile) onTilePointerMove(activePanTile, e);
});

window.addEventListener('pointerup', e => {
    if (activePanTile) onTilePointerUp(activePanTile, e);
});

window.addEventListener('pointercancel', e => {
    if (activePanTile) onTilePointerUp(activePanTile, e);
});

// Autohide controls during mouse inactivity so overlays & video remain unobstructed
el.stage.addEventListener('mousemove', e => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    tile.classList.remove('idle-hide');
    tile.classList.add('show-controls');
    if (tile._idleTimer) clearTimeout(tile._idleTimer);
    tile._idleTimer = setTimeout(() => {
        if (tile.querySelector('.controls:hover') || tile.querySelector('.ptz-pad:hover')) return;
        tile.classList.add('idle-hide');
        tile.classList.remove('show-controls');
    }, 2200);
});

el.stage.addEventListener('mouseleave', () => {
    $$('.tile', el.stage).forEach(t => {
        if (t._idleTimer) clearTimeout(t._idleTimer);
        t.classList.remove('show-controls');
        t.classList.remove('idle-hide');
    });
});

/* ================================================================ stage */
function renderStage() {
    el.stage.innerHTML = '';
    $$('#layoutSwitch button').forEach(b => b.classList.toggle('active', +b.dataset.layout === state.layout));

    if (!state.cameras.length) {
        el.title.textContent = 'Welcome';
        el.subtitle.textContent = '';
        el.stage.innerHTML = `
            <div class="empty"><div class="box">
                <div class="halo">${ICON.cam}</div>
                <h2>Add your first camera</h2>
                <p>Connect any RTSP camera on your network using its IP address and login. Tapo, Hikvision, Dahua and Reolink presets included.</p>
                <button class="btn btn-primary" data-act="add">${ICON.plus} Add camera</button>
            </div></div>`;
        return;
    }
    if (state.layout === 1) renderSingle(); else renderGrid();
}

function renderSingle() {
    const cam = selected();
    state.selectedId = cam.id;
    updateHeader();

    const wrap = document.createElement('div');
    wrap.className = 'single';
    const quality = cam.streams[state.quality] ? state.quality : 'hd';
    wrap.append(createTile(cam, {quality, single: true}));

    if (state.cameras.length > 1) {
        const strip = document.createElement('div');
        strip.className = 'strip';
        strip.innerHTML = state.cameras.map(c => {
            const t = thumbOf(c.id);
            return `<button class="strip-item ${c.id === cam.id ? 'active' : ''}" data-id="${c.id}" title="${esc(c.name)}">
                ${t ? `<img src="${t}" alt="">` : ''}
                <div class="label"><span class="dot ${c.status.status}"></span><span>${esc(c.name)}</span></div>
            </button>`;
        }).join('');
        wrap.append(strip);
    }
    el.stage.append(wrap);
}

function renderGrid() {
    const size = state.layout;
    const pages = Math.max(1, Math.ceil(state.cameras.length / size));
    state.page = Math.min(state.page, pages - 1);
    updateHeader();

    const grid = document.createElement('div');
    grid.className = `grid g${size}`;
    const slice = state.cameras.slice(state.page * size, state.page * size + size);
    for (const cam of slice) grid.append(createTile(cam, {quality: 'sd'}));
    for (let i = slice.length; i < size; i++) {
        const slot = document.createElement('button');
        slot.className = 'tile slot';
        slot.dataset.act = 'add';
        slot.title = 'Add camera';
        slot.innerHTML = ICON.plus;
        grid.append(slot);
    }
    el.stage.append(grid);

    if (pages > 1) {
        const pager = document.createElement('div');
        pager.className = 'grid-pager';
        pager.innerHTML = `
            <button class="icon-btn" data-act="prev">${ICON.left}</button>
            <span>Page ${state.page + 1} of ${pages}</span>
            <button class="icon-btn" data-act="next">${ICON.right}</button>`;
        el.stage.append(pager);
    }
}

function updateHeader() {
    if (state.layout === 1) {
        const cam = selected();
        el.title.textContent = cam ? cam.name : 'Live';
        el.subtitle.textContent = cam ? [cam.host, cam.group].filter(Boolean).join(' · ') : '';
    } else {
        const online = state.cameras.filter(c => c.status.status === 'online').length;
        el.title.textContent = 'All cameras';
        el.subtitle.textContent = `${state.cameras.length} cameras · ${online} online`;
    }
}

/* ================================================================ actions */
function selectCamera(id, {fromList = false} = {}) {
    if (!camById(id)) return;
    const changed = state.selectedId !== id;
    state.selectedId = id;
    store.set('selected', id);

    if (state.layout !== 1) {
        // in grid view: jump to the page holding this camera
        if (fromList) { setLayout(1); sendStateToMonitor(true, { syncZoom: true }); return; }
        const page = Math.floor(state.cameras.findIndex(c => c.id === id) / state.layout);
        if (page !== state.page) { state.page = page; renderStage(); }
        renderSidebar();
        sendStateToMonitor(true, { syncZoom: true });
        return;
    }
    if (!changed && $('.single .tile')) {
        sendStateToMonitor(true, { syncZoom: true });
        return;
    }

    // swap camera in place (keeps layout stable, no flash)
    const tile = $('.single .tile');
    const cam = camById(id);
    if (tile) {
        const next = createTile(cam, {quality: cam.streams[state.quality] ? state.quality : 'hd', single: true});
        $('cam-player', tile)?.destroy();
        tile.replaceWith(next);
        $$('.strip-item').forEach(s => s.classList.toggle('active', s.dataset.id === id));
        $(`.strip-item[data-id="${id}"]`)?.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'smooth'});
        updateHeader();
    } else {
        renderStage();
    }
    renderSidebar();
    sendStateToMonitor(true, { syncZoom: true });
}

function step(delta) {
    if (!state.cameras.length) return;
    if (state.layout !== 1) { changePage(delta); return; }
    const i = state.cameras.findIndex(c => c.id === selected().id);
    const next = state.cameras[(i + delta + state.cameras.length) % state.cameras.length];
    selectCamera(next.id);
}

function changePage(delta) {
    const pages = Math.max(1, Math.ceil(state.cameras.length / state.layout));
    state.page = (state.page + delta + pages) % pages;
    renderStage();
}

function setLayout(n) {
    state.layout = n;
    store.set('layout', n);
    if (n !== 1) {
        const i = state.cameras.findIndex(c => c.id === state.selectedId);
        state.page = i >= 0 ? Math.floor(i / n) : 0;
    }
    renderStage();
    renderSidebar();
}

function cycleLayout() {
    const order = [1, 4, 9];
    setLayout(order[(order.indexOf(state.layout) + 1) % order.length]);
}

function toggleQuality() {
    const cam = selected();
    if (!cam?.streams.sd || state.layout !== 1) return;
    state.quality = state.quality === 'hd' ? 'sd' : 'hd';
    store.set('quality', state.quality);
    const tile = $('.single .tile');
    attachPlayer(tile, cam, state.quality);
    const btn = $('[data-act="quality"]', tile);
    if (btn) btn.textContent = state.quality.toUpperCase();
    toast(`Switched to ${state.quality === 'hd' ? 'HD (main stream)' : 'SD (sub stream)'}`);
    sendStateToMonitor(true, { includeQuality: true });
}

function toggleTour() {
    const btn = $('#tourBtn');
    if (state.tourTimer) {
        clearInterval(state.tourTimer);
        state.tourTimer = 0;
        btn.classList.remove('on');
        toast('Tour mode off');
        return;
    }
    if (state.cameras.length < 2) { toast('Add at least two cameras for tour mode.'); return; }
    state.tourTimer = setInterval(() => step(1), 10000);
    btn.classList.add('on');
    toast('Tour mode on: switching every 10 s');
}

/* ================================================================ dual monitor */
let dualMonitorWindow = null;
let monitorChannel = null;
let monitorHeartbeatTimeout = null;
let monitorActive = false;

function setupDualMonitorSync() {
    let lastSwitchMsgId = '';
    const handleMonitorSwitch = (id, msgId) => {
        if (msgId && msgId === lastSwitchMsgId) return;
        if (msgId) lastSwitchMsgId = msgId;
        if (id && camById(id)) {
            selectCamera(id, { fromList: true });
        }
    };

    const syncOverlayFromStudio = camId => {
        refresh().then(() => {
            const cam = camById(camId) || selected();
            if (cam) updateTileOverlayOnStage(cam, { sync: false });
            sendCameraListToMonitor();
        }).catch(() => {});
    };

    if ('BroadcastChannel' in window) {
        try {
            monitorChannel = new BroadcastChannel('camviewer_dual_monitor');
            monitorChannel.onmessage = e => {
                const data = e.data;
                if (!data) return;
                if (data.type === 'REQUEST_STATE') {
                    sendStateToMonitor(true, { syncZoom: true, isInitialSync: true });
                } else if (data.type === 'SWITCH_CAMERA') {
                    handleMonitorSwitch(data.id, data.msgId);
                } else if (data.type === 'OVERLAY_UPDATED') {
                    syncOverlayFromStudio(data.camId);
                } else if (data.type === 'HEARTBEAT') {
                    setMonitorConnected(true);
                } else if (data.type === 'MONITOR_CLOSING') {
                    setMonitorConnected(false);
                    api('/api/vcam/stop', {method: 'POST'}).catch(() => {});
                }
            };
        } catch (err) {
            console.warn('BroadcastChannel error:', err);
        }
    }

    window.addEventListener('storage', e => {
        if (e.key === 'cv_monitor_request_state') {
            sendStateToMonitor(true, { syncZoom: true, isInitialSync: true });
        } else if (e.key === 'cv_monitor_switch_cam') {
            try {
                const req = JSON.parse(e.newValue);
                handleMonitorSwitch(req?.id, req?.msgId);
            } catch {}
        } else if (e.key === 'cv_overlay_updated' && e.newValue) {
            try {
                const req = JSON.parse(e.newValue);
                syncOverlayFromStudio(req?.camId);
            } catch {}
        }
    });
}

function setMonitorConnected(connected) {
    monitorActive = connected;
    const btn = $('#dualMonitorBtn');
    if (btn) {
        btn.classList.toggle('active-monitor', connected);
        btn.title = connected
            ? 'Dual Monitor: Active (Click to focus window) (O)'
            : 'Dual Monitor: Output window for OBS / vMix / 2nd screen (O)';
    }
    clearTimeout(monitorHeartbeatTimeout);
    if (connected) {
        monitorHeartbeatTimeout = setTimeout(() => {
            setMonitorConnected(false);
        }, 4500);
    }
}

function makeMonitorMsgId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function serializedCamerasForMonitor() {
    return state.cameras.map(c => ({
        id: c.id,
        name: c.name,
        host: c.host,
        group: c.group,
        streams: c.streams,
        status: c.status,
        overlay: c.overlay,
    }));
}

function sendCameraListToMonitor() {
    if (!monitorChannel) return;
    try {
        monitorChannel.postMessage({
            type: 'CAMERA_LIST_UPDATE',
            msgId: makeMonitorMsgId(),
            allCameras: serializedCamerasForMonitor(),
        });
    } catch {}
}

let _lastMonitorStorageSave = 0;
function sendStateToMonitor(saveStorage = true, { syncZoom = false, isInitialSync = false, includeQuality = false } = {}) {
    const cam = selected();
    const zs = cam ? getZoomState(cam.id) : { zoom: 1.0, panX: 0, panY: 0 };
    const tile = cam ? ($(`.tile[data-id="${cam.id}"]`) || $('.single .tile')) : null;
    const rect = tile?.getBoundingClientRect();
    const w = rect?.width || 0;
    const h = rect?.height || 0;
    const msgId = makeMonitorMsgId();
    const zoomPayload = {
        zoom: zs.zoom || 1.0,
        panX: zs.panX || 0,
        panY: zs.panY || 0,
        panRatioX: w ? ((zs.panX || 0) / w) : null,
        panRatioY: h ? ((zs.panY || 0) / h) : null,
        syncZoom,
    };
    const payload = {
        type: 'ACTIVE_STATE',
        msgId,
        isInitialSync,
        includeQuality,
        camera: cam || null,
        quality: state.quality,
        muted: state.muted,
        zoom: zoomPayload,
        allCameras: serializedCamerasForMonitor(),
    };
    if (monitorChannel) {
        try {
            monitorChannel.postMessage(payload);
        } catch {}
    }
    const now = Date.now();
    if (saveStorage || (now - _lastMonitorStorageSave > 200)) {
        _lastMonitorStorageSave = now;
        try {
            localStorage.setItem('cv_dual_current_camera', JSON.stringify({
                msgId,
                isInitialSync,
                includeQuality,
                camera: cam || null,
                quality: state.quality,
                muted: state.muted,
                zoom: zoomPayload,
                timestamp: now,
            }));
        } catch {}
    }
}

function openDualMonitor() {
    if (dualMonitorWindow && !dualMonitorWindow.closed) {
        dualMonitorWindow.focus();
        sendStateToMonitor();
        toast('Dual Monitor window focused', 'online');
        return;
    }

    const width = 1280;
    const height = 720;
    const screenLeft = window.screenLeft !== undefined ? window.screenLeft : window.screenX;
    const screenTop = window.screenTop !== undefined ? window.screenTop : window.screenY;
    const left = screenLeft + 80;
    const top = screenTop + 80;

    const features = `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=no`;
    dualMonitorWindow = window.open('monitor.html', 'CamViewerDualMonitor', features);

    if (!dualMonitorWindow) {
        toast('Popup blocked! Please allow popups for CamViewer to open the Dual Monitor window.', 'auth');
        return;
    }

    dualMonitorWindow.focus();
    setMonitorConnected(true);
    sendStateToMonitor();
    api('/api/vcam/start', {
        method: 'POST',
        body: { camera_name: selected()?.name || 'CamViewer' }
    }).then(st => {
        if (st && st.active) {
            toast(`Dual Monitor & "${esc(st.device)}" active — select it in Zoom!`, 'online');
        } else {
            toast('Dual Monitor opened — ready for OBS / vMix / 2nd screen', 'online');
        }
    }).catch(() => {
        toast('Dual Monitor opened — ready for OBS / vMix / 2nd screen', 'online');
    });
}

$('#layoutSwitch').addEventListener('click', e => {
    const b = e.target.closest('button[data-layout]');
    if (b) setLayout(+b.dataset.layout);
});
$('#tourBtn').addEventListener('click', toggleTour);
$('#dualMonitorBtn')?.addEventListener('click', openDualMonitor);
$('#addBtn').addEventListener('click', () => openModal());
$('#resetCamsBtn')?.addEventListener('click', async () => {
    if (!state.cameras.length) return;
    if (!confirm('Reset all saved cameras and credentials? This clears your local camera list so you can add cameras fresh.')) return;
    try {
        await api('/api/cameras', { method: 'DELETE' });
        for (const k of Object.keys(localStorage)) {
            if (k.startsWith('cv_thumb_')) localStorage.removeItem(k);
        }
        localStorage.removeItem('cv_zoom_state');
        state.selectedId = null;
        store.set('selected', '');
        await refresh();
        renderStage();
        renderSidebar();
        updateHeader();
        sendStateToMonitor(true, { syncZoom: true });
        toast('All cameras and saved logins cleared', 'ok');
    } catch (err) {
        toast(`Reset failed: ${err.message}`, 'bad');
    }
});
$('#helpBtn').addEventListener('click', () => { $('#helpModal').hidden = false; });
$('#menuBtn').addEventListener('click', () => el.app.classList.toggle('menu-open'));

/* ================================================================ modal */
const form = {
    modal: $('#camModal'), el: $('#camForm'), title: $('#camModalTitle'),
    paste: $('#f_paste'), name: $('#f_name'), group: $('#f_group'),
    host: $('#f_host'), port: $('#f_port'), onvifPort: $('#f_onvif_port'),
    user: $('#f_user'), pass: $('#f_pass'),
    pwClear: $('#pwClear'),
    main: $('#f_main'), sub: $('#f_sub'), hint: $('#brandHint'),
    result: $('#testResult'), test: $('#testBtn'), save: $('#saveBtn'), del: $('#deleteBtn'), reboot: $('#rebootBtn'),
    brand: 'tapo', editing: null, clearPass: false,
};

function setBrand(brand, {fillPaths = true} = {}) {
    form.brand = brand;
    $$('#brandChips button').forEach(b => b.classList.toggle('active', b.dataset.brand === brand));
    form.hint.innerHTML = BRAND_HINTS[brand] || '';
    const p = state.presets[brand];
    if (fillPaths && p) {
        form.main.value = p.main;
        form.sub.value = p.sub;
        if (p.onvif_port) form.onvifPort.value = p.onvif_port;
    }
    form.main.placeholder = p?.main || 'path/to/stream';
    form.sub.placeholder = p?.sub || '(optional)';
    if (brand === 'custom') $('#advanced').open = true;
}

function openModal(cam = null) {
    form.editing = cam;
    form.clearPass = false;
    form.el.reset();
    form.result.hidden = true;
    form.title.textContent = cam ? `Edit ${cam.name}` : 'Add camera';
    form.save.textContent = cam ? 'Save changes' : 'Save camera';
    form.del.hidden = !cam;
    form.reboot.hidden = !cam;
    const ovlBtn = $('#camModalOverlayBtn');
    if (ovlBtn) {
        ovlBtn.hidden = !cam;
        ovlBtn.onclick = () => {
            closeModals();
            openOverlayModal(cam);
        };
    }
    form.pwClear.hidden = !(cam && cam.has_password);
    $('#advanced').open = false;
    $('#groupList').innerHTML = [...new Set(state.cameras.map(c => c.group).filter(Boolean))]
        .map(g => `<option value="${esc(g)}">`).join('');

    if (cam) {
        form.name.value = cam.name;
        form.group.value = cam.group;
        form.host.value = cam.host;
        form.port.value = cam.port;
        form.onvifPort.value = cam.onvif_port || 2020;
        form.user.value = cam.username;
        form.pass.placeholder = cam.needs_password
            ? 'Enter password (saved on another PC)'
            : (cam.has_password ? 'Saved — leave blank to keep' : '••••••••');
        if (cam.needs_password) {
            showResult('warn', 'Password needed on this PC', 'Saved credentials came from another computer. Re-enter the password or use Reset.');
        }
        setBrand(cam.brand, {fillPaths: false});
        form.main.value = cam.main_path;
        form.sub.value = cam.sub_path;
    } else {
        form.pass.placeholder = '••••••••';
        setBrand('tapo');
        form.onvifPort.value = state.presets?.tapo?.onvif_port || 2020;
    }
    form.modal.hidden = false;
    setTimeout(() => form.name.focus(), 50);
}

function closeModals() {
    $$('.modal-backdrop').forEach(m => m.hidden = true);
}

$$('.modal-backdrop').forEach(m => {
    m.addEventListener('mousedown', e => { if (e.target === m) closeModals(); });
    $$('[data-close]', m).forEach(b => b.addEventListener('click', closeModals));
});

$('#brandChips').addEventListener('click', e => {
    const b = e.target.closest('button[data-brand]');
    if (b) setBrand(b.dataset.brand);
});

$('#pwToggle').addEventListener('click', () => {
    form.pass.type = form.pass.type === 'password' ? 'text' : 'password';
});

form.pwClear?.addEventListener('click', () => {
    form.clearPass = true;
    form.pass.value = '';
    form.pass.placeholder = 'Cleared — will save without password';
    form.pwClear.hidden = true;
});

['input', 'change', 'paste'].forEach(evt => {
    form.pass.addEventListener(evt, () => {
        if (form.pass.value) form.clearPass = false;
    });
});

// Auto-fill host if user enters an IP address in the name field
form.name.addEventListener('input', () => {
    if (!form.editing && !form.host.value.trim()) {
        const m = form.name.value.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
        if (m) form.host.value = m[0];
    }
});

// Paste "rtsp://user:pass@192.168.1.10:554/stream1" → fill the form.
form.paste.addEventListener('input', () => {
    const raw = form.paste.value.trim();
    const m = raw.match(/^rtsps?:\/\/(?:([^:@/]+)(?::(.*))?@)?([^:/?#]+)(?::(\d+))?(\/[^\s]*)?$/i);
    if (!m) return;
    const [, user, pass, host, port, path = ''] = m;
    const p = path.replace(/^\//, '');
    form.host.value = host;
    form.port.value = port || 554;
    if (user) form.user.value = decodeURIComponent(user);
    if (pass) form.pass.value = decodeURIComponent(pass);

    const brand = Object.entries(state.presets).find(([, v]) => v.main && (v.main === p || v.sub === p))?.[0] || 'custom';
    setBrand(brand);
    if (brand === 'custom') { form.main.value = p; form.sub.value = ''; }
    if (!form.name.value) form.name.value = `Camera ${state.cameras.length + 1}`;
    showResult('ok', 'Filled from URL', `${host}${port ? ':' + port : ''} · ${brand === 'custom' ? p : brand}`);
});

function ensureHost() {
    let host = form.host.value.trim();
    if (!host) {
        const match = (form.name.value + ' ' + form.user.value).match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
        if (match) {
            host = match[0];
            form.host.value = host;
        }
    }
    return host;
}

function formBody() {
    return {
        id: form.editing?.id,
        name: form.name.value.trim() || 'Camera',
        group: form.group.value.trim(),
        brand: form.brand,
        host: ensureHost(),
        port: +form.port.value || 554,
        onvif_port: +form.onvifPort.value || 2020,
        username: form.user.value.trim(),
        password: form.pass.value.trim(),
        clear_password: form.clearPass,
        main_path: form.main.value.trim(),
        sub_path: form.sub.value.trim(),
    };
}

function showResult(kind, title, msg = '') {
    const icon = {ok: ICON.check, bad: ICON.x, warn: ICON.lock, busy: '<div class="spinner" style="width:18px;height:18px;border-width:2px"></div>'}[kind];
    form.result.className = `test-result ${kind}`;
    form.result.innerHTML = `${icon}<div><b>${esc(title)}</b>${esc(msg)}</div>`;
    form.result.hidden = false;
}

form.test.addEventListener('click', async () => {
    const host = ensureHost();
    if (!host) {
        form.host.focus();
        showResult('warn', 'IP address needed', 'Please enter the camera IP address.');
        return;
    }
    form.test.disabled = true;
    showResult('busy', 'Testing connection…', `Contacting ${host}:${form.port.value || 554}`);
    try {
        const r = await api('/api/test', {method: 'POST', body: formBody()});
        if (r.status === 'online') {
            let extra = r.message;
            if (r.sub) extra += r.sub.status === 'online' ? ' · SD stream OK' : ' · SD stream unavailable';
            showResult('ok', 'Camera connected', extra);
        } else {
            showResult(r.status === 'auth' ? 'warn' : 'bad',
                {auth: 'Login failed', offline: 'Camera unreachable', notfound: 'Stream not found'}[r.status] || 'Connection problem',
                r.message);
        }
    } catch (err) {
        showResult('bad', 'Check the form', err.message);
    } finally {
        form.test.disabled = false;
    }
});

form.el.addEventListener('submit', async e => {
    e.preventDefault();
    const host = ensureHost();
    if (!host) {
        form.host.focus();
        showResult('warn', 'IP address needed', 'Please enter the camera IP address.');
        return;
    }
    form.save.disabled = true;
    try {
        const body = formBody();
        body.name = form.name.value.trim();
        const cam = form.editing
            ? await api(`/api/cameras/${form.editing.id}`, {method: 'PUT', body})
            : await api('/api/cameras', {method: 'POST', body});
        closeModals();
        await refresh();
        state.selectedId = cam.id;
        store.set('selected', cam.id);
        if (form.editing) localStorage.removeItem('cv_thumb_' + cam.id);
        renderStage();
        renderSidebar();
        const s = cam.status.status;
        toast(s === 'online' ? `${esc(cam.name)} saved and online` : `${esc(cam.name)} saved: ${esc(cam.status.message)}`, s);
    } catch (err) {
        showResult('bad', 'Could not save', err.message);
    } finally {
        form.save.disabled = false;
    }
});

async function rebootCamera(cam) {
    if (!cam || !confirm(`Reboot “${cam.name}”? The stream will drop for ~30–60 seconds.`)) return false;
    toast(`Sending reboot command to ${esc(cam.name)}…`);
    try {
        await api(`/api/cameras/${cam.id}/reboot`, {method: 'POST'});
        toast(`${esc(cam.name)} is rebooting`);
        await refresh();
        renderSidebar();
        renderStage();
        sendStateToMonitor();
        return true;
    } catch (err) {
        toast(`Reboot failed: ${esc(err.message)}`, true);
        return false;
    }
}

form.reboot.addEventListener('click', async () => {
    const cam = form.editing;
    if (!cam) return;
    form.reboot.disabled = true;
    try {
        const ok = await rebootCamera(cam);
        if (ok) closeModals();
    } finally {
        form.reboot.disabled = false;
    }
});

form.del.addEventListener('click', async () => {
    const cam = form.editing;
    if (!cam || !confirm(`Delete “${cam.name}”? This cannot be undone.`)) return;
    await api(`/api/cameras/${cam.id}`, {method: 'DELETE'});
    localStorage.removeItem('cv_thumb_' + cam.id);
    closeModals();
    await refresh();
    if (state.selectedId === cam.id) state.selectedId = state.cameras[0]?.id || null;
    renderStage();
    renderSidebar();
    sendStateToMonitor();
    toast(`${esc(cam.name)} deleted`);
});

/* ================================================================ overlay modal */
const overlayState = {
    cam: null,
    overlay: null,
    textValues: {},
    opacity: 1,
    enabled: true,
    presets: null,
    selectedCategory: 'all',
    search: '',
    previewTimer: null,
};

async function openOverlayModal(cam) {
    if (!cam) return;
    overlayState.cam = cam;
    overlayState.overlay = cam.overlay ? JSON.parse(JSON.stringify(cam.overlay)) : null;
    overlayState.textValues = overlayState.overlay?.text_values ? {...overlayState.overlay.text_values} : {};
    overlayState.opacity = overlayState.overlay?.opacity ?? 1;
    overlayState.enabled = overlayState.overlay?.enabled ?? true;

    $('#overlayCamBadge').textContent = cam.name;
    const studioBtn = $('#openOverlayStudioBtn');
    if (studioBtn) studioBtn.href = `/overlay-editor?cam=${encodeURIComponent(cam.id)}`;
    renderOverlayModalUI();
    $('#overlayModal').hidden = false;

    if (!overlayState.presets) {
        loadOverlayPresets();
    }
}

function renderOverlayModalUI(forcePicker = false) {
    const hasOverlay = Boolean(overlayState.overlay && !forcePicker);
    $('#overlayActiveSection').hidden = !hasOverlay;
    $('#overlayPickerSection').hidden = hasOverlay;
    $('#removeOverlayBtn').hidden = !overlayState.overlay;
    $('#changeOverlayBtn').hidden = !hasOverlay;

    if (hasOverlay) {
        const ovl = overlayState.overlay;
        $('#overlayFilename').textContent = ovl.filename || 'Overlay';
        $('#overlayTypeBadge').textContent = (ovl.type || 'gtzip').toUpperCase();
        $('#overlayTypeBadge').className = 'overlay-badge' + (ovl.type === 'image' ? ' img-badge' : '');
        $('#overlayEnableToggle').checked = overlayState.enabled;
        $('#overlayOpacityInput').value = Math.round(overlayState.opacity * 100);
        $('#overlayOpacityVal').textContent = Math.round(overlayState.opacity * 100) + '%';

        // Render editable text elements if gtzip has them
        const textSection = $('#overlayTextSection');
        const textGrid = $('#overlayTextFields');
        if (ovl.text_elements && ovl.text_elements.length > 0) {
            textSection.hidden = false;
            textGrid.innerHTML = ovl.text_elements.map(elem => {
                const val = overlayState.textValues[elem.name] ?? elem.value ?? elem.default ?? '';
                return `
                <div class="text-field-card">
                    <div class="text-field-header">
                        <label class="text-field-label" for="txt_${esc(elem.name)}">${esc(elem.name)}</label>
                        <button type="button" class="text-field-reset" data-reset="${esc(elem.name)}" title="Reset to original title default">↺ Reset</button>
                    </div>
                    <input id="txt_${esc(elem.name)}" data-name="${esc(elem.name)}" value="${esc(val)}" placeholder="${esc(elem.default || elem.name)}">
                </div>`;
            }).join('');
        } else {
            textSection.hidden = true;
            textGrid.innerHTML = '';
        }

        updateLivePreview(true);
    } else {
        switchOverlayPickerTab('upload');
    }
}

async function updateLivePreview(immediate = false) {
    if (!overlayState.cam) return;
    const stage = $('#overlayPreviewStage');
    const loading = $('#previewLoading');
    if (!stage) return;

    const doUpdate = async () => {
        if (loading) loading.hidden = false;
        try {
            const res = await fetch(`/api/cameras/${overlayState.cam.id}/overlay/preview`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({text_values: overlayState.textValues}),
            });
            if (res.ok) {
                const mime = res.headers.get('content-type') || '';
                if (mime.includes('svg')) {
                    const svgText = await res.text();
                    stage.innerHTML = `<div class="preview-loading" id="previewLoading" hidden><div class="spinner"></div></div>` + svgText;
                    const svgEl = stage.querySelector('svg');
                    if (svgEl) {
                        svgEl.style.opacity = overlayState.opacity;
                        svgEl.style.filter = overlayState.enabled ? 'none' : 'grayscale(1) opacity(0.35)';
                    }
                } else {
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    stage.innerHTML = `<div class="preview-loading" id="previewLoading" hidden><div class="spinner"></div></div><img src="${url}" style="opacity: ${overlayState.opacity}; filter: ${overlayState.enabled ? 'none' : 'grayscale(1) opacity(0.35)'}" alt="Preview">`;
                }
            }
        } catch (e) {
            console.error('Preview update error:', e);
        } finally {
            const l = $('#previewLoading');
            if (l) l.hidden = true;
        }
    };

    if (overlayState.previewTimer) clearTimeout(overlayState.previewTimer);
    if (immediate) {
        await doUpdate();
    } else {
        overlayState.previewTimer = setTimeout(doUpdate, 150);
    }
}

function getSampleTemplateSvg(title = 'Title', category = 'Lower Third') {
    const safeTitle = esc(String(title).substring(0, 24));
    const safeCat = esc(String(category).substring(0, 18));
    const combo = (String(title) + ' ' + String(category)).toLowerCase();
    const isScoreboard = /score|match|game|vs/i.test(combo);
    const isSocial = /social|chat|tweet|message/i.test(combo);

    let graphic = '';
    if (isScoreboard) {
        graphic = `
            <rect x="24" y="28" width="272" height="38" rx="5" fill="#0f172a" stroke="#2563eb" stroke-width="1.5"/>
            <rect x="24" y="28" width="80" height="38" rx="5" fill="#1e293b"/>
            <text x="64" y="52" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="bold" fill="#38bdf8" text-anchor="middle">HOME</text>
            <text x="135" y="53" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="bold" fill="#fbbf24" text-anchor="middle">0 - 0</text>
            <rect x="216" y="28" width="80" height="38" rx="5" fill="#1e293b"/>
            <text x="256" y="52" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="bold" fill="#f87171" text-anchor="middle">AWAY</text>
        `;
    } else if (isSocial) {
        graphic = `
            <rect x="24" y="96" width="272" height="58" rx="6" fill="#0f172a" stroke="#0ea5e9" stroke-width="1.5"/>
            <circle cx="52" cy="125" r="14" fill="#0ea5e9"/>
            <rect x="76" y="112" width="100" height="10" rx="3" fill="#ffffff"/>
            <rect x="76" y="128" width="180" height="8" rx="2" fill="#94a3b8"/>
        `;
    } else {
        graphic = `
            <rect x="24" y="98" width="220" height="34" rx="4" fill="#2563eb"/>
            <rect x="24" y="136" width="150" height="22" rx="3" fill="#0f172a" stroke="#3b82f6" stroke-width="1"/>
            <text x="36" y="121" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="bold" fill="#ffffff">${safeTitle}</text>
            <text x="36" y="152" font-family="Segoe UI, Arial, sans-serif" font-size="10" font-weight="bold" fill="#93c5fd">${safeCat}</text>
        `;
    }

    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="100%" height="100%">
            <defs>
                <linearGradient id="sample_bg" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#0b1120"/>
                    <stop offset="100%" stop-color="#030712"/>
                </linearGradient>
            </defs>
            <rect width="320" height="180" fill="url(#sample_bg)"/>
            <line x1="0" y1="90" x2="320" y2="90" stroke="rgba(255,255,255,0.04)" stroke-dasharray="4 4"/>
            <line x1="160" y1="0" x2="160" y2="180" stroke="rgba(255,255,255,0.04)" stroke-dasharray="4 4"/>
            ${graphic}
        </svg>
    `;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

async function loadOverlayPresets() {
    try {
        const res = await api('/api/overlays/presets');
        overlayState.presets = res.presets || [];
        $('#presetCount').textContent = overlayState.presets.length;
        renderPresetCategories();
        renderPresetsGrid();
    } catch (e) {
        console.error('Failed to load presets:', e);
        $('#presetCount').textContent = '0';
    }
}

function renderPresetCategories() {
    if (!overlayState.presets) return;
    const cats = ['all', ...new Set(overlayState.presets.map(p => p.category))];
    const container = $('#presetCategoryChips');
    container.innerHTML = cats.map(cat => `
        <button type="button" class="${overlayState.selectedCategory === cat ? 'active' : ''}" data-cat="${esc(cat)}">
            ${esc(cat === 'all' ? 'All Titles' : cat)}
        </button>
    `).join('');
}

function renderPresetsGrid() {
    const grid = $('#presetsGrid');
    if (!overlayState.presets || !overlayState.presets.length) {
        grid.innerHTML = `<div class="presets-empty">No vMix GT title presets found on this PC. You can upload custom .gtzip or image files above.</div>`;
        return;
    }

    const q = overlayState.search.toLowerCase();
    const filtered = overlayState.presets.filter(p => {
        const matchCat = overlayState.selectedCategory === 'all' || p.category === overlayState.selectedCategory;
        const matchSearch = !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
        return matchCat && matchSearch;
    });

    if (!filtered.length) {
        grid.innerHTML = `<div class="presets-empty">No titles match “${esc(overlayState.search)}”.</div>`;
        return;
    }

    grid.innerHTML = filtered.map(p => {
        const fallback = getSampleTemplateSvg(p.name, p.category);
        return `
        <div class="preset-card" data-path="${esc(p.path)}" role="button" tabindex="0" title="Click to use ${esc(p.name)}">
            <div class="preset-thumb">
                <img src="/api/overlays/preset-thumb?path=${encodeURIComponent(p.path)}" alt="${esc(p.name)}" loading="lazy" onerror="this.onerror=null; this.src='${fallback}';">
            </div>
            <div class="preset-meta">
                <span class="preset-category">${esc(p.category)}</span>
                <span class="preset-name">${esc(p.name)}</span>
            </div>
        </div>
    `;
    }).join('');
}

function switchOverlayPickerTab(tab) {
    $('#tabUploadBtn').classList.toggle('active', tab === 'upload');
    $('#tabPresetsBtn').classList.toggle('active', tab === 'presets');
    $('#tabUploadContent').hidden = tab !== 'upload';
    $('#tabPresetsContent').hidden = tab !== 'presets';
}

async function uploadOverlayFile(file) {
    if (!overlayState.cam || !file) return;
    const formData = new FormData();
    formData.append('file', file, file.name);

    toast(`Uploading ${esc(file.name)}…`);
    try {
        const res = await fetch(`/api/cameras/${overlayState.cam.id}/overlay`, {
            method: 'POST',
            body: formData,
        });
        if (!res.ok) throw new Error(await res.text());
        const ovl = await res.json();
        overlayState.overlay = ovl;
        overlayState.cam.overlay = ovl;
        overlayState.textValues = ovl.text_values ? {...ovl.text_values} : {};
        overlayState.opacity = ovl.opacity ?? 1;
        overlayState.enabled = ovl.enabled ?? true;

        renderOverlayModalUI();
        updateTileOverlayOnStage(overlayState.cam);
        sendCameraListToMonitor();
        toast(`Overlay loaded: ${esc(file.name)}`, 'online');
    } catch (e) {
        toast(`Upload failed: ${e.message}`, 'error');
    }
}

async function selectOverlayPreset(presetPath) {
    if (!overlayState.cam || !presetPath) return;
    toast(`Applying vMix title…`);
    try {
        const ovl = await api(`/api/cameras/${overlayState.cam.id}/overlay`, {
            method: 'POST',
            body: {preset_path: presetPath},
        });
        overlayState.overlay = ovl;
        overlayState.cam.overlay = ovl;
        overlayState.textValues = ovl.text_values ? {...ovl.text_values} : {};
        overlayState.opacity = ovl.opacity ?? 1;
        overlayState.enabled = ovl.enabled ?? true;

        renderOverlayModalUI();
        updateTileOverlayOnStage(overlayState.cam);
        sendCameraListToMonitor();
        toast(`vMix title loaded: ${esc(ovl.filename)}`, 'online');
    } catch (e) {
        toast(`Failed to apply title: ${e.message}`, 'error');
    }
}

function getOverlaySignature(cam) {
    const o = cam?.overlay;
    if (!o || !o.enabled) return 'off';
    return `${o._v || 0}|${o.file_path || ''}|${o.opacity ?? 1}|${JSON.stringify(o.text_values || {})}|${JSON.stringify(o.custom_texts || [])}|${JSON.stringify(o.element_styles || {})}`;
}

function updateTileOverlayOnStage(cam, { sync = true } = {}) {
    const sig = getOverlaySignature(cam);
    $$(`.tile[data-id="${cam.id}"]`).forEach(tile => {
        tile.dataset.ovlSig = sig;
        const ovlWrap = $('.cam-graphic-overlay', tile);
        const ovlBtn = $('[data-act="overlay"]', tile);
        const active = Boolean(cam.overlay && cam.overlay.enabled);
        tile.classList.toggle('has-graphic-overlay', active);
        if (ovlWrap) {
            ovlWrap.classList.toggle('hidden', !active);
            if (active) {
                let img = $('img', ovlWrap);
                if (!img) {
                    img = document.createElement('img');
                    img.crossOrigin = 'anonymous';
                    img.alt = 'Overlay';
                    ovlWrap.appendChild(img);
                } else if (!img.crossOrigin) {
                    img.crossOrigin = 'anonymous';
                }
                img.src = `/api/cameras/${cam.id}/overlay/render?t=${cam.overlay._v || Date.now()}`;
                img.style.opacity = cam.overlay.opacity ?? 1;
            } else {
                ovlWrap.innerHTML = '';
            }
        }
        if (ovlBtn) {
            ovlBtn.classList.toggle('has-overlay', active);
        }
        applyTileZoom(tile, { sync });
    });
}

// Setup overlay modal events
$('#tabUploadBtn')?.addEventListener('click', () => switchOverlayPickerTab('upload'));
$('#tabPresetsBtn')?.addEventListener('click', () => switchOverlayPickerTab('presets'));

$('#browseFileBtn')?.addEventListener('click', () => $('#overlayFileInput')?.click());
$('#overlayFileInput')?.addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (file) {
        uploadOverlayFile(file);
        e.target.value = '';
    }
});

const dropZone = $('#overlayDropZone');
if (dropZone) {
    ['dragenter', 'dragover'].forEach(name => {
        dropZone.addEventListener(name, e => {
            e.preventDefault();
            dropZone.classList.add('dragover');
        });
    });
    ['dragleave', 'drop'].forEach(name => {
        dropZone.addEventListener(name, e => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
        });
    });
    dropZone.addEventListener('drop', e => {
        const file = e.dataTransfer.files?.[0];
        if (file) uploadOverlayFile(file);
    });
    dropZone.addEventListener('click', e => {
        if (e.target.id !== 'browseFileBtn') $('#overlayFileInput')?.click();
    });
}

$('#presetCategoryChips')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-cat]');
    if (btn) {
        overlayState.selectedCategory = btn.dataset.cat;
        $$('#presetCategoryChips button').forEach(b => b.classList.toggle('active', b === btn));
        renderPresetsGrid();
    }
});

$('#presetSearchInput')?.addEventListener('input', e => {
    overlayState.search = e.target.value.trim();
    renderPresetsGrid();
});

$('#presetsGrid')?.addEventListener('click', e => {
    const card = e.target.closest('.preset-card');
    if (card && card.dataset.path) {
        selectOverlayPreset(card.dataset.path);
    }
});

$('#overlayTextFields')?.addEventListener('input', e => {
    const input = e.target.closest('input[data-name]');
    if (input) {
        overlayState.textValues[input.dataset.name] = input.value;
        updateLivePreview();
    }
});

$('#overlayTextFields')?.addEventListener('click', e => {
    const reset = e.target.closest('button[data-reset]');
    if (reset) {
        const name = reset.dataset.reset;
        const elem = overlayState.overlay?.text_elements?.find(el => el.name === name);
        if (elem) {
            const def = elem.default || '';
            overlayState.textValues[name] = def;
            const input = $(`#txt_${CSS.escape(name)}`);
            if (input) input.value = def;
            updateLivePreview();
        }
    }
});

$('#overlayOpacityInput')?.addEventListener('input', e => {
    overlayState.opacity = parseFloat(e.target.value) / 100;
    $('#overlayOpacityVal').textContent = e.target.value + '%';
    const preview = $('#overlayPreviewStage svg, #overlayPreviewStage img');
    if (preview) preview.style.opacity = overlayState.opacity;
});

$('#overlayEnableToggle')?.addEventListener('change', e => {
    overlayState.enabled = e.target.checked;
    const preview = $('#overlayPreviewStage svg, #overlayPreviewStage img');
    if (preview) preview.style.filter = overlayState.enabled ? 'none' : 'grayscale(1) opacity(0.35)';
});

$('#changeOverlayBtn')?.addEventListener('click', () => {
    renderOverlayModalUI(true);
});

$('#removeOverlayBtn')?.addEventListener('click', async () => {
    const cam = overlayState.cam;
    if (!cam) return;
    if (!confirm(`Remove overlay from “${cam.name}”?`)) return;

    try {
        await api(`/api/cameras/${cam.id}/overlay`, {method: 'DELETE'});
        cam.overlay = null;
        overlayState.overlay = null;
        updateTileOverlayOnStage(cam);
        sendCameraListToMonitor();
        closeModals();
        toast(`Overlay removed: ${esc(cam.name)}`);
    } catch (e) {
        toast(`Error removing overlay: ${e.message}`, 'error');
    }
});

$('#saveOverlayBtn')?.addEventListener('click', async () => {
    const cam = overlayState.cam;
    if (!cam) return;

    if (!overlayState.overlay) {
        closeModals();
        return;
    }

    try {
        const updated = await api(`/api/cameras/${cam.id}/overlay`, {
            method: 'PUT',
            body: {
                enabled: overlayState.enabled,
                opacity: overlayState.opacity,
                text_values: overlayState.textValues,
            },
        });
        cam.overlay = updated;
        updateTileOverlayOnStage(cam);
        sendCameraListToMonitor();
        closeModals();
        toast(`Overlay saved for ${esc(cam.name)}`, 'online');
    } catch (e) {
        toast(`Error saving overlay: ${e.message}`, 'error');
    }
});

/* ================================================================ keyboard */
document.addEventListener('keydown', e => {
    const typing = e.target.matches('input, textarea, select');
    const modalOpen = $$('.modal-backdrop').some(m => !m.hidden);

    if (e.key === 'Escape') {
        if (document.body.classList.contains('clean-mode')) {
            document.body.classList.remove('clean-mode');
            toast('Clean Mode: OFF');
            return;
        }
        if (modalOpen) closeModals();
        else if (typing) e.target.blur();
        el.app.classList.remove('menu-open');
        return;
    }
    if (typing || modalOpen || e.ctrlKey || e.metaKey || e.altKey) return;

    const k = e.key.toLowerCase();
    // Prevent repeated keydown events from spamming concurrent PTZ step requests
    if (e.repeat && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault();
        return;
    }

    const tile = $('.single .tile');
    switch (k) {
        case 'arrowup': {
            const pad = $('.ptz-pad');
            if (pad) {
                const target = pad.closest('.tile');
                const btn = $('.ptz-btn.up', pad);
                startPtz(target?.dataset?.id, 'up', btn, pad);
            }
            break;
        }
        case 'arrowdown': {
            const pad = $('.ptz-pad');
            if (pad) {
                const target = pad.closest('.tile');
                const btn = $('.ptz-btn.down', pad);
                startPtz(target?.dataset?.id, 'down', btn, pad);
            }
            break;
        }
        case 'arrowright': {
            const pad = $('.ptz-pad');
            if (pad) {
                const target = pad.closest('.tile');
                const btn = $('.ptz-btn.right', pad);
                startPtz(target?.dataset?.id, 'right', btn, pad);
            } else {
                step(1);
            }
            break;
        }
        case 'arrowleft': {
            const pad = $('.ptz-pad');
            if (pad) {
                const target = pad.closest('.tile');
                const btn = $('.ptz-btn.left', pad);
                startPtz(target?.dataset?.id, 'left', btn, pad);
            } else {
                step(-1);
            }
            break;
        }
        case 'g': cycleLayout(); break;
        case 'f': toggleFullscreen(tile || $('.grid')); break;
        case '+':
        case '=': {
            const activeTile = tile || $('.single .tile') || $('.tile:hover') || $('.tile');
            if (activeTile) stepTileZoom(activeTile, 'in', 1.25, { sendPtzZoom: !e.repeat });
            break;
        }
        case '-':
        case '_': {
            const activeTile = tile || $('.single .tile') || $('.tile:hover') || $('.tile');
            if (activeTile) stepTileZoom(activeTile, 'out', 1.25, { sendPtzZoom: !e.repeat });
            break;
        }
        case '0': {
            const activeTile = tile || $('.single .tile') || $('.tile:hover') || $('.tile');
            if (activeTile) {
                resetTileZoom(activeTile, true);
                toast('Zoom reset (1.0×)');
            }
            break;
        }
        case 'x': {
            const clean = document.body.classList.toggle('clean-mode');
            toast(`Clean Mode: ${clean ? 'ON (Press X or Esc to exit)' : 'OFF'}`);
            break;
        }
        case 'c': if (tile) snapshot(tile); break;
        case 'm': setMuted(!state.muted); break;
        case 'h': toggleQuality(); break;
        case 'o': openDualMonitor(); break;
        case 'p': togglePtz(tile || $('.tile')); break;
        case 'l': openOverlayModal(selected() || state.cameras[0]); break;
        case 'w':
        case 'a':
        case 's':
        case 'd': {
            const pad = $('.ptz-pad');
            const target = pad ? pad.closest('.tile') : (tile || $('.tile'));
            if (target) {
                const dirMap = { w: 'up', s: 'down', a: 'left', d: 'right' };
                const dir = dirMap[k];
                const btn = pad && $(`.ptz-btn.${dir}`, pad);
                startPtz(target.dataset.id, dir, btn, pad);
            }
            break;
        }
        case 't': toggleTour(); break;
        case 'n': openModal(); break;
        case '/': e.preventDefault(); el.search.focus(); break;
        case '?': $('#helpModal').hidden = false; break;
        default:
            if (/^[1-9]$/.test(e.key)) {
                const cam = state.cameras[+e.key - 1];
                if (cam) { if (state.layout !== 1) { state.selectedId = cam.id; setLayout(1); } else selectCamera(cam.id); }
            }
            return;
    }
    e.preventDefault();
});

document.addEventListener('keyup', e => {
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase()) && ptzMoving) {
        stopPtzMove();
    }
});

/* ================================================================ data sync */
async function refresh() {
    const data = await api('/api/cameras');
    state.presets = data.presets;
    const prev = new Map(state.cameras.map(c => [c.id, c.status.status]));
    state.cameras = data.cameras;

    // notify on status transitions (skip first load & 'unknown')
    if (state.loaded) {
        for (const c of state.cameras) {
            const before = prev.get(c.id);
            const now = c.status.status;
            if (!before || before === now || before === 'unknown' || now === 'unknown') continue;
            if (now === 'online') toast(`${esc(c.name)} is back online`, 'online');
            else if (before === 'online') toast(`${esc(c.name)}: ${esc(c.status.message)}`, now);
        }
    }
    state.loaded = true;
    return prev;
}

async function poll() {
    try {
        const prev = await refresh();
        renderSidebar();
        updateHeader();
        // update live tiles in place (no player restart)
        for (const tile of $$('.tile[data-id]')) {
            const cam = camById(tile.dataset.id);
            if (!cam) continue;
            $('.tile-top .dot', tile).className = `dot ${cam.status.status}`;
            const curOvlSig = getOverlaySignature(cam);
            if (tile.dataset.ovlSig === undefined) {
                tile.dataset.ovlSig = curOvlSig;
            } else if (tile.dataset.ovlSig !== curOvlSig) {
                updateTileOverlayOnStage(cam, { sync: false });
            }
            const player = $('cam-player', tile);
            const changed = prev.get(cam.id) !== cam.status.status;
            if (!tile.classList.contains('playing')) {
                // camera recovered → restart the player right away
                if (changed && cam.status.status === 'online') attachPlayer(tile, cam, tile.dataset.quality);
                else renderTileState(tile, cam, player?.state || 'loading');
            }
        }
        $$('.strip-item').forEach(s => {
            const c = camById(s.dataset.id);
            if (c) $('.dot', s).className = `dot ${c.status.status}`;
        });
        sendCameraListToMonitor();
    } catch { /* server unreachable; try again next tick */ }
}

/* ================================================================ live telemetry (CPU, RAM, Storage, FPS) */
let telemetryTimer = null;
let fpsMonitorTimer = null;
const lastVideoFrameCounts = new WeakMap();
const lastPlayerBytes = new WeakMap();
let lastFpsTime = performance.now();

function getDecodedOrRenderedFrames(v) {
    if (typeof v._renderedFrames === 'number' && v._renderedFrames > 0) {
        return v._renderedFrames;
    }
    if (typeof v.getVideoPlaybackQuality === 'function') {
        const q = v.getVideoPlaybackQuality();
        if (q && typeof q.totalVideoFrames === 'number') {
            return q.totalVideoFrames;
        }
    }
    if (typeof v.webkitDecodedFrameCount === 'number') {
        return v.webkitDecodedFrameCount;
    }
    return 0;
}

async function updateSystemTelemetry() {
    try {
        const stats = await api('/api/system/stats');
        if (!stats) return;

        // 1. CPU
        const cpuPct = stats.cpu?.percent ?? 0;
        const cpuVal = $('#telCpuVal');
        const cpuBar = $('#telCpuBar');
        const cpuDot = $('#telCpu .telemetry-dot');
        if (cpuVal) cpuVal.textContent = `${cpuPct.toFixed(1)}%`;
        if (cpuBar) {
            cpuBar.style.width = `${Math.min(100, Math.max(0, cpuPct))}%`;
            cpuBar.style.backgroundColor = cpuPct > 85 ? 'var(--bad)' : (cpuPct > 60 ? 'var(--warn)' : 'var(--accent)');
        }
        if (cpuDot) {
            cpuDot.className = 'telemetry-dot' + (cpuPct > 85 ? ' danger' : (cpuPct > 60 ? ' warn' : ''));
        }

        // 2. RAM
        const ramPct = stats.ram?.percent ?? 0;
        const ramVal = $('#telRamVal');
        const ramSub = $('#telRamSub');
        const ramDot = $('#telRam .telemetry-dot');
        if (ramVal) ramVal.textContent = `${Math.round(ramPct)}%`;
        if (ramSub) ramSub.textContent = `${stats.ram?.used_gb ?? '--'} / ${stats.ram?.total_gb ?? '--'} GB`;
        if (ramDot) {
            ramDot.className = 'telemetry-dot' + (ramPct > 90 ? ' danger' : (ramPct > 75 ? ' warn' : ''));
        }

        // 3. Storage
        const diskFree = stats.storage?.free_gb ?? 0;
        const diskPct = stats.storage?.percent ?? 0;
        const storageVal = $('#telStorageVal');
        const storageSub = $('#telStorageSub');
        const storageDot = $('#telStorage .telemetry-dot');
        if (storageVal) storageVal.textContent = `${diskFree.toFixed(1)} GB Free`;
        if (storageSub) storageSub.textContent = `${diskPct.toFixed(1)}% used`;
        if (storageDot) {
            storageDot.className = 'telemetry-dot' + (diskPct > 90 ? ' danger' : (diskPct > 80 ? ' warn' : ''));
        }
    } catch {
        // Silently retry on next tick
    }
}

function updateLiveFps(now = performance.now()) {
    const fpsVal = $('#telFpsVal');
    const fpsSub = $('#telFpsSub');
    const fpsPill = $('#telFps');
    if (!fpsVal || !fpsSub || !fpsPill) return;

    const elapsedSec = (now - lastFpsTime) / 1000;
    lastFpsTime = now;
    if (elapsedSec <= 0) return;

    // Collect active playing tiles
    const activeTiles = [];
    if (state.layout === 1) {
        const tile = $('.single .tile');
        if (tile && tile.classList.contains('playing')) activeTiles.push(tile);
    } else {
        $$('.grid .tile.playing').forEach(tile => activeTiles.push(tile));
    }

    if (!activeTiles.length) {
        fpsVal.textContent = '-- FPS';
        fpsSub.textContent = 'No active feed';
        fpsPill.className = 'telemetry-pill live-fps';
        return;
    }

    const activeVideos = [];
    for (const tile of activeTiles) {
        const v = $('cam-player', tile)?.video;
        const c = state.layout === 1 ? selected() : camById(tile.dataset.id);
        if (v) {
            activeVideos.push({
                video: v,
                name: c?.name || 'Camera',
                res: $('.badge.meta', tile)?.textContent || '',
            });
        }
    }

    let maxFps = 0;
    let primary = activeVideos[0] || { name: 'Camera', res: '' };

    for (const item of activeVideos) {
        const v = item.video;
        const currentFrames = getDecodedOrRenderedFrames(v);
        const prev = lastVideoFrameCounts.get(v);
        lastVideoFrameCounts.set(v, currentFrames);

        if (prev !== undefined && currentFrames >= prev) {
            const delta = currentFrames - prev;
            const itemFps = delta / elapsedSec;
            if (itemFps > maxFps) {
                maxFps = itemFps;
                primary = item;
            }
        }
    }

    if (maxFps > 0) {
        const displayFps = Math.round(maxFps * 10) / 10;
        fpsVal.textContent = `${displayFps.toFixed(1)} FPS`;
        if (state.layout === 1) {
            fpsSub.textContent = primary.name + (primary.res ? ` · ${primary.res}` : '');
        } else {
            fpsSub.textContent = `${activeVideos.length} stream${activeVideos.length > 1 ? 's' : ''} live`;
        }

        let levelClass = 'fps-good';
        if (displayFps < 15) levelClass = 'fps-bad';
        else if (displayFps < 24) levelClass = 'fps-warn';

        fpsPill.className = `telemetry-pill live-fps ${levelClass}`;
    } else {
        fpsVal.textContent = '0.0 FPS';
        fpsSub.textContent = 'Buffering…';
        fpsPill.className = 'telemetry-pill live-fps fps-warn';
    }
}

async function updateLiveNet(now = performance.now()) {
    const netVal = $('#telNetVal');
    const netPill = $('#telNet');
    if (!netVal || !netPill) return;

    // Collect active playing tiles in stage
    const activeTiles = [];
    if (state.layout === 1) {
        const tile = $('.single .tile');
        if (tile && tile.classList.contains('playing')) activeTiles.push(tile);
    } else {
        $$('.grid .tile.playing').forEach(tile => activeTiles.push(tile));
    }

    if (!activeTiles.length) {
        netVal.textContent = '-- KB/s';
        netPill.className = 'telemetry-pill live-net';
        return;
    }

    const players = activeTiles.map(t => $('cam-player', t)).filter(Boolean);
    if (!players.length) {
        netVal.textContent = '-- KB/s';
        netPill.className = 'telemetry-pill live-net';
        return;
    }

    let totalBps = 0;
    let anyActive = false;

    for (const p of players) {
        let currentBytes = 0;
        try {
            if (typeof p.getBytesReceived === 'function') {
                currentBytes = await p.getBytesReceived();
            }
        } catch {
            continue;
        }

        const prev = lastPlayerBytes.get(p);
        lastPlayerBytes.set(p, { bytes: currentBytes, time: now });

        if (prev && currentBytes >= prev.bytes) {
            const dt = (now - prev.time) / 1000;
            if (dt > 0) {
                totalBps += (currentBytes - prev.bytes) / dt;
                anyActive = true;
            }
        } else if (prev) {
            anyActive = true;
        }
    }

    if (!anyActive) return;

    if (totalBps > 0) {
        let formatted = '';
        if (totalBps < 1024 * 1024) {
            const kb = Math.round(totalBps / 1024);
            formatted = `${kb} KB/s`;
        } else {
            const mb = (totalBps / (1024 * 1024)).toFixed(1);
            formatted = `${mb} MB/s`;
        }
        netVal.textContent = formatted;
        netPill.className = 'telemetry-pill live-net net-active';
    } else {
        netVal.textContent = '0 KB/s';
        netPill.className = 'telemetry-pill live-net';
    }
}

async function updateStreamTelemetry() {
    const now = performance.now();
    updateLiveFps(now);
    await updateLiveNet(now);
}

function startTelemetry() {
    updateSystemTelemetry();
    telemetryTimer = setInterval(updateSystemTelemetry, 1500);
    fpsMonitorTimer = setInterval(updateStreamTelemetry, 1000);
}

(async function init() {
    try {
        await refresh();
    } catch (err) {
        el.stage.innerHTML = `<div class="empty"><div class="box"><div class="halo">${ICON.alert}</div>
            <h2>Server not reachable</h2><p>${esc(err.message)}</p></div></div>`;
        return;
    }
    renderSidebar();
    renderStage();
    setupDualMonitorSync();
    sendStateToMonitor(false, { isInitialSync: true });
    startTelemetry();
    if (location.hash.includes('add')) setTimeout(openModal, 100);
    if (location.hash.includes('ptz')) setTimeout(() => $('[data-act="ptz"]')?.click(), 400);
    setInterval(poll, 5000);
})();
