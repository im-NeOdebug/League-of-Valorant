@echo off
cd /d "%~dp0"
start "" http://localhost:8080
"C:\Users\Phu Le\AppData\Local\Python\pythoncore-3.15-64\python.exe" server.py
pause
