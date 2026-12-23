@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0.."

if not exist ".env" (
  echo [ERREUR] Fichier .env introuvable.
  exit /b 1
)

for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
  set "KEY=%%A"
  if not "!KEY!"=="" if not "!KEY:~0,1!"=="#" (
    set "VAL=%%~B"
    set "!KEY!=!VAL!"
  )
)

if "%SQL_HOST%"=="" set "SQL_HOST=localhost"
if "%SQL_USER%"=="" set "SQL_USER=postgres"
if "%SQL_DB_NAME%"=="" set "SQL_DB_NAME=shekinah_pharma"

where pg_dump >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] pg_dump introuvable dans le PATH. Ajoutez le dossier bin de PostgreSQL (ex: C:\Program Files\PostgreSQL\16\bin).
  pause
  exit /b 1
)

if not exist "backups" mkdir "backups"

for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HHmm"') do set "STAMP=%%I"
if "%STAMP%"=="" set "STAMP=manual"
set "OUTFILE=backups\shekinah_%SQL_DB_NAME%_%STAMP%.sql"

set "PGPASSWORD=%SQL_PASSWORD%"
echo [%date% %time%] Sauvegarde PostgreSQL vers %OUTFILE%...
pg_dump -h "%SQL_HOST%" -U "%SQL_USER%" -d "%SQL_DB_NAME%" -F p -f "%OUTFILE%"
set "ERR=%errorlevel%"
set "PGPASSWORD="

if not "%ERR%"=="0" (
  echo [ERREUR] La sauvegarde a echoue (code %ERR%).
  exit /b %ERR%
)

echo [OK] Sauvegarde terminee : %OUTFILE%

REM Suppression des sauvegardes locales de plus de 30 jours
forfiles /p "backups" /m "*.sql" /d -30 /c "cmd /c del /f /q @path" >nul 2>nul
echo [OK] Nettoyage des sauvegardes de plus de 30 jours effectue.
