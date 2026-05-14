@echo off
title Iniciar Troy + Arepero
color 0A
cd /d "%~dp0"

echo.
echo  =========================================================
echo   Iniciando TR0Y (3001) y El Arepero (3002)
echo  =========================================================
echo.

start "TR0Y Server" cmd /k "cd /d ""%~dp0"" && node troy_agent_server.js"
start "Arepero Server" cmd /k "cd /d ""%~dp0"" && set PORT=3002 && node el_arepero_server.js"

echo  TR0Y:    http://localhost:3001
echo  Arepero: http://localhost:3002
echo.
pause
