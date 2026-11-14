"""Asynchronous ONVIF PTZ client for controlling pan/tilt cameras."""
import asyncio
import base64
import datetime
import hashlib
import os
import re
import xml.sax.saxutils
from aiohttp import ClientSession, ClientTimeout

# Cache successful (endpoint, profile_token) per (host, port) to avoid repeated discovery overhead
_DISCOVERED: dict[tuple[str, int], tuple[str, str]] = {}
# Cache fixed-lens cameras that do not support ONVIF Zoom so we don't stall pan/tilt or flood timeouts
_ZOOM_UNSUPPORTED: set[tuple[str, int]] = set()


def clear_cache(host: str, port: int = 2020) -> None:
    key = (host, port)
    _DISCOVERED.pop(key, None)
    _ZOOM_UNSUPPORTED.discard(key)

COMMON_ENDPOINTS = ["/onvif/ptz_service", "/onvif/ptz", "/onvif/PTZ"]
COMMON_PROFILES = ["profile_1", "ProfileToken001", "Profile001", "Profile_1", "Profile1", "000", "001"]


def _esc(val: str) -> str:
    """Escape XML special characters to prevent malformed SOAP envelopes."""
    return xml.sax.saxutils.escape(str(val), entities={'"': "&quot;", "'": "&apos;"})


def _ws_auth(user: str, pwd: str) -> str:
    nonce_raw = os.urandom(16)
    nonce_b64 = base64.b64encode(nonce_raw).decode()
    created = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    sha = hashlib.sha1()
    sha.update(nonce_raw)
    sha.update(created.encode('utf-8'))
    sha.update(pwd.encode('utf-8'))
    digest_b64 = base64.b64encode(sha.digest()).decode()
    return f"""<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
      <wsse:UsernameToken>
        <wsse:Username>{_esc(user)}</wsse:Username>
        <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">{digest_b64}</wsse:Password>
        <wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">{nonce_b64}</wsse:Nonce>
        <wsu:Created>{created}</wsu:Created>
      </wsse:UsernameToken>
    </wsse:Security>"""


def _build_envelope(user: str, pwd: str, body_xml: str) -> bytes:
    sec = _ws_auth(user, pwd)
    soap = f"""<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Header>{sec}</s:Header>
  <s:Body xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
    {body_xml}
  </s:Body>
</s:Envelope>"""
    return soap.encode('utf-8')


def _body_relative(profile: str, x: float, y: float, z: float = 0.0) -> str:
    parts = []
    if abs(x) > 0.0001 or abs(y) > 0.0001:
        parts.append(f'<PanTilt xmlns="http://www.onvif.org/ver10/schema" x="{x:.3f}" y="{y:.3f}"/>')
    if abs(z) > 0.0001:
        parts.append(f'<Zoom xmlns="http://www.onvif.org/ver10/schema" x="{z:.3f}"/>')
    if not parts:
        parts.append(f'<PanTilt xmlns="http://www.onvif.org/ver10/schema" x="{x:.3f}" y="{y:.3f}"/>')
    inner = "".join(parts)
    return f"""<RelativeMove xmlns="http://www.onvif.org/ver20/ptz/wsdl">
      <ProfileToken>{_esc(profile)}</ProfileToken>
      <Translation>
        {inner}
      </Translation>
    </RelativeMove>"""


def _body_continuous(profile: str, x: float, y: float, z: float = 0.0) -> str:
    parts = []
    if abs(x) > 0.0001 or abs(y) > 0.0001:
        parts.append(f'<PanTilt xmlns="http://www.onvif.org/ver10/schema" x="{x:.3f}" y="{y:.3f}"/>')
    if abs(z) > 0.0001:
        parts.append(f'<Zoom xmlns="http://www.onvif.org/ver10/schema" x="{z:.3f}"/>')
    if not parts:
        parts.append(f'<PanTilt xmlns="http://www.onvif.org/ver10/schema" x="{x:.3f}" y="{y:.3f}"/>')
    inner = "".join(parts)
    return f"""<ContinuousMove xmlns="http://www.onvif.org/ver20/ptz/wsdl">
      <ProfileToken>{_esc(profile)}</ProfileToken>
      <Velocity>
        {inner}
      </Velocity>
    </ContinuousMove>"""


def _body_stop(profile: str) -> str:
    return f"""<Stop xmlns="http://www.onvif.org/ver20/ptz/wsdl">
      <ProfileToken>{_esc(profile)}</ProfileToken>
      <PanTilt>true</PanTilt>
      <Zoom>true</Zoom>
    </Stop>"""


async def _send_soap(session: ClientSession, url: str, data: bytes) -> bool:
    headers = {"Content-Type": "application/soap+xml; charset=utf-8"}
    try:
        async with session.post(url, data=data, headers=headers) as resp:
            return resp.status == 200
    except Exception:
        return False


