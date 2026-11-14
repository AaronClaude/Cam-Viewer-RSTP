/* ==========================================================================
   Overlay Studio & Title Editor — Client Application
   ========================================================================== */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, opts = {}) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...opts,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    return res.json();
}

function showToast(msg, duration = 3000) {
    const toast = $('#studioToast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
        toast.hidden = true;
    }, duration);
}

function notifyOverlayUpdated(camId) {
    if (!camId) return;
    try {
        const ch = new BroadcastChannel('camviewer_dual_monitor');
        ch.postMessage({ type: 'OVERLAY_UPDATED', camId, timestamp: Date.now() });
        ch.close();
    } catch {}
    try {
        localStorage.setItem('cv_overlay_updated', JSON.stringify({ camId, timestamp: Date.now() }));
    } catch {}
}

/* ================================================================ Color Helper */
function toCleanHexColor(val, fallback = '#FFFFFF') {
    if (!val) return fallback;
    val = String(val).trim();
    if (/^#[0-9a-f]{6}$/i.test(val)) return val.toUpperCase();
    if (/^#[0-9a-f]{8}$/i.test(val)) {
        // WPF #AARRGGBB format: strip leading alpha
        return ('#' + val.substring(3)).toUpperCase();
    }
    if (/^#[0-9a-f]{3}$/i.test(val)) {
        return ('#' + val[1] + val[1] + val[2] + val[2] + val[3] + val[3]).toUpperCase();
    }
    const m = val.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
        const r = parseInt(m[1]).toString(16).padStart(2, '0');
        const g = parseInt(m[2]).toString(16).padStart(2, '0');
        const b = parseInt(m[3]).toString(16).padStart(2, '0');
        return ('#' + r + g + b).toUpperCase();
    }
    const NAMED_HEX = {
        white: '#FFFFFF', black: '#000000', red: '#FF0000', green: '#008000', blue: '#0000FF',
        yellow: '#FFFF00', cyan: '#00FFFF', magenta: '#FF00FF', gray: '#808080', grey: '#808080',
        orange: '#FFA500', purple: '#800080', gold: '#FFD700', silver: '#C0C0C0', navy: '#000080',
        transparent: '#000000', darkgray: '#A9A9A9', lightgray: '#D3D3D3', deepskyblue: '#00BFFF',
        royalblue: '#4169E1', dodgerblue: '#1E90FF', emerald: '#10B981'
    };
    if (NAMED_HEX[val.toLowerCase()]) return NAMED_HEX[val.toLowerCase()];
    return fallback;
}

/* ================================================================ Sample Template Fallback SVG */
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
            <text x="64" y="52" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="#38bdf8" text-anchor="middle">HOME</text>
            <text x="135" y="53" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="bold" fill="#fbbf24" text-anchor="middle">0 - 0</text>
            <rect x="216" y="28" width="80" height="38" rx="5" fill="#1e293b"/>
            <text x="256" y="52" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="#f87171" text-anchor="middle">AWAY</text>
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
            <text x="36" y="121" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="bold" fill="#ffffff">${safeTitle}</text>
            <text x="36" y="152" font-family="Arial, Helvetica, sans-serif" font-size="10" font-weight="bold" fill="#93c5fd">${safeCat}</text>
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
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg).replace(/'/g, '%27');
}

// Global helper so onerror in HTML can call it without module scoping issues
window.getSampleTemplateSvg = getSampleTemplateSvg;

/* ================================================================ State */
const state = {
    cameras: [],
    currentCam: null,
    overlay: null,
    textValues: {},
    elementStyles: {},
    customTexts: [],
    activeElementId: null, // string: element name (for embedded) or custom id (for custom)
    activeElementType: 'embedded', // 'embedded' | 'custom'
    activeColorTarget: 'text', // 'text' | 'stroke' | 'bg'
    presets: [],
    savedTemplates: [],
    activeCategory: 'All',
    searchQuery: '',
    guidesVisible: false,
    bgFeedMode: 'live', // 'live' | 'test'
    zoom: 'fit',
    previewTimer: null,
    snapshotTimer: null,
    isDragging: false,
    dragStart: null,
    repositionMode: false, // Reposition/drag mode on canvas (false = clean text-edit mode)
};

/* ================================================================ App Init */
async function initStudio() {
    setupEventListeners();
    await loadCameras();
    await loadPresets();
    await loadSavedTemplates();
    startSnapshotRefresh();
}

async function loadCameras() {
    try {
        const data = await api('/api/cameras');
        state.cameras = data.cameras || [];
        const select = $('#cameraSelect');
        select.innerHTML = '';

        if (state.cameras.length === 0) {
            select.innerHTML = '<option value="">No cameras configured</option>';
            return;
        }

        state.cameras.forEach(cam => {
            const opt = document.createElement('option');
            opt.value = cam.id;
            opt.textContent = `${cam.name} (${cam.host})`;
            select.appendChild(opt);
        });

        // Determine target camera from URL parameter or first camera
        const urlParams = new URLSearchParams(window.location.search);
        const camParam = urlParams.get('cam');
        const found = state.cameras.find(c => c.id === camParam);
        const initialCam = found || state.cameras[0];

        select.value = initialCam.id;
        await selectCamera(initialCam.id);
    } catch (e) {
        showToast(`Failed to load cameras: ${e.message}`);
    }
}

async function selectCamera(camId) {
    const cam = state.cameras.find(c => c.id === camId);
    if (!cam) return;
    state.currentCam = cam;

    // Update URL query string without page reload
    const url = new URL(window.location.href);
    url.searchParams.set('cam', cam.id);
    window.history.replaceState({}, '', url.toString());

    // Sync camera snapshot background
    updateCameraSnapshot();

    // Fetch latest camera data & overlay
    try {
        const res = await api(`/api/cameras/${cam.id}/overlay`);
        state.overlay = res.overlay || null;
    } catch (e) {
        state.overlay = cam.overlay ? JSON.parse(JSON.stringify(cam.overlay)) : null;
    }

    // Initialize local state from overlay
    syncStateFromOverlay();
    renderCurrentGraphicTab();
    renderTextDetectionAndLayers();
    updateLivePreview(true);
}

function syncStateFromOverlay() {
    const ovl = state.overlay;
    state.textValues = ovl?.text_values ? { ...ovl.text_values } : {};
    state.elementStyles = ovl?.element_styles ? JSON.parse(JSON.stringify(ovl.element_styles)) : {};
    state.customTexts = ovl?.custom_texts ? JSON.parse(JSON.stringify(ovl.custom_texts)) : [];

    $('#overlayEnabledToggle').checked = ovl ? (ovl.enabled !== false) : true;
    const op = ovl?.opacity != null ? Math.round(ovl.opacity * 100) : 100;
    $('#masterOpacitySlider').value = op;
    $('#masterOpacityVal').textContent = `${op}%`;

    // Auto-select first available layer
    if (ovl?.text_elements && ovl.text_elements.length > 0) {
        selectLayer(ovl.text_elements[0].name, 'embedded');
    } else if (state.customTexts.length > 0) {
        selectLayer(state.customTexts[0].id, 'custom');
    } else {
        deselectLayer();
    }
}

/* ================================================================ Snapshots */
function updateCameraSnapshot() {
    if (!state.currentCam) return;
    const img = $('#camSnapshotImg');
    const pattern = $('#canvasTestPattern');

    if (state.bgFeedMode === 'test') {
        img.hidden = true;
        pattern.hidden = false;
    } else {
        pattern.hidden = true;
        img.hidden = false;
        img.src = `/api/cameras/${state.currentCam.id}/snapshot?_=${Date.now()}`;
        img.onerror = () => {
            img.hidden = true;
            pattern.hidden = false;
        };
        img.onload = () => {
            img.hidden = false;
            pattern.hidden = true;
        };
    }
}

