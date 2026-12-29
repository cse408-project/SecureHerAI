# Only the preview pages and project logo are uploaded to Expo Hosting.
param([string]$EasCommand)
$ErrorActionPreference = 'Stop'
function Invoke-LinksEas {
    if ($EasCommand) { & $EasCommand @args }
    else { npx.cmd --yes eas-cli@28.5.0 @args }
}
$env:EXPO_NO_DOTENV = '1'
$domain = 'secureherai-bd'
$web = 'https://secureher-2fa9bc392d.indonesiacentral.cloudapp.azure.com/'
$project = 'https://expo.dev/accounts/ans2003/projects/secureherai-app'
$folder = '.expo/links-' + [guid]::NewGuid().ToString('N')
Push-Location (Join-Path $PSScriptRoot '..\secureherai-app')
try {
    $app = (Get-Content app.json -Raw | ConvertFrom-Json).expo
    if ($app.extra.eas.projectId -ne '231c871a-afbb-4295-889e-ce1f4f6dab80') {
        throw 'Check the linked Expo project before publishing.'
    }
    $raw = Invoke-LinksEas build:list --platform android --build-profile preview --status finished --limit 1 --json --non-interactive
    if ($LASTEXITCODE) { throw 'Expo build lookup failed.' }
    $latest = @($raw -join "`n" | ConvertFrom-Json)[0]
    if (!$latest.artifacts.buildUrl -or $latest.status -ne 'FINISHED' -or
        $latest.buildProfile -ne 'preview' -or !$latest.expirationDate -or
        [DateTimeOffset]$latest.expirationDate -le [DateTimeOffset]::UtcNow) {
        throw 'No current preview APK. Build a preview before updating links.'
    }
    $android = "$project/builds/$([guid]$latest.id)"
    $utf8 = [Text.UTF8Encoding]::new($false)
    $output = New-Item -ItemType Directory -Path $folder -Force
    Copy-Item 'assets/images/secureherai_logo.png' (Join-Path $folder 'logo.png')
    foreach ($page in @('index', 'web', 'android')) {
        $target = if ($page -eq 'android') { $android } else { $web }
        $label = if ($page -eq 'android') { 'Install SecureHerAI for Android' } else { 'Open SecureHerAI' }
        $html = @"
<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=$target">
<title>$label</title><a href="$target">$label</a></html>
"@
        if ($page -ne 'android') {
            $html = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'preview.html')).Replace('__WEB__', $web)
        }
        [IO.File]::WriteAllText((Join-Path $output.FullName "$page.html"), $html, $utf8)
    }
    Invoke-LinksEas deploy --prod --non-interactive --dev-domain $domain --export-dir $folder
    if ($LASTEXITCODE) { throw 'Expo link publication failed.' }
    Write-Output "https://$domain.expo.app/ -> $web"
    Write-Output "https://$domain.expo.app/android -> $android"
} finally {
    if ($output) {
        foreach ($file in 'index.html','web.html','android.html','logo.png') {
            Remove-Item -LiteralPath (Join-Path $output.FullName $file) -ErrorAction SilentlyContinue
        }
        [IO.Directory]::Delete($output.FullName)
    }
    Pop-Location
}
