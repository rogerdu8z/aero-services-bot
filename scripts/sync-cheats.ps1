# Lance scripts/sync-cheats.js en arriere-plan (tache planifiee AeroCheatSync).
# ASCII uniquement (PowerShell 5.1 lit les .ps1 sans BOM en ANSI).
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$node = "C:\Program Files\nodejs\node.exe"
if (-not (Test-Path -LiteralPath $node)) { $node = (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not $node) { exit 1 }
$out = & $node (Join-Path $PSScriptRoot "sync-cheats.js") 2>&1 | Out-String
$code = $LASTEXITCODE
$text = $out.Trim()
if ($text -and ($code -ne 0 -or $text -notmatch 'd.j. . jour')) {
  $logDir = Join-Path $env:LOCALAPPDATA "AeroServices"
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $log = Join-Path $logDir "cheat-sync.log"
  Add-Content -LiteralPath $log -Value ("[" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "] " + $text) -Encoding UTF8
  $lines = @(Get-Content -LiteralPath $log)
  if ($lines.Count -gt 300) { $lines | Select-Object -Last 300 | Set-Content -LiteralPath $log -Encoding UTF8 }
}
exit $code
