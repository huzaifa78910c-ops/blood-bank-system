<#
  NFR-03 availability: keeps the Blood Bank server running.
  Starts `npm start` in the server folder and restarts it within 5 seconds
  whenever it stops (crash, uncaught error, killed process).
  Every start and stop is written to server\logs\supervisor.log and the
  server's own output to server\logs\server.log.

  Run by hand:      powershell -ExecutionPolicy Bypass -File ops\windows\run-server.ps1
  Run at startup:   ops\windows\install-tasks.ps1 registers it in Task Scheduler.
#>
$ErrorActionPreference = 'Continue'
$root   = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$server = Join-Path $root 'server'
$logs   = Join-Path $server 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$supLog = Join-Path $logs 'supervisor.log'
$srvLog = Join-Path $logs 'server.log'

function Write-Sup($msg) {
  $line = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $msg
  Add-Content -Path $supLog -Value $line
  Write-Host $line
}

$restarts = 0
while ($true) {
  Write-Sup "Starting server (restart #$restarts)"
  Push-Location $server
  # cmd /c lets npm.cmd run and appends both stdout and stderr to the log.
  cmd /c "npm start >> `"$srvLog`" 2>&1"
  $code = $LASTEXITCODE
  Pop-Location
  Write-Sup "Server stopped with exit code $code. Restarting in 5 seconds."
  $restarts++
  Start-Sleep -Seconds 5
}