function startSnapshotRefresh() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(() => {
        if (state.bgFeedMode === 'live' && state.currentCam) {
            updateCameraSnapshot();
        }
    }, 6000);
}

/* ================================================================ Presets */
async function loadPresets() {
    try {
        const data = await api('/api/overlays/presets');
        state.presets = data.presets || [];
        renderPresetCategories();
        renderPresetsGallery();
    } catch (e) {
        console.error('Failed to load presets:', e);
        const gallery = $('#presetsGallery');
        if (gallery) gallery.innerHTML = '<div class="presets-empty-loading">Could not load local templates</div>';
    }
}

function renderPresetCategories() {
    const cats = ['All', ...new Set(state.presets.map(p => p.category).filter(Boolean))];
    const container = $('#presetCategories');
    if (!container) return;

    container.innerHTML = cats.map(c => `
        <button type="button" class="category-chip ${c === state.activeCategory ? 'active' : ''}" data-cat="${esc(c)}">
            ${esc(c)}
        </button>
    `).join('');

    // Enable horizontal scroll on mouse wheel
    if (!container._wheelWired) {
        container._wheelWired = true;
        container.addEventListener('wheel', e => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                container.scrollLeft += e.deltaY;
            }
        }, { passive: false });
    }

    $$('.category-chip', container).forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.category-chip', container).forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.activeCategory = btn.dataset.cat;
            renderPresetsGallery();
        });
    });
}

function renderPresetsGallery() {
    const gallery = $('#presetsGallery');
    if (!gallery) return;

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.presets.filter(p => {
        const matchCat = state.activeCategory === 'All' || p.category === state.activeCategory;
        const matchSearch = !q || p.name.toLowerCase().includes(q) || (p.category && p.category.toLowerCase().includes(q));
        return matchCat && matchSearch;
    });

    if (filtered.length === 0) {
        gallery.innerHTML = '<div class="presets-empty-loading">No templates match filter</div>';
        return;
    }

    const fallbackSvg = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 180' width='100%25' height='100%25'><rect width='320' height='180' fill='%230f172a'/><text x='160' y='95' fill='%2338bdf8' font-size='16' font-weight='bold' font-family='sans-serif' text-anchor='middle'>TITLE TEMPLATE</text></svg>";

    gallery.innerHTML = filtered.map(p => {
        const isActive = state.overlay && (
            state.overlay.filename === p.filename ||
            state.overlay.filename === p.name ||
            state.overlay.file_path === p.path
        );
        const thumbUrl = `/api/overlays/preset-thumb?path=${encodeURIComponent(p.path)}`;
        return `
            <div class="preset-card ${isActive ? 'active' : ''}" data-path="${esc(p.path)}" data-name="${esc(p.name)}" title="${esc(p.name)}">
                <div class="preset-thumb-wrap">
                    <img src="${thumbUrl}" alt="${esc(p.name)}" loading="lazy" onerror="this.onerror=null; this.src='${fallbackSvg}';">
                </div>
                <div class="preset-title-wrap">
                    <span class="preset-cat-tag">${esc(p.category || 'Title')}</span>
                    <span class="preset-name-label">${esc(p.name)}</span>
                </div>
            </div>
        `;
    }).join('');

    $$('.preset-card', gallery).forEach(card => {
        card.addEventListener('click', async () => {
            const pPath = card.dataset.path;
            const pName = card.dataset.name || card.title || '';
            await applyPreset(pPath, pName);
        });
    });
}

async function applyPreset(presetPath, presetName = '') {
    if (!state.currentCam) return;
    try {
        showToast('Applying vMix title template…');
        const res = await api(`/api/cameras/${state.currentCam.id}/overlay`, {
            method: 'POST',
            body: { preset_path: presetPath, name: presetName },
        });
        state.overlay = res;
        syncStateFromOverlay();
        renderCurrentGraphicTab();
        renderPresetsGallery();
        renderTextDetectionAndLayers();
        updateLivePreview(true);
        notifyOverlayUpdated(state.currentCam.id);
        showToast('Title template loaded!', 2500);
    } catch (e) {
        showToast(`Failed to apply template: ${e.message}`);
    }
}

/* ================================================================ Saved Custom Templates */
async function loadSavedTemplates() {
    try {
        const res = await api('/api/overlays/templates');
        state.savedTemplates = res.templates || [];
        $('#savedTplCount').textContent = state.savedTemplates.length;
        renderSavedTemplatesGallery();
    } catch (e) {
        console.error('Failed to load saved templates:', e);
        state.savedTemplates = [];
        renderSavedTemplatesGallery();
    }
}

