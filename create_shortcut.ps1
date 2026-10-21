$dir = $PSScriptRoot
$exe = Join-Path $dir "CamViewer.exe"
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop "CamViewer.lnk"

$ws = New-Object -ComObject WScript.Shell
$shortcut = $ws.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $dir
$shortcut.Description = "CamViewer CCTV Camera Streamer"
$shortcut.Save()

Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host "  Desktop shortcut created: $shortcutPath" -ForegroundColor Green
Write-Host "  Double-click CamViewer on your desktop to launch!" -ForegroundColor Cyan
Write-Host "=======================================================" -ForegroundColor Cyan

