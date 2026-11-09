param(
  [Parameter(Mandatory=$true)][ValidateSet('Export','Review','Import')][string]$Action,
  [Parameter(Mandatory=$true)][string]$RequestPath,
  [string]$ProfileDirectory = ''
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
. (Join-Path $PSScriptRoot 'fast-print-profiles.ps1')
Add-Type -AssemblyName System.Printing,ReachFramework

$framework='http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework'
$keywords='http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'
$xsi='http://www.w3.org/2001/XMLSchema-instance'
$xsd='http://www.w3.org/2001/XMLSchema'
$xmlns='http://www.w3.org/2000/xmlns/'
$scope=[System.Printing.PrintTicketScope]::JobScope
$portableKeywords=@(
  'PageMediaSize','PageMediaType','PageOrientation','PageOutputColor','PageResolution',
  'PageOutputQuality','PageBorderless','PageInputBin','DocumentInputBin','JobInputBin',
  'JobDuplexAllDocumentsContiguously','DocumentDuplex','JobCopiesAllDocuments',
  'JobStapleAllDocuments','DocumentStaple','JobPunch','DocumentPunch','JobOutputBin',
  'DocumentOutputBin','JobCollateAllDocuments','DocumentCollate','JobNUpAllDocumentsContiguously',
  'DocumentNUp','PageScaling','PageScalingScale','PageScalingScaleWidth','PageScalingScaleHeight',
  'PageMediaSizeMediaSizeWidth','PageMediaSizeMediaSizeHeight',
  'PageMediaSizeMediaSizeWidthMicrons','PageMediaSizeMediaSizeHeightMicrons'
)

function Get-PortableTicketXml([string]$Xml, [switch]$RequirePortable) {
  if (!$Xml -or $Xml.Length -gt 128KB) { throw 'Invalid preset PrintTicket size.' }
  $settings=[Xml.XmlReaderSettings]::new()
  $settings.DtdProcessing=[Xml.DtdProcessing]::Prohibit
  $settings.XmlResolver=$null
  $settings.MaxCharactersInDocument=128KB
  $settings.IgnoreComments=$true
  $settings.IgnoreProcessingInstructions=$true
  $reader=[Xml.XmlReader]::Create([IO.StringReader]::new($Xml),$settings)
  try {
    while ($reader.Read()) {
      if ($reader.Depth -gt 24) { throw 'The preset PrintTicket is nested too deeply.' }
    }
  } finally { $reader.Dispose() }
  $reader=[Xml.XmlReader]::Create([IO.StringReader]::new($Xml),$settings)
  try {
    $document=[Xml.XmlDocument]::new()
    $document.XmlResolver=$null
    $document.Load($reader)
  } finally { $reader.Dispose() }
  $root=$document.DocumentElement
  if ($root.LocalName -cne 'PrintTicket' -or $root.NamespaceURI -cne $framework -or $root.GetAttribute('version') -cne '1') {
    throw 'Invalid preset PrintTicket.'
  }
  foreach ($attribute in @($root.Attributes)) {
    if ($attribute.NamespaceURI -cne $xmlns -and $attribute.Name -cne 'version') {
      throw 'The preset contains unsupported PrintTicket attributes.'
    }
  }
  foreach ($element in @($root.ChildNodes)) {
    # A driver may emit a full private DEVMODE as a PrintTicket parameter.
    # Keep only known job settings and reject binary or private payloads.
    if ($element -isnot [Xml.XmlElement]) {
      $null=$root.RemoveChild($element)
      continue
    }
    $name=$element.GetAttribute('name') -csplit ':',2
    $safe=$name.Count -eq 2 -and $element.GetNamespaceOfPrefix($name[0]) -ceq $keywords -and
      $name[1] -cin $portableKeywords -and $element.LocalName -cin @('Feature','ParameterInit')
    if ($safe) {
      foreach ($node in $element.SelectNodes('descendant-or-self::*')) {
        if ($node.NamespaceURI -cne $framework -or
            $node.LocalName -cnotin @('Feature','Option','ScoredProperty','Property','ParameterInit','ParameterRef','Value') -or
            $node.GetAttribute('name') -match '(devmode|password|credential|authentication|accounting|secureprint|(?:^|[:_])pin)' -or
            ($node.LocalName -ceq 'Value' -and ($node.InnerText.Length -gt 512 -or $node.SelectSingleNode('*')))) {
          $safe=$false
          break
        }
        foreach ($attribute in @($node.Attributes)) {
          if ($attribute.NamespaceURI -ceq $xmlns -or $attribute.Name -ceq 'name') { continue }
          $type=$attribute.Value -csplit ':',2
          if ($node.LocalName -ceq 'Value' -and $attribute.NamespaceURI -ceq $xsi -and $attribute.LocalName -ceq 'type' -and
              $type.Count -eq 2 -and $node.GetNamespaceOfPrefix($type[0]) -ceq $xsd -and
              $type[1] -cin @('integer','int','decimal','string','QName','boolean')) { continue }
          $safe=$false
          break
        }
        if (!$safe) { break }
      }
    }
    if (!$safe) {
      if ($RequirePortable) { throw 'The preset contains unsupported PrintTicket data.' }
      $null=$root.RemoveChild($element)
    }
  }
  if (!$root.HasChildNodes) { throw 'The printer driver exposes no portable settings for this preset.' }
  return $root.OuterXml
}

function Use-TransferQueue([string]$Printer,[scriptblock]$Work) {
  if ($Printer -match '^(\\\\[^\\]+)\\([^\\]+)$') {
    $server=[System.Printing.PrintServer]::new($Matches[1])
    $queueName=$Matches[2]
  } else {
    $server=[System.Printing.LocalPrintServer]::new()
    $queueName=$Printer
  }
  try {
    $queue=$server.GetPrintQueue($queueName)
    try { & $Work $queue } finally { $queue.Dispose() }
  } finally { $server.Dispose() }
}

function New-TransferConverter([string]$Printer) {
  return [System.Printing.Interop.PrintTicketConverter]::new($Printer,1)
}

function Get-TransferPrinters {
  foreach ($printer in [Drawing.Printing.PrinterSettings]::InstalledPrinters) {
    try {
      Use-TransferQueue $printer {
        param($queue)
        @{name=$printer;driver=$queue.QueueDriver.Name}
      }
    } catch { continue }
  }
}

function Convert-TransferPreset($Preset,[string]$Printer) {
  $xml=Get-PortableTicketXml $Preset.ticket -RequirePortable
  Use-TransferQueue $Printer {
    param($queue)
    if ($queue.QueueDriver.Name -ine $Preset.driver) { throw 'driverMismatch' }
    $stream=[IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($xml))
    try { $ticket=[System.Printing.PrintTicket]::new($stream) } finally { $stream.Dispose() }
    $result=$queue.MergeAndValidatePrintTicket($queue.DefaultPrintTicket,$ticket,$scope)
    if ($result.ConflictStatus -ne [System.Printing.ConflictStatus]::NoConflict) { throw 'settingsChanged' }
    $converter=New-TransferConverter $Printer
    try {
      $bytes=$converter.ConvertPrintTicketToDevMode($result.ValidatedPrintTicket,[System.Printing.Interop.BaseDevModeType]::UserDefault,$scope)
      $summary=Get-FastPrintProfileSummary $Printer $bytes
      foreach ($field in @('paper','color','landscape','duplex','trayId','copies')) {
        if ($summary.$field -cne $Preset.summary.$field) { throw 'settingsChanged' }
      }
      if ([Math]::Abs($summary.paperWidthMm-$Preset.summary.paperWidthMm) -gt 0.5 -or
          [Math]::Abs($summary.paperHeightMm-$Preset.summary.paperHeightMm) -gt 0.5) {
        throw 'settingsChanged'
      }
      return ,$bytes
    } finally { $converter.Dispose() }
  }
}

$request=Get-Content -LiteralPath $RequestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if (!$ProfileDirectory) { $ProfileDirectory=Get-FastPrintProfileDirectory }

if ($Action -eq 'Export') {
  $source=if ($request.source -ceq 'legacy') {
    Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'MaherTka\FastPrint\profiles'
  } else { $ProfileDirectory }
  $skipped=[Collections.Generic.List[object]]::new()
  $presets=@(foreach ($profile in Get-FastPrintProfiles $source) {
    try {
      $bytes=Get-FastPrintProfileBytes $profile $profile.printer
      $summary=Get-FastPrintProfileSummary $profile.printer $bytes
      $driver=Use-TransferQueue $profile.printer { param($queue) $queue.QueueDriver.Name }
      $converter=New-TransferConverter $profile.printer
      try {
        $ticket=$converter.ConvertDevModeToPrintTicket($bytes,$scope)
        $reader=[IO.StreamReader]::new($ticket.GetXmlStream())
        try { $xml=Get-PortableTicketXml $reader.ReadToEnd() } finally { $reader.Dispose() }
      } finally { $converter.Dispose() }
      @{
        id=$profile.id; name=$profile.name; printer=$profile.printer; driver=$driver
        notes=[string]$profile.notes; bypass=[bool]$profile.defaultBypassFaceUp
        summary=$summary; ticket=$xml
      }
    } catch { $skipped.Add(@{name=$profile.name;printer=$profile.printer;reason='unavailable'}) }
  })
  @{bundle=@{schema='my-printer-app.driver-presets';version=1;presets=$presets};skipped=$skipped.ToArray()} |
    ConvertTo-Json -Depth 8 -Compress
  exit 0
}

if ($Action -eq 'Review') {
  foreach ($preset in $request.presets) { $null=Get-PortableTicketXml $preset.ticket -RequirePortable }
  @{printers=@(Get-TransferPrinters)} | ConvertTo-Json -Depth 4 -Compress
  exit 0
}

$installed=@([Drawing.Printing.PrinterSettings]::InstalledPrinters)
$saved=@(Get-FastPrintProfiles $ProfileDirectory)
$outcomes=@(foreach ($entry in $request.entries) {
  $preset=$entry.preset
  $printer=$entry.printer
  $reason='imported'
  try {
    if ($printer -cnotin $installed) { throw 'driverMismatch' }
    if ($saved | Where-Object { $_.printer -ieq $printer -and $_.name.Trim() -ieq $preset.name }) { throw 'duplicate' }
    $bytes=Convert-TransferPreset $preset $printer
    $new=Save-FastPrintProfile -Name $preset.name -Printer $printer -Bytes $bytes -Notes $preset.notes -Directory $ProfileDirectory -DefaultBypassFaceUp:($preset.bypass -eq $true) -CreateOnly
    $saved+=@($new)
  } catch {
    $reason=$_.Exception.Message
    if ($reason -cnotin @('driverMismatch','duplicate','settingsChanged')) { $reason='unavailable' }
  }
  @{name=$preset.name;printer=$printer;reason=$reason}
})
@{outcomes=$outcomes} | ConvertTo-Json -Depth 5 -Compress