function renderSavedTemplatesGallery() {
    const gallery = $('#savedTemplatesGallery');
    if (!gallery) return;

    if (!state.savedTemplates || state.savedTemplates.length === 0) {
        gallery.innerHTML = `
            <div class="presets-empty-loading" style="grid-column: 1 / -1; padding: 24px 10px; text-align: center;">
                No saved templates yet.<br>Customize your title and click <b>"Save Template"</b> to reuse anytime!
            </div>
        `;
        return;
    }

    gallery.innerHTML = state.savedTemplates.map(tpl => {
        const fallback = getSampleTemplateSvg(tpl.name, tpl.category || 'Custom');
        const thumbUrl = `/api/overlays/templates/${encodeURIComponent(tpl.id)}/thumb?t=${tpl.created_at || Date.now()}`;
        return `
            <div class="preset-card" data-tpl-id="${esc(tpl.id)}" title="${esc(tpl.name)}">
                <div class="preset-thumb-wrap">
                    <img src="${thumbUrl}" alt="${esc(tpl.name)}" loading="lazy" onerror="this.onerror=null; this.src='${fallback}';">
                </div>
                <div class="preset-title-wrap">
                    <span class="preset-cat-tag">${esc(tpl.category || 'Custom')}</span>
                    <span class="preset-name-label">${esc(tpl.name)}</span>
                    <div class="saved-tpl-card-actions">
                        <button type="button" class="saved-tpl-btn apply-btn" data-apply="${esc(tpl.id)}" title="Apply to camera">Apply</button>
                        <button type="button" class="saved-tpl-btn export-btn" data-export="${esc(tpl.id)}" title="Download .json">⬇</button>
                        <button type="button" class="saved-tpl-btn delete-btn" data-delete="${esc(tpl.id)}" title="Delete template">✕</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    // Attach listeners
    $$('.preset-card', gallery).forEach(card => {
        card.addEventListener('click', e => {
            if (e.target.closest('.saved-tpl-btn')) return;
            const tplId = card.dataset.tplId;
            const tpl = state.savedTemplates.find(t => t.id === tplId);
            if (tpl) applySavedTemplate(tpl);
        });
    });

    $$('button[data-apply]', gallery).forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const tplId = btn.dataset.apply;
            const tpl = state.savedTemplates.find(t => t.id === tplId);
            if (tpl) applySavedTemplate(tpl);
        });
    });

    $$('button[data-export]', gallery).forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const tplId = btn.dataset.export;
            const tpl = state.savedTemplates.find(t => t.id === tplId);
            if (tpl) exportTemplateAsJson(tpl);
        });
    });

    $$('button[data-delete]', gallery).forEach(btn => {
        btn.addEventListener('click', async e => {
            e.stopPropagation();
            const tplId = btn.dataset.delete;
            await deleteSavedTemplate(tplId);
        });
    });
}

function openSaveTemplateModal() {
    const modal = $('#saveTemplateModal');
    if (!modal) return;
    const defaultName = (state.overlay?.filename ? state.overlay.filename.replace(/\.gtzip$/i, '') : '') || 'Custom Title Template';
    $('#tplNameInput').value = defaultName;
    $('#tplCategoryInput').value = 'Lower Third';
    modal.hidden = false;
    $('#tplNameInput').focus();
}

function closeSaveTemplateModal() {
    const modal = $('#saveTemplateModal');
    if (modal) modal.hidden = true;
}

async function saveCurrentTemplate(name, category) {
    try {
        const isCustom = state.overlay?.type === 'custom';
        const payload = {
            name: name.trim() || 'Custom Title',
            category: category.trim() || 'Custom',
            type: state.overlay?.type || 'custom',
            filename: state.overlay?.filename || '',
            preset_path: isCustom ? '' : (state.overlay?.file_path || ''),
            text_values: state.textValues,
            element_styles: state.elementStyles,
            custom_texts: state.customTexts,
            opacity: parseFloat($('#masterOpacitySlider').value) / 100,
            preview_svg: state._currentPreviewSvg || '',
        };

        const saved = await api('/api/overlays/templates', {
            method: 'POST',
            body: payload,
        });

        closeSaveTemplateModal();
        await loadSavedTemplates();
        switchTab('saved');
        showToast(`✓ Template "${saved.name}" saved successfully!`, 3000);
    } catch (e) {
        showToast(`Failed to save template: ${e.message}`);
    }
}

async function deleteSavedTemplate(tplId) {
    if (!confirm('Delete this saved template?')) return;
    try {
        await api(`/api/overlays/templates/${tplId}`, { method: 'DELETE' });
        await loadSavedTemplates();
        showToast('Template deleted.');
    } catch (e) {
        showToast(`Delete failed: ${e.message}`);
    }
}

function exportTemplateAsJson(tpl) {
    const jsonStr = JSON.stringify(tpl, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(tpl.name || 'template').replace(/[^a-z0-9_-]/gi, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported "${tpl.name}.json"`);
}

async function applySavedTemplate(tpl) {
    if (!state.currentCam) return;
    try {
        showToast(`Applying template "${tpl.name}"…`);
        const isCustom = tpl.type === 'custom';
        const presetPath = isCustom ? '' : (tpl.preset_path || tpl.filename || '');

        const payload = {
            preset_path: presetPath,
            name: tpl.name || '',
            filename: tpl.filename || tpl.name || (isCustom ? 'Custom Text Overlay' : 'Template Overlay'),
            type: tpl.type || (presetPath.toLowerCase().endsWith('.gtzip') ? 'gtzip' : (isCustom ? 'custom' : 'image')),
            text_values: tpl.text_values ? { ...tpl.text_values } : {},
            element_styles: tpl.element_styles ? JSON.parse(JSON.stringify(tpl.element_styles)) : {},
            custom_texts: tpl.custom_texts ? JSON.parse(JSON.stringify(tpl.custom_texts)) : [],
            opacity: tpl.opacity != null ? tpl.opacity : 1.0,
        };

        const res = await api(`/api/cameras/${state.currentCam.id}/overlay`, {
            method: 'POST',
            body: payload,
        });

        state.overlay = res;
        syncStateFromOverlay();
        renderCurrentGraphicTab();
        renderPresetsGallery();
        renderTextDetectionAndLayers();
        updateLivePreview(true);
        notifyOverlayUpdated(state.currentCam.id);
        showToast(`✓ Applied template "${tpl.name}"!`, 2500);
    } catch (e) {
        showToast(`Failed to apply template: ${e.message}`);
    }
}

async function handleTemplateFileImport(file) {
    if (!file) return;
    try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || typeof data !== 'object') throw new Error('Invalid JSON structure');

        const payload = {
            name: data.name || file.name.replace(/\.json$/i, ''),
            category: data.category || 'Imported',
            type: data.type || 'custom',
            filename: data.filename || '',
            preset_path: data.preset_path || '',
            text_values: data.text_values || {},
            element_styles: data.element_styles || {},
            custom_texts: data.custom_texts || [],
            opacity: data.opacity != null ? data.opacity : 1.0,
        };

        const res = await api('/api/overlays/templates', {
            method: 'POST',
            body: payload,
        });

        await loadSavedTemplates();
        switchTab('saved');
        showToast(`✓ Imported template "${res.name}"!`);
    } catch (e) {
        showToast(`Import failed: ${e.message}`);
    }
}

/* ================================================================ File Upload */
async function uploadGraphicFile(file) {
    if (!state.currentCam || !file) return;
    const formData = new FormData();
    formData.append('file', file);

    try {
        showToast(`Uploading ${file.name}…`);
        const res = await fetch(`/api/cameras/${state.currentCam.id}/overlay`, {
            method: 'POST',
            body: formData,
        });
        if (!res.ok) throw new Error((await res.text()) || res.statusText);
        const data = await res.json();
        state.overlay = data;
        syncStateFromOverlay();
        renderCurrentGraphicTab();
        renderTextDetectionAndLayers();
        updateLivePreview(true);
        notifyOverlayUpdated(state.currentCam.id);
        showToast(`Loaded ${file.name}`, 2500);

        // Switch tab to Current Graphic
        switchTab('active');
    } catch (e) {
        showToast(`Upload failed: ${e.message}`);
    }
}

/* ================================================================ Active Graphic Tab */
function renderCurrentGraphicTab() {
    const badge = $('#activeGraphicType');
    const fname = $('#activeGraphicFilename');
    const ovl = state.overlay;

    if (!ovl || !ovl.filename) {
        badge.textContent = 'NONE';
        badge.style.background = 'rgba(255,255,255,0.1)';
        fname.textContent = 'No graphic file loaded (Text-only overlay active)';
        $('#removeGraphicBtn').disabled = true;
    } else {
        const type = (ovl.type || 'gtzip').toUpperCase();
        badge.textContent = type;
        badge.style.background = type === 'GTZIP' ? 'var(--studio-accent)' : '#10b981';
        fname.textContent = ovl.filename;
        $('#removeGraphicBtn').disabled = false;
    }
}

