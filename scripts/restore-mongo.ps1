# Safe MongoDB Restoration Script for VyapaarFlow
# Always test restoration against a separate staging/test database first!
# Usage: .\scripts\restore-mongo.ps1 -BackupDir "backups\vyapaarflow-20261231-180000" -TargetUri "mongodb://localhost:27017/vyapaarflow_restore_test"
param(
  [Parameter(Mandatory = $true)]
  [string]$BackupDir,
  [Parameter(Mandatory = $true)]
  [string]$TargetUri,
  [switch]$DropExisting
)

if (-not (Test-Path $BackupDir)) {
  Write-Error "Backup directory not found: $BackupDir"
  exit 1
}

if ($TargetUri -match "prod|production" -and -not $DropExisting) {
  Write-Warning "Target URI looks like production. Verify backup on a test database first."
}

$argsList = @("--uri=$TargetUri", "--gzip")
if ($DropExisting) { $argsList += "--drop" }
$argsList += $BackupDir

Write-Host "Restoring backup from $BackupDir ..."
mongorestore @argsList
if ($LASTEXITCODE -ne 0) {
  Write-Error "mongorestore failed with exit code $LASTEXITCODE"
  exit $LASTEXITCODE
}

Write-Host "Restore complete. Verify document counts before switching traffic."
