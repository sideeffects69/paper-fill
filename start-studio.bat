@echo off
setlocal EnableDelayedExpansion
title Local AI Blogging Studio Launcher
color 0B
cls

:: Always switch safely to the folder containing this .bat file
:: pushd + quoted "%~dp0" prevents errors with spaces or "&" in folder names
pushd "%~dp0"

echo ===============================================================================
echo   FOUND ^& FORWARD -- LOCAL AI BLOGGING ^& PUBLISHING STUDIO
echo ===============================================================================
echo.
echo [INFO] Studio Directory: !CD!
echo.

:: 1. Verify Node.js is installed
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is NOT installed or not in your Windows PATH!
    echo.
    echo Please download and install Node.js LTS from:
    echo   https://nodejs.org/
    echo.
    echo Keep "Add to PATH" checked during setup, then double-click this file again.
    goto :hold_open
)

for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_VER=%%v"
echo [OK] Node.js !NODE_VER! detected.
echo.

:: 2. Hand off to Node.js launcher (immune to cmd.exe "&" and path quoting bugs)
node "%~dp0scripts\launch-local.mjs"
if errorlevel 1 (
    echo.
    echo [ERROR] The studio launcher exited with an error.
    goto :hold_open
)

:hold_open
popd >nul 2>&1
echo.
echo ===============================================================================
echo   Local server stopped. Press any key to close this window...
echo ===============================================================================
pause >nul
endlocal
exit /b
