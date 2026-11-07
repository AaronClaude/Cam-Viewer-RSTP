import asyncio, aiohttp, sys, os
sys.path.insert(0, os.path.abspath('server'))
import onvif_ptz

async def test_admin_passwords():
    pwds = [
        "", "admin", "123456", "password", "NiaC_9206", "@NiaC_9204", "NiaC_9204",
        "7461c4e2", "C4E2", "c4e2", "TapoC211C4E2", "tapoc211c4e2"
    ]
    async with aiohttp.ClientSession() as s:
        url = "http://192.168.254.117:2020/onvif/device_service"
        body = '<GetDeviceInformation xmlns="http://www.onvif.org/ver10/device/wsdl"/>'
        headers = {"Content-Type": "application/soap+xml; charset=utf-8"}
        for p in pwds:
            data = onvif_ptz._build_envelope('admin', p, body)
            async with s.post(url, data=data, headers=headers) as r:
                if r.status == 200:
                    print(f"!!! FOUND PASSWORD FOR admin: {repr(p)} !!!")
                    return
                else:
                    pass
    print("No common password worked for admin.")

if __name__ == '__main__':
    asyncio.run(test_admin_passwords())
