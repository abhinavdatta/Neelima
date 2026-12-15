@echo off
rem Double-click wrapper: runs the Browser Bridge installer from scripts\.
rem This file must sit next to install-bridge.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-bridge.ps1" %*
echo.
echo (Window will stay open so you can read the result.)
pause
