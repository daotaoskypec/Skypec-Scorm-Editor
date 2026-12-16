@echo off
setlocal
echo ======================================================
echo   SKYPEC SCORM Studio - Dong goi ung dung Windows EXE
echo ======================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai dat Node.js (>= 22.13). Vui long tai Node.js LTS tai https://nodejs.org
  pause
  exit /b 1
)

echo [1/3] Cai dat thu vien du an...
call npm install
if errorlevel 1 goto :fail

echo.
echo [2/3] Bien dich giao dien va may chu offline...
call npm run build:desktop
if errorlevel 1 goto :fail

echo.
echo [3/3] Tao file cai dat .exe trong thu muc release\ ...
call npx --yes -p electron@35.2.0 -p electron-builder@25.1.8 electron-builder --win --x64
if errorlevel 1 goto :fail

echo.
echo ======================================================
echo   HOAN THANH! Kiem tra file .exe trong thu muc release\
echo ======================================================
pause
exit /b 0

:fail
echo.
echo [THAT BAI] Qua trinh dong goi gap loi. Kiem tra thong bao phia tren.
pause
exit /b 1
