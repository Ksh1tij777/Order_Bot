@echo off
title Order Replicator — Remove Auto-Start
color 0C
set "VBS_PATH=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\OrderReplicatorServer.vbs"

if exist "%VBS_PATH%" (
  del "%VBS_PATH%"
  echo  Auto-start removed. Server will no longer start on login.
) else (
  echo  Auto-start entry not found — nothing to remove.
)
echo.
pause
