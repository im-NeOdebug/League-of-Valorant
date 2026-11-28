@echo off
cd /d "%~dp0"
start "LOV-Server" cmd /k ""C:\Users\Phu Le\AppData\Local\Python\pythoncore-3.15-64\python.exe" server.py"
timeout /t 2 /nobreak >nul
start "" http://localhost:8080
echo Dang mo duong dan Public Web HTTPS qua Cloudflare Tunnel...
"%~dp0bin\cloudflared.exe" tunnel --url http://127.0.0.1:8080 --no-autoupdate
pause
