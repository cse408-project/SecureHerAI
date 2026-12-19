# Test guide

SecureHerAI on Windows Â· [Web](#2-test-the-website) Â· [Android phone](#3-test-on-an-android-phone) Â· [Feature checks](#4-test-the-main-features) Â· [Troubleshooting](#5-troubleshooting)

## Windows quick start

On a [configured laptop](README.md#run-locally), double-click [run.cmd](run.cmd) and choose **W** for web, **A** for Android or **B** for both. For web only, skip the phone setup.

### 1. Prepare your phone

1. Open **Settings â†’ About phone** and tap **Build number** seven times.
2. In **Developer options**, enable **USB debugging**.
3. Connect the unlocked phone with a USB data cable. Accept the debugging prompt and keep the cable connected.

### 2. Launch the app

If you prefer PowerShell, open the repository root in VS Code and run **one** command.

| Platform | Command |
|---|---|
| Android | `.\run.cmd android` |
| Web | `.\run.cmd web` |
| Both | `.\run.cmd both` |

The launcher starts Spring, Expo and the voice worker. On Android it also sets up USB forwarding and installs the app on first use. This can take several minutes. Keep the server windows open.

### 3. Check the connection

Open [API health](http://localhost:8080/api/isOk) on the laptop. Before testing the optional server transcription mode, check that [service readiness](http://localhost:8080/api/isOk?services) shows both `database` and `speech` as `ready`. If the Android development launcher asks for a server, enter `http://localhost:8081`.

### 4. Try the main features

- Sign in with Google, complete your profile and test verification with a fictional document.
- Try Safety Mode, the map, camera, audio recorder and **Settings → Safety Mode → Set up detectors**.
- Follow the [SIM and push checks](#physical-sim-and-push-checks) and test [responder and admin workflows](#account-and-workplace-checks).

**Before sending SOS**, use the [isolated simulation](demo/README.md). The normal backend can notify real contacts, nearby users and responders even when you sign in with a test account.

Stop the servers with Ctrl+C when finished. Use `--no-voice` to skip the worker or `.\run.cmd android --build` to reinstall after native changes. The sections below cover manual startup and troubleshooting.

## 1. Start the shared API

Open the SecureHerAI repository in VS Code. Choose **Terminal â†’ New Terminal** and use **PowerShell**. Each new terminal below starts in the repository root, where this guide lives. On this PC, you can return there with

```powershell
Set-Location 'D:\Term Files\l4-t1\CSE408\Project\SecureHerAI'
```

**Check first.** Open [the API health page](http://localhost:8080/api/isOk) on your PC. If it responds successfully, skip starting a second API. To pick up recent backend changes such as CPU OCR, stop the previous API in its own terminal with Ctrl+C and restart it.

**Terminal 1 â€” Spring API**

```powershell
Set-Location .\secureherai-api
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-25'
.\mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=local'
```

Keep this terminal open. Wait for Spring to finish starting and check the health page again. The local profile uses your existing private configuration. On a fresh checkout, set up the [API environment](secureherai-api/.env.example) first. For optional local OCR, run `npm.cmd ci --prefix ocr` from the API folder before starting Spring. This was already installed on the development PC.

### Optional server transcription on Windows

Safety Mode uses on-device sound matching. You can skip this section and use the launcher option `--no-voice` to skip the separate transcription worker.

From the repository root, open another terminal and run `.\secureherai-api\speech\start.cmd`. Keep the worker running while testing. A fresh setup needs Python 3.12, internet and time to download model files.

Open [local service readiness](http://localhost:8080/api/isOk?services). With the local Spring profile, expect both `database` and `speech` to show `ready`. The basic `/api/isOk` page only checks that the API is running. If the laptop just woke up, wait for the network to return and recheck. If only speech is unavailable, check the [worker](http://127.0.0.1:8090/health) and the API's `SPEECH_URL`.

### Test Gemini from the regular upload screens

The local API uses the backend `GEMINI_API_KEY`, `GEMINI_DOCUMENT_MODEL` and `GEMINI_DOCUMENT_DAILY_LIMIT`. A supported model and a positive limit enable the Google processing option. Restart the API after changing these settings. Use fictional test documents and a disposable account. A successful ID review changes that accountâ€™s verification status.

1. Open **Settings → Edit profile → National ID**. Choose **Scan ID** and check the number. Select **Save and verify**. A matching photo should result in **NID checked**. With a mismatch, confirm the profile was saved and no admin review was created. Try another photo or choose **Send for review**.
2. Open **Settings → Responder access**. Upload a fictional staff credential and submit matching details. The administrator should see **Credential details matched** and authorize the role separately. Try a different staff ID on a second test account. Confirm it offers a retry or **Send for review**.
3. To exercise local OCR, run the isolated test API with cloud processing disabled. Existing uploads retain their original consent.

For a quick test without changing an account, sign in as an administrator and open **Settings â†’ Admin dashboard â†’ Test document matching**. Select **Test sample NID** or **Test staff credential**. Each sends one fictional image. The staff check uses Decision 2 and should show four likely matches. NID uses Flash-Lite and should show three. No application is approved by this test. This panel is available only on the local API.

## 2. Test the website

**Terminal 2 â€” Expo and Metro**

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
3. Choose Home in Saved places, add a consenting trusted contact and review your emergency profile. Try **Settings â†’ Edit profile â†’ National ID â†’ Scan ID** with a fabricated card. Check each digit before saving.
4. Use a separate browser profile for an administrator or responder. Two ordinary tabs share the same login. Check that personal accounts cannot open admin tools.
5. Try the [feature checklist](#4-test-the-main-features). For desktop notifications use a regular browser profile and allow notifications in the browser and Windows. Background delivery needs VAPID configuration.

## 3. Test on an Android phone

Use a native Android build. Expo Go cannot exercise the custom SIM module. You can test basic navigation without a SIM.

### Prepare the laptop

Start the [Spring API](#1-start-the-shared-api) in Terminal 1. Install Node.js 24, a JDK and the Android SDK with Platform Tools if missing. The Windows commands below use JDK 25 and the default Android Studio SDK location. The phone needs internet for Google sign-in and push. USB forwarding handles the local API and Metro.

If Metro is already running from step 2, reuse it. For USB-only testing, start Metro in Terminal 2 from the repository root.

```powershell
Set-Location .\secureherai-app
if (!(Test-Path .\node_modules)) { npm.cmd ci }
$env:EXPO_PUBLIC_API_BASE_URL = 'http://localhost:8080'
npx.cmd expo start --dev-client --localhost --port 8081
```

Keep this terminal open. Set the API URL here because Metro embeds it in the JavaScript bundle. If you change it, restart Metro.

### Prepare the phone once

1. Open **Settings â†’ About phone**. Find **Build number** (sometimes under **Software information**) and tap it seven times. Enter your device PIN on the phone if asked.
2. Find **Developer options** in Settings and enable **USB debugging**.
3. Unlock the phone and connect it to the PC with a data-capable USB cable. Select **File transfer** if the phone offers a USB mode. Allow debugging on this trusted PC when prompted.

### Connect the phone each time

**Terminal 3 â€” Android**. Open a new PowerShell terminal at the project root. Use this same terminal for the remaining Android commands. These variables apply only to this terminal.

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

With Metro running, run the following in Terminal 3.

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = 'http://localhost:8080'
npm.cmd run android -- --device --no-bundler
```

Choose your physical phone when prompted. The first Gradle build downloads dependencies and may take several minutes. A successful build installs SecureHerAI and launches it. If a development launcher asks for the server, enter `http://localhost:8081`. Sign in and check that the Home and contacts you saved on web appear for the same account.

**Next time**, start the API and Metro if needed, reconnect USB, repeat the two forwarding rules, then open the installed app. Rebuild after native code or permission changes. Restart Metro after frontend environment changes. An emulator uses `http://10.0.2.2:8080` instead of the USB setup and cannot prove physical SIM delivery.

### Display preferences

Use **à¦¬à¦¾à¦‚** or **EN** in the header to switch language and the moon or sun to change the theme. Check that both choices persist after reloading or reopening the app on the same device. Repeat on a narrow screen with large text. Verify that names, saved addresses, SOS phrases and user-written reports retain their original spelling. Use **Test voice** to check the trained phrase. Changing the display language does not change speech recognition.

## 4. Test the main features

| Test | Expected result |
|---|---|
| Map | Tap From and To. Both lists should show My location and saved places. Choose different endpoints and verify the route appears automatically. Try zooming, recentering, walking, cycling and driving. Select a community pin and open its report. District history stays separate. |
| Cancelled SOS | Use a disposable cancelled alert. Check that backing out of the delete confirmation keeps it. A linked report must be removed separately. After confirming deletion, refresh Alerts and verify that the path and exclusive attachments are gone. Check that files used elsewhere still open. |
| Reports | Submit a private test report with a harmless attachment. A second ordinary account cannot view it. In an isolated environment, test a public report and co-author approval. |
| Identity and responder | Use fabricated documents. Apply through **Settings â†’ Responder access**. Review as admin, then sign in again as the approved responder and select **Available**. |
| Voice practice | In **Settings → Safety Mode → Set up detectors**, choose **Train voice phrase**, complete the practice match and use **Test voice**. |
| Safety Mode | Select **Start Safety Mode**, grant location permission, check zone updates and stop with **I'm safe**. Unknown means insufficient or stale data. |
| Controlled SOS | Only with isolated recipients, confirm one alert, check location, email, push, responder acceptance and cancellation. Confirm actual receipt separately from the saved status. |

### Safety Mode

Stop older API and Metro terminals. With the Android phone connected, use `.\run.cmd both --build --no-voice` from the project root. The native changes require a rebuilt development app. The launcher skips the optional transcription server with this flag. It does not disable on-device voice detection. Restart the API to apply Flyway V33 if the previous evidence update has not been applied.

**First test with no dispatch**

1. Open the last step of safety setup or **Settings → Safety Mode → Set up detectors**. Keep Safety Mode off during tests. Microphone access is only needed for voice. Android also needs notifications and location for the service. Motion alone does not request microphone access.
2. For voice, choose **Train voice phrase**. Repeat a distinctive one- or two-second phrase three times with a pause between examples, then repeat once to confirm. Use **Test voice** for a 30-second trial. Test normal speech, unrelated sounds, quiet speech and whispers separately. Similar sounds and playback can trigger a match. Retrain if needed.
3. On Android, select **Test motion**. Hold the phone upright in portrait. Check that the angle changes as you tilt. Tilt the top about 40 degrees to either side, return upright and repeat on the opposite side. Alternate four times. Hold each tilt for about half a second, with less than two seconds between tilts. Watch the counter advance to four. The test ends immediately on a match or after 30 seconds. Repeat while locked. Test walking, turning the phone and carrying it in a bag. A successful test unlocks the switch. Leave it off if ordinary movement matches. In a debug build the first tilt test disables Expo’s shake shortcut. Its menu button remains available.
4. With both switches off, start Safety Mode on Overview or Safety map. Test the one-hour default, 30 minutes, two hours and **Until stopped**. Check the zone, generated report label and end time. Green is lower, yellow elevated and red high reported activity. Gray is unknown, including stale or insufficient data. Check Android notifications after locking, switching apps and swiping the task from Recents. Try **Stop monitoring** from the notification. Verify the notification disappears, no monitoring remains and any existing alert stays open. A notification swipe is not the stop action.
5. Web uses the same zone and voice controls with an open tab. Keep it visible for location checks. Allow desktop alerts if desired. A suspended browser may pause voice checks. Closing or reloading the page ends monitoring. There is no browser tilt or screen gesture.

**Case access and limits**

Use an isolated API and fabricated files. Keep external delivery and direct SIM sending disabled.

- Check that in-app photos request no shutter sound. Test a 20-second video, a file over 5 MiB and a third attachment. The two existing files should remain available. A Safety Mode clip uses one SOS slot. A linked report has two more slots, and both views show the combined list.
- Use separate responder and owner accounts. Before acceptance, check the invitation time, priority, age band and shaded area. Confirm the viewer sees an approximate distance from a recent location or the workplace. Verify the exact address, full name, face and files stay hidden. On acceptance, open the profile photo, path and authorized evidence. After forwarding, check that the previous responder cannot open the private details.
- As administrator, check the evidence queue for case type, event time, place, status and attachment count. An anonymous report should omit its author's name. Confirm ordinary users cannot open private files.
- Save three standalone reports. Make sure a fourth within seven days is refused while edits and SOS-linked reports still work. The SOS action must remain available.

**Controlled live checks**

Only use an isolated API, consenting test accounts and disabled external delivery. The standalone web simulation disables hands-free monitoring. A configured phone SIM can send real messages independently of the API. Keep direct SIM delivery disabled unless explicitly testing a carrier with consenting numbers.

1. Enable just one tested detector, then both on Android. Settings alone must never arm them. Choose **Start Safety Mode** while the app is visible. Verify the notification shows only active detectors. Try an actual match and check one SOS. Confirm zone monitoring continues while both automatic triggers disarm. Cancel from Overview and then repeat from Alerts. Check that the original detectors resume after delivery finishes, that the expiry is unchanged and that a stopped session stays off. Open **Manage evidence** to play up to 20 seconds before the SOS. Repeat with manual and tilt triggers while voice detection is armed. Only the spoken trigger carries the voice label. Training, practice and tilt alone must save no audio.
   - On Overview choose **Create report** and check that the existing SOS evidence is visible. Save the report privately. Verify **Edit report** opens it from both Overview and the assigned responder's inbox. Try **Resolved alerts** after resolution. Check that a pending invitation cannot edit.
   - Add short audio and video clips from both screens, replay them, and check that removing a clip removes it from both lists. Use fabricated files to test publication. A separate account should see only explicitly published files on a public report.
   - During a controlled SOS, change screens, lock Android and check **View SOS path** from Alerts as the owner and an assigned responder. Check a fresh endpoint, intermediate points about five minutes apart, and no new points after cancellation or resolution. Check that unrelated accounts cannot see the path.
   - On Safety map, try saved places at both ends and switch between **Shortest** and **Lower activity**. Verify the single-route and missing-data notices.
2. With Wi-Fi and mobile data off, verify one direct SIM attempt per eligible recipient on a configured phone. Reconnect within 24 hours with a valid account session. Expect one online alert and one attachment for a voice match, with no duplicate SMS. Stopping monitoring must not discard this queue. Web cannot send offline carrier messages. Keep the original signed-in tab open while reconnecting.
3. Force-stop and reboot should not silently arm detectors. Start again from the foreground. Recheck the notification after permission changes, battery optimization, microphone conflicts and loss of GPS. Verify expiry and manual SOS independently. A recorded SOS is not proof a responder received it.

### Recording and attachment review

1. On an active simulated SOS, tap **Audio**, **Photo** or **Video** on Overview. Deny a permission once and check that the dialog stays open. Use **Open app settings** on Android if needed, grant access, then tap **Retry**. Check the timer and audio level. Stop recording or capture a photo. Wait for **Evidence saved**, select **Preview capture**, then **Done**. Repeat in **Manage evidence** and on an existing report. Discard an unfinished capture and confirm no attachment appears.
2. Interrupt an upload, restore connectivity, preview the pending file and select **Retry save** before leaving. Confirm that only one attachment was linked. For a new report or a selected file, use **Preview** and remove it before submission. Check audio, video, JPEG and PDF playback.
3. Verify access as the owner, an assigned responder and an admin under **Case evidence → Review files**. An invited responder or another signed-in person should not see private evidence, including through a previously copied URL.
4. Turn on the switch beside one harmless saved file and confirm. Verify the file stays private until you link a public report from Alerts. Open the report as a different user. Only the approved file should appear. Turn off the switch and reload the other session. Enable it again, remove the public report and check that a replacement does not inherit publication.
5. Check both languages and themes, large text and reduced motion. The page, map location marker and alert indicator should remain steady.

### Generated reports and safety map

Open **Reports â†’ All reports**. Search for Mirpur, open a generated report and check its details. On **Safety map**, select a purple pin, then **View full report**. Check that **See all** fits Bangladesh. In **Layers**, enable **Report density**. Re-enable **Incident pins** to inspect individual reports over the heatmap.

Generated public reports affect actual trip alerts. With a test location near 23.765, 90.395, start **Safety Mode** and check the notification bell. Score colors change as data ages. Do not interpret a generated location as evidence of real danger. For multi-account tests, follow the [simulation guide](demo/README.md).

### Guided setup on web and Android

1. Sign in with a new account. Check **Safety readiness** on Overview. Confirm that SOS remains accessible without completing any steps.
2. Add a callback number and choose Home. Check that **Phone number added** is shown. Only email verification is required at registration.
3. Add a trusted contact and review your emergency details. Leave the photo, National ID and medical fields empty to check that they are optional.
4. Select **Skip for now**, restart and open **Settings â†’ Continue setup**. Check that the first missing step opens. A different account should keep its own progress.
5. Confirm that notifications require an enabled preference and device registration. Texts need an enabled preference, an eligible opted-in contact and a configured Android SIM or paired phone. Train a phrase and select **Test voice** in Settings. A complete setup does not guarantee message delivery or recognition.

For a repeatable rehearsal without a phone, choose [Safety setup in the simulation](Mock_Data.md#try-guided-setup).

### Account and workplace checks

Use the [fictional sample PDF and matching application](Mock_Data.md#test-a-responder-application) in the local simulation for the end-to-end review check.

1. In **Settings â†’ Account**, cancel Google linking once and check that the link action remains. Complete it with the same verified email. Look for the green Google tick immediately and after a reload. A verified email alone should show only its own tick.
2. As a personal account, open **Edit profile**, select a service such as Medical, enter a fictional work address and choose its pin. Save, then check **Responder access** for the workplace count. An invitation appears below three mapped responders within 5 km when there is no prior application.
3. Apply with a fabricated staff document. While an administrator has the application open, edit its branch and save. The old review must fail until the administrator refreshes.
4. As a responder, open **Settings â†’ Responder details**. Replace a document, move the work pin and submit changes. Check the approved address and duty status during review. After approval, reopen Settings and confirm the new address. Your GPS position should be unchanged.
5. As an administrator, open **Account directory**, filter by role, search by staff ID and use **View profile**. Check the work pin, status, activity and latest application. Check that a personal account cannot access the directory. Compare the chart totals with the last seven days of test alerts and reports.

### Physical SIM and push checks

For direct SMS, set `SOS_SMS_ANDROID_RELAY_ENABLED=true` on the API and build the development app with `ANDROID_DIRECT_SMS_ENABLED=true` in the client environment. This controls a native permission. After changing it, sync the Android project with `npx.cmd expo prebuild --platform android` and reinstall the build.

1. On Android select a default SMS SIM with credit. Grant SMS and notification permissions. Enable **Text trusted contacts during SOS** and enable texts for each consenting recipient with a valid Bangladeshi mobile number.
2. In app Settings select **Enable SMS from this phone**, **Sync offline contacts** and link the phone. Check that the saved recipient count is correct. See [required feature settings](README.md#contact-sms-nearby-notices-and-trips).
3. Test from web while the paired phone is online and locked. Confirm one text per eligible number. Carrier charges may apply. Check that tapping an Android push opens Alerts. With test contacts that have different location permissions, check that only authorized recipients receive the map link in SMS and email. Test duplicate numbers and addresses with conflicting settings. Confirm that missing GPS never blocks an SOS.
4. For a genuine offline test use an installed build with bundled JavaScript and disconnect USB. USB forwarding can keep the API reachable even with Wi-Fi and mobile data off. Keep cellular SMS service on. Verify one receipt and no duplicate after reconnecting. A disconnected phone cannot immediately relay a web SOS.

## 5. Troubleshooting

| Symptom | Next step |
|---|---|
| `adb` is not recognized | Repeat the Terminal 3 environment commands in the same window. The SDK on this PC is under `%LOCALAPPDATA%\Android\Sdk`. |
| Empty device list | Unlock the phone, check USB debugging, try another data cable or USB port and install the manufacturer's USB driver if needed. |
| `unauthorized` | Accept the debugging prompt on the phone. If missing, reconnect and run `adb devices` again. |
| Phone cannot reach the API | Verify the PC health page, repeat both reverse commands, and restart **Terminal 2** with the API URL shown above. Metro supplies the app's public variables. |
| Metro cannot find `hermes-parser` or reports an unknown module after an update | Stop Metro with Ctrl+C **before** changing dependencies. Once npm finishes, run `npx.cmd expo start --dev-client --localhost --port 8081 --clear` from `secureherai-app`. In a second terminal run `.\run.cmd both --build` from the repository root to rebuild native modules. For web only, use `.\run.cmd web`. |
| Google works on web but fails on Android | With the phone connected, retry once and run `.\run.cmd logs` from the repo root. Check timestamps to exclude older failures. HTTP 200 on both ports confirms the local API and Metro are reachable. |
| Native build fails | Find the first Gradle error under **What went wrong**. Save that message without credentials. A successful Android JavaScript export alone does not install an APK. |

If Google rejects a signing certificate, match the printed SHA-1 and package in [Firebase project settings](https://console.firebase.google.com/project/secureherai/settings/general) and the [Android OAuth client](https://console.cloud.google.com/auth/clients?project=secureherai). The Android client must belong to the same project as the web client. Keep `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set to the **web** client. A web redirect URI cannot fix a rejected Android certificate.

After changing Firebase configuration, download the updated Android config to `secureherai-app/google-services.json`. Leave `ANDROID_GOOGLE_SERVICES_FILE` blank for this location. Run `.\run.cmd android --build` from the root. The launcher syncs the native configuration before building and installing the app. Avoid sharing raw logcat output or configuration files.

When finished, stop the servers you started with Ctrl+C, unplug the phone and disable USB debugging if you no longer need it.
