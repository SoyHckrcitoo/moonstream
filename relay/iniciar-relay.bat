@echo off
chcp 65001 >nul
title MoonStream Relay
cd /d "%~dp0"
echo ============================================
echo  MoonStream Relay - directo a Twitch/Kick/YouTube
echo ============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: no tienes Node.js instalado.
  echo Instalalo gratis desde https://nodejs.org y vuelve a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo ERROR: no tienes ffmpeg instalado o no esta en el PATH.
  echo Instalalo gratis con este comando en una terminal:
  echo     winget install Gyan.FFmpeg
  echo O descargalo de https://ffmpeg.org/download.html
  echo Despues cierra y vuelve a abrir esta ventana.
  echo.
  pause
  exit /b 1
)
echo Todo listo. Deja esta ventana ABIERTA mientras emites.
echo Vuelve a MoonStream en el navegador y pulsa "Iniciar directo".
echo Para parar el relay: cierra esta ventana o pulsa Ctrl+C.
echo.
node relay.js
echo.
echo Relay parado.
pause
