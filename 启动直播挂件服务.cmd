@echo off
cd /d "%~dp0"
title Gemini Cat Live Overlay Server (127.0.0.1:18765)
node tools\live-overlay-server.cjs
pause
