param(
  [string]$ReleaseDir = "./src-tauri/target/release"
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $ReleaseDir)) {
  throw "Release directory not found: $ReleaseDir"
}

$release = (Resolve-Path $ReleaseDir).Path
$bundle = Join-Path $release "bundle"

$checks = @()

$rootVenv = Join-Path $release "python-venv\Scripts\python.exe"
$checks += [PSCustomObject]@{ Name = "Release root bundled python"; Ok = (Test-Path $rootVenv); Path = $rootVenv }

$artifactDirs = @()
if (Test-Path $bundle) {
  $artifactRegex = '\.(exe|msi|msix|appx|appimage|deb|rpm|dmg)$'
  $artifactDirs = Get-ChildItem -Path $bundle -Directory -Recurse | Where-Object {
    (Get-ChildItem -Path $_.FullName -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $artifactRegex } | Select-Object -First 1)
  }
}

if ($artifactDirs.Count -eq 0) {
  $checks += [PSCustomObject]@{ Name = "Bundle artifacts discovered"; Ok = $false; Path = $bundle }
} else {
  $checks += [PSCustomObject]@{ Name = "Bundle artifacts discovered"; Ok = $true; Path = $bundle }
  foreach ($dir in $artifactDirs) {
    $venvExe = Join-Path $dir.FullName "python-venv\Scripts\python.exe"
    $checks += [PSCustomObject]@{ Name = "Bundled python in $($dir.Name)"; Ok = (Test-Path $venvExe); Path = $venvExe }
  }
}

$checks | Format-Table -AutoSize

$failed = $checks | Where-Object { -not $_.Ok }
if ($failed.Count -gt 0) {
  Write-Error "Release verification failed. See failed checks above."
  exit 1
}

Write-Host "Release verification passed."
