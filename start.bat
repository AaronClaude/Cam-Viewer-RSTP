@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
    powershell -ExecutionPolicy Bypass -File setup.ps1 || exit /b 1
)
start "" http://localhost:8080
.venv\Scripts\python.exe server\app.py

