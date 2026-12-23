<#
  NFR-03 monitoring: calls GET /api/health once and appends one line to
  server\logs\uptime.log:  <time> UP|DEGRADED|DOWN <milliseconds>
  Task Scheduler runs it every 5 minutes (see install-tasks.ps1).
  uptime-report.ps1 turns the log into an availability percentage.
#>
param([string]$Url = 'http://localhost:4000/api/health')
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$logs = Join-Path $root 'server\logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$sw = [Diagnostics.Stopwatch]::StartNew()
# Works in Windows PowerShell 5.1 and PowerShell 7: a 503 (database unreachable)
# throws with a Response attached, a refused connection throws without one.
try {
  $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 10 -ErrorAction Stop
  $state = if ($r.StatusCode -eq 200) { 'UP' } else { 'DEGRADED' }
} catch {
  $state = if ($_.Exception.Response) { 'DEGRADED' } else { 'DOWN' }
}
$line = '{0:yyyy-MM-dd HH:mm:ss} {1} {2}' -f (Get-Date), $state, $sw.ElapsedMilliseconds
Add-Content -Path (Join-Path $logs 'uptime.log') -Value $line
