@echo off
chcp 65001 >nul
setlocal EnableExtensions

echo ========================================================
echo   SHEKINAH PHARMA - Installation Site 1 (Windows 10)
echo ========================================================
echo.

cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js n'est pas installe. Installez Node.js 22 LTS puis relancez ce script.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
echo [OK] Node.js detecte (version majeure : %NODE_MAJOR%)
if %NODE_MAJOR% LSS 22 (
  echo [ATTENTION] Node.js 22+ est recommande pour executer server.ts directement.
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo.
  echo [ACTION REQUISE] Le fichier .env a ete cree depuis .env.example.
  echo Ouvrez .env et renseignez : SQL_PASSWORD, ERP_ADMIN_PASSCODE et LOCAL_AUTH_SECRET.
  echo Puis relancez install-site1.bat.
  echo.
  pause
  exit /b 1
)

echo.
echo [1/4] Installation des dependances npm...
call npm install
if errorlevel 1 (
  echo [ERREUR] npm install a echoue.
  pause
  exit /b 1
)

echo.
echo [2/4] Mise a jour du schema PostgreSQL...
call npx drizzle-kit push --config=src/db/drizzle.config.ts --force
if errorlevel 1 (
  echo [ERREUR] Impossible de mettre a jour la base PostgreSQL.
  echo Verifiez que le service PostgreSQL est demarre et que .env contient les bons identifiants SQL_*.
  pause
  exit /b 1
)

echo.
echo [3/4] Compilation de l'interface de production (npm run build)...
call npm run build
if errorlevel 1 (
  echo [ERREUR] La compilation a echoue.
  pause
  exit /b 1
)

echo.
echo [4/4] Ouverture du port 3000 dans le pare-feu Windows (reseau prive)...
netsh advfirewall firewall show rule name="SHEKINAH PHARMA Port 3000" >nul 2>nul
if errorlevel 1 (
  netsh advfirewall firewall add rule name="SHEKINAH PHARMA Port 3000" dir=in action=allow protocol=TCP localport=3000 profile=private >nul 2>nul
  if errorlevel 1 (
    echo [INFO] Lancez ce script "En tant qu'administrateur" pour creer automatiquement la regle pare-feu TCP 3000.
  ) else (
    echo [OK] Regle pare-feu TCP 3000 ajoutee (reseau prive uniquement).
  )
) else (
  echo [OK] Regle pare-feu TCP 3000 deja presente.
)

echo.
echo ========================================================
echo   Installation terminee !
echo   Demarrez le serveur avec : windows\start-production.bat
echo   Puis ouvrez : http://localhost:3000
echo ========================================================
pause
