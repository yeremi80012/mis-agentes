@echo off
title El Arepero Growth Agent
color 06
echo.
echo  ====================================================
echo   EL AREPERO GROWTH AGENT - Iniciando servidor...
echo  ====================================================
echo.
cd /d "%~dp0"
set PORT=3002
echo  Abre tu navegador en: http://localhost:3002
echo.
node el_arepero_server.js
pause