/* ================================================================ Text Detection & Layers List */
function renderTextDetectionAndLayers() {
    const alertBox = $('#detectionAlert');
    const alertTitle = $('#detectionTitle');
    const alertMsg = $('#detectionMsg');
    const list = $('#textElementsList');

    const ovl = state.overlay;
    const embeddedElems = ovl?.text_elements || [];
    const embeddedCount = embeddedElems.length;
    const customCount = state.customTexts.length;

    // Detection Alert Banner logic
    alertBox.className = 'detection-alert';
    if (embeddedCount > 0) {
        alertBox.classList.add('has-text');
        alertBox.querySelector('.alert-icon').textContent = '✓';
        alertTitle.textContent = `Found ${embeddedCount} Embedded Text Element${embeddedCount > 1 ? 's' : ''}`;
        alertMsg.textContent = `This title contains ${embeddedCount} editable text fields. Customize their content, fonts, colors, and positioning below.`;
    } else if (ovl && ovl.filename) {
        alertBox.classList.add('no-text');
        alertBox.querySelector('.alert-icon').textContent = 'ℹ️';
        alertTitle.textContent = 'No Embedded Text Elements Detected';
        alertMsg.textContent = 'This graphic has no pre-defined text fields. Click "+ Add Text" above or below to layer custom titles or lower thirds on top!';
    } else {
        alertBox.classList.add('no-text');
        alertBox.querySelector('.alert-icon').textContent = 'ℹ️';
        alertTitle.textContent = 'No Base Graphic Loaded';
        alertMsg.textContent = 'You can add standalone text overlays below, or choose a vMix template from the left library.';
    }

    // Render layers in textElementsList
    let html = '';

    // 1. Embedded GTZIP Elements
    embeddedElems.forEach(elem => {
        const id = elem.name;
        const isSelected = state.activeElementType === 'embedded' && state.activeElementId === id;
        const currentVal = state.textValues[id] ?? elem.default ?? elem.name;
        const style = state.elementStyles[id] || {};
        const isVisible = style.visible !== false;

        html += `
            <div class="element-item ${isSelected ? 'active' : ''}" data-elem-id="${esc(id)}" data-elem-type="embedded">
                <div class="element-item-header">
                    <div class="element-item-left">
                        <span class="element-type-tag">EMBEDDED</span>
                        <span class="element-item-name">${esc(elem.name)}</span>
                    </div>
                    <div class="element-item-actions">
                        <button type="button" class="element-vis-btn" data-toggle-vis="${esc(id)}" data-elem-type="embedded" title="${isVisible ? 'Hide element' : 'Show element'}">
                            ${isVisible ? '👁' : '🚫'}
                        </button>
                    </div>
                </div>
                <div class="element-item-input-wrap">
                    <input type="text" class="element-direct-input"
                           data-elem-id="${esc(id)}"
                           data-elem-type="embedded"
                           value="${esc(currentVal)}"
                           placeholder="Type ${esc(elem.name)} text here…">
                </div>
            </div>
        `;
    });

    // 2. Custom Text Layers
    state.customTexts.forEach(cust => {
        const id = cust.id;
        const isSelected = state.activeElementType === 'custom' && state.activeElementId === id;
        const isVisible = cust.visible !== false;

        html += `
            <div class="element-item ${isSelected ? 'active' : ''}" data-elem-id="${esc(id)}" data-elem-type="custom">
                <div class="element-item-header">
                    <div class="element-item-left">
                        <span class="element-type-tag" style="background: rgba(37, 99, 235, 0.25); color: #93c5fd;">CUSTOM</span>
                        <span class="element-item-name">${esc(cust.name || cust.text || 'Custom Text')}</span>
                    </div>
                    <div class="element-item-actions">
                        <button type="button" class="element-vis-btn" data-toggle-vis="${esc(id)}" data-elem-type="custom" title="${isVisible ? 'Hide element' : 'Show element'}">
                            ${isVisible ? '👁' : '🚫'}
                        </button>
                    </div>
                </div>
                <div class="element-item-input-wrap">
                    <input type="text" class="element-direct-input"
                           data-elem-id="${esc(id)}"
                           data-elem-type="custom"
                           value="${esc(cust.text || '')}"
                           placeholder="Type custom text here…">
                </div>
            </div>
        `;
    });

    if (embeddedCount === 0 && customCount === 0) {
        html = '<div style="padding: 12px; font-size: 12px; color: var(--studio-text-muted); text-align: center;">No text layers yet. Click "+ Add Text" to create one.</div>';
    }

    list.innerHTML = html;

    // Attach click listeners to element cards
    $$('.element-item', list).forEach(item => {
        item.addEventListener('click', e => {
            if (e.target.closest('.element-vis-btn') || e.target.closest('.element-direct-input')) return;
            selectLayer(item.dataset.elemId, item.dataset.elemType, true);
        });
    });

    // Attach direct text editing input listeners
    $$('.element-direct-input', list).forEach(input => {
        input.addEventListener('focus', () => {
            const id = input.dataset.elemId;
            const type = input.dataset.elemType;
            if (state.activeElementId !== id || state.activeElementType !== type) {
                selectLayer(id, type, false);
            }
        });

        input.addEventListener('input', e => {
            const val = e.target.value;
            const id = input.dataset.elemId;
            const type = input.dataset.elemType;

            if (type === 'custom') {
                const cust = state.customTexts.find(c => c.id === id);
                if (cust) cust.text = val;
            } else {
                state.textValues[id] = val;
            }

            if (state.activeElementId === id && state.activeElementType === type) {
                const inspVal = $('#inspTextVal');
                if (inspVal && inspVal.value !== val) {
                    inspVal.value = val;
                }
            }

            const canvasLabel = $(`#canvasInteractiveLayer [data-elem-id="${id}"][data-elem-type="${type}"] .drag-text-label, #canvasInteractiveLayer [data-elem-id="${id}"][data-elem-type="${type}"] .canvas-text-label`);
            if (canvasLabel) {
                canvasLabel.textContent = val || id;
            }

            updateLivePreview();
        });
    });

    // Attach visibility toggle buttons
    $$('.element-vis-btn', list).forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const id = btn.dataset.toggleVis;
            const type = btn.dataset.elemType;
            toggleLayerVisibility(id, type);
        });
    });

    renderCanvasInteractiveHandles();
}

function toggleLayerVisibility(id, type) {
    if (type === 'embedded') {
        state.elementStyles[id] = state.elementStyles[id] || {};
        state.elementStyles[id].visible = !(state.elementStyles[id].visible !== false);
    } else {
        const cust = state.customTexts.find(c => c.id === id);
        if (cust) {
            cust.visible = !(cust.visible !== false);
        }
    }
    renderTextDetectionAndLayers();
    updateLivePreview();
}

/* ================================================================ Layer Selection & Inspector */
function selectLayer(id, type, shouldFocus = false) {
    state.activeElementId = id;
    state.activeElementType = type;

    // Update layer list selection classes
    $$('.element-item', $('#textElementsList')).forEach(item => {
        item.classList.toggle('active', item.dataset.elemId === id && item.dataset.elemType === type);
    });

    populateInspector();
    renderCanvasInteractiveHandles();

    if (shouldFocus) {
        const directInput = $(`.element-direct-input[data-elem-id="${id}"][data-elem-type="${type}"]`);
        if (directInput && document.activeElement !== directInput) {
            directInput.focus();
            directInput.select();
        }
    }
}

function deselectLayer() {
    state.activeElementId = null;
    $('#elementInspector').hidden = true;
    renderCanvasInteractiveHandles();
}

function getActiveStyle() {
    if (state.activeElementType === 'custom') {
        const item = state.customTexts.find(c => c.id === state.activeElementId);
        return item || null;
    } else {
        state.elementStyles[state.activeElementId] = state.elementStyles[state.activeElementId] || {};
        return state.elementStyles[state.activeElementId];
    }
}

