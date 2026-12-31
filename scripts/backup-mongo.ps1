# Automated MongoDB Backup Script for VyapaarFlow
# Usage: .\scripts\backup-mongo.ps1 -MongoUri "mongodb://localhost:27017/vyapaarflow"
param(
  [string]$MongoUri = $env:MONGODB_URI,
  [string]$OutDir = "backups"
)

if (-not $MongoUri) {
  Write-Error "MONGODB_URI is required. Pass -MongoUri or set `$env:MONGODB_URI."
  exit 1
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$targetDir = Join-Path $OutDir "vyapaarflow-$timestamp"
New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

Write-Host "Backing up MongoDB to $targetDir ..."
mongodump --uri="$MongoUri" --out="$targetDir" --gzip
if ($LASTEXITCODE -ne 0) {
  Write-Error "mongodump failed with exit code $LASTEXITCODE"
  exit $LASTEXITCODE
}

Write-Host "Backup complete: $targetDir"
