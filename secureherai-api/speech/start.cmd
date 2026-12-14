@echo off
setlocal
cd /d "%~dp0"
curl.exe --silent --fail --max-time 2 http://127.0.0.1:8090/health >nul 2>&1
if not errorlevel 1 (
    echo The local speech worker is already running on port 8090.
    exit /b 0
)
set "PYTHON=.venv\Scripts\python.exe"
if not exist "%PYTHON%" if exist "..\target\speech-verification\Scripts\python.exe" set "PYTHON=..\target\speech-verification\Scripts\python.exe"
if not exist "%PYTHON%" (
    py -3.12 -m venv .venv
    if errorlevel 1 exit /b 1
)
for %%P in ("%PYTHON%") do set "PACKAGES=%%~dpP..\Lib\site-packages"
if not exist "%PACKAGES%\faster_whisper" (
    "%PYTHON%" -m pip install -r requirements.txt
    if errorlevel 1 exit /b 1
)
if not defined WHISPER_MODEL if not defined HF_HOME (
    for /d %%D in ("..\target\speech-model-cache\hub\models--Systran--faster-whisper-small\snapshots\*") do (
        if exist "%%D\model.bin" if exist "%%D\tokenizer.json" if exist "%%D\config.json" if exist "%%D\vocabulary.txt" set "WHISPER_MODEL=%%~fD"
    )
)
echo Loading the multilingual speech worker. Keep this terminal open for Voice SOS.
"%PYTHON%" -m uvicorn app:app --host 127.0.0.1 --port 8090 --no-access-log
