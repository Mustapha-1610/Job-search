@echo off
rem Updates the code from GitHub and starts Job Finder from source (Windows).
rem Double-click this file. Needs Git and Node.js 22 installed.
cd /d "%~dp0"
echo Updating code...
rem npm may rewrite package-lock.json on Windows; drop that so the update never conflicts.
git checkout -- package-lock.json 2>nul
git pull --ff-only
if errorlevel 1 echo Could not update. Starting the version you already have.
echo Installing packages (fast when nothing changed)...
rem --ignore-scripts: better-sqlite3 ships ready-made Windows binaries, but npm
rem would still try to compile it, which needs Visual Studio. Electron's own
rem download step is then run by hand.
call npm install --no-audit --no-fund --ignore-scripts
if errorlevel 1 (
  echo npm install failed. See the message above.
  pause
  exit /b 1
)
node node_modules\electron\install.js
if errorlevel 1 (
  echo Could not download Electron. Check your internet connection.
  pause
  exit /b 1
)
echo Starting Job Finder...
call npm run dev
