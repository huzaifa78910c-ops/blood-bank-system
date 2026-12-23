<#
  Registers three Windows Task Scheduler jobs for the Blood Bank system.
  Run once from an elevated PowerShell (Run as administrator):
      powershell -ExecutionPolicy Bypass -File ops\windows\install-tasks.ps1

    BloodBank-Server       at system startup: run-server.ps1 (auto-restart)   NFR-03
    BloodBank-HealthCheck  every 5 minutes:   health-check.ps1 (uptime log)   NFR-03
    BloodBank-Backup       daily at 02:00:    backup.ps1 (mysqldump + gzip)   NFR-06

  Remove them with:  .\install-tasks.ps1 -Uninstall
#>
param([switch]$Uninstall)
$names = 'BloodBank-Server', 'BloodBank-HealthCheck', 'BloodBank-Backup'
if ($Uninstall) {
  foreach ($n in $names) { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
  Write-Host 'Blood Bank scheduled tasks removed.'
  exit 0
}
$dir  = $PSScriptRoot
$user = "$env:USERDOMAIN\$env:USERNAME"
function New-PsAction($script) {
  New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $dir $script)`"" -WorkingDirectory $dir
}
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
$cred = Get-Credential -UserName $user -Message 'Windows password, so the tasks run even when you are signed out'

Register-ScheduledTask -TaskName 'BloodBank-Server' -Force -Action (New-PsAction 'run-server.ps1') `
  -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings `
  -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Highest | Out-Null

$every5 = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName 'BloodBank-HealthCheck' -Force -Action (New-PsAction 'health-check.ps1') `
  -Trigger $every5 -Settings $settings -User $cred.UserName -Password $cred.GetNetworkCredential().Password | Out-Null

Register-ScheduledTask -TaskName 'BloodBank-Backup' -Force -Action (New-PsAction 'backup.ps1') `
  -Trigger (New-ScheduledTaskTrigger -Daily -At '02:00') -Settings $settings `
  -User $cred.UserName -Password $cred.GetNetworkCredential().Password | Out-Null

Write-Host 'Registered: BloodBank-Server (at startup), BloodBank-HealthCheck (every 5 min), BloodBank-Backup (daily 02:00).'
Write-Host 'Start the server now with:  Start-ScheduledTask -TaskName BloodBank-Server'
