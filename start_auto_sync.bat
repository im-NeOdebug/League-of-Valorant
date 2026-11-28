@echo off
cd /d "%~dp0"
powershell -ExecutionPolicy Bypass -File "%~dp0auto_sync_git.ps1"