function populateInspector() {
    const inspector = $('#elementInspector');
    if (!state.activeElementId) {
        inspector.hidden = true;
        return;
    }
    inspector.hidden = false;

    const isCustom = state.activeElementType === 'custom';
    $('#inspTypeTag').textContent = isCustom ? 'CUSTOM LAYER' : 'EMBEDDED GTZIP';
    $('#inspTypeTag').style.background = isCustom ? 'rgba(37, 99, 235, 0.25)' : 'rgba(255, 255, 255, 0.1)';
    $('#inspElementName').textContent = isCustom ? 'Custom Text' : state.activeElementId;
    $('#inspDeleteBtn').hidden = !isCustom;

    const style = getActiveStyle() || {};
    const elem = !isCustom ? state.overlay?.text_elements?.find(e => e.name === state.activeElementId) : null;

    // 1. Text Content
    let textVal = '';
    if (isCustom) {
        textVal = style.text ?? '';
    } else {
        textVal = state.textValues[state.activeElementId] ?? elem?.default ?? elem?.name ?? '';
    }
    $('#inspTextVal').value = textVal;

    // 2. Font Family (with intelligent aliases)
    const font = style.font_family || elem?.font || 'Arial';
    const fontSelect = $('#inspFontSelect');
    const customFontInput = $('#inspCustomFont');
    const fLower = font.toLowerCase();

    const matchedOpt = [...fontSelect.options].find(o => {
        const v = o.value.toLowerCase();
        return (
            v === fLower ||
            (fLower === 'bebas' && v === 'bebas neue') ||
            (fLower === 'gotham' && (v === 'gotham' || v === 'montserrat')) ||
            (fLower === 'centurygothic' && v === 'century gothic') ||
            (fLower.includes('roboto') && v.includes('roboto'))
        );
    });

    if (matchedOpt) {
        fontSelect.value = matchedOpt.value;
        customFontInput.hidden = true;
    } else {
        fontSelect.value = '__custom__';
        customFontInput.hidden = false;
        customFontInput.value = font;
    }

    // 3. Font Size
    const fontSize = style.font_size || elem?.size || 48;
    $('#inspFontSize').value = fontSize;
    $('#inspFontSizeVal').textContent = fontSize;

    // 4. Style buttons
    const isBold = style.bold != null ? !!style.bold : (elem?.bold ?? false);
    const isItalic = style.italic != null ? !!style.italic : (elem?.italic ?? false);
    const isUpper = (style.upper || style.uppercase) != null ? !!(style.upper || style.uppercase) : (elem?.uppercase ?? false);

    $('#inspBoldBtn').classList.toggle('active', isBold);
    $('#inspItalicBtn').classList.toggle('active', isItalic);
    $('#inspUpperBtn').classList.toggle('active', isUpper);

    // 5. Colors & Outline (Color compatibility)
    const rawTextColor = style.color || elem?.color || '#FFFFFF';
    const cleanTextColor = toCleanHexColor(rawTextColor, '#FFFFFF');
    $('#inspTextColor').value = cleanTextColor;
    $('#inspTextColorHex').value = cleanTextColor;

    const rawStrokeColor = style.stroke_color || elem?.stroke_color || '#000000';
    const cleanStrokeColor = toCleanHexColor(rawStrokeColor, '#000000');
    $('#inspStrokeColor').value = cleanStrokeColor;
    $('#inspStrokeColorHex').value = cleanStrokeColor;

    const strokeWidth = style.stroke_width != null ? style.stroke_width : (elem?.stroke_width ?? 0);
    $('#inspStrokeWidth').value = strokeWidth;
    $('#inspStrokeWidthVal').textContent = strokeWidth;

    // 6. Background banner box
    const hasBgBox = !!style.bg_box;
    $('#inspBgBoxCheck').checked = hasBgBox;
    $('#inspBgBoxControls').hidden = !hasBgBox;

    const bgColor = toCleanHexColor(style.bg_color, '#000000');
    $('#inspBgColor').value = bgColor;
    $('#inspBgColorHex').value = bgColor;

    const bgRadius = style.bg_radius != null ? style.bg_radius : 6;
    $('#inspBgRadius').value = bgRadius;
    $('#inspBgRadiusVal').textContent = bgRadius;

    // 7. Drop Shadow
    $('#inspShadowCheck').checked = style.shadow !== false;

    // 8. Coordinates & Alignment
    const posX = style.x != null ? style.x : 50;
    const posY = style.y != null ? style.y : 90;
    $('#inspPosX').value = posX;
    $('#inspPosXVal').textContent = posX;
    $('#inspPosY').value = posY;
    $('#inspPosYVal').textContent = posY;

    const align = style.align || 'center';
    $$('.fmt-btn[data-align]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.align === align);
    });

    updatePositionPresetButtons(style.position_preset);
    const repoChk = $('#inspEnableDragCheckbox');
    if (repoChk) repoChk.checked = !!state.repositionMode;
}

function updatePositionPresetButtons(activePreset) {
    $$('.pos-preset-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.pos === activePreset);
    });
}

/* ================================================================ Interactive Canvas Drag Layer */
function renderCanvasInteractiveHandles() {
    const layer = $('#canvasInteractiveLayer');
    if (!layer) return;
    layer.innerHTML = '';

    const canvas = $('#stageCanvas');
    const canvasRect = canvas ? canvas.getBoundingClientRect() : { width: 960, height: 540 };
    const scale = canvasRect.height > 0 ? (canvasRect.height / 1080) : 0.5;

    const addTarget = (id, type, name, style, isVisible, elemRef) => {
        if (!isVisible) return;

        // 1. Get the actual text content (NOT the schema variable name!)
        let currentText = '';
        if (type === 'custom') {
            currentText = style?.text || 'Custom Text';
        } else {
            currentText = state.textValues[id] ?? elemRef?.default ?? elemRef?.name ?? '';
        }
        if (!currentText || !currentText.trim()) {
            currentText = name || 'Text';
        }

        // 2. Position: calculate default template coords if not overridden
        let x = style.x;
        let y = style.y;
        const align = (style.align || elemRef?.align || 'center').toLowerCase();

        if (x == null || y == null) {
            if (elemRef && elemRef.location && Array.isArray(elemRef.location)) {
                const locX = elemRef.location[0] || 0;
                const locY = elemRef.location[1] || 0;
                const dimW = (elemRef.dimensions && elemRef.dimensions[0]) || 0;
                const dimH = (elemRef.dimensions && elemRef.dimensions[1]) || 0;
                if (x == null) {
                    if (align.includes('center') || align.includes('middle')) {
                        x = ((locX + dimW / 2) / 1920) * 100;
                    } else if (align.includes('right') || align.includes('end')) {
                        x = ((locX + dimW) / 1920) * 100;
                    } else {
                        x = (locX / 1920) * 100;
                    }
                }
                if (y == null) {
                    y = ((locY + dimH / 2) / 1080) * 100;
                }
            } else {
                if (x == null) x = 50;
                if (y == null) y = 90;
            }
        }

        // Clamp coordinates
        x = Math.max(0, Math.min(100, Math.round(x * 10) / 10));
        y = Math.max(0, Math.min(100, Math.round(y * 10) / 10));

        // Transform anchor based on text align
        let transform = 'translate(-50%, -50%)';
        if (align === 'left' || align === 'start') transform = 'translate(0%, -50%)';
        if (align === 'right' || align === 'end') transform = 'translate(-100%, -50%)';

        // 3. Scaled typography matching the text
        const rawSize = style.font_size || elemRef?.size || 48;
        const scaledFontSize = Math.max(11, Math.round(rawSize * scale));
        const fontFamily = style.font_family || elemRef?.font || 'Arial';
        const isBold = style.bold != null ? !!style.bold : (elemRef?.bold ?? false);
        const isItalic = style.italic != null ? !!style.italic : (elemRef?.italic ?? false);
        const isUpper = (style.upper || style.uppercase) != null ? !!(style.upper || style.uppercase) : (elemRef?.uppercase ?? false);

        const isSelected = state.activeElementId === id && state.activeElementType === type;

        const box = document.createElement('div');
        box.dataset.elemId = id;
        box.dataset.elemType = type;
        box.style.left = `${x}%`;
        box.style.top = `${y}%`;
        box.style.transform = transform;
        box.style.fontFamily = fontFamily;
        box.style.fontSize = `${scaledFontSize}px`;
        box.style.fontWeight = isBold ? '700' : '400';
        box.style.fontStyle = isItalic ? 'italic' : 'normal';
        box.style.textTransform = isUpper ? 'uppercase' : 'none';
        box.style.textAlign = align;

        if (state.repositionMode) {
            // Drag to Move Mode: Render the text itself with a grab cursor & selection border
            box.className = `drag-text-box ${isSelected ? 'selected' : ''}`;
            box.title = `Drag to reposition "${currentText}"`;
            box.innerHTML = `<span class="drag-text-label">${esc(currentText)}</span>`;

            box.addEventListener('mousedown', e => {
                e.stopPropagation();
                selectLayer(id, type);
                startDragging(e, id, type, box, x, y);
            });
        } else {
            // Clean Text Edit Mode: Hit target matching text bounding box
            box.className = `canvas-text-hit-target ${isSelected ? 'selected' : ''}`;
            box.title = `Click to edit "${currentText}"`;
            box.innerHTML = `<span class="canvas-text-label">${esc(currentText)}</span>`;

            box.addEventListener('click', e => {
                e.stopPropagation();
                selectLayer(id, type, true);
            });
        }

        layer.appendChild(box);
    };

    // 1. Embedded items
    (state.overlay?.text_elements || []).forEach(elem => {
        const style = state.elementStyles[elem.name] || {};
        addTarget(elem.name, 'embedded', elem.name, style, style.visible !== false, elem);
    });

    // 2. Custom items
    state.customTexts.forEach(cust => {
        addTarget(cust.id, 'custom', cust.text || 'Custom Text', cust, cust.visible !== false, cust);
    });
}

