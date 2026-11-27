param([switch]$Stop,[switch]$NoBrowser)
$ErrorActionPreference='Stop'
$taskRoot=Split-Path -Parent $PSScriptRoot
$taskData=Join-Path $taskRoot 'data-local'
$taskPidFile=Join-Path $taskData 'console-tunnel.pid'
$taskUrl='http://127.0.0.1:3710'
function Test-Console {
    try { $taskHealth=Invoke-RestMethod "$taskUrl/health" -TimeoutSec 3; return $taskHealth.service -eq 'multilingual-console' } catch { return $false }
}
if($Stop){
    if(Test-Path -LiteralPath $taskPidFile){
        $taskSshId=[int](Get-Content -LiteralPath $taskPidFile)
        $taskProcess=Get-CimInstance Win32_Process -Filter "ProcessId = $taskSshId"
        if($taskProcess -and $taskProcess.Name -eq 'ssh.exe' -and $taskProcess.CommandLine -match 'gamestore-bot-console') {Stop-Process -Id $taskSshId}
        Remove-Item -LiteralPath $taskPidFile
    }
    Write-Output 'Console tunnel stopped.';exit
}
if(-not(Test-Console)){
    if(Get-NetTCPConnection -State Listen -LocalPort 3710 -ErrorAction SilentlyContinue){throw 'Local port 3710 belongs to another service. Nothing was stopped.'}
    New-Item -ItemType Directory -Path $taskData -Force | Out-Null
    $taskSsh=Start-Process ssh.exe -ArgumentList @('-N','-T','-o','BatchMode=yes','-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3','gamestore-bot-console') -WindowStyle Hidden -RedirectStandardError (Join-Path $taskData 'console-tunnel.log') -PassThru
    Set-Content -LiteralPath $taskPidFile -Value $taskSsh.Id
    for($attempt=0;$attempt -lt 15;$attempt++){if(Test-Console){break};Start-Sleep -Seconds 1}
    if(-not(Test-Console)){throw "Could not connect. Check data-local/console-tunnel.log. The launcher did not change other SSH sessions."}
}
Write-Output "Message Studio: $taskUrl"
Write-Output "Password file: $(Join-Path $taskData 'console-password.txt')"
if(-not $NoBrowser){Start-Process $taskUrl}
