@echo off
setlocal
if not "%~2"=="" goto usage
if "%~1"=="" goto status
for %%A in (status start stop) do if /i "%~1"=="%%A" (
    powershell.exe -NoProfile -File "%~dp0deploy\pilot.ps1" %%A
    exit /b
)
:usage
echo Usage: pilot.cmd [status ^| start ^| stop]
exit /b 2
:status
powershell.exe -NoProfile -File "%~dp0deploy\pilot.ps1" status
exit /b
