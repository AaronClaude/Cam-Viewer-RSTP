# CamViewer one-time setup: Python venv + aiohttp + go2rtc relay binary.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$ProgressPreference = 'SilentlyContinue'

if (-not (Test-Path .venv)) {
    Write-Host 'Creating Python virtual environment...'
    python -m venv .venv
}
Write-Host 'Installing Python packages...'
& .\.venv\Scripts\python.exe -m pip install -q -r requirements.txt

if (-not (Test-Path bin\go2rtc.exe)) {
    Write-Host 'Downloading go2rtc...'
    New-Item -ItemType Directory -Force bin | Out-Null
    Invoke-WebRequest https://github.com/AlexxIT/go2rtc/releases/latest/download/go2rtc_win64.zip -OutFile bin\go2rtc.zip
    Expand-Archive bin\go2rtc.zip bin -Force
    Remove-Item bin\go2rtc.zip
}
Write-Host 'Setup complete. Run start.bat to launch CamViewer.' -ForegroundColor Green