function startDragging(e, id, type, dragBox, initialX, initialY) {
    state.isDragging = true;
    const canvas = $('#stageCanvas');
    const tooltip = $('#dragTooltip');
    if (tooltip) tooltip.hidden = false;

    if (dragBox) dragBox.classList.add('is-dragging');

    const currentRect = canvas.getBoundingClientRect();
    const startMouseX = ((e.clientX - currentRect.left) / currentRect.width) * 100;
    const startMouseY = ((e.clientY - currentRect.top) / currentRect.height) * 100;
    const offsetDeltaX = startMouseX - initialX;
    const offsetDeltaY = startMouseY - initialY;

    const onMouseMove = moveEvent => {
        if (!state.isDragging) return;
        const rect = canvas.getBoundingClientRect();
        let posX = (((moveEvent.clientX - rect.left) / rect.width) * 100) - offsetDeltaX;
        let posY = (((moveEvent.clientY - rect.top) / rect.height) * 100) - offsetDeltaY;

        // Clamp to 0 - 100%
        posX = Math.max(0, Math.min(100, Math.round(posX * 2) / 2));
        posY = Math.max(0, Math.min(100, Math.round(posY * 2) / 2));

        const style = getActiveStyle();
        if (style) {
            style.x = posX;
            style.y = posY;
            delete style.position_preset;
        }

        // Update UI
        const posXInput = $('#inspPosX');
        const posXVal = $('#inspPosXVal');
        const posYInput = $('#inspPosY');
        const posYVal = $('#inspPosYVal');
        if (posXInput) posXInput.value = posX;
        if (posXVal) posXVal.textContent = posX;
        if (posYInput) posYInput.value = posY;
        if (posYVal) posYVal.textContent = posY;
        updatePositionPresetButtons(null);

        // Update tooltip
        if (tooltip) tooltip.textContent = `X: ${posX.toFixed(1)}% | Y: ${posY.toFixed(1)}%`;

        // Smooth real-time visual tracking of the text
        if (dragBox) {
            dragBox.style.left = `${posX}%`;
            dragBox.style.top = `${posY}%`;
        }

        updateLivePreview();
    };

    const onMouseUp = () => {
        state.isDragging = false;
        if (tooltip) tooltip.hidden = true;
        if (dragBox) dragBox.classList.remove('is-dragging');
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        renderCanvasInteractiveHandles();
        updateLivePreview(true);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
}

/* ================================================================ Live Preview */
async function updateLivePreview(immediate = false) {
    if (!state.currentCam) return;
    const img = $('#liveOverlayImg');
    const isOverlayEnabled = $('#overlayEnabledToggle').checked;

    const doUpdate = async () => {
        try {
            const body = {
                text_values: state.textValues,
                element_styles: state.elementStyles,
                custom_texts: state.customTexts,
                opacity: parseFloat($('#masterOpacitySlider').value) / 100,
                enabled: isOverlayEnabled,
            };

            const res = await fetch(`/api/cameras/${state.currentCam.id}/overlay/preview`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });

            if (res.ok) {
                const mime = res.headers.get('content-type') || '';
                if (mime.includes('svg')) {
                    const svgText = await res.text();
                    state._currentPreviewSvg = svgText;
                    const blob = new Blob([svgText], { type: 'image/svg+xml' });
                    if (img._prevUrl) URL.revokeObjectURL(img._prevUrl);
                    img._prevUrl = URL.createObjectURL(blob);
                    img.src = img._prevUrl;
                } else {
                    const blob = await res.blob();
                    if (img._prevUrl) URL.revokeObjectURL(img._prevUrl);
                    img._prevUrl = URL.createObjectURL(blob);
                    img.src = img._prevUrl;
                }

                const op = parseFloat($('#masterOpacitySlider').value) / 100;
                img.style.opacity = isOverlayEnabled ? op : (op * 0.3);
                img.style.filter = isOverlayEnabled ? 'none' : 'grayscale(1)';
            }
        } catch (e) {
            console.error('Preview error:', e);
        }
    };

    if (state.previewTimer) clearTimeout(state.previewTimer);
    if (immediate) {
        await doUpdate();
    } else {
        state.previewTimer = setTimeout(doUpdate, 120);
    }
}

/* ================================================================ Save & Actions */
async function saveOverlayToCamera() {
    if (!state.currentCam) return;
    const saveBtn = $('#saveOverlayBtn');
    const originalText = saveBtn.querySelector('span').textContent;

    try {
        saveBtn.disabled = true;
        saveBtn.querySelector('span').textContent = 'Saving…';

        const payload = {
            text_values: state.textValues,
            element_styles: state.elementStyles,
            custom_texts: state.customTexts,
            opacity: parseFloat($('#masterOpacitySlider').value) / 100,
            enabled: $('#overlayEnabledToggle').checked,
        };

        const updated = await api(`/api/cameras/${state.currentCam.id}/overlay`, {
            method: 'PUT',
            body: payload,
        });

        state.overlay = updated;
        notifyOverlayUpdated(state.currentCam.id);
        showToast('✓ Overlay saved directly to camera!', 3000);
    } catch (e) {
        showToast(`Save failed: ${e.message}`);
    } finally {
        saveBtn.disabled = false;
        saveBtn.querySelector('span').textContent = originalText;
    }
}

async function removeGraphicOverlay() {
    if (!state.currentCam) return;
    if (!confirm('Remove this overlay graphic from the camera?')) return;

    try {
        await api(`/api/cameras/${state.currentCam.id}/overlay`, { method: 'DELETE' });
        state.overlay = null;
        state.textValues = {};
        state.elementStyles = {};
        state.customTexts = [];
        deselectLayer();
        renderCurrentGraphicTab();
        renderTextDetectionAndLayers();
        updateLivePreview(true);
        notifyOverlayUpdated(state.currentCam.id);
        showToast('Overlay removed from camera.', 2500);
    } catch (e) {
        showToast(`Remove failed: ${e.message}`);
    }
}

function addNewCustomTextLayer() {
    const newId = `text_${Date.now()}`;
    const newLayer = {
        id: newId,
        name: `Custom Title ${state.customTexts.length + 1}`,
        text: 'Lower Third Title',
        font_family: 'Arial',
        font_size: 48,
        bold: true,
        italic: false,
        upper: false,
        color: '#FFFFFF',
        stroke_color: '#000000',
        stroke_width: 2,
        bg_box: true,
        bg_color: '#000000',
        bg_radius: 6,
        shadow: true,
        position_preset: 'bl',
        x: 5,
        y: 90,
        align: 'left',
        visible: true,
    };

    state.customTexts.push(newLayer);
    renderTextDetectionAndLayers();
    selectLayer(newId, 'custom');
    updateLivePreview(true);
    showToast('New text layer added!');
}

function deleteActiveCustomLayer() {
    if (state.activeElementType !== 'custom') return;
    const idx = state.customTexts.findIndex(c => c.id === state.activeElementId);
    if (idx !== -1) {
        state.customTexts.splice(idx, 1);
        deselectLayer();
        renderTextDetectionAndLayers();
        updateLivePreview(true);
        showToast('Text layer deleted');
    }
}

