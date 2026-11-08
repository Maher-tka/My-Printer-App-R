param([switch]$RustBookletExport)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:APP_R_DEV_PREVIEW = '1'
if ($RustBookletExport) {
  $worker = Join-Path $projectRoot 'tmp\cargo-target\debug\printer-app-r-geometry.exe'
  if (-not (Test-Path -LiteralPath $worker -PathType Leaf)) {
    throw 'Build the Rust worker first with npm.cmd run test:rust:worker.'
  }
  $env:APP_R_RUST_BOOKLET_EXPORT = '1'
  Write-Host 'Using the optional Rust booklet PDF export with TypeScript fallback.'
}
Write-Host 'Starting the isolated App-R development preview.'
Write-Host 'Printing and native handoffs are disabled. Project saves and exports are limited to the App-R preview folder.'
& npm.cmd run dev
exit $LASTEXITCODE
