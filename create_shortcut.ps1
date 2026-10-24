$dir = $PSScriptRoot
$exe = Join-Path $dir "CamViewer_v.1.1.exe"
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop "CamViewer v.1.1.lnk"

$ws = New-Object -ComObject WScript.Shell
$shortcut = $ws.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exe
$shortcut.IconLocation = "$exe,0"
$shortcut.WorkingDirectory = $dir
$shortcut.Description = "CamViewer v.1.1 CCTV Camera Streamer"
$shortcut.Save()

Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host "  Desktop shortcut created: $shortcutPath" -ForegroundColor Green
Write-Host "  Double-click CamViewer on your desktop to launch!" -ForegroundColor Cyan
Write-Host "=======================================================" -ForegroundColor Cyan

