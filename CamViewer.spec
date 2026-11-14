# -*- mode: python ; coding: utf-8 -*-
import os
from pathlib import Path
from PyInstaller.utils.hooks import collect_all

ROOT = Path.cwd()

pyvirtualcam_datas, pyvirtualcam_binaries, pyvirtualcam_hiddenimports = collect_all('pyvirtualcam')

a = Analysis(
    [str(ROOT / 'server' / 'app.py')],
    pathex=[str(ROOT / 'server')],
    binaries=[
        (str(ROOT / 'bin' / 'go2rtc.exe'), 'bin'),
    ] + pyvirtualcam_binaries,
    datas=[
        (str(ROOT / 'web'), 'web'),
        (str(ROOT / 'templates'), 'templates'),
    ] + pyvirtualcam_datas,
    hiddenimports=[
        'aiohttp',
        'aiohttp.web',
        'aiohappyeyeballs',
        'yarl',
        'multidict',
        'onvif_ptz',
        'overlay_manager',
        'rtsp_probe',
        'secret_store',
        'system_metrics',
        'virtual_cam',
        'pyvirtualcam',
        'pyvirtualcam._native_windows_obs',
        'pyvirtualcam._native_windows_unity_capture',
        'numpy',
        'PIL',
        'PIL.Image',
        'PIL.ImageDraw',
        'PIL.ImageFont',
    ] + pyvirtualcam_hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['tkinter', 'unittest', 'pydoc'],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='CamViewer_v.1.3',
    icon=str(ROOT / 'web' / 'icon.ico'),
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
)
