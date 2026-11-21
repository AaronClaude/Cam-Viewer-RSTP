$dir = $PSScriptRoot
$exe = Join-Path $dir "CamViewer_v.1.3.exe"
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop "CamViewer v.1.3.lnk"

# Remove any older CamViewer desktop shortcuts so the old version isn't launched by mistake
Get-ChildItem -Path $desktop -Filter "CamViewer*.lnk" -ErrorAction SilentlyContinue | Where-Object {
    $_.FullName -ne $shortcutPath
} | ForEach-Object {
    Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
}

$ws = New-Object -ComObject WScript.Shell
$shortcut = $ws.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exe
$shortcut.IconLocation = "$exe,0"
$shortcut.WorkingDirectory = $dir
$shortcut.Description = "CamViewer v.1.3 CCTV Camera Streamer"
$shortcut.Save()

Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host "  Desktop shortcut created: $shortcutPath" -ForegroundColor Green
Write-Host "  Double-click CamViewer on your desktop to launch!" -ForegroundColor Cyan
Write-Host "=======================================================" -ForegroundColor Cyan

