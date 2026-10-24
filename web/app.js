import './player.js';

/* ================================================================ helpers */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem('cv_' + k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem('cv_' + k, JSON.stringify(v)),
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
    tile.className = 'tile';
    tile.dataset.id = cam.id;
    tile.innerHTML = `
        <div class="tile-state"></div>
        <div class="tile-overlay">
            <div class="tile-top">
                <span class="dot ${cam.status.status}"></span>
                <span class="tile-name">${esc(cam.name)}</span>
                <div class="tile-info">
                    <span class="badge meta" hidden></span>
                    <span class="badge live" hidden>LIVE</span>
                </div>
            </div>
            <div class="tile-bottom">
                <div class="controls">
                    <button class="ctrl" data-act="ptz" title="Pan / Tilt controls (P)">${ICON.ptz}</button>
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
    return tile;
}

function attachPlayer(tile, cam, quality) {
    const old = $('cam-player', tile);
    if (old) old.destroy();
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
    return player;
}

function onPlayerState(tile, cam, player, {state: s, message, transport, resolution}) {
    const live = $('.badge.live', tile);
    const meta = $('.badge.meta', tile);
    const playing = s === 'playing' || (s === 'buffering' && player.classList.contains('ready'));

    tile.classList.toggle('playing', playing);
    player.classList.toggle('ready', playing);
    live.hidden = !playing;
    if (s === 'playing' && player.video && tile.closest('.single')) player.video.muted = state.muted;

    const info = [transport, resolution].filter(Boolean).join(' · ');
    meta.textContent = info;
    meta.hidden = !playing || !info;

    if (playing) {
        if (!player._thumbTimer) {
            const save = () => saveThumb(cam.id, player);
            setTimeout(save, 1500);
            player._thumbTimer = setInterval(save, 60000);
        }
    }
    renderTileState(tile, cam, s, message);
}

function renderTileState(tile, cam, s, message = '') {
    const box = $('.tile-state', tile);
    const status = camById(cam.id)?.status || cam.status;
    if (s === 'playing' || s === 'buffering') { box.innerHTML = ''; return; }

    // Prefer the backend's diagnosis (wrong password, offline...) over a generic spinner.
    const problem = ['auth', 'offline', 'notfound', 'error'].includes(status.status);
    if (s === 'error' || problem) {
        const isAuth = status.status === 'auth';
        const title = isAuth ? 'Login failed' : status.status === 'offline' ? 'Camera offline' : 'Can’t play stream';
        const msg = problem ? status.message : message;
        box.innerHTML = `
            <div class="box">
                <div class="state-icon ${isAuth ? 'warn' : ''}">${isAuth ? ICON.lock : ICON.alert}</div>
                <div class="title">${title}</div>
                <div class="msg">${esc(msg || 'The stream could not be started.')}</div>
                <div class="actions">
                    <button class="btn btn-ghost" data-act="retry">Retry</button>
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
    const data = player?.snapshot();
    if (!data) { toast('No video frame yet.'); return; }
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
    `;
    tile.append(pad);
    $('[data-act="ptz"]', tile)?.classList.add('on');
}

let ptzMoving = false;
let ptzHoldTimer = null;
let ptzActiveCam = null;

function sendPtz(camId, action, direction, speed = 0.6) {
    if (!camId) return Promise.resolve();
    return api(`/api/cameras/${camId}/ptz`, {
        method: 'POST',
        body: { action, direction, speed, step: 0.08 }
    }).catch(() => {});
}

function startPtz(camId, dir, btn = null) {
    if (!camId || !dir) return;
    ptzActiveCam = camId;
    ptzMoving = true;
    if (btn) btn.classList.add('active');
    const pad = $('.ptz-pad');
    if (pad) pad.classList.add('moving');

    sendPtz(camId, 'step', dir);

    clearTimeout(ptzHoldTimer);
    ptzHoldTimer = setTimeout(() => {
        if (ptzMoving && ptzActiveCam === camId) {
            sendPtz(camId, 'move', dir, 0.6);
        }
    }, 280);
}

function stopPtzMove() {
    clearTimeout(ptzHoldTimer);
    if (!ptzMoving) return;
    ptzMoving = false;
    const camId = ptzActiveCam || $('.ptz-pad')?.dataset.cam || selected()?.id;
    if (camId) {
        sendPtz(camId, 'stop');
    }
    ptzActiveCam = null;
    const pad = $('.ptz-pad');
    if (pad) pad.classList.remove('moving');
    $$('.ptz-btn.active').forEach(b => b.classList.remove('active'));
}

document.addEventListener('pointerdown', e => {
    const btn = e.target.closest('.ptz-btn');
    if (btn) {
        e.stopPropagation();
        e.preventDefault();
        try { btn.setPointerCapture(e.pointerId); } catch {}
        const pad = btn.closest('.ptz-pad');
        const camId = pad?.dataset.cam || selected()?.id;
        const dir = btn.dataset.dir;
        startPtz(camId, dir, btn);
    }
});

document.addEventListener('pointerup', e => {
    if (ptzMoving) {
        e.stopPropagation();
        stopPtzMove();
    }
});

document.addEventListener('pointercancel', () => {
    if (ptzMoving) stopPtzMove();
});

el.stage.addEventListener('click', e => {
    if (e.target.closest('[data-ptz="close"]')) {
        e.stopPropagation();
        const p = e.target.closest('.ptz-pad');
        const t = p?.closest('.tile');
        $('[data-act="ptz"]', t)?.classList.remove('on');
        p?.remove();
        return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const tile = e.target.closest('.tile');
    if (act) {
        e.stopPropagation();
        const cam = tile && camById(tile.dataset.id);
        switch (act) {
            case 'ptz': togglePtz(tile); break;
            case 'mute': setMuted(!state.muted); break;
            case 'quality': toggleQuality(); break;
            case 'snap': snapshot(tile); break;
            case 'full': toggleFullscreen(tile); break;
            case 'edit': openModal(cam); break;
            case 'retry': attachPlayer(tile, cam, tile.dataset.quality); break;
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
    const tile = e.target.closest('.single .tile');
    if (tile && !e.target.closest('.controls')) toggleFullscreen(tile);
});

/* ================================================================ stage */
function clearStage() {
    $$('cam-player', el.stage).forEach(p => {
        try { p.destroy(); } catch {}
    });
    el.stage.innerHTML = '';
}

function renderStage() {
    clearStage();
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
        if (fromList) { setLayout(1); sendStateToMonitor(); return; }
        const page = Math.floor(state.cameras.findIndex(c => c.id === id) / state.layout);
        if (page !== state.page) { state.page = page; renderStage(); }
        renderSidebar();
        sendStateToMonitor();
        return;
    }
    if (!changed && $('.single .tile')) {
        sendStateToMonitor();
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
    sendStateToMonitor();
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
    sendStateToMonitor();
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
    if ('BroadcastChannel' in window) {
        try {
            monitorChannel = new BroadcastChannel('camviewer_dual_monitor');
            monitorChannel.onmessage = e => {
                const data = e.data;
                if (!data) return;
                if (data.type === 'REQUEST_STATE') {
                    sendStateToMonitor();
                } else if (data.type === 'SWITCH_CAMERA') {
                    if (data.id && camById(data.id)) {
                        selectCamera(data.id, { fromList: true });
                    }
                } else if (data.type === 'HEARTBEAT') {
                    setMonitorConnected(true);
                    if (monitorChannel) {
                        try { monitorChannel.postMessage({ type: 'HEARTBEAT_ACK' }); } catch {}
                    }
                } else if (data.type === 'MONITOR_CLOSING') {
                    setMonitorConnected(false);
                }
            };
        } catch (err) {
            console.warn('BroadcastChannel error:', err);
        }
    }

    window.addEventListener('storage', e => {
        if (e.key === 'cv_monitor_request_state') {
            sendStateToMonitor();
        } else if (e.key === 'cv_monitor_switch_cam') {
            try {
                const req = JSON.parse(e.newValue);
                if (req?.id && camById(req.id)) selectCamera(req.id, { fromList: true });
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

function sendStateToMonitor() {
    const cam = selected();
    if (!cam) return;
    const payload = {
        type: 'ACTIVE_STATE',
        camera: cam,
        quality: state.quality,
        muted: state.muted,
        allCameras: state.cameras.map(c => ({
            id: c.id,
            name: c.name,
            host: c.host,
            group: c.group,
            streams: c.streams,
            status: c.status,
        })),
    };
    if (monitorChannel) {
        try {
            monitorChannel.postMessage(payload);
        } catch {}
    }
    try {
        localStorage.setItem('cv_dual_current_camera', JSON.stringify({
            camera: cam,
            quality: state.quality,
            muted: state.muted,
            timestamp: Date.now(),
        }));
    } catch {}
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
    toast('Dual Monitor opened — ready for OBS / vMix / 2nd screen', 'online');
}

$('#layoutSwitch').addEventListener('click', e => {
    const b = e.target.closest('button[data-layout]');
    if (b) setLayout(+b.dataset.layout);
});
$('#tourBtn').addEventListener('click', toggleTour);
$('#dualMonitorBtn')?.addEventListener('click', openDualMonitor);
$('#addBtn').addEventListener('click', () => openModal());
$('#helpBtn').addEventListener('click', () => { $('#helpModal').hidden = false; });
$('#menuBtn').addEventListener('click', () => el.app.classList.toggle('menu-open'));

/* ================================================================ modal */
const form = {
    modal: $('#camModal'), el: $('#camForm'), title: $('#camModalTitle'),
    paste: $('#f_paste'), name: $('#f_name'), group: $('#f_group'),
    host: $('#f_host'), port: $('#f_port'), onvif: $('#f_onvif'),
    user: $('#f_user'), pass: $('#f_pass'),
    clearPass: $('#f_clear_pass'), clearPwWrap: $('#clearPwWrap'),
    main: $('#f_main'), sub: $('#f_sub'), hint: $('#brandHint'),
    result: $('#testResult'), test: $('#testBtn'), save: $('#saveBtn'), del: $('#deleteBtn'),
    brand: 'tapo', editing: null,
};

function setBrand(brand, {fillPaths = true} = {}) {
    form.brand = brand;
    $$('#brandChips button').forEach(b => b.classList.toggle('active', b.dataset.brand === brand));
    form.hint.innerHTML = BRAND_HINTS[brand] || '';
    const p = state.presets[brand];
    if (fillPaths && p) {
        form.main.value = p.main;
        form.sub.value = p.sub;
        if (p.onvif_port) form.onvif.value = p.onvif_port;
    }
    form.main.placeholder = p?.main || 'path/to/stream';
    form.sub.placeholder = p?.sub || '(optional)';
    if (p?.onvif_port) form.onvif.placeholder = p.onvif_port;
    if (brand === 'custom') $('#advanced').open = true;
}

function openModal(cam = null) {
    form.editing = cam;
    form.el.reset();
    form.result.hidden = true;
    form.title.textContent = cam ? `Edit ${cam.name}` : 'Add camera';
    form.save.textContent = cam ? 'Save changes' : 'Save camera';
    form.del.hidden = !cam;
    form.pass.disabled = false;
    $('#advanced').open = false;
    $('#groupList').innerHTML = [...new Set(state.cameras.map(c => c.group).filter(Boolean))]
        .map(g => `<option value="${esc(g)}">`).join('');

    if (cam) {
        form.name.value = cam.name;
        form.group.value = cam.group;
        form.host.value = cam.host;
        form.port.value = cam.port || 554;
        form.onvif.value = cam.onvif_port || 2020;
        form.user.value = cam.username;
        form.pass.placeholder = cam.has_password ? 'Saved — leave blank to keep' : '••••••••';
        form.clearPwWrap.hidden = !cam.has_password;
        form.clearPass.checked = false;
        setBrand(cam.brand, {fillPaths: false});
        form.main.value = cam.main_path;
        form.sub.value = cam.sub_path;
    } else {
        form.pass.placeholder = '••••••••';
        form.clearPwWrap.hidden = true;
        form.clearPass.checked = false;
        form.port.value = 554;
        form.onvif.value = 2020;
        setBrand('tapo');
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

form.clearPass?.addEventListener('change', () => {
    if (form.clearPass.checked) {
        form.pass.value = '';
        form.pass.placeholder = '(Password will be removed)';
        form.pass.disabled = true;
    } else {
        form.pass.placeholder = form.editing?.has_password ? 'Saved — leave blank to keep' : '••••••••';
        form.pass.disabled = false;
    }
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
    const m = raw.match(/^rtsps?:\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^:/?#]+)(?::(\d+))?(\/[^\s]*)?$/i);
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
        onvif_port: +form.onvif.value || 2020,
        username: form.user.value.trim(),
        password: form.pass.value,
        clear_password: !!form.clearPass?.checked,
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
    toast(`${esc(cam.name)} deleted`);
});

/* ================================================================ keyboard */
document.addEventListener('keydown', e => {
    const typing = e.target.matches('input, textarea, select');
    const modalOpen = $$('.modal-backdrop').some(m => !m.hidden);

    if (e.key === 'Escape') {
        if (modalOpen) closeModals();
        else if (typing) e.target.blur();
        el.app.classList.remove('menu-open');
        return;
    }
    if (typing || modalOpen || e.ctrlKey || e.metaKey || e.altKey) return;

    const tile = $('.single .tile');
    switch (e.key.toLowerCase()) {
        case 'arrowup': {
            const pad = $('.ptz-pad');
            if (pad) {
                if (e.repeat) return;
                const target = pad.closest('.tile') || tile || $('.tile');
                const camId = target?.dataset?.id || selected()?.id;
                const btn = $('.ptz-btn.up', pad);
                startPtz(camId, 'up', btn);
            }
            break;
        }
        case 'arrowdown': {
            const pad = $('.ptz-pad');
            if (pad) {
                if (e.repeat) return;
                const target = pad.closest('.tile') || tile || $('.tile');
                const camId = target?.dataset?.id || selected()?.id;
                const btn = $('.ptz-btn.down', pad);
                startPtz(camId, 'down', btn);
            }
            break;
        }
        case 'arrowright': {
            const pad = $('.ptz-pad');
            if (pad) {
                if (e.repeat) return;
                const target = pad.closest('.tile') || tile || $('.tile');
                const camId = target?.dataset?.id || selected()?.id;
                const btn = $('.ptz-btn.right', pad);
                startPtz(camId, 'right', btn);
            } else {
                step(1);
            }
            break;
        }
        case 'arrowleft': {
            const pad = $('.ptz-pad');
            if (pad) {
                if (e.repeat) return;
                const target = pad.closest('.tile') || tile || $('.tile');
                const camId = target?.dataset?.id || selected()?.id;
                const btn = $('.ptz-btn.left', pad);
                startPtz(camId, 'left', btn);
            } else {
                step(-1);
            }
            break;
        }
        case 'g': cycleLayout(); break;
        case 'f': toggleFullscreen(tile || $('.grid')); break;
        case 'c': if (tile) snapshot(tile); break;
        case 'm': setMuted(!state.muted); break;
        case 'h': toggleQuality(); break;
        case 'o': openDualMonitor(); break;
        case 'p': togglePtz(tile || $('.tile')); break;
        case 'w':
        case 'a':
        case 's':
        case 'd': {
            if (e.repeat) return;
            const dirMap = { w: 'up', s: 'down', a: 'left', d: 'right' };
            const dir = dirMap[e.key.toLowerCase()];
            const pad = $('.ptz-pad');
            const target = pad ? pad.closest('.tile') : (tile || $('.tile'));
            const camId = target?.dataset?.id || selected()?.id;
            const btn = pad && $(`.ptz-btn.${dir}`, pad);
            startPtz(camId, dir, btn);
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
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) {
        if (ptzMoving) {
            stopPtzMove();
        }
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
        sendStateToMonitor();
    } catch { /* server unreachable; try again next tick */ }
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
    sendStateToMonitor();
    if (location.hash.includes('add')) setTimeout(openModal, 100);
    if (location.hash.includes('ptz')) setTimeout(() => $('[data-act="ptz"]')?.click(), 400);
    setInterval(poll, 5000);

    window.addEventListener('beforeunload', () => {
        if (monitorChannel) {
            try { monitorChannel.postMessage({ type: 'MAIN_CLOSING' }); } catch {}
        }
        $$('cam-player').forEach(p => {
            try { p.destroy(); } catch {}
        });
    });
})();
