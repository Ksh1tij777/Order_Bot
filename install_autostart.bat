@echo off
:: install_autostart.bat
:: Adds the server to Windows Startup so it launches silently every time you log in.
:: Run this ONCE as Administrator (right-click → Run as administrator).

title Order Replicator — Install Auto-Start
color 0E
echo.
echo  ====================================================
echo   Installing Order Replicator Server as Startup Item
echo  ====================================================
echo.

:: Path to this folder (wherever the script lives)
set "SCRIPT_DIR=%~dp0"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%STARTUP_DIR%\OrderReplicatorServer.vbs"

:: Create a VBScript that launches python server.py silently (no terminal window)
echo Set WshShell = CreateObject("WScript.Shell") > "%VBS_PATH%"
echo WshShell.CurrentDirectory = "%SCRIPT_DIR%" >> "%VBS_PATH%"
:: -B stops Python creating __pycache__ folders (which break the extension load)
echo WshShell.Run "python -B server.py", 0, False >> "%VBS_PATH%"

echo.
echo  Done! The relay server will now start automatically
echo  every time Windows logs in — no terminal window shown.
echo.
echo  Location: %VBS_PATH%
echo.
echo  To REMOVE auto-start later, delete that file or run
echo  uninstall_autostart.bat
echo.
pause
