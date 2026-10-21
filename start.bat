@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
    powershell -ExecutionPolicy Bypass -File setup.ps1 || exit /b 1
)
.venv\Scripts\python.exe server\app.py

