@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\console-tunnel.ps1"
if errorlevel 1 pause
