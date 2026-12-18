$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$outputDirectory = Join-Path $projectRoot "dist"
$archivePath = Join-Path $outputDirectory "clearpage-summarizer.zip"
$files = @("manifest.json", "popup.html", "popup.css", "popup.js", "content.js")

New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
Compress-Archive -Path ($files | ForEach-Object { Join-Path $projectRoot $_ }) -DestinationPath $archivePath -Force
Write-Output "Created $archivePath"
