# Test guide

[Run the isolated Dhaka simulation](demo/README.md) to practice SOS, report, responder and administrator workflows with fictional data.

SecureHerAI on Windows · [Web](#2-test-the-website) · [Android phone](#3-test-on-an-android-phone) · [Feature checks](#4-test-the-main-features) · [Troubleshooting](#5-troubleshooting)

Start with the website. Once it works, keep those servers running and connect your phone. Both clients use the same Spring API and database. You do not need Docker, a public deployment, or a second database server.

**Before testing SOS** — The local API can be connected to your real Supabase database and real delivery services. Use disposable accounts and consenting test recipients. A test account alone does not isolate nearby users or responders. Use an isolated test environment for actual dispatch. For a first walkthrough, stop at confirmation and use **Practice phrase** for voice.

## 1. Start the shared API

Open the SecureHerAI repository in VS Code. Choose **Terminal → New Terminal** and use **PowerShell**. Each new terminal below starts in the repository root, where this guide lives. On this PC, you can return there with

```powershell
Set-Location 'D:\Term Files\l4-t1\CSE408\Project\SecureHerAI'
```

**Check first.** Open [the API health page](http://localhost:8080/api/isOk) on your PC. If it responds successfully, skip starting a second API. To pick up recent backend changes such as CPU OCR, stop the previous API in its own terminal with Ctrl+C and restart it.

**Terminal 1 — Spring API**

```powershell
Set-Location .\secureherai-api
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-25'
.\mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=local'
```

Keep this terminal open. Wait for Spring to finish starting and check the health page again. The local profile uses your existing private configuration. On a fresh checkout, set up the [API environment](secureherai-api/.env.example) first. For optional local OCR, run `npm.cmd ci --prefix ocr` from the API folder before starting Spring. This was already installed on the development PC.

### Start Voice SOS on Windows

From the repository root, open another terminal and run `.\secureherai-api\speech\start.cmd`. Keep the worker running while testing. A fresh setup needs Python 3.12, internet and time to download model files.

Open [local service readiness](http://localhost:8080/api/isOk?services). With the local Spring profile, expect both `database` and `speech` to show `ready`. The basic `/api/isOk` page only checks that the API is running. If the laptop just woke up, wait for the network to return and recheck. If only speech is unavailable, check the [worker](http://127.0.0.1:8090/health) and the API's `SPEECH_URL`. Use **Practice phrase** to test recognition without dispatching an SOS.

## 2. Test the website

**Terminal 2 — Expo and Metro**

Open [Metro status](http://localhost:8081/status). If it shows `packager-status:running`, try [the website](http://localhost:8081/) first. If Metro is stopped, use these commands in a new PowerShell terminal.

```powershell
Set-Location .\secureherai-app
if (!(Test-Path .\node_modules)) { npm.cmd ci }
$env:EXPO_PUBLIC_API_BASE_URL = 'http://localhost:8080'
npm.cmd run web
```

Keep this terminal open. The first bundle can take a few minutes. The API URL above also works for Android with the USB forwarding in step 3. For a fresh checkout see the [app environment example](secureherai-app/.env.example).

1. Open [http://localhost:8081](http://localhost:8081/) in Chrome or Edge. Use `localhost` consistently. Port 8081 is the website. Port 8080 is the API.
2. Check the landing page while signed out. Register with a disposable inbox, verify your email and sign in, or use Google. Confirm Overview opens. Reload to check session restoration.
3. Choose Home in Saved places, add a consenting trusted contact and review your emergency profile. Try **Settings → Edit profile → National ID → Scan ID** with a fabricated card. Check each digit before saving.
4. Use a separate browser profile for an administrator or responder. Two ordinary tabs share the same login. Check that personal accounts cannot open admin tools.
5. Try the [feature checklist](#4-test-the-main-features). For desktop notifications use a regular browser profile and allow notifications in the browser and Windows. Background delivery needs VAPID configuration.

## 3. Test on an Android phone

Use a native Android build. Expo Go cannot exercise the custom SIM module. You can test basic navigation without a SIM.

### Prepare the phone once

1. Open **Settings → About phone**. Find **Build number** (sometimes under **Software information**) and tap it seven times. Enter your device PIN on the phone if asked.
2. Find **Developer options** in Settings and enable **USB debugging**.
3. Unlock the phone and connect it to the PC with a data-capable USB cable. Select **File transfer** if the phone offers a USB mode. Allow debugging on this trusted PC when prompted.

### Connect the phone each time

**Terminal 3 — Android**. Open a new PowerShell terminal at the project root. Use this same terminal for the remaining Android commands. These variables apply only to this terminal.

```powershell
Set-Location .\secureherai-app
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-25'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:JAVA_HOME\bin;$env:Path"
adb devices
```

You should see one line like `ABC123    device` underneath the heading. Stop here if the list is empty or says `unauthorized`. See [troubleshooting](#5-troubleshooting). Close any running emulator so only the phone is listed.

```powershell
adb reverse tcp:8080 tcp:8080
adb reverse tcp:8081 tcp:8081
adb reverse --list
```

The first rule connects the phone to Spring. The second connects it to Metro. **Open http://localhost:8080/api/isOk in Chrome on the phone.** If it responds, the phone can reach the PC. Keep the cable connected. Repeat both reverse commands after reconnecting or rebooting.

### Install and launch

With Metro running from step 2, run the following in Terminal 3.

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = 'http://localhost:8080'
npm.cmd run android -- --device --no-bundler
```

Choose your physical phone when prompted. The first Gradle build downloads dependencies and may take several minutes. A successful build installs SecureHerAI and launches it. If a development launcher asks for the server, enter `http://localhost:8081`. Sign in and check that the Home and contacts you saved on web appear for the same account.

**Next time**, start the API and Metro if needed, reconnect USB, repeat the two forwarding rules, then open the installed app. Rebuild after native code or permission changes. Restart Metro after frontend environment changes. An emulator uses `http://10.0.2.2:8080` instead of the USB setup and cannot prove physical SIM delivery.

## 4. Test the main features

| Test | Expected result |
|---|---|
| Map | Set both endpoints and switch walking, cycling and driving. Check route recalculation. Select a community pin and open its report. District history stays separate. |
| Reports | Submit a private test report with a harmless attachment. A second ordinary account cannot view it. In an isolated environment, test a public report and co-author approval. |
| Identity and responder | Use fabricated documents. Apply through **Settings → Responder access**. Review as admin, then sign in again as the approved responder and select **Available**. |
| Voice practice | Start the [speech worker](README.md#optional-speech-worker) and set the API speech URL. Use **Overview → Voice SOS → Practice phrase**. The Gemini key alone does not start voice recognition. **Start listening** can send a real SOS. |
| Trip | Select **Going outside**, grant location permission, check the notification and stop with **I'm safe**. Unknown means insufficient or stale activity data. |
| Controlled SOS | Only with isolated recipients, confirm one alert, check location, email, push, responder acceptance and cancellation. Confirm actual receipt separately from the saved status. |

### Physical SIM and push checks

1. On Android select a default SMS SIM with credit. Grant SMS and notification permissions. Enable **Text trusted contacts during SOS** and enable texts for each consenting recipient with a valid Bangladeshi mobile number.
2. In app Settings select **Enable SMS from this phone**, **Sync offline contacts** and link the phone. Check that the saved recipient count is correct. See [required feature settings](README.md#contact-sms-nearby-notices-and-trips).
3. Test from web while the paired phone is online and locked. Confirm one text per eligible number. Carrier charges may apply. Check that tapping an Android push opens Alerts.
4. For a genuine offline test use an installed build with bundled JavaScript and disconnect USB. USB forwarding can keep the API reachable even with Wi-Fi and mobile data off. Keep cellular SMS service on. Verify one receipt and no duplicate after reconnecting. A disconnected phone cannot immediately relay a web SOS.

## 5. Troubleshooting

| Symptom | Next step |
|---|---|
| `adb` is not recognized | Repeat the Terminal 3 environment commands in the same window. The SDK on this PC is under `%LOCALAPPDATA%\Android\Sdk`. |
| Empty device list | Unlock the phone, check USB debugging, try another data cable or USB port and install the manufacturer's USB driver if needed. |
| `unauthorized` | Accept the debugging prompt on the phone. If missing, reconnect and run `adb devices` again. |
| Phone cannot reach the API | Verify the PC health page, repeat both reverse commands, and restart **Terminal 2** with the API URL shown above. Metro supplies the app's public variables. |
| Metro unknown module or stale bundle | Stop only your old Metro process with Ctrl+C, then run `npx.cmd expo start --web --clear --max-workers 1` from the app directory. Reload the phone and browser. |
| Google works on web but fails on Android | Verify the Firebase Android package and debug signing fingerprint. See [Firebase setup](README.md#optional-service-credentials). |
| Native build fails | Find the first Gradle error under **What went wrong**. Save that message without credentials. A successful Android JavaScript export alone does not install an APK. |

When finished, stop the servers you started with Ctrl+C, unplug the phone and disable USB debugging if you no longer need it.
