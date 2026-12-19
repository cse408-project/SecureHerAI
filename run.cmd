@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="--help" goto usage
set "mode=%~1"
if /i "%mode%"=="logs" goto logs
if not defined mode (
    choice /c WAB /m "SecureHerAI - [W]eb, [A]ndroid or [B]oth"
    if errorlevel 1 set "mode=web"
    if errorlevel 2 set "mode=android"
    if errorlevel 3 set "mode=both"
)
if /i not "%mode%"=="web" if /i not "%mode%"=="android" if /i not "%mode%"=="both" goto usage
set "voice=yes"
set "build="
shift
:options
if "%~1"=="" goto setup
if /i "%~1"=="--no-voice" (set "voice=") else if /i "%~1"=="--build" (set "build=yes") else goto usage
shift
goto options

:setup
if not defined JAVA_HOME if exist "%ProgramFiles%\Java\jdk-25\bin\javac.exe" set "JAVA_HOME=%ProgramFiles%\Java\jdk-25"
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"
set "EXPO_PUBLIC_API_BASE_URL=http://localhost:8080"
where node.exe >nul 2>&1 || (echo Install Node.js 24 first. & goto failed)
if /i not "%mode%"=="web" (
    adb get-state 2>nul | findstr /x "device" >nul || goto phone
    adb reverse tcp:8080 tcp:8080 || goto phone
    adb reverse tcp:8081 tcp:8081 || goto phone
)
if not exist secureherai-app\node_modules\.bin\expo.cmd (
    call npm.cmd ci --prefix secureherai-app || goto failed
)

if defined build if /i not "%mode%"=="web" (
    cd secureherai-app
    call node_modules\.bin\expo.cmd prebuild --platform android --no-install || goto failed
    cd ..
)

rem Metro workers keep the old transformer in memory after npm updates.
call :ready 8081 /status "packager-status:running" && (
    powershell.exe -NoProfile -Command "$listener = Get-NetTCPConnection -LocalPort 8081 -State Listen | Select-Object -First 1; if ($listener -and (Get-Process -Id $listener.OwningProcess).StartTime -lt (Get-Item 'secureherai-app/package-lock.json').LastWriteTime) { exit 1 }"
    if errorlevel 1 (
        echo Dependencies changed. Press Ctrl+C in the old Metro terminal, then run this command again.
        goto failed
    )
)

call :launch API 8080 /api/isOk "SecureHerAI API" secureherai-api "mvnw.cmd spring-boot:run -Dspring-boot.run.profiles=local" || goto failed
call :launch Metro 8081 /status "packager-status:running" secureherai-app "node_modules\.bin\expo.cmd start --dev-client --localhost --port 8081" || goto failed
if defined voice call :launch Voice 8090 /health "supportedLanguageHints" secureherai-api\speech ".\start.cmd"
call :wait API 8080 /api/isOk "SecureHerAI API" || goto failed
call :wait Metro 8081 /status "packager-status:running" || goto failed
if /i not "%mode%"=="android" start "" "http://localhost:8081"
if /i "%mode%"=="web" exit /b 0

cd secureherai-app
adb shell pm path com.cse408project.secureheraiapp | findstr /b "package:" >nul || set "build=yes"
if defined build (
    if not defined GRADLE_OPTS set "GRADLE_OPTS=-Dorg.gradle.workers.max=2 -Dorg.gradle.parallel=false"
    call npm.cmd run android -- --no-bundler || goto failed
) else (
    adb shell am start -a android.intent.action.VIEW -d "secureheraiapp://?__expo_url=http%%3A%%2F%%2Flocalhost%%3A8081" -p com.cse408project.secureheraiapp || goto failed
)
exit /b 0

:launch
call :ready %2 %3 %4 && (echo Reusing %1 on %2. & exit /b 0)
netstat -ano -p TCP | findstr /r /c:":%2 .*LISTENING" >nul && (
    echo Port %2 is busy. Check the %1 server before retrying.
    exit /b 1
)
echo Starting %1 on %2. Keep its window open.
start "SecureHerAI %1" /d "%CD%\%5" cmd.exe /d /k %~6 || exit /b 1
exit /b 0

:wait
for /l %%i in (1,1,120) do (
    call :ready %2 %3 %4 && exit /b 0
    timeout /t 2 /nobreak >nul
)
echo %1 did not start. Check its window for errors.
exit /b 1

:ready
curl.exe --noproxy "*" -fs --max-time 2 "http://127.0.0.1:%1%2" | findstr /l /c:"%~3" >nul
exit /b %errorlevel%

:logs
node secureherai-app\scripts\android-diagnostics.cjs
exit /b %errorlevel%

:phone
echo Connect one unlocked phone, enable USB debugging and accept the prompt. See TEST_GUIDE.md.
:failed
pause
exit /b 1

:usage
echo   run.cmd logs   Check Android connectivity and recent sign-in errors
echo Usage: run.cmd [web^|android^|both] [--no-voice] [--build]
echo   --no-voice   Skip starting the speech worker
echo   --build      Sync native configuration, rebuild and install the Android app
if /i "%~1"=="--help" exit /b 0
exit /b 1
