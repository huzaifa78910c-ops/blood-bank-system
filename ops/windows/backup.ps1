<#
  NFR-06: daily database backup. Runs `npm run backup` (mysqldump, gzip,
  14-day retention) and appends the result to server\backups\backup.log.
  Task Scheduler runs it every day at 02:00 (see install-tasks.ps1).
  Set MYSQL_BIN_DIR in server\.env if mysqldump.exe is not found.
#>
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Push-Location (Join-Path $root 'server')
cmd /c "npm run backup"
$code = $LASTEXITCODE
Pop-Location
exit $code
