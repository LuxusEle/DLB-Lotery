@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; function Test-TicketScanner { try { return ((Invoke-RestMethod -Uri 'http://127.0.0.1:43187/ready' -TimeoutSec 2).ticketScanner -eq 1) } catch { return $false } }; if(-not (Test-TicketScanner)) { if(-not (Test-Path -LiteralPath '.\public\index.html')){ node build.mjs; if($LASTEXITCODE -ne 0){throw 'Build failed'} }; $helper=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'scanner-server.mjs' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru; for($i=0;$i -lt 12;$i++){ Start-Sleep -Milliseconds 250; if(Test-TicketScanner){break}; if($helper.HasExited){break} } }; if(-not (Test-TicketScanner)){throw 'Ticket Scanner could not start'}; Start-Process 'http://127.0.0.1:43187/'"
if errorlevel 1 pause
endlocal
