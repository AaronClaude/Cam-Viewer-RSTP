"""Encrypts camera passwords at rest.

On Windows this uses DPAPI (CryptProtectData), so the encrypted value can only
be decrypted by the same Windows user account on the same machine.
On other platforms it falls back to plain base64 (obfuscation only).
"""
import base64
import sys

_PREFIX_DPAPI = "dpapi:"
_PREFIX_B64 = "b64:"

if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    class _DATA_BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    _crypt32 = ctypes.windll.crypt32
    _kernel32 = ctypes.windll.kernel32

    _kernel32.LocalFree.argtypes = [wintypes.HLOCAL]
    _kernel32.LocalFree.restype = wintypes.HLOCAL

    _crypt32.CryptProtectData.argtypes = [
        ctypes.POINTER(_DATA_BLOB),
        wintypes.LPCWSTR,
        ctypes.POINTER(_DATA_BLOB),
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(_DATA_BLOB),
    ]
    _crypt32.CryptProtectData.restype = wintypes.BOOL

    _crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(_DATA_BLOB),
        ctypes.POINTER(wintypes.LPWSTR),
        ctypes.POINTER(_DATA_BLOB),
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(_DATA_BLOB),
    ]
    _crypt32.CryptUnprotectData.restype = wintypes.BOOL

    def _take(blob: _DATA_BLOB) -> bytes:
        if not blob.pbData:
            return b""
        try:
            return ctypes.string_at(blob.pbData, blob.cbData)
        finally:
            _kernel32.LocalFree(blob.pbData)

    def _protect(data: bytes) -> bytes:
        # Keep buf in the local scope so memory is guaranteed alive during the Win32 call
        buf = ctypes.create_string_buffer(data, len(data))
        src = _DATA_BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
        out = _DATA_BLOB()
        if not _crypt32.CryptProtectData(ctypes.byref(src), "CamViewer", None, None, None, 0, ctypes.byref(out)):
            raise OSError("CryptProtectData failed")
        return _take(out)

    def _unprotect(data: bytes) -> bytes:
        # Keep buf in the local scope so memory is guaranteed alive during the Win32 call
        buf = ctypes.create_string_buffer(data, len(data))
        src = _DATA_BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
        out = _DATA_BLOB()
        if not _crypt32.CryptUnprotectData(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
            raise OSError("CryptUnprotectData failed")
        return _take(out)


def encrypt(plain: str) -> str:
    if not plain:
        return ""
    if sys.platform == "win32":
        return _PREFIX_DPAPI + base64.b64encode(_protect(plain.encode())).decode()
    return _PREFIX_B64 + base64.b64encode(plain.encode()).decode()


def decrypt(stored: str) -> str:
    if not stored:
        return ""
    try:
        if stored.startswith(_PREFIX_DPAPI):
            return _unprotect(base64.b64decode(stored[len(_PREFIX_DPAPI):])).decode()
        if stored.startswith(_PREFIX_B64):
            return base64.b64decode(stored[len(_PREFIX_B64):]).decode()
    except Exception:
        return ""
    return stored

