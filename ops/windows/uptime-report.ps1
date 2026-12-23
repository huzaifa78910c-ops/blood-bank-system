<#
  NFR-03 report: reads server\logs\uptime.log (written every 5 minutes by
  health-check.ps1) and prints availability for the last N days against the
  SRS target of 99.5%.  Usage:  .\uptime-report.ps1 -Days 30
#>
param([int]$Days = 30)
$log = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')) 'server\logs\uptime.log'
if (-not (Test-Path $log)) { Write-Host "No uptime log yet: $log"; exit 1 }
$since = (Get-Date).AddDays(-$Days)
$rows = Get-Content $log | ForEach-Object {
  $p = $_ -split ' '
  [pscustomobject]@{ Time = [datetime]"$($p[0]) $($p[1])"; State = $p[2] }
} | Where-Object { $_.Time -ge $since }
if (-not $rows) { Write-Host "No checks in the last $Days days."; exit 1 }
$total = @($rows).Count
$up    = @($rows | Where-Object State -eq 'UP').Count
$pct   = [math]::Round(100 * $up / $total, 3)
Write-Host "Checks in last $Days days: $total   UP: $up   DEGRADED: $(@($rows | Where-Object State -eq 'DEGRADED').Count)   DOWN: $(@($rows | Where-Object State -eq 'DOWN').Count)"
Write-Host ("Availability: {0}%  (target 99.5%: {1})" -f $pct, $(if ($pct -ge 99.5) { 'MET' } else { 'NOT MET' }))
