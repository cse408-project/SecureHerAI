# Run from a fresh PowerShell process. Only the committed app subtree goes to Expo.
[CmdletBinding()]
param([switch]$PrepareOnly, [string]$EasCommand)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$revision = git -C $root rev-parse --verify HEAD
if ($LASTEXITCODE) { throw 'Cannot identify the client revision.' }
$deps = Join-Path $root 'secureherai-app\node_modules'
if (-not (Test-Path -LiteralPath (Join-Path $deps 'expo\package.json'))) {
    throw 'Run npm ci inside secureherai-app first.'
}
$stage = Join-Path ([IO.Path]::GetTempPath()) ("secureher-android-" + [guid]::NewGuid().ToString('N'))
$client = Join-Path $stage 'client'
New-Item -ItemType Directory -Path $client | Out-Null
$archive = Join-Path $stage 'app.tar'
git -C $root archive --format=tar --output=$archive "${revision}:secureherai-app"
if ($LASTEXITCODE) { throw 'Could not isolate the app source.' }
tar.exe -xf $archive -C $client
if ($LASTEXITCODE) { throw 'Could not extract the app source.' }
$private = Get-ChildItem -LiteralPath $client -Recurse -Force -File | Where-Object {
    ($_.Name -like '.env*' -and $_.Name -ne '.env.example') -or
    $_.Name -match 'adminsdk|google-services\.json|credentials\.json|\.(pem|p12|jks|keystore|key)$'
}
if ($private) { throw 'A private configuration file was found in the app export.' }
# Expo resolves config plugins through the parent. The Git root excludes this junction.
New-Item -ItemType Junction -Path (Join-Path $stage 'node_modules') -Target $deps | Out-Null
Push-Location $client
try {
    git init -q
    if ($LASTEXITCODE) { throw 'Could not isolate Git history.' }
    git -c core.autocrlf=false add -f -- .
    if ($LASTEXITCODE) { throw 'Could not stage client files.' }
    git -c user.name=SecureHerAI -c user.email=build@localhost commit -qm "Preview of $revision"
    if ($LASTEXITCODE) { throw 'Could not create the isolated client snapshot.' }
    Write-Output "Prepared Android client $revision in $client"
    if ($PrepareOnly) { return }
    $env:EXPO_NO_DOTENV = '1'
    $env:EAS_SKIP_AUTO_FINGERPRINT = '1'
    $buildArgs = @('build','--platform','android','--profile','preview','--non-interactive','--message',"Preview of $revision")
    if ($EasCommand) { & $EasCommand @buildArgs }
    else { npx.cmd --yes eas-cli@28.5.0 @buildArgs }
    if ($LASTEXITCODE) { throw 'Expo preview build failed.' }
} finally {
    Pop-Location
}
& (Join-Path $PSScriptRoot 'publish-links.ps1') -EasCommand $EasCommand
