import asyncio, aiohttp

async def test():
    async with aiohttp.ClientSession() as s:
        url = "http://192.168.254.117:2020/onvif/device_service"
        body = """<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Body>
    <GetDeviceInformation xmlns="http://www.onvif.org/ver10/device/wsdl"/>
  </s:Body>
</s:Envelope>"""
        async with s.post(url, data=body.encode(), headers={'Content-Type': 'application/soap+xml; charset=utf-8'}) as r:
            print("No auth header status:", r.status)
            print("No auth response:\n", await r.text())

if __name__ == '__main__':
    asyncio.run(test())
