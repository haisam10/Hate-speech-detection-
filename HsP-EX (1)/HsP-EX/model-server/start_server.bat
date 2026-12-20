@echo off
title HsP-EX Model Server
cd /d "%~dp0"

rem ==========================================================
rem  HsP-EX one-click model server (BanglaBERT)
rem  Model folder: C:\Users\user\Downloads\New folder\bangla_BERT
rem  ASCII-only file on purpose: Bengali text breaks old cmd.exe
rem ==========================================================

set "MODEL_DIR=C:\Users\user\Downloads\New folder\bangla_BERT"

echo ==========================================================
echo   HsP-EX Model Server
echo ==========================================================

rem --- 1. find config.json (root or one level down) ---
set "CFG="
if exist "%MODEL_DIR%\config.json" set "CFG=%MODEL_DIR%\config.json"
if not defined CFG (
    for /r "%MODEL_DIR%" %%F in (config.json) do if not defined CFG set "CFG=%%F"
)
if not defined CFG (
    echo [ERROR] config.json not found anywhere under:
    echo         %MODEL_DIR%
    echo.
    echo Open that folder in Explorer. You must find a file
    echo named config.json. If it is inside a sub-folder,
    echo edit the MODEL_DIR line at the top of this .bat.
    echo.
    pause
    exit /b 1
)
for %%F in ("%CFG%") do set "MODEL_DIR=%%~dpF"
set "MODEL_DIR=%MODEL_DIR:~0,-1%"
echo [OK] Model folder : %MODEL_DIR%

rem --- 2. find Python (py launcher first, then python) ---
set "PYCMD="
py -3 --version >nul 2>&1
if not errorlevel 1 set "PYCMD=py -3"
if defined PYCMD goto :havepython
python --version >nul 2>&1
if not errorlevel 1 set "PYCMD=python"
if defined PYCMD goto :havepython
echo [ERROR] Python not found.
echo Install : https://www.python.org/downloads/
echo Installer tick "Add Python to PATH" before clicking Install.
pause
exit /b 1

:havepython
echo [OK] Python       : %PYCMD%

rem --- 3. dependencies (installs once on first run) ---
%PYCMD% -c "import torch, transformers" >nul 2>&1
if not errorlevel 1 goto :depsok
echo.
echo [..] First run: installing dependencies (several minutes)...
%PYCMD% -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] pip install failed. Run manually in this folder:
    echo         %PYCMD% -m pip install -r requirements.txt
    pause
    exit /b 1
)
:depsok
echo [OK] Dependencies ready
echo.
echo Starting server on http://127.0.0.1:8000
echo Keep this window open. Stop with Ctrl+C.
echo ----------------------------------------------------------
%PYCMD% server.py --model "%MODEL_DIR%" --threshold 0.55 --port 8000
echo.
pause
