@echo off
:: ==================================================================
::  Order Replicator - ONE-CLICK SETUP
::  Run this ONCE. Right-click this file -> "Run as administrator".
::
::  It does everything needed:
::    1. Checks that Python is installed
::    2. Installs the required Python libraries
::    3. Makes the relay server start automatically & invisibly
::       every time you log in to Windows
::
::  After this finishes, you never need to open it again.
:: ==================================================================

title Order Replicator - Setup
color 0B

echo.
echo  ====================================================
echo    ORDER REPLICATOR - SETUP
echo  ====================================================
echo.

:: --- 1. Is Python installed? -------------------------------------
echo  [1/3] Checking for Python...
python --version >nul 2>&1
if errorlevel 1 (
  echo.
  echo  ***  Python is NOT installed on this computer.  ***
  echo.
  echo  Please install it first from:
  echo      https://www.python.org/downloads/
  echo  IMPORTANT: on the first install screen, TICK the box
  echo  that says "Add Python to PATH", then run this setup again.
  echo.
  pause
  exit /b 1
)
echo        Python found. Good.
echo.

:: --- 2. Install the Python libraries -----------------------------
echo  [2/3] Installing required libraries (flask, flask-cors)...
python -m pip install --quiet --upgrade flask flask-cors
if errorlevel 1 (
  echo.
  echo  ***  Could not install libraries. Check your internet connection.  ***
  echo.
  pause
  exit /b 1
)
echo        Libraries installed.
echo.

:: --- 3. Install silent auto-start on login -----------------------
echo  [3/3] Setting the server to start automatically on login...
set "SCRIPT_DIR=%~dp0"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%STARTUP_DIR%\OrderReplicatorServer.vbs"

echo Set WshShell = CreateObject("WScript.Shell") > "%VBS_PATH%"
echo WshShell.CurrentDirectory = "%SCRIPT_DIR%" >> "%VBS_PATH%"
:: -B stops Python creating __pycache__ folders (which break the extension load)
echo WshShell.Run "python -B server.py", 0, False >> "%VBS_PATH%"
echo        Auto-start installed.
echo.

:: --- Start it right now so no reboot is needed --------------------
echo  Starting the server now (invisible - no window will appear)...
start "" wscript "%VBS_PATH%"

echo.
echo  ====================================================
echo    ALL DONE!
echo  ====================================================
echo.
echo  The relay server is running now and will start by
echo  itself every time you turn on the computer.
echo  You do not need to do anything else.
echo.
echo  (To undo auto-start later, run uninstall_autostart.bat)
echo.
pause
