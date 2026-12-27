# Deploy SecureHerAI with Azure for Students

**One Azure VM runs the Spring Boot API and serves the Expo website.** Testers use an ordinary HTTPS link over Wi-Fi or mobile data. Expo EAS Build creates the installable Android APK. Keep Supabase and Firebase. The pilot needs no VPN client, separate web host or purchased domain.

## Start a test day

The existing VM is `secureher-pilot` in `rg-secureher-pilot`. Use PowerShell from the repository root with Azure for Students selected. The VM has no scheduled startup.

| Command | Effect |
| --- | --- |
| `.\pilot.cmd start` | Check the shutdown schedule and start the VM for the rest of today. |
| `.\pilot.cmd status` | Check the VM power state and shutdown configuration. |
| `.\pilot.cmd stop` | Deallocate early when everyone has finished testing. |

**Testing ends at midnight Bangladesh time.** A start at 4 pm gives about eight hours. Azure runs the shutdown even when the laptop is off. Allow a few minutes for deallocation. The helper avoids new starts in the last 30 minutes of the day. Finish drills before the cutoff. The hosted site, API and online alert delivery are unavailable while the VM is off. A running VM alone does not establish app readiness. Check [HTTPS and API health](#5-enable-https-and-check-access) after deploying.

Alternatively use **Azure portal → Virtual machines → secureher-pilot → Start** or **Stop**. Look for **Stopped (deallocated)**. Disk and IPv4 charges continue. If your network changes, update the SSH and HTTPS source addresses in the NSG before connecting. Keep the operator key in `$HOME\.ssh\secureher-pilot.pem` private.

### Resume the existing installation

Skip VM creation for the existing pilot. The Ubuntu host has Java 21, Caddy, a service account and the two configuration files in steps 4 and 5. Application services were left disabled pending release. To retrieve the hostname and use the pinned SSH host key from the setup laptop, run the following after starting the VM.

```powershell
$dnsName = az network public-ip show -g rg-secureher-pilot -n secureher-pilot-ip --query dnsSettings.fqdn -o tsv
if ($LASTEXITCODE -or !$dnsName) { throw 'Could not get the pilot hostname' }
$origin = "https://$dnsName"
$remote = "azureuser@$dnsName"
$key = "$HOME\.ssh\secureher-pilot.pem"
ssh -o "UserKnownHostsFile=$HOME\.ssh\secureher-pilot.hosts" -o StrictHostKeyChecking=yes -i $key $remote
```

Continue with [API and Firebase configuration](#3-configure-the-api-and-firebase), release artifacts and service activation. Keep other API instances stopped during the live cutover. Do not repeat the initial user and directory creation commands.

## Minimum setup for assisted deployment

Student verification is complete. The following steps let an operator automate the Azure setup from your Windows laptop. They create no billable infrastructure.

1. Open [Azure subscriptions](https://portal.azure.com/#view/Microsoft_Azure_Billing/SubscriptionsBlade). Confirm **Azure for Students** is enabled and check the remaining credit and expiry date. If the subscription is missing, check the directory and finish activation in the [Education Hub](https://portal.azure.com/#view/Microsoft_Azure_Education/EducationMenuBlade/~/overview).
2. Install the [Azure CLI](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli-windows) if `az` is unavailable.

   ```powershell
   winget install --exact --id Microsoft.AzureCLI
   ```

3. Open a new PowerShell window. Complete [Azure sign-in](https://learn.microsoft.com/en-us/cli/azure/authenticate-azure-cli-interactively) and choose the student subscription. Check the name and state locally.

   ```powershell
   az login --output none
   az account show --query "{name:name,state:state}" --output table
   ```

   If you selected the wrong subscription, run `az account set --subscription "Azure for Students"` if that is its exact name, then repeat the check. If the interactive flow fails, try `az login --use-device-code --output none`.
4. For Android, sign in with `npx.cmd eas-cli@latest login`. Keep Firebase Console available for the hostname and signing fingerprint. Never send passwords, login codes, token output or private keys through chat.

**Stop here for assisted setup.** Confirm the region and cost estimate before provisioning. The rest is the operator's runbook. Skip the portal creation steps if automation already created the VM.

### Check the pilot cost

From the repository root, run this read-only check for Indonesia Central. It checks the selected subscription, providers, VM listing and vCPU quotas, then retrieves [Azure retail rates](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices). Change the hours to estimate a different test schedule.

```powershell
powershell.exe -NoProfile -File .\deploy\check-azure.ps1 -MonthlyHours 120
```

The estimate uses a Linux `Standard_B2als_v2` VM, a 32 GiB Standard SSD and a static public IPv4 address. It assumes the disk and IP stay allocated all month. Check the [student credit balance](https://www.microsoftazuresponsorships.com/Balance) separately. The script returns a nonzero exit code if registration or quota is missing or unconfirmed. Register Microsoft.Compute, Microsoft.Network and Microsoft.Logic under **Subscriptions → Resource providers** if needed, then repeat the check. A missing quota result does not establish that the quota is zero.

| Goal | Steps |
| --- | --- |
| Budget, access and server | [1. Prepare](#1-prepare-the-pilot) → [2. Azure VM](#2-create-the-azure-vm) |
| Website and API | [3. Configuration](#3-configure-the-api-and-firebase) → [4. Build](#4-build-and-install-the-pilot) → [5. HTTPS](#5-enable-https-and-check-access) |
| Phone installation and ongoing costs | [6. Android](#6-build-and-install-the-android-apk) → [7. Operations](#7-control-costs-and-keep-the-pilot-running) |
| Alternatives and automation | [8. Other web hosts](#8-if-you-prefer-vercel-or-expo-hosting) → [9. Automation](#9-what-is-automatic-and-what-requires-you) |
| Delivery and detection timing | [10. Field trials](#10-verify-the-trial-and-measure-delays) |

## What goes where

| Repository component | Host and purpose |
| --- | --- |
| `secureherai-app/` on Android | [EAS Build](https://docs.expo.dev/build-reference/apk/) compiles and signs the native app. The installed preview APK runs without Expo Go, Metro, USB or a development computer. It needs network access to the API for online features. |
| `secureherai-app/` on web | `npm run build:web` exports Expo Router pages to `dist/`. A static file server, [Expo Hosting](https://docs.expo.dev/deploy/web/) or Vercel can serve them. |
| `secureherai-api/` | Run one persistent Java 21 process. It handles Firebase sessions, the STOMP WebSocket, delivery jobs, evidence, database migrations and scheduled work. Its message broker runs in memory. Keep one instance during the pilot. |
| Supabase | Keep the existing project, schema and private media and document buckets. No second PostgreSQL installation or Docker is required. |
| Optional services | The trained Safety Mode phrase and motion detectors run on the phone. Optional server transcription, Gemini document extraction and CPU OCR have separate settings. |

**Why one address matters.** The browser uses an HTTP-only [SameSite=Lax cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#samesitesamesite-value). Unrelated domains such as a `vercel.app` site and an `onrender.com` API can break authenticated browser requests. CORS alone cannot fix a missing cookie. The client also connects directly to `/ws/emergency`. A single HTTPS address covers both.

## 1. Prepare the pilot

1. Check [Azure for Students](https://azure.microsoft.com/en-us/free/students/) credit and set a budget. The VM, disk and public IP can consume credit. Keep the spending limit in place. Confirm Expo build quotas and possible SIM charges separately.
2. Back up the Supabase schema and private objects separately. Preserve the existing `EMERGENCY_NID_KEY`, signing secrets and bucket names. Check for historical local files in the API media directory before moving hosts. A new server will not have those files automatically. See the [Supabase backup guide](https://supabase.com/docs/guides/platform/backups).
3. Pick a tested Git revision. An uncommitted change on your computer is absent from a remote Git build. Record the revision with `git rev-parse --short HEAD` and review `git status --short`. Keep real credentials, recordings, database dumps and signing keys out of Git.
4. Keep the generated reports and accounts for this pilot. Generated incidents influence real zone warnings. Explain this to participants and exclude generated observations from research on real incidents. Keep the standalone demo flag off in the deployed build.
5. Stop the previous Spring instance before starting a second copy against the same database. This avoids competing schedulers and users connected to different in-memory brokers. Switch during a maintenance window with no active trials.
6. Invite only consenting testers. The normal API can send real notifications, texts and email. Check existing on-duty responders and nearby participants. Network restrictions do not stop outgoing delivery to existing accounts. Use the [standalone simulation](demo/README.md) if recipients cannot be isolated.

## 2. Create the Azure VM

Use the [Azure Linux VM quickstart](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/quick-create-portal) with these pilot settings.

1. In the [Azure portal](https://portal.azure.com/), choose **Virtual machines → Create → Azure virtual machine**. Choose the verified student subscription and a dedicated resource group, for example `rg-secureher-pilot`. Use a region permitted by your subscription. Consider latency to Bangladesh and the existing Supabase region. If a policy blocks a region, use a permitted region.
2. Choose **Ubuntu Server 24.04 LTS, x64**. For a small pilot, try a burstable size with 2 vCPUs and 4 GiB RAM, such as `Standard_B2als_v2` if offered. This is a starting estimate. Check the actual size, quota, disk, public IP and monthly cost before creating anything. Build the app and JAR off the VM. Keep the optional speech worker off initially.
3. Choose username `azureuser` and **SSH public key**. Upload your public key or generate a new pair in Azure and download the private key once. Store it securely on Windows. The commands below assume `$HOME\.ssh\secureher-pilot.pem`. Use the actual file path if different.
4. Create a Standard static public IPv4 address and a network security group (NSG). Choose **None** under public inbound ports, then add the following [inbound rules](https://learn.microsoft.com/en-us/azure/virtual-network/network-security-groups-overview) to the effective NSG. Check subnet and NIC rules if both exist. Leave the default inbound deny in place. Check the guest firewall too.

   | Priority | TCP destination | Allowed source | Purpose |
   | --- | --- | --- | --- |
   | 100 | 22 | Operator's public IPv4 address with `/32` | SSH and file transfer |
   | 110 | 80 | Internet | Caddy HTTP certificate validation and HTTPS redirects only |
   | 120 | 443 | Operator and approved tester networks, including trusted-contact link recipients | HTTPS and secure WebSockets |

   Keep 8080, 8090 and the database off public inbound rules. For the first test use a controlled Wi-Fi network. A phone's mobile data address can change after reconnecting and can be shared with unrelated subscribers. Update the approved source before the test if needed. IP rules limit network access and cannot identify a tester. For unrestricted roaming, enforce an invited-account policy on the API and review sign-up and trusted-link access before widening 443. A Firebase authorized domain alone does not restrict which people can register.

5. After creating the VM, open **Public IP address → Configuration → DNS name label**. Choose a unique label and save. Copy the exact [fully qualified Azure DNS name](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses#domain-name-label), including any generated hash. Keep that public IP resource while the pilot is running.
6. In PowerShell at the repository root, set these variables. Replace the example hostname and key path. Keep this window open for the Windows steps. Confirm that DNS resolves to the VM IP and verify the SSH host fingerprint before accepting it.

   ```powershell
   $dnsName = 'YOUR-LABEL.REGION.cloudapp.azure.com'
   $origin = "https://$dnsName"
   $remote = "azureuser@$dnsName"
   $key = "$HOME\.ssh\secureher-pilot.pem"
   Resolve-DnsName $dnsName -Type A
   ssh -i $key $remote
   ```

Use the exact origin without a trailing slash or `/api` path for **both** `WEB_ORIGIN` and `EXPO_PUBLIC_API_BASE_URL`. Change the host only if you can update Firebase, export the site again and rebuild the APK.

## 3. Configure the API and Firebase

Use [the API template](secureherai-api/.env.example) as a checklist. Preserve working private values. These names are server-side only.

| Settings | What you need |
| --- | --- |
| `WEB_ORIGIN` | Exact HTTPS website origin from step 2. Used for CORS, WebSocket origins and email links. |
| `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `DB_SCHEMA` | Supabase **Connect → Session pooler**, port 5432 and existing schema, normally `secureher`. Preserve SSL verification. Use `DB_SSL_MODE=verify-full` and `DB_SSL_ROOT_CERT` pointing to the readable Supabase CA. If TLS options are in the JDBC URL, update those paths too. |
| `JWT_SECRET`, `EMERGENCY_NID_KEY` | Preserve existing secrets privately. Replacing the NID encryption key can make existing IDs unreadable. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Absolute host path to the private Firebase Admin credential for the same project. Used for identity verification and Android FCM. Keep `LOCAL_EMAIL_CODE_AUTH_ENABLED=false`. |
| `MEDIA_S3_ENDPOINT`, `MEDIA_S3_REGION`, `MEDIA_S3_ACCESS_KEY`, `MEDIA_S3_SECRET_KEY`, `MEDIA_S3_BUCKET`, `MEDIA_S3_DOCUMENT_BUCKET` | Copy the current Supabase Storage S3 settings and verify both buckets are private. Check an old attachment after moving. Preserve any required `MEDIA_LEGACY_BACKEND` and `MEDIA_DIRECTORY` configuration. |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM`, `MAIL_AUTH`, `MAIL_STARTTLS`, `MAIL_SSL` | Check the provider's authenticated submission settings. [Azure recommends SMTP relay on port 587](https://learn.microsoft.com/en-us/azure/virtual-network/troubleshoot-outbound-smtp-connectivity). Verify from the VM. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Keep the existing pair for browser push. Use a valid contact subject. Register again on the new website origin. Android uses FCM separately. |
| `SOS_SMS_ANDROID_RELAY_ENABLED=true`, `NEARBY_NOTICES_ENABLED=true` | Enable only for the agreed drill. Check the configured radius and recipient cap. Nearby notices require PostGIS and participant opt-ins. SIM SMS also needs step 6. |
| `MAP_SEARCH_PROVIDER`, `MAP_SEARCH_URL`, `MAP_ROUTE_URL` | Use a matching search provider and a Valhalla-compatible route endpoint. Use services that permit your workload. Check all three modes. The in-app map uses MapLibre and OpenFreeMap. Google Maps keys are optional. |
| `SPEECH_ENABLED=false` | Suitable when testing only trained on-device detection. For optional server transcription, start the worker privately and set `SPEECH_ENABLED=true` and `SPEECH_URL` to its reachable internal address. |
| `LOCAL_OCR_ENABLED`, `LOCAL_OCR_DIRECTORY`, `GEMINI_API_KEY`, `GEMINI_DOCUMENT_MODEL`, `GEMINI_DOCUMENT_DAILY_LIMIT` | CPU OCR needs Node 24, `ocr/read.cjs` and `npm ci --prefix ocr` on the API host. Use fictional documents with unpaid Gemini under [Google's terms](https://ai.google.dev/gemini-api/terms). Set the daily limit to zero to disable cloud document processing. Keep the key off the client. |

In **Firebase Console → Authentication → Settings → Authorized domains**, add the exact website hostname without the scheme. Check Google and email/password providers. For [web Google sign-in](https://firebase.google.com/docs/auth/web/google-signin), verify the OAuth web client and authorize the web origin where required. The Firebase handler normally uses `https://<EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN>/__/auth/handler`. Keep the configured Firebase auth domain. The current app uses Firebase popup authentication and an ID-token exchange. The old Spring Google callback and client secret are unused.

## 4. Build and install the pilot

### On the VM

Install [Caddy using the official Ubuntu package instructions](https://caddyserver.com/docs/install#debian-ubuntu-raspbian). On a fresh dedicated VM run the following once. Spring listens on loopback behind Caddy.

```bash
sudo apt update
sudo apt install -y openjdk-21-jre-headless
sudo useradd --system --home-dir /opt/secureher --shell /usr/sbin/nologin secureher
sudo install -d -m 755 /opt/secureher /srv/secureher
sudo install -d -m 750 -o root -g secureher /etc/secureher
sudo install -d -m 750 -o secureher -g secureher /var/lib/secureher
mkdir -m 700 ~/pilot-upload
exit
```

### On Windows

In the same PowerShell window from step 2, use Node 24 and JDK 21 or the project's compatible JDK 25. Expo loads your local public Firebase settings. Check that `$origin` matches Firebase before building. These commands assume a first install with an empty staging directory. Use a fresh release directory for later updates.

```powershell
if (!$origin -or !$remote -or !(Test-Path -LiteralPath $key)) { throw 'Complete step 2 first' }
$env:EXPO_PUBLIC_API_BASE_URL = $origin
$env:EXPO_PUBLIC_DHAKA_DEMO = '0'
Push-Location secureherai-app
try {
    npm.cmd ci
    if ($LASTEXITCODE) { throw 'Dependency installation failed' }
    npm.cmd run build:web
    if ($LASTEXITCODE) { throw 'Web export failed' }
    Get-Item dist\index.html, dist\sos.html, dist\secureher-push.js -ErrorAction Stop
    scp -i $key -r dist "${remote}:pilot-upload/web"
    if ($LASTEXITCODE) { throw 'Website upload failed' }
} finally { Pop-Location }

Push-Location secureherai-api
try {
    .\mvnw.cmd -B clean package
    if ($LASTEXITCODE) { throw 'API build failed' }
    $jar = Get-Item target\secureherai-api-*.jar -ErrorAction Stop
    scp -i $key $jar.FullName "${remote}:pilot-upload/api.jar"
    if ($LASTEXITCODE) { throw 'API upload failed' }
} finally { Pop-Location }
ssh -i $key $remote
```

### On the VM

1. Install the artifacts. Copy only the contents of the web export into the web root. Leave credentials outside that directory.

   ```bash
   sudo install -m 644 ~/pilot-upload/api.jar /opt/secureher/api.jar
   sudo cp -R ~/pilot-upload/web/. /srv/secureher/
   sudo chmod -R a+rX /srv/secureher
   sudo touch /etc/secureher/api.env
   sudo chmod 600 /etc/secureher/api.env
   sudoedit /etc/secureher/api.env
   ```

2. Set the real server variables from step 3 in `/etc/secureher/api.env` with `sudoedit`. Use one `NAME=value` per line, no `export`, and quote values per [systemd environment rules](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#EnvironmentFile=). Use absolute Linux paths for the CA and Firebase Admin file. Make the environment file root-only and the two credential files readable by group `secureher`. Set these additional values, substituting your VM origin.

   ```dotenv
   SERVER_ADDRESS=127.0.0.1
   SERVER_PORT=8080
   WEB_ORIGIN=https://YOUR-LABEL.REGION.cloudapp.azure.com
   FIREBASE_SERVICE_ACCOUNT_PATH=/etc/secureher/firebase-adminsdk.json
   DB_SSL_ROOT_CERT=/etc/secureher/supabase-ca.crt
   MEDIA_DIRECTORY=/var/lib/secureher/media
   LOCAL_EMAIL_CODE_AUTH_ENABLED=false
   SPEECH_ENABLED=false
   LOCAL_OCR_ENABLED=false
   ```

   Only the Spring **local** profile loads the repository's dotenv files. Keep that profile off on the VM. To restore CPU OCR, install Node 24, copy `secureherai-api/ocr/` without `node_modules`, run `npm ci` there as an unprivileged user, set `LOCAL_OCR_DIRECTORY` to its absolute path and enable OCR. Confirm the service can launch Node and read the language data.

   Copy the Firebase Admin file and CA through SSH or SFTP into the private upload directory. Use the filenames below in the private directory. Install them with the following permissions, then remove the temporary copies once verified.

   ```bash
   sudo install -o root -g secureher -m 640 ~/pilot-upload/firebase-adminsdk.json /etc/secureher/firebase-adminsdk.json
   sudo install -o root -g secureher -m 640 ~/pilot-upload/supabase-ca.crt /etc/secureher/supabase-ca.crt
   ```

3. Create `/etc/systemd/system/secureher.service` with `sudoedit`.

   ```ini
   [Unit]
   Description=SecureHerAI pilot API
   After=network-online.target
   Wants=network-online.target

   [Service]
   User=secureher
   WorkingDirectory=/opt/secureher
   EnvironmentFile=/etc/secureher/api.env
   ExecStart=/usr/bin/java -jar /opt/secureher/api.jar
   Restart=on-failure
   RestartSec=10
   UMask=0077

   [Install]
   WantedBy=multi-user.target
   ```

## 5. Enable HTTPS and check access

On the VM, edit `/etc/caddy/Caddyfile` with `sudoedit`. Replace the default site on this dedicated machine. Put the **actual DNS hostname** on the first line. [Caddy's automatic HTTPS](https://caddyserver.com/docs/automatic-https#http-challenge) uses port 80 for certificate issuance and renewal here. The [TLS configuration](https://caddyserver.com/docs/caddyfile/directives/tls) disables validation over 443 because pilot HTTPS traffic is restricted.

```caddyfile
YOUR-LABEL.REGION.cloudapp.azure.com {
    tls {
        issuer acme {
            disable_tlsalpn_challenge
        }
    }

    @backend path /api/* /ws/emergency
    handle @backend {
        reverse_proxy 127.0.0.1:8080
    }
    handle {
        root * /srv/secureher
        try_files {path}.html {path} {path}/index.html =404
        file_server
    }
}
```

The [reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) preserves the API path and handles WebSocket upgrades. [Static routing](https://caddyserver.com/docs/caddyfile/directives/try_files) handles direct visits to exported pages.

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl enable --now secureher
sudo systemctl enable --now caddy
sudo systemctl reload caddy
sudo systemctl status secureher caddy --no-pager
```

Stop on any failed command. Allow Flyway, Spring and certificate issuance to finish. Run `curl --fail http://127.0.0.1:8080/api/isOk` on the VM. Check `sudo journalctl -u secureher -u caddy -n 60` privately if startup fails. Type `exit` to return to PowerShell.

```powershell
Invoke-RestMethod "$origin/api/isOk"
foreach ($path in '/', '/sos', '/reports/details', '/secureher-push.js') {
    (Invoke-WebRequest "$origin$path" -UseBasicParsing).StatusCode
}
```

Expect `healthy` and HTTP 200 for each static path. This health endpoint checks the process only. Sign in, refresh a protected page, read an existing report and open a private test attachment. In the browser's Network panel confirm a successful WebSocket upgrade on `/ws/emergency`. Check that the session cookie is Secure and HTTP-only.

On an allowed phone, open the HTTPS URL in a browser before installing the APK. Check that HTTPS is unreachable from an excluded network. A timeout after switching from Wi-Fi to mobile data can mean the network rule needs updating. A certificate error needs a DNS or Caddy fix. Never bypass certificate checks in the app.

## 6. Build and install the Android APK

Use [the existing preview profile](secureherai-app/eas.json). It creates an internal APK. The development profile uses Metro. The production profile also currently builds an APK, so revisit app bundles before a Play Store release.

1. Create or sign in to your Expo account. From the repository root run the following in PowerShell. Link the existing Expo project if you have one. If the [EAS CLI](https://docs.expo.dev/eas/cli/#eas-init) cannot edit dynamic config, put the project ID it supplies in `expo.extra.eas.projectId` in `secureherai-app/app.json`. Preserve the other keys. The current `app.config.js` merges `app.extra`.

   ```powershell
   Set-Location secureherai-app
   npx.cmd eas-cli@latest login
   npx.cmd eas-cli@latest whoami
   npx.cmd eas-cli@latest init
   npx.cmd eas-cli@latest project:info
   ```

2. In the Expo dashboard, open the project's [environment variables](https://docs.expo.dev/eas/environment-variables/) and select **Preview**. Set the following. The cloud builder cannot rely on your ignored laptop files.

   | Name | Value |
   | --- | --- |
   | `EXPO_PUBLIC_API_BASE_URL` | Exact HTTPS API origin from step 2 |
   | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | OAuth **web** client ID for the same Firebase project |
   | `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`, `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `EXPO_PUBLIC_FIREBASE_APP_ID` | Firebase project settings → Web app → SDK config. Measurement ID is optional. |
   | `EXPO_PUBLIC_EMERGENCY_NUMBER` | Keep the existing country setting. Avoid calling emergency services during drills. |
   | `ANDROID_DIRECT_SMS_ENABLED` | Plain text `true` for a pilot that tests SIM SMS. It changes the native permissions. |
   | `ANDROID_GOOGLE_SERVICES_FILE` | **File** variable containing the Firebase **Android client** JSON. EAS supplies the file path to the build. Confirm the package and project match Firebase before uploading. A Windows path will fail on the cloud builder. |

   Leave `EXPO_PUBLIC_DHAKA_DEMO` unset or `0`. All `EXPO_PUBLIC_*` values are visible in the installed app. Never upload the Firebase Admin credential, Supabase credentials, Gemini key, JWT secret, NID key or mail password to the client project.

3. Run `npx.cmd eas-cli@latest credentials -p android`. Select the preview profile and inspect the signing keystore. Reuse the intended signing key or generate one for a new application. Back it up privately. If the CLI offers creation only during the first build, build once, then return here before testing login.
4. In Firebase **Project settings → Your apps → Android**, verify `com.cse408project.secureheraiapp`. Add the EAS signing SHA-1 and SHA-256 alongside the debug fingerprints. Check the Android OAuth client in the same Google Cloud project. Download the refreshed Android config and replace the Preview **file variable** above. See [Firebase Android Google sign-in](https://firebase.google.com/docs/auth/android/google-signin).
5. Build from `secureherai-app`. Review the project and environment shown by EAS. Choose **preview** if prompted.

   ```powershell
   npx.cmd eas-cli@latest build --platform android --profile preview
   ```

6. Restrict [internal distribution](https://docs.expo.dev/build/internal-distribution/) in the Expo project settings. By default anyone with the build URL can download it. Install on your test phones. Different signing keys can prevent installing over the debug app. Use another device or preserve unsynced evidence and end monitoring before removing an old build. Uninstalling clears device data.
7. Disconnect USB and stop Metro. Use an allowed network, sign in, register notifications and grant the permissions needed for each test. Recheck Safety Mode training and the Android SIM pairing. Under Settings select **Enable SMS from this phone** and **Sync offline contacts**. Check the default SIM has credit and the recipients opted in. Verify SMS permission in Android settings. A build flag alone cannot grant restricted permissions. Review the [Google Play SMS policy](https://support.google.com/googleplay/android-developer/answer/10208820) before store distribution.

## 7. Control costs and keep the pilot running

Indonesia Central did not accept a built-in VM auto-shutdown schedule. The pilot uses the Consumption logic app `secureher-nightly-stop` in the VM resource group. Its [daily recurrence](https://learn.microsoft.com/en-us/azure/connectors/connectors-native-recurrence) runs at 18:00 UTC. Its system-assigned identity has a custom role containing only `Microsoft.Compute/virtualMachines/deallocate/action`, assigned on this VM. The HTTP action issues a POST to the VM's Azure Resource Manager `/deallocate` endpoint. It has no start action or stored access key.

Check **Logic apps → secureher-nightly-stop → Run history** after the first midnight. Confirm the VM reached **Stopped (deallocated)**. If the workflow fails, use `.\pilot.cmd stop` and inspect the failed action, identity and role assignment. Recheck these after recreating the VM or workflow. The **Run** button immediately requests a shutdown, so use it only after ending all drills.

- Configure [Azure budget alerts](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets) for the resource group. Alerts send warnings and leave resources running. Review actual usage after the first day. Track student credit expiry separately.
- Test a supervised reboot. Check that Caddy, Spring, authenticated pages, existing attachments and live inbox updates recover. A VM shutdown interrupts API requests, delivery jobs and WebSockets.
- For a scheduled trial, use **Stop** in the portal after all sessions end. Confirm **Stopped (deallocated)** to stop compute billing. [Disks and networking can still incur charges](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing). Keep the VM running throughout any active monitoring window.
- Before a hostname change or retiring the public IP, remove old authorized domains, update email links and rebuild the clients. Keep an inventory of the last working release and database backups. Avoid deleting the resource group as a routine stop action.

## 8. If you prefer Vercel or Expo Hosting

**My preference for a later public site is Vercel if you want Git-based web deployments, or Expo Hosting if you prefer one Expo workflow.** The Spring API still needs persistent hosting. For the current private pilot, keeping the frontend on the same host saves configuration and avoids making the site public.

For separate hosting use two HTTPS subdomains of the same registered domain, for example `app.example.org` and `api.example.org`. Configure DNS, certificates and access restrictions for **both**. On the API host, a direct public Caddy site would use the following block.

```caddyfile
api.example.org {
    reverse_proxy 127.0.0.1:8080
}
```

Keep pilot network restrictions until the public release checks below are complete. Set `WEB_ORIGIN=https://app.example.org` and build both clients with `EXPO_PUBLIC_API_BASE_URL=https://api.example.org`. Update Firebase authorized domains. Verify authenticated refresh and `wss://api.example.org/ws/emergency`. Temporary preview URLs will not automatically match the configured origin.

- **Vercel** — Import the GitHub repository, set Root Directory to `secureherai-app`, choose Other, Node 24, install command `npm ci`, build command `npm run build:web` and output directory `dist`. Add only the public web settings from step 6. Set [clean URLs](https://vercel.com/docs/project-configuration/vercel-json#cleanurls) with `{"cleanUrls":true}` in `secureherai-app/vercel.json` before the first deploy. Verify direct reloads of `/sos` and `/reports/details`. Attach the chosen custom domain and configure the production branch explicitly.
- **Expo Hosting** — Link the EAS project, set the correct public variables in the build shell, run `npm.cmd run build:web`, then `npx.cmd eas-cli@latest deploy` from the app directory. Verify the preview, configure the [custom domain](https://docs.expo.dev/eas/hosting/custom-domain/) and use `npx.cmd eas-cli@latest deploy --prod` when ready. Check plan eligibility for custom domains. [Expo web guide](https://docs.expo.dev/deploy/web/).

## 9. What is automatic and what requires you

| Trigger | What happens automatically | Manual action or condition |
| --- | --- | --- |
| Git push or pull request | [Current CI](.github/workflows/test.yml) runs checks on pull requests, pushes to `main` or `modified2`, and manual dispatch. | A direct `dev` push alone is outside that filter. No deploy job is configured. Select a tested commit before releasing. |
| First setup | EAS can provision a signing key. The API runs Flyway migrations on startup. | You choose the accounts, authorize Azure and Expo, configure Firebase fingerprints, prepare backups, supply server secrets and grant device permissions. |
| Host restart | Enabled systemd services start on VM boot. Caddy manages certificate renewal. | Check the VM's external URL and sign-in after reboot. |
| Website changes | Vercel can build a connected branch. Expo can use [Workflows](https://docs.expo.dev/eas/workflows/introduction/) after configuration. | For this pilot export again and replace only the static site. Changing a public variable requires a new export. |
| API or server variable changes | The service reads environment variables and runs due jobs when running. | Replace the JAR for code changes, restart the service and retest. A secret-only change needs a restart. Keep an approval step for database changes. |
| Android changes | EAS builds and signs an APK when requested. | Trigger the build and install the new APK. Native permissions, detector code, signing config and embedded URL changes require rebuilding. No automatic app update channel is assumed. |
| Emergency delivery | The API queues delivery. The app can send or relay SMS when configured. Push and inbox updates depend on registration and connectivity. | Each tester grants permissions. Check actual receipt on the recipient's device. Web SMS relay requires the paired Android phone to receive the request. |

**What I can automate next.** With a chosen host and authorized access, I can prepare the deployment files, run builds, configure CI on `dev`, automate health and protected-route smoke tests with test accounts, and add an approval step before promotion. Account sign-in, payment approval, identity of participants, handset permission prompts, and confirmation of actual carrier receipt need your involvement. Use provider dashboards or protected secret stores for credentials.

## 10. Verify the trial and measure delays

The owner has already observed voice and motion activation, SMS, email and a phone notification. The next question is where the delay occurs.

1. **Rehearse without sending.** Use [the isolated simulation](demo/README.md). Check the roles and evidence permissions. Use **Test voice** and **Test motion** in Settings for detector-only trials. Start with ordinary speech, actual whispers, ambient speech, walking and pocket movement. Record unexpected activations and misses.
2. **Run a scheduled drill.** Use a sender, a consenting trusted contact, an approved available responder and optionally a nearby observer. Keep the administrator separate. Confirm everyone understands the drill. Check each device can reach the pilot HTTPS URL, register push in Settings and synchronize clocks. The nearby observer must enable receiving and establish a recent presence through Safety Mode. Avoid real IDs and sensitive recordings.
3. **Test manual SOS first.** Verify foreground inbox updates, then lock the recipient phones and repeat. Check the responder invitation and trusted-contact notification separately. Confirm SMS and email location links follow contact permissions. A nearby observer should see only the approximate notice. Verify acceptance, evidence access, withdrawal or resolution and loss of live access.
4. **Repeat with voice and motion.** Log the end of the phrase or fourth tilt, detector activation, API recording, first visible notification on each phone and responder acknowledgement. Use a stopwatch or a consented recording of the test screens. Mark unobservable events as unknown. Provider acceptance alone cannot establish handset receipt.
5. **Test a genuine offline Android SOS.** Disconnect USB, keep cellular SMS available, disable Wi-Fi and mobile data. Verify the SMS arrives. Reconnect data and confirm HTTPS access. Confirm one online case and no duplicate SMS. Follow the [physical test guide](TEST_GUIDE.md#physical-sim-and-push-checks) for more cases.
6. **Compare results.** Record at least 10 trials per detector condition using the no-dispatch tests first. Use only a few scheduled live drills. Compare median delay, worst observed delay, missed triggers and false alerts per hour. If detection is slow before API recording, investigate phrase matching and tilt timing. If manual and automatic SOS both arrive late after recording, inspect API jobs, network, FCM and handset power settings before changing detector thresholds.

| Trial / phone / network | Trigger | Detection delay | API recorded | Responder saw push | Contact saw push | SMS / email received | Acknowledged | Miss / duplicate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 01 / locked / mobile data | Manual | N/A | | | | | | |
| 02 / locked / mobile data | Voice | | | | | | | |
| 03 / locked / mobile data | Motion | | | | | | | |

**Rollback.** Keep the last tested JAR, web export, APK and configuration. Pause drills if login, location privacy or delivery checks fail. Restore the prior web files and compatible API build, restart and recheck. For incompatible schema changes, use a reviewed forward repair or a tested database restore. Avoid blindly undoing Flyway migrations. Android rollback may require a new build signed with the same key and a higher version code.

**Before public access.** Separate generated reports, contacts, cases and accounts from real dispatch, activity scoring and research data. Verify the result with normal accounts. Review privacy, backup recovery, access controls, SMS distribution eligibility, rate limits and incident monitoring. Keep pilot access private until those checks pass.
