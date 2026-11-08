$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$missing = @()

Write-Host 'My Printer App-R: development preview readiness'
Write-Host "Project folder: $projectRoot"

foreach ($command in @('node.exe', 'npm.cmd')) {
  $found = Get-Command $command -ErrorAction SilentlyContinue
  if ($found) {
    Write-Host "OK: $command is available"
  } else {
    Write-Host "MISSING: $command"
    $missing += $command
  }
}

foreach ($file in @('package.json', 'node_modules\electron\dist\electron.exe', 'node_modules\.bin\electron-vite.cmd', 'scripts\start-app-r-preview.ps1')) {
  if (Test-Path -LiteralPath (Join-Path $projectRoot $file) -PathType Leaf) {
    Write-Host "OK: $file"
  } else {
    Write-Host "MISSING: $file"
    $missing += $file
  }
}

Write-Host ''
Write-Host 'Printing and native printer handoffs are disabled in this development preview.'
Write-Host 'Projects and exports are restricted to the App-R preview folder.'
if ($missing.Count -gt 0) {
  Write-Host 'Readiness check failed. Copy the complete App-R project and ensure Node.js and npm are available.'
  exit 1
}
Write-Host 'Required files were found. This does not test whether the app can start on this PC.'
Write-Host 'Start it with: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-app-r-preview.ps1'
