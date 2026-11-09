$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'fast-print-profiles.ps1')
$printer='Microsoft Print to PDF'
$root=Join-Path ([IO.Path]::GetTempPath()) ('app-r-preset-test-' + [Guid]::NewGuid().ToString('N'))
$source=Join-Path $root 'source'
$target=Join-Path $root 'target'
$request=Join-Path $root 'request.json'
$worker=Join-Path $PSScriptRoot 'printer-preset-transfer.ps1'
$powershell=Join-Path $PSHOME 'powershell.exe'
function Assert([bool]$Condition,[string]$Message) { if (!$Condition) { throw $Message } }
function Invoke-Transfer([string]$Action,[string]$Directory,$Payload) {
  [IO.File]::WriteAllText($request,($Payload | ConvertTo-Json -Depth 10 -Compress),[Text.UTF8Encoding]::new($false))
  $output=& $powershell -NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File $worker -Action $Action -RequestPath $request -ProfileDirectory $Directory
  if ($LASTEXITCODE -ne 0) { throw "Printer preset transfer failed during $Action." }
  return ($output | ConvertFrom-Json)
}
New-Item -ItemType Directory -Path $root | Out-Null
$document=[Drawing.Printing.PrintDocument]::new()
try {
  $original=[FastPrintDriver]::Capture($printer,[IntPtr]::Zero,$null,$false)
  $document.PrinterSettings.PrinterName=$printer
  [FastPrintDriver]::Apply($document,$original)
  $document.DefaultPageSettings.PaperSize=$document.PrinterSettings.PaperSizes | Where-Object Kind -eq A4 | Select-Object -First 1
  $document.DefaultPageSettings.Landscape=$true
  $bytes=[FastPrintDriver]::Capture($printer,[IntPtr]::Zero,[FastPrintDriver]::FromDocument($document),$false)
  $profile=Save-FastPrintProfile -Name 'Portable A4 paysage' -Printer $printer -Bytes $bytes -Notes 'Sample stock' -Directory $source -DefaultBypassFaceUp
  $export=Invoke-Transfer Export $source @{source='app-r'}
  Assert ($export.bundle.presets.Count -eq 1 -and $export.skipped.Count -eq 0) 'A usable preset was skipped.'
  $preset=$export.bundle.presets[0]
  Assert ($preset.ticket -notmatch 'PageDevmodeSnapshot|base64Binary' -and !$preset.PSObject.Properties['driverSettings']) 'Private driver bytes left this PC.'
  $review=Invoke-Transfer Review $target $export.bundle
  Assert (@($review.printers | Where-Object { $_.name -ceq $printer -and $_.driver -ceq $preset.driver }).Count -eq 1) 'The installed driver could not be matched.'
  $import=Invoke-Transfer Import $target @{entries=@(@{preset=$preset;printer=$printer})}
  Assert ($import.outcomes[0].reason -ceq 'imported') ("Preset import returned " + $import.outcomes[0].reason)
  $saved=@(Get-FastPrintProfiles $target)
  Assert ($saved.Count -eq 1 -and $saved[0].id -cne $profile.id -and $saved[0].paper -ceq 'A4' -and $saved[0].landscape -and $saved[0].defaultBypassFaceUp -and $saved[0].notes -ceq 'Sample stock') 'Destination preset settings were lost.'
  $null=Get-FastPrintProfileBytes $saved[0] $printer
  $again=Invoke-Transfer Import $target @{entries=@(@{preset=$preset;printer=$printer})}
  Assert ($again.outcomes[0].reason -ceq 'duplicate') 'Repeating the import created or overwrote a preset.'
  $preset.name='Rejected mismatch'
  $preset.summary.trayId=32767
  $mismatch=Invoke-Transfer Import $target @{entries=@(@{preset=$preset;printer=$printer})}
  Assert ($mismatch.outcomes[0].reason -ceq 'settingsChanged') 'An unrecognized tray was silently accepted.'
  $preset.ticket='<!DOCTYPE PrintTicket [<!ENTITY ext SYSTEM "file:///C:/Windows/win.ini">]><PrintTicket>&ext;</PrintTicket>'
  $malformed=Invoke-Transfer Import $target @{entries=@(@{preset=$preset;printer=$printer})}
  Assert ($malformed.outcomes[0].reason -ceq 'unavailable') 'A DTD in the preset was accepted.'
  Assert (@(Get-FastPrintProfiles $target).Count -eq 1) 'An invalid import changed stored presets.'
  $current=[FastPrintDriver]::Capture($printer,[IntPtr]::Zero,$null,$false)
  Assert ([Convert]::ToBase64String($original[76..101]) -ceq [Convert]::ToBase64String($current[76..101])) 'Printer defaults were changed.'
  Write-Output 'Printer preset export, driver matching, import, retry, invalid XML and unchanged printer defaults passed.'
} finally {
  $document.Dispose()
  foreach ($directory in @($source,$target)) {
    if (Test-Path -LiteralPath $directory) {
      foreach ($file in Get-ChildItem -LiteralPath $directory -File) { [IO.File]::Delete($file.FullName) }
      [IO.Directory]::Delete($directory)
    }
  }
  [IO.File]::Delete($request)
  [IO.Directory]::Delete($root)
}
