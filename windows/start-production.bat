@echo off
chcp 65001 >nul
setlocal EnableExtensions

cd /d "%~dp0.."

if not exist ".env" (
  echo [ERREUR] Fichier .env introuvable. Lancez d'abord windows\install-site1.bat.
  pause
  exit /b 1
)

set NODE_ENV=production

echo ========================================================
echo   SHEKINAH PHARMA - Serveur Production (Port 3000)
echo   Redemarrage automatique actif en cas d'arret imprevu
echo ========================================================

:loop
echo [%date% %time%] Demarrage du serveur SHEKINAH PHARMA...
node server.ts
set EXIT_CODE=%errorlevel%
echo [%date% %time%] Serveur arrete (code %EXIT_CODE%). Reprise dans 5 secondes...
timeout /t 5 /nobreak >nul
goto loop
