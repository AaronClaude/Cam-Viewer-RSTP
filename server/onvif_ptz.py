"""Asynchronous ONVIF PTZ client for controlling pan/tilt cameras."""
import asyncio
import base64
import datetime
import hashlib
import os
import urllib.parse
import xml.sax.saxutils
from aiohttp import ClientSession, ClientTimeout

def _ws_auth(user: str, pwd: str) -> str:
    nonce_raw = os.urandom(16)
    nonce_b64 = base64.b64encode(nonce_raw).decode()
    created = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    sha = hashlib.sha1()
    sha.update(nonce_raw)
    sha.update(created.encode('utf-8'))
    sha.update(pwd.encode('utf-8'))
    digest_b64 = base64.b64encode(sha.digest()).decode()
    safe_user = xml.sax.saxutils.escape(user, {'"': "&quot;", "'": "&apos;"})
    return f"""<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
      <wsse:UsernameToken>
        <wsse:Username>{safe_user}</wsse:Username>
        <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">{digest_b64}</wsse:Password>
        <wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">{nonce_b64}</wsse:Nonce>
        <wsu:Created>{created}</wsu:Created>
      </wsse:UsernameToken>
    </wsse:Security>"""

async def ptz_request(host: str, port: int, user: str, pwd: str, body_xml: str, timeout: float = 3.0) -> bool:
    url = f"http://{host}:{port}/onvif/ptz_service"
    sec = _ws_auth(user, pwd)
    soap = f"""<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Header>{sec}</s:Header>
  <s:Body xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
    {body_xml}
  </s:Body>
</s:Envelope>"""
    headers = {"Content-Type": "application/soap+xml; charset=utf-8"}
    try:
        async with ClientSession(timeout=ClientTimeout(total=timeout)) as session:
            async with session.post(url, data=soap.encode('utf-8'), headers=headers) as resp:
                return resp.status == 200
    except Exception:
        return False

async def relative_move(host: str, user: str, pwd: str, x: float, y: float, port: int = 2020, profile_token: str = "profile_1") -> bool:
    token = xml.sax.saxutils.escape(str(profile_token or "profile_1"))
    body = f"""<RelativeMove xmlns="http://www.onvif.org/ver20/ptz/wsdl">
      <ProfileToken>{token}</ProfileToken>
      <Translation>
        <PanTilt xmlns="http://www.onvif.org/ver10/schema" x="{x:.3f}" y="{y:.3f}"/>
      </Translation>
    </RelativeMove>"""
    return await ptz_request(host, port, user, pwd, body)

async def continuous_move(host: str, user: str, pwd: str, x: float, y: float, port: int = 2020, profile_token: str = "profile_1") -> bool:
    token = xml.sax.saxutils.escape(str(profile_token or "profile_1"))
    body = f"""<ContinuousMove xmlns="http://www.onvif.org/ver20/ptz/wsdl">
      <ProfileToken>{token}</ProfileToken>
      <Velocity>
        <PanTilt xmlns="http://www.onvif.org/ver10/schema" x="{x:.3f}" y="{y:.3f}"/>
      </Velocity>
    </ContinuousMove>"""
    return await ptz_request(host, port, user, pwd, body)

async def stop(host: str, user: str, pwd: str, port: int = 2020, profile_token: str = "profile_1") -> bool:
    token = xml.sax.saxutils.escape(str(profile_token or "profile_1"))
    body = f"""<Stop xmlns="http://www.onvif.org/ver20/ptz/wsdl">
      <ProfileToken>{token}</ProfileToken>
      <PanTilt>true</PanTilt>
      <Zoom>true</Zoom>
    </Stop>"""
    return await ptz_request(host, port, user, pwd, body)