async def ptz_execute(host: str, port: int, user: str, pwd: str, body_builder, timeout: float = 2.5, is_zoom: bool = False) -> bool:
    key = (host, port)
    if is_zoom and key in _ZOOM_UNSUPPORTED:
        return False
    h = f"[{host}]" if ":" in host and not host.startswith("[") else host
    async with ClientSession(timeout=ClientTimeout(total=timeout, sock_connect=1.2, sock_read=1.5)) as session:
        # 1. Try cached successful configuration first
        if key in _DISCOVERED:
            endpoint, profile = _DISCOVERED[key]
            url = f"http://{h}:{port}{endpoint}"
            soap_data = _build_envelope(user, pwd, body_builder(profile))
            if await _send_soap(session, url, soap_data):
                return True
            if is_zoom:
                # Pan/Tilt endpoint works, so zoom itself is unsupported on this fixed-lens camera
                _ZOOM_UNSUPPORTED.add(key)
                return False
            # Invalidate cache if failed
            _DISCOVERED.pop(key, None)

        # 2. Iterate common candidates
        for endpoint in COMMON_ENDPOINTS:
            url = f"http://{h}:{port}{endpoint}"
            for profile in COMMON_PROFILES:
                soap_data = _build_envelope(user, pwd, body_builder(profile))
                if await _send_soap(session, url, soap_data):
                    _DISCOVERED[key] = (endpoint, profile)
                    return True
        if is_zoom:
            _ZOOM_UNSUPPORTED.add(key)
    return False


async def relative_move(host: str, user: str, pwd: str, x: float, y: float, z: float = 0.0, port: int = 2020) -> bool:
    is_zoom = abs(z) > 0.0001 and abs(x) <= 0.0001 and abs(y) <= 0.0001
    return await ptz_execute(host, port, user, pwd, lambda prof: _body_relative(prof, x, y, z), is_zoom=is_zoom)


async def continuous_move(host: str, user: str, pwd: str, x: float, y: float, z: float = 0.0, port: int = 2020) -> bool:
    is_zoom = abs(z) > 0.0001 and abs(x) <= 0.0001 and abs(y) <= 0.0001
    return await ptz_execute(host, port, user, pwd, lambda prof: _body_continuous(prof, x, y, z), is_zoom=is_zoom)


async def stop(host: str, user: str, pwd: str, port: int = 2020) -> bool:
    return await ptz_execute(host, port, user, pwd, lambda prof: _body_stop(prof))


async def verify_credentials(host: str, user: str, pwd: str, port: int = 2020, timeout: float = 2.5) -> bool:
    """Quickly verify if credentials are accepted by the camera's ONVIF service."""
    if not user or not pwd:
        return False
    h = f"[{host}]" if ":" in host and not host.startswith("[") else host
    # Candidate ONVIF entry endpoints
    endpoints = ["/onvif/device_service", "/onvif/service"]
    body = '<GetDeviceInformation xmlns="http://www.onvif.org/ver10/device/wsdl"/>'
    try:
        data = _build_envelope(user, pwd, body)
        headers = {"Content-Type": "application/soap+xml; charset=utf-8"}
        async with ClientSession(timeout=ClientTimeout(total=timeout, sock_connect=1.5, sock_read=1.5)) as session:
            for ep in endpoints:
                url = f"http://{h}:{port}{ep}"
                try:
                    async with session.post(url, data=data, headers=headers) as resp:
                        if resp.status == 200:
                            return True
                except Exception:
                    continue
    except Exception:
        pass
    return False


async def reboot_device(host: str, user: str, pwd: str, port: int = 2020, timeout: float = 4.0) -> tuple[bool, str]:
    """Send an ONVIF SystemReboot command to the camera's device service."""
    if not host or not user or not pwd:
        return False, "Host, username, and password are required for ONVIF reboot."

    h = f"[{host}]" if ":" in host and not host.startswith("[") else host
    endpoints = ["/onvif/device_service", "/onvif/service"]
    body = '<SystemReboot xmlns="http://www.onvif.org/ver10/device/wsdl"/>'
    last_err = "Camera ONVIF service did not respond."

    try:
        data = _build_envelope(user, pwd, body)
        headers = {"Content-Type": "application/soap+xml; charset=utf-8"}
        async with ClientSession(timeout=ClientTimeout(total=timeout, sock_connect=2.0, sock_read=3.0)) as session:
            for ep in endpoints:
                url = f"http://{h}:{port}{ep}"
                try:
                    async with session.post(url, data=data, headers=headers) as resp:
                        text = await resp.text(errors="replace")
                        if resp.status == 200:
                            if not re.search(r"<(?:\w+:)?Fault\b", text, re.IGNORECASE):
                                clear_cache(host, port)
                                m = re.search(r"<(?:\w+:)?Message[^>]*>([^<]+)</(?:\w+:)?Message>", text, re.IGNORECASE)
                                msg = m.group(1).strip() if m else "Reboot command accepted."
                                return True, msg
                            m = re.search(r"<(?:\w+:)?Text[^>]*>([^<]+)</(?:\w+:)?Text>", text, re.IGNORECASE)
                            last_err = m.group(1).strip() if m else "Camera returned a SOAP fault for SystemReboot."
                        elif resp.status in (401, 403):
                            last_err = f"Camera ONVIF rejected credentials (HTTP {resp.status})."
                        else:
                            m = re.search(r"<(?:\w+:)?Text[^>]*>([^<]+)</(?:\w+:)?Text>", text, re.IGNORECASE)
                            last_err = m.group(1).strip() if m else f"ONVIF SystemReboot failed (HTTP {resp.status})."
                except Exception as exc:
                    last_err = f"Could not reach ONVIF port {port}: {exc}"
    except Exception as exc:
        last_err = f"Failed to send ONVIF reboot request: {exc}"

    return False, last_err

