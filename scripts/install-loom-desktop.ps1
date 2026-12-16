<#
.SYNOPSIS
  Installs TWINGS LOOM as a standalone Windows desktop/Start Menu app with its own
  custom TWINGS LOOM icon (isolated Chromium app profile — zero Chrome logo grouping).
#>
param(
  [string]$LoomUrl = 'http://127.0.0.1:3300/loom',
  [string]$IconPath = ''
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $IconPath) {
  $IconPath = Join-Path $repoRoot 'public\brand\loom-icon.ico'
}
if (-not (Test-Path $IconPath)) {
  throw "LOOM icon not found: $IconPath"
}

$candidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
)
$browserExe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browserExe) {
  throw 'Neither Chrome nor Edge executable was found.'
}

$profileDir = Join-Path $env:USERPROFILE '.twings-loom-app'
if (-not (Test-Path $profileDir)) {
  New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
}

# Copy the icon into the stable profile folder so taskbar pins survive worktree switches.
$stableIcon = Join-Path $profileDir 'twings-loom.ico'
Copy-Item -Path $IconPath -Destination $stableIcon -Force

$argsString = "--user-data-dir=`"$profileDir`" --app=`"$LoomUrl`" --no-first-run --no-default-browser-check --window-size=1520,960"

$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'TWINGS LOOM.lnk'),
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\TWINGS LOOM.lnk')
)

foreach ($lnkPath in $targets) {
  $shortcut = $shell.CreateShortcut($lnkPath)
  $shortcut.TargetPath = $browserExe
  $shortcut.Arguments = $argsString
  $shortcut.WorkingDirectory = $profileDir
  $shortcut.IconLocation = "$stableIcon,0"
  $shortcut.Description = 'TWINGS LOOM — Standalone 4-Variant Live Prototyping Studio'
  $shortcut.Save()
  Write-Output "CREATED: $lnkPath (icon=$stableIcon)"
}

Write-Output "TWINGS LOOM standalone desktop app installed."
Write-Output "Tip: Right-click 'TWINGS LOOM' on Desktop or Start Menu -> '작업 표시줄에 고정(Pin to taskbar)'."
