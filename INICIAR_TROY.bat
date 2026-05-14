@echo off
title TR0Y Agent Server — Todos los Agentes
color 03
echo.
echo  ==============================================================
echo   TR0Y AGENT SERVER v3.0 — Iniciando...
echo   Agentes: Nova · Rex · Zara · Marco · Kai · El Arepero
echo  ==============================================================
echo.
cd /d "%~dp0"
echo  Abre tu navegador en: http://localhost:3001
echo  El Arepero standalone: http://localhost:3001/arepero
echo.
node troy_agent_server.js
pause
