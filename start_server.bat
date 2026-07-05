@echo off
title Order Replicator Server
color 0A
echo.
echo  ================================================
echo   Order Replicator - Relay Server
echo   Keep this window open while trading.
echo   Close it when done for the day.
echo  ================================================
echo.
cd /d "%~dp0"
:: -B stops Python from creating __pycache__ folders (Chrome rejects the
:: extension if any folder here starts with "_").
python -B server.py
echo.
echo  Server stopped. Press any key to exit.
pause >nul
