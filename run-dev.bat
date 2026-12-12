@echo off
rem Updates the code from GitHub and starts Job Finder from source (Windows).
rem Double-click this file. Needs Git and Node.js 22 installed.
cd /d "%~dp0"
echo Updating code...
git pull --ff-only
if errorlevel 1 echo Could not update. Starting the version you already have.
echo Installing packages (fast when nothing changed)...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo npm install failed. See the message above.
  pause
  exit /b 1
)
echo Starting Job Finder...
call npm run dev
