import asyncio, aiohttp, sys, os
sys.path.insert(0, os.path.abspath('server'))
import onvif_ptz

async def test_protocols():
    async with aiohttp.ClientSession() as s:
        url = "http://192.168.254.117:2020/onvif/device_service"
        body = '<GetNetworkProtocols xmlns="http://www.onvif.org/ver10/device/wsdl"/>'
        data = onvif_ptz._build_envelope('TapoC211C4E2', '@NiaC_9206', body)
        headers = {"Content-Type": "application/soap+xml; charset=utf-8"}
        async with s.post(url, data=data, headers=headers) as resp:
            print("GetNetworkProtocols status:", resp.status)
            print("Response:\n", await resp.text())

if __name__ == '__main__':
    asyncio.run(test_protocols())
