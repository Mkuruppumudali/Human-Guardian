param(
  [string]$SourceDir = "./src-tauri/packaging/python-venv",
  [string]$ReleaseDir = "./src-tauri/target/release"
)

$ErrorActionPreference = 'Stop'

function Resolve-FullPath([string]$p) {
  return (Resolve-Path -Path $p).Path
}

if (-not (Test-Path $SourceDir)) {
  throw "Source runtime directory not found: $SourceDir"
}

$sourceFull = Resolve-FullPath $SourceDir

# Ensure release folder exists to support first-run packaging script execution.
if (-not (Test-Path $ReleaseDir)) {
  New-Item -ItemType Directory -Path $ReleaseDir | Out-Null
}
$releaseFull = Resolve-FullPath $ReleaseDir

$destinations = New-Object System.Collections.Generic.List[string]
$destinations.Add($releaseFull)

$bundleRoot = Join-Path $releaseFull "bundle"
if (Test-Path $bundleRoot) {
  $artifactRegex = '\.(exe|msi|msix|appx|appimage|deb|rpm|dmg)$'
  $bundleDirs = Get-ChildItem -Path $bundleRoot -Directory -Recurse
  foreach ($dir in $bundleDirs) {
    $artifactFound = Get-ChildItem -Path $dir.FullName -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -match $artifactRegex } |
      Select-Object -First 1
    if ($artifactFound) {
      $destinations.Add($dir.FullName)
    }
  }

  # If no artifact-specific folders were detected yet, at least include bundle root.
  if ($destinations.Count -eq 1) {
    $destinations.Add($bundleRoot)
  }
}

$copied = 0
foreach ($dest in ($destinations | Select-Object -Unique)) {
  $target = Join-Path $dest "python-venv"
  if (Test-Path $target) {
    Remove-Item -Recurse -Force $target
  }

  New-Item -ItemType Directory -Path $target | Out-Null
  Copy-Item -Path (Join-Path $sourceFull '*') -Destination $target -Recurse -Force
  $copied += 1
  Write-Host "Copied runtime to: $target"
}

Write-Host "Done. Runtime copied to $copied destination(s)."
