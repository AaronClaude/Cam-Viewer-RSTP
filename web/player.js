import {VideoRTC} from './vendor/video-rtc.js';

/**
 * <cam-player> — thin wrapper around go2rtc's VideoRTC that hides native
 * controls and emits a single `state` event the UI can react to:
 *   detail.state: loading | playing | buffering | reconnecting | error
 *   detail.transport: WebRTC | MSE | HLS | MJPEG
 */
class CamPlayer extends VideoRTC {
    constructor() {
        super();
        this.DISCONNECT_TIMEOUT = 500;
        this.RECONNECT_TIMEOUT = 5000;
        this.mode = 'webrtc,mse,hls';
        this.media = 'video,audio';
        this.pcConfig = {bundlePolicy: 'max-bundle', iceServers: [], sdpSemantics: 'unified-plan'};
        this.transport = '';
        this.state = 'idle';
    }

    connectedCallback() {
        if (this.hasAttribute('background') || this.background) {
            this.background = true;
            this.visibilityCheck = false;
        }
        super.connectedCallback();
    }

    oninit() {
        if (this.hasAttribute('background') || this.background) {
            this.background = true;
            this.visibilityCheck = false;
        }
        super.oninit();
        this.video.controls = false;
        this.video.muted = true;
        this.video.autoplay = true;
        this.video.playsInline = true;
        this.video.setAttribute('playsinline', '');
        this.video.setAttribute('autoplay', '');
        this.video.setAttribute('disablepictureinpicture', '');
        this.video.style.objectFit = this.getAttribute('fit') || 'contain';
        this.video.style.transformOrigin = this._pendingTransformOrigin || 'center center';
        if (this._pendingTransform) {
            this.video.style.transform = this._pendingTransform;
        }

        // Auto-resume if browser tries to pause video while unfocused/idle
        this.video.addEventListener('pause', () => {
            if (this.state === 'playing' || this.state === 'buffering') {
                this.video.play().catch(() => {});
            }
        });

        this.video.addEventListener('playing', () => this._emit('playing'));
        this.video.addEventListener('waiting', () => this._emit('buffering'));
        this.video.addEventListener('loadedmetadata', () => this._emit(this.state));
    }

    setFit(fit) {
        this.setAttribute('fit', fit);
        if (this.video) this.video.style.objectFit = fit;
    }

    setTransform(transformStr, origin = 'center center') {
        this._pendingTransform = transformStr;
        this._pendingTransformOrigin = origin;
        // Keep the custom element wrapper un-transformed so transforms do not multiply
        this.style.transform = '';
        this.style.transformOrigin = '';
        if (this.video) {
            this.video.style.transform = transformStr;
            this.video.style.transformOrigin = transformStr ? origin : '';
        }
    }

    setMuted(muted) {
        if (this.video) {
            this.video.muted = muted;
            if (!muted) this.video.play().catch(() => {});
        }
    }

    onconnect() {
        const ok = super.onconnect();
        if (ok) {
            this._wsBytesReceived = 0;
            if (this.ws) {
                this.ws.addEventListener('message', ev => {
                    const len = ev.data?.byteLength || ev.data?.size || ev.data?.length || 0;
                    this._wsBytesReceived = (this._wsBytesReceived || 0) + len;
                });
            }
            this._emit('loading');
        }
        return ok;
    }

    async getBytesReceived() {
        if (this.pc) {
            try {
                const stats = await this.pc.getStats();
                let bytes = 0;
                stats.forEach(r => {
                    if (r.type === 'inbound-rtp' && typeof r.bytesReceived === 'number') {
                        bytes += r.bytesReceived;
                    }
                });
                if (bytes > 0) return bytes;
            } catch {}
        }
        return this._wsBytesReceived || 0;
    }

    onopen() {
        const modes = super.onopen();
        this.onmessage['ui'] = msg => {
            if (msg.type === 'error') this._emit('error', msg.value);
            else if (['mse', 'hls', 'mp4', 'mjpeg'].includes(msg.type)) this.transport = msg.type.toUpperCase();
        };
        return modes;
    }

    onpcvideo(ev) {
        super.onpcvideo(ev);
        if (this.pcState !== WebSocket.CLOSED) {
            this.transport = 'WebRTC';
            this._emit(this.state);
        }
    }

    onclose() {
        const reconnecting = super.onclose();
        if (reconnecting) this._emit('reconnecting');
        return reconnecting;
    }

    get resolution() {
        const v = this.video;
        return v && v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : '';
    }

    /** Grab the current frame as a JPEG data URL (or null if no frame yet). */
    snapshot(maxWidth = 0, quality = 0.92) {
        const v = this.video;
        if (!v || !v.videoWidth) return null;
        const scale = maxWidth && v.videoWidth > maxWidth ? maxWidth / v.videoWidth : 1;
        const c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * scale);
        c.height = Math.round(v.videoHeight * scale);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', quality);
    }

    /** Stop streaming immediately and remove from the page. */
    destroy() {
        clearInterval(this._thumbTimer);
        if (this.reconnectTID) clearTimeout(this.reconnectTID);
        this.reconnectTID = 0;
        if (this.disconnectTID) clearTimeout(this.disconnectTID);
        this.disconnectTID = 0;
        if (this.video) this.ondisconnect();
        this.remove();
    }

    disconnectedCallback() {
        if (this.background) return;
        clearInterval(this._thumbTimer);
        super.disconnectedCallback();
    }

    _emit(state, message = '') {
        this.state = state;
        this.dispatchEvent(new CustomEvent('state', {
            detail: {state, message, transport: this.transport, resolution: this.resolution},
        }));
    }
}

customElements.define('cam-player', CamPlayer);