/* ================================================================ Tab Switching */
function switchTab(tabName) {
    $$('.panel-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    $$('.tab-pane').forEach(p => p.classList.remove('active'));
    if (tabName === 'presets') $('#tabPresets').classList.add('active');
    if (tabName === 'saved') $('#tabSaved').classList.add('active');
    if (tabName === 'upload') $('#tabUpload').classList.add('active');
    if (tabName === 'active') $('#tabActive').classList.add('active');
}

/* ================================================================ Event Listeners */
function setupEventListeners() {
    // Camera Select
    $('#cameraSelect').addEventListener('change', e => {
        selectCamera(e.target.value);
    });

    // Save Overlay Button
    $('#saveOverlayBtn').addEventListener('click', saveOverlayToCamera);

    // Save Template Buttons & Modal
    $('#saveTemplateBtn').addEventListener('click', openSaveTemplateModal);
    $('#saveCurrentAsTemplateBtn')?.addEventListener('click', openSaveTemplateModal);
    $('#closeSaveTemplateModalBtn')?.addEventListener('click', closeSaveTemplateModal);
    $('#cancelSaveTemplateBtn')?.addEventListener('click', closeSaveTemplateModal);

    $('#saveTemplateForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const name = $('#tplNameInput').value;
        const cat = $('#tplCategoryInput').value;
        await saveCurrentTemplate(name, cat);
    });

    // Import Template JSON file
    $('#importTemplateInput')?.addEventListener('change', e => {
        if (e.target.files.length > 0) {
            handleTemplateFileImport(e.target.files[0]);
            e.target.value = '';
        }
    });

    // Remove Overlay Button
    $('#removeGraphicBtn').addEventListener('click', removeGraphicOverlay);

    // Add Text Layer Buttons
    $('#addTextLayerBtn').addEventListener('click', addNewCustomTextLayer);
    $('#inspDeleteBtn').addEventListener('click', deleteActiveCustomLayer);

    // Left Panel Tabs
    $$('.panel-tab').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Presets Search
    $('#presetSearch').addEventListener('input', e => {
        state.searchQuery = e.target.value;
        renderPresetsGallery();
    });

    // Upload Drop Zone & File Input
    const dropZone = $('#editorDropZone');
    const fileInput = $('#editorFileInput');
    $('#browseFileBtn').addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('click', e => {
        if (e.target !== $('#browseFileBtn')) fileInput.click();
    });

    fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) {
            uploadGraphicFile(fileInput.files[0]);
            fileInput.value = '';
        }
    });

    dropZone.addEventListener('dragover', e => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', e => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            uploadGraphicFile(e.dataTransfer.files[0]);
        }
    });

    // Safe Margins Guide Toggle
    $('#toggleGuidesBtn').addEventListener('click', () => {
        state.guidesVisible = !state.guidesVisible;
        $('#canvasGuides').hidden = !state.guidesVisible;
        $('#toggleGuidesBtn').classList.toggle('active', state.guidesVisible);
    });

    // Background Feed Switcher
    $('#bgFeedBtn').addEventListener('click', () => {
        state.bgFeedMode = state.bgFeedMode === 'live' ? 'test' : 'live';
        $('#bgFeedBtn span').textContent = state.bgFeedMode === 'live' ? 'Camera Live' : 'Test Standby';
        $('#bgFeedBtn').classList.toggle('active', state.bgFeedMode === 'test');
        updateCameraSnapshot();
    });

    // Master Visible Toggle
    $('#overlayEnabledToggle').addEventListener('change', () => {
        updateLivePreview(true);
    });

    // Master Opacity Slider
    $('#masterOpacitySlider').addEventListener('input', e => {
        $('#masterOpacityVal').textContent = `${e.target.value}%`;
        updateLivePreview();
    });

    // Canvas Zoom Buttons
    $$('.zoom-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.zoom-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const z = btn.dataset.zoom;
            const canvas = $('#stageCanvas');
            if (z === 'fit') {
                canvas.style.transform = 'none';
                canvas.style.width = '100%';
            } else {
                canvas.style.width = `${z}%`;
            }
            setTimeout(renderCanvasInteractiveHandles, 60);
        });
    });

    window.addEventListener('resize', () => {
        renderCanvasInteractiveHandles();
    });

    // Reposition Mode toggle (canvas toolbar and inspector checkbox)
    const repoBtn = $('#repositionModeBtn');
    const repoCheckbox = $('#inspEnableDragCheckbox');
    const updateRepositionModeUi = () => {
        if (repoBtn) {
            repoBtn.classList.toggle('active', state.repositionMode);
            const label = $('#repositionModeLabel');
            if (label) {
                label.textContent = state.repositionMode ? 'Drag to Move: On' : 'Drag to Move: Off';
            }
        }
        if (repoCheckbox) {
            repoCheckbox.checked = state.repositionMode;
        }
        renderCanvasInteractiveHandles();
    };

    if (repoBtn) {
        repoBtn.addEventListener('click', () => {
            state.repositionMode = !state.repositionMode;
            updateRepositionModeUi();
        });
    }

    if (repoCheckbox) {
        repoCheckbox.addEventListener('change', e => {
            state.repositionMode = e.target.checked;
            updateRepositionModeUi();
        });
    }

    // Inspector Two-Way Bindings:
    // 1. Text input
    $('#inspTextVal').addEventListener('input', e => {
        const val = e.target.value;
        if (state.activeElementType === 'custom') {
            const cust = state.customTexts.find(c => c.id === state.activeElementId);
            if (cust) cust.text = val;
        } else {
            state.textValues[state.activeElementId] = val;
        }
        // Two-way sync: update the direct input in the list without destroying DOM focus
        const directInput = $(`.element-direct-input[data-elem-id="${state.activeElementId}"][data-elem-type="${state.activeElementType}"]`);
        if (directInput && directInput.value !== val) {
            directInput.value = val;
        }

        const canvasLabel = $(`#canvasInteractiveLayer [data-elem-id="${state.activeElementId}"][data-elem-type="${state.activeElementType}"] .drag-text-label, #canvasInteractiveLayer [data-elem-id="${state.activeElementId}"][data-elem-type="${state.activeElementType}"] .canvas-text-label`);
        if (canvasLabel) {
            canvasLabel.textContent = val || state.activeElementId;
        }

        updateLivePreview();
    });

    // 2. Font select & custom font
    $('#inspFontSelect').addEventListener('change', e => {
        const style = getActiveStyle();
        if (!style) return;
        if (e.target.value === '__custom__') {
            $('#inspCustomFont').hidden = false;
            $('#inspCustomFont').focus();
        } else {
            $('#inspCustomFont').hidden = true;
            style.font_family = e.target.value;
            updateLivePreview();
        }
    });

    $('#inspCustomFont').addEventListener('input', e => {
        const style = getActiveStyle();
        if (style) {
            style.font_family = e.target.value;
            updateLivePreview();
        }
    });

    // 3. Font Size slider & Up/Down Stepper Buttons
    const changeFontSize = (delta) => {
        const slider = $('#inspFontSize');
        if (!slider) return;
        let sz = parseInt(slider.value, 10) || 48;
        sz = Math.max(12, Math.min(180, sz + delta));
        slider.value = sz;
        $('#inspFontSizeVal').textContent = sz;
        const style = getActiveStyle();
        if (style) {
            style.font_size = sz;
            updateLivePreview();
        }
    };

    function bindStepperHold(btn, delta) {
        if (!btn) return;
        let timer = null;
        let interval = null;
        const start = (e) => {
            e.preventDefault();
            changeFontSize(delta);
            timer = setTimeout(() => {
                interval = setInterval(() => changeFontSize(delta), 60);
            }, 300);
        };
        const stop = () => {
            clearTimeout(timer);
            clearInterval(interval);
        };
        btn.addEventListener('mousedown', start);
        btn.addEventListener('touchstart', start, { passive: false });
        ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach(ev => {
            btn.addEventListener(ev, stop);
        });
    }

    bindStepperHold($('#inspFontSizeDown'), -1);
    bindStepperHold($('#inspFontSizeUp'), 1);

    $('#inspFontSize').addEventListener('input', e => {
        const sz = parseInt(e.target.value, 10);
        $('#inspFontSizeVal').textContent = sz;
        const style = getActiveStyle();
        if (style) {
            style.font_size = sz;
            updateLivePreview();
        }
    });

    // 4. Style buttons (Bold, Italic, Caps)
    $('#inspBoldBtn').addEventListener('click', () => {
        const style = getActiveStyle();
        if (style) {
            style.bold = !style.bold;
            $('#inspBoldBtn').classList.toggle('active', !!style.bold);
            updateLivePreview();
        }
    });

    $('#inspItalicBtn').addEventListener('click', () => {
        const style = getActiveStyle();
        if (style) {
            style.italic = !style.italic;
            $('#inspItalicBtn').classList.toggle('active', !!style.italic);
            updateLivePreview();
        }
    });

    $('#inspUpperBtn').addEventListener('click', () => {
        const style = getActiveStyle();
        if (style) {
            style.upper = !style.upper;
            $('#inspUpperBtn').classList.toggle('active', !!style.upper);
            updateLivePreview();
        }
    });

    // 5. Text Color & Hex
    $('#inspTextColor').addEventListener('focus', () => { state.activeColorTarget = 'text'; });
    $('#inspTextColorHex').addEventListener('focus', () => { state.activeColorTarget = 'text'; });
    $('#inspTextColor').addEventListener('input', e => {
        state.activeColorTarget = 'text';
        const col = e.target.value.toUpperCase();
        $('#inspTextColorHex').value = col;
        const style = getActiveStyle();
        if (style) {
            style.color = col;
            updateLivePreview();
        }
    });
    $('#inspTextColorHex').addEventListener('change', e => {
        state.activeColorTarget = 'text';
        const clean = toCleanHexColor(e.target.value, '#FFFFFF');
        e.target.value = clean;
        $('#inspTextColor').value = clean;
        const style = getActiveStyle();
        if (style) {
            style.color = clean;
            updateLivePreview();
        }
    });

    // 6. Stroke Color & Width
    $('#inspStrokeColor').addEventListener('focus', () => { state.activeColorTarget = 'stroke'; });
    $('#inspStrokeColorHex').addEventListener('focus', () => { state.activeColorTarget = 'stroke'; });
    $('#inspStrokeColor').addEventListener('input', e => {
        state.activeColorTarget = 'stroke';
        const col = e.target.value.toUpperCase();
        $('#inspStrokeColorHex').value = col;
        const style = getActiveStyle();
        if (style) {
            style.stroke_color = col;
            updateLivePreview();
        }
    });
    $('#inspStrokeColorHex').addEventListener('change', e => {
        state.activeColorTarget = 'stroke';
        const clean = toCleanHexColor(e.target.value, '#000000');
        e.target.value = clean;
        $('#inspStrokeColor').value = clean;
        const style = getActiveStyle();
        if (style) {
            style.stroke_color = clean;
            updateLivePreview();
        }
    });
    $('#inspStrokeWidth').addEventListener('input', e => {
        const w = parseInt(e.target.value, 10);
        $('#inspStrokeWidthVal').textContent = w;
        const style = getActiveStyle();
        if (style) {
            style.stroke_width = w;
            updateLivePreview();
        }
    });

    // Quick Color Swatches Presets
    $$('#quickColorSwatches .swatch-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const col = btn.dataset.color;
            const style = getActiveStyle();
            if (!style) return;
            if (state.activeColorTarget === 'stroke') {
                style.stroke_color = col;
                $('#inspStrokeColor').value = col;
                $('#inspStrokeColorHex').value = col;
            } else if (state.activeColorTarget === 'bg') {
                style.bg_color = col;
                $('#inspBgColor').value = col;
                $('#inspBgColorHex').value = col;
            } else {
                style.color = col;
                $('#inspTextColor').value = col;
                $('#inspTextColorHex').value = col;
            }
            updateLivePreview();
        });
    });

    // 7. Background Banner Box
    $('#inspBgColor').addEventListener('focus', () => { state.activeColorTarget = 'bg'; });
    $('#inspBgColorHex').addEventListener('focus', () => { state.activeColorTarget = 'bg'; });
    $('#inspBgBoxCheck').addEventListener('change', e => {
        const checked = e.target.checked;
        $('#inspBgBoxControls').hidden = !checked;
        const style = getActiveStyle();
        if (style) {
            style.bg_box = checked;
            updateLivePreview();
        }
    });

    $('#inspBgColor').addEventListener('input', e => {
        state.activeColorTarget = 'bg';
        const col = e.target.value.toUpperCase();
        $('#inspBgColorHex').value = col;
        const style = getActiveStyle();
        if (style) {
            style.bg_color = col;
            updateLivePreview();
        }
    });
    $('#inspBgColorHex').addEventListener('change', e => {
        state.activeColorTarget = 'bg';
        const clean = toCleanHexColor(e.target.value, '#000000');
        e.target.value = clean;
        $('#inspBgColor').value = clean;
        const style = getActiveStyle();
        if (style) {
            style.bg_color = clean;
            updateLivePreview();
        }
    });

    $('#inspBgRadius').addEventListener('input', e => {
        const r = parseInt(e.target.value, 10);
        $('#inspBgRadiusVal').textContent = r;
        const style = getActiveStyle();
        if (style) {
            style.bg_radius = r;
            updateLivePreview();
        }
    });

    // 8. Drop Shadow
    $('#inspShadowCheck').addEventListener('change', e => {
        const style = getActiveStyle();
        if (style) {
            style.shadow = e.target.checked;
            updateLivePreview();
        }
    });

    // 9. 9-Point Position Presets Grid
    const POS_PRESETS = {
        tl: { x: 5, y: 8, align: 'left' },
        tc: { x: 50, y: 8, align: 'center' },
        tr: { x: 95, y: 8, align: 'right' },
        ml: { x: 5, y: 50, align: 'left' },
        mc: { x: 50, y: 50, align: 'center' },
        mr: { x: 95, y: 50, align: 'right' },
        bl: { x: 5, y: 90, align: 'left' },
        bc: { x: 50, y: 92, align: 'center' },
        br: { x: 95, y: 90, align: 'right' },
    };

    $$('.pos-preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pos = btn.dataset.pos;
            const preset = POS_PRESETS[pos];
            if (!preset) return;
            const style = getActiveStyle();
            if (!style) return;

            style.x = preset.x;
            style.y = preset.y;
            style.align = preset.align;
            style.position_preset = pos;

            $('#inspPosX').value = preset.x;
            $('#inspPosXVal').textContent = preset.x;
            $('#inspPosY').value = preset.y;
            $('#inspPosYVal').textContent = preset.y;

            $$('.fmt-btn[data-align]').forEach(b => {
                b.classList.toggle('active', b.dataset.align === preset.align);
            });
            updatePositionPresetButtons(pos);

            renderCanvasInteractiveHandles();
            updateLivePreview();
        });
    });

    // 10. Text Align buttons
    $$('.fmt-btn[data-align]').forEach(btn => {
        btn.addEventListener('click', () => {
            const align = btn.dataset.align;
            const style = getActiveStyle();
            if (!style) return;

            style.align = align;
            $$('.fmt-btn[data-align]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            renderCanvasInteractiveHandles();
            updateLivePreview();
        });
    });

    // 11. X & Y Coordinate Sliders
    $('#inspPosX').addEventListener('input', e => {
        const x = parseFloat(e.target.value);
        $('#inspPosXVal').textContent = x;
        const style = getActiveStyle();
        if (style) {
            style.x = x;
            delete style.position_preset;
            updatePositionPresetButtons(null);
            renderCanvasInteractiveHandles();
            updateLivePreview();
        }
    });

    $('#inspPosY').addEventListener('input', e => {
        const y = parseFloat(e.target.value);
        $('#inspPosYVal').textContent = y;
        const style = getActiveStyle();
        if (style) {
            style.y = y;
            delete style.position_preset;
            updatePositionPresetButtons(null);
            renderCanvasInteractiveHandles();
            updateLivePreview();
        }
    });
}

// Start studio on DOM ready
document.addEventListener('DOMContentLoaded', initStudio);
