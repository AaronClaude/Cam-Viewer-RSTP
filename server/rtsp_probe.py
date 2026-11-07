"""Minimal async RTSP client used to test camera connectivity and credentials.

It sends an RTSP DESCRIBE (with Basic/Digest auth when challenged) and reports
whether the camera is reachable, whether the credentials work, and which codecs
the stream advertises. It never pulls video, so it is cheap to run.
"""
import asyncio
import base64
import hashlib
import os
import re
from urllib.parse import quote

USER_AGENT = "CamViewer/1.0"


def _md5(s: str) -> str:
    return hashlib.md5(s.encode()).hexdigest()


def _parse_auth_params(header: str) -> dict:
    return {m[0].lower(): (m[1] or m[2]) for m in re.findall(r'(\w+)=(?:"([^"]*)"|([^,\s]*))', header)}


def _q(s: str) -> str:
    """Escape backslashes and double quotes for Digest authentication quoted-strings."""
    return str(s).replace("\\", "\\\\").replace('"', '\\"')


def _digest_header(params: dict, method: str, uri: str, user: str, pwd: str) -> str:
    realm, nonce = params.get("realm", ""), params.get("nonce", "")
    ha1 = _md5(f"{user}:{realm}:{pwd}")
    ha2 = _md5(f"{method}:{uri}")
    parts = [f'username="{_q(user)}"', f'realm="{_q(realm)}"', f'nonce="{_q(nonce)}"', f'uri="{_q(uri)}"']
    qop = params.get("qop")
    if qop and "auth" in [x.strip() for x in qop.split(",")]:
        nc, cnonce = "00000001", os.urandom(8).hex()
        response = _md5(f"{ha1}:{nonce}:{nc}:{cnonce}:auth:{ha2}")
        parts += [f"qop=auth", f"nc={nc}", f'cnonce="{_q(cnonce)}"']
    else:
        response = _md5(f"{ha1}:{nonce}:{ha2}")
    parts.append(f'response="{response}"')
    if "opaque" in params:
        parts.append(f'opaque="{_q(params["opaque"])}"')
    if "algorithm" in params:
        parts.append(f'algorithm={params["algorithm"]}')
    return "Digest " + ", ".join(parts)


async def _request(reader, writer, method, uri, cseq, extra_headers=None):
    lines = [f"{method} {uri} RTSP/1.0", f"CSeq: {cseq}", f"User-Agent: {USER_AGENT}", "Accept: application/sdp"]
    for k, v in (extra_headers or {}).items():
        lines.append(f"{k}: {v}")
    writer.write(("\r\n".join(lines) + "\r\n\r\n").encode())
    await writer.drain()

    status_line = ""
    while not status_line:
        line = await reader.readline()
        if not line:
            raise ValueError("Connection closed before RTSP response.")
        status_line = line.decode(errors="replace").strip()
    if not status_line.startswith("RTSP/"):
        raise ValueError(f"Not an RTSP response: {status_line[:60]!r}")
    parts = status_line.split(" ", 2)
    if len(parts) < 2 or not parts[1].isdigit():
        raise ValueError(f"Malformed RTSP status line: {status_line[:60]!r}")
    status = int(parts[1])

    headers: dict[str, list[str]] = {}
    while True:
        line = (await reader.readline()).decode(errors="replace")
        if line in ("\r\n", "\n", ""):
            break
        if ":" in line:
            k, v = line.split(":", 1)
            headers.setdefault(k.strip().lower(), []).append(v.strip())

    body = b""
    try:
        length = int(headers.get("content-length", ["0"])[0] or 0)
    except ValueError:
        length = 0
    if length > 1024 * 1024:
        raise ValueError(f"Content-Length too large ({length} bytes)")
    if length > 0:
        body = await reader.readexactly(length)
    return status, headers, body.decode(errors="replace")


def _codecs_from_sdp(sdp: str) -> list[str]:
    codecs = []
    for m in re.finditer(r"a=rtpmap:\d+\s+([A-Za-z0-9\-]+)/", sdp):
        name = m.group(1).upper()
        if name not in codecs:
            codecs.append(name)
    return codecs


async def probe(host: str, port: int, path: str, username: str = "", password: str = "",
                timeout: float = 5.0) -> dict:
    """Returns {status: online|auth|notfound|offline|error, message, codecs}."""
    h = f"[{host}]" if ":" in host and not host.startswith("[") else host
    uri = f"rtsp://{h}:{port}/{path.lstrip('/')}"
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
    except asyncio.TimeoutError:
        return {"status": "offline", "message": f"No response from {host}:{port} (timeout)."}
    except OSError as e:
        return {"status": "offline", "message": f"Cannot reach {host}:{port} ({e.strerror or e})."}

    try:
        async def run():
            status, headers, body = await _request(reader, writer, "DESCRIBE", uri, 1)
            if status == 401 and (username or password):
                challenges = headers.get("www-authenticate", [])
                digest = next((c for c in challenges if "digest" in c.lower()), None)
                if digest:
                    auth = _digest_header(_parse_auth_params(digest), "DESCRIBE", uri, username, password)
                else:
                    auth = "Basic " + base64.b64encode(f"{username}:{password}".encode()).decode()
                status, headers, body = await _request(reader, writer, "DESCRIBE", uri, 2, {"Authorization": auth})
            return status, body

        status, body = await asyncio.wait_for(run(), timeout)
    except asyncio.TimeoutError:
        return {"status": "error", "message": "Camera accepted the connection but did not answer RTSP."}
    except (OSError, ValueError, asyncio.IncompleteReadError) as e:
        return {"status": "error", "message": f"RTSP error: {e}"}
    finally:
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass

    if status == 200:
        codecs = _codecs_from_sdp(body)
        return {"status": "online", "message": "Connected" + (f" · {', '.join(codecs)}" if codecs else ""),
                "codecs": codecs}
    if status == 401:
        msg = "Wrong username or password." if (username or password) else "This camera needs a username and password."
        return {"status": "auth", "message": msg}
    if status == 404:
        return {"status": "notfound", "message": f"Stream path '/{path.lstrip('/')}' not found on camera."}
    return {"status": "error", "message": f"Camera replied with RTSP status {status}."}


async def tcp_alive(host: str, port: int, timeout: float = 3.0) -> bool:
    """Cheap liveness check: can we open a TCP connection to the RTSP port?"""
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass
        return True
    except (OSError, asyncio.TimeoutError):
        return False


def build_url(host: str, port: int, path: str, username: str, password: str) -> str:
    cred = ""
    if username or password:
        cred = f"{quote(username, safe='')}:{quote(password, safe='')}@"
    h = f"[{host}]" if ":" in host and not host.startswith("[") else host
    return f"rtsp://{cred}{h}:{port}/{path.lstrip('/')}"
