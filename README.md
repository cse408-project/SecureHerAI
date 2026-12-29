# SecureHerAI

SecureHerAI is an Android and web app for manual and voice SOS, trusted contacts, responder coordination, incident reporting, and safety maps.

[Watch on YouTube](https://youtu.be/2weFTl33dqo) · [Open the web preview](https://secureherai-bd.expo.app/web) · [Install the Android preview](https://secureherai-bd.expo.app/android)

**Preview hours** are 7–8 pm Bangladesh time (UTC+6) from December 30, 2026 through January 12, 2027. Allow a few minutes for startup. When the server is unavailable, choose **Email the developer** on the web preview page to request access. Android online features use the same server.

This is a project preview. Do not rely on it for emergency assistance.

The development database contains [generated Bangladesh data](demo/README.md). Open **All reports** or **Safety map** after signing in. Generated public reports affect density, activity zones and trip warnings. Use the isolated simulation to test all roles without contacting real recipients.

[Web test guide](TEST_GUIDE.md#2-test-the-website) · [Android USB setup](TEST_GUIDE.md#3-test-on-an-android-phone) · [API testing](secureherai-api/TESTING_GUIDE.md) · [Original API list](secureherai-api/endpoints/docs/README.md)

## Features

### App and account

- Android and responsive web
- Public landing page
  - Quick guide, FAQs and contributor links
- English and Bangla
- Light and dark themes
- Reduced motion and screen reader labels
- Registration and sign-in
  - Email and password
  - Email verification and login codes
  - Google Sign-In and account linking
  - Linked-account status
  - Password recovery and reset
  - Sign-out and account deletion
- Personal, responder and administrator workspaces

### Safety setup and profile

- Three-step onboarding
  - Personal details
  - Emergency contacts and profile
  - Safety features
  - Skip, resume and readiness checklist
- Profile photo, name, phone number and date of birth
- Occupation, workplace address and map pin
- Home and other saved places
  - Add, view, edit and remove
- Blood group, medical conditions and allergies
- Optional National ID review
  - Manual entry and image scanning
  - Document and profile matching
  - Review requests, withdrawal and verification status

### Trusted contacts and nearby users

- Trusted contact management
  - Add, edit and remove
  - Relationship, phone number and email
  - Per-contact SMS preferences
  - Per-contact map links in SMS and email
  - Offline contact synchronization
- Trusted alert access
  - Verification codes
  - Authorized location viewing
- Nearby emergency notices
  - Separate sharing and receiving preferences
  - Temporary coarse location presence
  - Read-only area notices and emergency dialing

### Emergency SOS

- Manual SOS with confirmation
- Voice and motion triggers through Safety Mode
- Send SOS and record audio
- Emergency calling and SOS message copying
- Automatic location attachment
  - Recent location and delayed GPS updates
  - Trigger location, five-minute SOS path points and latest location
  - Automatic live participant locations
- Alert history and details
  - Severity and status
  - Assigned responder team
  - Delivery and acknowledgment tracking
  - Additional responder requests
  - SOS cancellation and resolution
- Offline queue, reconnection retries and duplicate prevention

### Safety Mode

- Start from Overview or Safety map
- 30 minutes, 1 hour, 2 hours or until stopped
- Independent device preferences for voice and motion
- On-device voice SOS
  - Personal phrase training in any language
  - Practice, matching, retraining and pattern removal
  - Automatic SOS and 20-second rolling audio evidence
- Android motion SOS
  - Alternating phone tilts
  - Motion-only operation and practice mode
- Android foreground monitoring
  - Background and locked-screen detection
  - Ongoing notification with zone, detectors, SOS and SIM status
  - Notification stop action
- Web monitoring
  - Open-tab voice detection
  - Visible-page location updates and desktop warnings
- Activity zones
  - Green, yellow, red and unknown states
  - Recent public reports and generated-data labels
  - Location freshness checks, zone stabilization and warning cooldowns
- Automatic detector pause during SOS and resumption after cancellation or resolution
- **I'm safe** and independent SOS cancellation

### Notifications and delivery

- In-app notification center
  - Unread count, filters and alert links
  - Mark one or all as read
- Real-time WebSocket updates
- Android push and Web Push
- Email alerts
- Personal Android SIM messaging
  - Direct emergency SMS with or without internet
  - Paired-phone relay for online alerts from other devices
  - Phone linking, replacement and unlinking
  - SIM readiness and send status
- Notification and delivery preferences

### Safety map and navigation

- OpenStreetMap, current location and recentering
- Bangladesh place search and map selection
- Map layers
  - Public incident pins and personal report pins
  - Report density and activity zones
  - Saved places and district history
- Pin summaries, overlapping pin navigation and report links
- Directions
  - Start and destination selection
  - Current location and favorite place suggestions
  - Shortest and lower-activity route comparison
  - Swap, reset and route preview
  - Walking, cycling and driving
  - Public transit directions in Google Maps
  - Alert directions and external map links

### Incident reports and collaboration

- Report creation, editing and deletion
  - Standalone reports (three in seven days) and SOS-linked reports
  - Create or edit from Overview, accepted assignments and resolved alerts
  - Shared SOS and report attachments
  - Incident category, date, time, location and description
  - Involved parties and actions taken
  - Anonymous reporting
  - Public, officials-only and private visibility
- All reports and personal reports
  - Search, filters, categories and statistics
  - Report details and map links
- Shared authorship
  - Ownership claims and claim review
  - Approval, rejection, withdrawal and flagging
  - Co-author attribution, editing, removal and departure
  - Primary authorship offers, acceptance and cancellation

### Evidence and media

- Quick capture during an active SOS
- SOS and report evidence management
  - Silent in-app photo capture and 20-second audio and video clips
  - Two SOS files and two report files, up to 5 MiB each
  - Recording timer and microphone level
  - File selection, draft preview and removal
  - Automatic saving on existing cases
  - Upload progress, retry and resumable uploads
- Image viewing, audio and video playback, PDF preview
- Private storage and authorized media access
  - Case owner, uploader, assigned responder and administrator access
  - Individual file publication and revocation on public reports
  - Linked SOS evidence and voice trigger labels

### Responders

- Invitation preview with age band, approximate area and distance
- Assigned case cards with profile photo preview, location and time

- Occupation and workplace coverage recommendations
- Responder applications
  - Police, medical, fire service, security and other services
  - Badge or staff ID, station, branch and work location
  - Credential upload, preview, replacement and removal
  - Application editing, review status and corrections
- Responder search, profile and availability
  - Available, busy and off duty
- Emergency inbox
  - Pending invitations and accepted assignments
  - Accept, decline, forward and cancel forwarding
  - En route, arrived and resolved statuses
  - Alert details, navigation and location updates
- Assigned-case access
  - Emergency profile, photo and verification status
  - Trusted contacts, saved places and medical information
  - Authorized National ID reveal
  - Evidence and linked reports

### Administration and verification

- Dashboard counts, activity charts and review queues
- Account directory, search, filters and profile details
- Identity and professional credential reviews
  - Gemini document checks and CPU OCR fallback
  - Field matching and sample document tests
  - Approval, correction requests and rejection
- Responder access management and revocation
- SOS and report evidence review
- Report claim moderation

### Bangladesh district history

- Scheduled source collection and dataset imports
- District summaries, historical counts and map overlays
- Source references and dataset attribution
- Archive review and publication
- Correction feedback and review
- District history links on incident reports

### Simulation and testing

- Generated Bangladesh profiles, responders, alerts and reports
- All 64 districts and generated-data indicators
- Isolated multi-role simulation
- Simulated locations and zone transitions
- API health and service readiness checks
- Voice recognition benchmarks and detector tests

## Welcome and sign-in

Open [the local home page](http://localhost:8081/) in a signed-out browser to see the public introduction. Sign in at [`/login`](http://localhost:8081/login) or create an account at [`/register`](http://localhost:8081/register). Select the SecureHerAI logo on an account form to return home. Signed-in users go straight to Overview.

## Find your account tools

Overview and Settings show the role assigned by the API. Desktop navigation also displays it under Settings. Everyone keeps access to their personal SOS, contacts, map and reports.

| Account | Where to go | Tasks |
| --- | --- | --- |
| Personal account | Overview or Settings | Finish safety setup, submit an identity check or apply for responder access. |
| Responder | Responder inbox on Overview or Respond on mobile | Change duty status, handle invitations and manage active responses. My SOS history is separate. |
| Administrator | Admin dashboard on Overview or Settings, or `/admin` on web | Review identities and applications, manage responder access, review district summaries and corrections, or check an account by exact email. |

After a role change, sign out and sign back in to refresh your session. The API checks permissions independently of the navigation.

## Run locally

On a configured Windows laptop, double-click [run.cmd](run.cmd) to choose a platform or run `.\run.cmd web`, `.\run.cmd android` or `.\run.cmd both` from the repository root. See the [launcher guide](TEST_GUIDE.md#windows-quick-start) for USB setup and options.

Use JDK 21 or later, Node.js 24, npm, and the Supabase project. Spring Boot runs directly on your computer and connects to Supabase for PostgreSQL. The API does not need a local database server.

**Upgrading an existing schema.** Spring startup applies pending Flyway migrations automatically. Back up the schema before an upgrade. V7 switches off legacy SMS preferences that were on by default. Re-enable contact SMS in Settings after pairing the Android phone. V22 cancels unsent legacy gateway jobs. V25 adds the district archive without publishing any entries. Schedule the upgrade outside active alerts.

From the repository root in PowerShell, start the API with your existing `secureherai-api/.env`:

```powershell
cd secureherai-api
.\mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=local'
```

On macOS or Linux, use `./mvnw spring-boot:run -Dspring-boot.run.profiles=local`. Flyway applies pending migrations to the configured Supabase schema. Verify startup at `http://localhost:8080/api/isOk`. The `local` profile loads `.env` and applies any overrides in `.env.local`. Process environment variables take precedence. Use [the backend environment example](secureherai-api/.env.example) to check the variable names.

In a second terminal:

```sh
cd secureherai-app
npm ci
npm run web
```

Open `http://localhost:8081`. Use matching hostnames for the app and API during web development so browser session cookies work. For Android use a local Android SDK and JDK with `npm run android`. Set `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8080` for the default Android emulator. For a USB device run `adb reverse tcp:8080 tcp:8080` and set `EXPO_PUBLIC_API_BASE_URL=http://localhost:8080`. Put the frontend API URL and local emergency number in the app's ignored `.env.local`.

Manual SOS, Firebase sign-in, responder coordination, reports, and the OpenFreeMap basemap work through the core app. Set `MAIL_HOST` to enable trusted-contact email.

### OpenStreetMap search and directions

For local testing, set these public demo endpoints in `secureherai-api/.env.local` and restart the API in the `local` profile.

```dotenv
MAP_SEARCH_PROVIDER=photon
MAP_SEARCH_URL=https://photon.komoot.io
MAP_ROUTE_URL=https://valhalla1.openstreetmap.de
```

Choose a starting point and destination, then select a travel mode to calculate or switch the route. Tap an incident or saved-place pin for a summary and a link to the full record. **Incident pins** and **Report density** use approximate locations from public reports. **My report pins** shows your own non-public reports with a location. Configure your own map provider endpoints when deploying the app. [Photon usage](https://github.com/komoot/photon#demo-server) · [Valhalla usage](https://valhalla.github.io/valhalla/#demo-server)

### Optional speech worker

On Windows, run `.\secureherai-api\speech\start.cmd` from the repository root. It reuses an installed worker or creates a Python 3.12 environment. Keep the terminal open. On other platforms, install `speech/requirements.txt` in a virtual environment and run `python -m uvicorn app:app --host 127.0.0.1 --port 8090` from `secureherai-api/speech`.

With the local Spring profile, a missing or blank `SPEECH_URL` defaults to `http://127.0.0.1:8090`. Set `SPEECH_ENABLED=false` to disable the optional server transcription service. Other profiles require an explicit worker URL. Restart the API after changing its environment. [Local service readiness](http://localhost:8080/api/isOk?services) checks the database and speech worker without sending audio.

The first startup downloads the multilingual Whisper Small weights. The CPU worker detects speech language automatically. Set `WHISPER_MODEL` in the worker environment to compare another multilingual checkpoint, including the previous `sha1779/Faster_BengaliRegionalASR` model. Emergency audio stays within your app infrastructure. [Faster Whisper](https://github.com/SYSTRAN/faster-whisper)

**Safety Mode** combines nearby report warnings with optional automatic SOS. Open **Settings → Safety Mode → Set up detectors** or use the final setup step. Teach a phrase to each device, or test the tilt sequence on Android. Turn on the detectors you want. Only starting Safety Mode arms them. Voice and motion both work independently. No transcription worker or Gemini key is needed for these triggers.

Start from Overview or Safety map. Choose 30 minutes, one hour, two hours or **Until stopped**. Android runs one foreground service with an ongoing notification, even when you leave the screen. Force-stop, reboot, microphone conflicts and power-saving restrictions can interrupt it. Web location requires a visible page. A suspended tab may stop detecting speech. **I'm safe** stops monitoring without cancelling any SOS or its queued delivery. See [device checks](TEST_GUIDE.md#safety-mode).

A match attempts SOS immediately and pauses both detectors. Once the last active SOS closes and pending delivery finishes, the selected detectors resume if Safety Mode is still running. With Voice SOS armed, manual, tilt and voice triggers save up to 20 seconds of preceding audio. Voice matches carry a Voice trigger label. Training and practice never save recordings. The device-specific detector can miss whispers or respond to playback. Test under realistic conditions and keep manual SOS available.

**Case evidence** can be captured directly on Overview during an SOS. Completed captures on an existing case save automatically for the case owner, uploader, assigned responders and admins. Selected files and new report drafts can be reviewed before submission. Publishing a report leaves its files private until the uploader explicitly publishes each one. SOS files can be published only through a linked public report. Existing opt-outs from responder access are retained.

### Optional Docker API check

The image runs the Spring Boot API using the existing Supabase database. Build the JAR first from `secureherai-api`, then run `docker build -t secureherai-api:local .`. Mount `.env`, the Firebase credential, and the Supabase CA as read-only files under `/app`. Supply the same `EMERGENCY_NID_KEY` securely or mount the private safety file at `/app/.local/safety.env` read-only. Mount `.env.local` when using local overrides, and use Linux paths for mounted files in those overrides. Run the `local` profile to load the mounted configuration. Set `SPEECH_URL=http://host.docker.internal:8090` when calling a speech worker running on Windows. Use a volume for `/app/data/media` if storing files locally across container restarts.

### Contact SMS, nearby notices and trips

- After signing in, choose Home in Saved places, add a trusted contact, and review your emergency profile. Enter your NID manually or check the digits after scanning your card. For optional NID storage, set a stable server-only `EMERGENCY_NID_KEY` generated with `openssl rand -base64 32`. Keep a private backup. The local Spring profile reads `secureherai-api/.local/safety.env` before `.env` and `.env.local`. Existing environment variables take precedence.
- Enable **Text trusted contacts during SOS** and select eligible contacts. Set `ANDROID_DIRECT_SMS_ENABLED=true` before Android prebuild and `SOS_SMS_ANDROID_RELAY_ENABLED=true` on the API. On Android, choose a default SMS SIM, grant SMS and notification permissions, sync contacts and link this phone in Settings. Android uses the configured SIM online and offline. Web uses Firebase push to wake the paired phone. With location sharing enabled for a contact, texts and email can include a map link to the recorded position. The email also includes a protected link for live updates. A recipient can keep a map link after cancellation. Carrier charges apply. [Android SEND_SMS](https://developer.android.com/reference/android/Manifest.permission#SEND_SMS)
- To test nearby notices, enable `NEARBY_NOTICES_ENABLED=true` and opt in separately as a sender and recipient. The recipient enters **Safety Mode** to establish coarse presence. Enable the PostGIS extension before applying V11 to activate its spatial index. The service can also use the indexed coordinate grid. [Supabase PostGIS](https://supabase.com/docs/guides/database/extensions/postgis)
- Create a separate private Supabase bucket for `MEDIA_S3_DOCUMENT_BUCKET` when using S3. Responder applicants upload a supporting document and administrators review it in the app. Application decisions remain with administrators. [Supabase private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals)

## Bangladesh historical data

Open **Reports > District history** or **Safety map > District history**. Historical imports appear only as district totals. Personal and community reports retain their normal visibility and map behavior.

V27 retires the individual news queue. Spring checks ten minutes after startup and once a day for a missing monthly refresh. It reads [The Daily Star index](https://www.thedailystar.net/sitemap.xml) only when due. No AI service or additional API key is needed. See the [research notes](research/README.md) for the different sources and limitations.

## Windows development server

Run one Metro server on port 8081 for both web and Android. On Windows the app limits Metro to two workers and 32 simultaneous cache operations. Stop Metro before updating Expo or running npm installs. After changing dependencies, restart Metro with `npx expo start --dev-client --localhost --port 8081 --clear` from `secureherai-app`. For native dependency changes, also rebuild with `.\run.cmd android --build` from the repository root.

If Windows still reports `EMFILE` during Fast Refresh, use `cmd.exe /c "set CI=1&& npm run web"` in PowerShell for a session without file watching. Restart that session after source edits. The normal `npm run web` command restores Fast Refresh.

## Verify

The client pins patched versions of the CSS selector parser and test tooling through npm overrides. Recheck these pins after upgrading Expo, Jest or React Native SVG. Use Node 24, run `npm ci` from `secureherai-app` and verify `npm ls --all`, `npm audit`, `npx expo install --check` and `npx expo-doctor` before testing both bundles.

```sh
cd secureherai-api
./mvnw test
cd ../secureherai-app
npm run typecheck
npm test -- --runInBand --watchAll=false
npm run build:web
npm run build:android:bundle
```

On Windows use `mvnw.cmd test`. The Android bundle command verifies JS bundling. Use `npm run android` with the Android toolchain for native compilation and device testing.

On Windows the Expo plugin in `plugins/withWindowsCmake.js` puts native build files under `GRADLE_USER_HOME/shai-cxx`, shortens object paths and limits simultaneous C++ compiles to two. If you already have a generated Android project from before the plugin was added, run `npx expo prebuild --platform android` once from `secureherai-app` before rebuilding.

Use disposable accounts and a local mail inbox for test alerts. Register a user, add a trusted contact, send a manual SOS, retry the same request, then confirm that the alert appears once and that its delivery status reports provider acceptance independently of a human response. Test voice with English and Bangla clips, location permission denied, an unrelated phrase, and an unavailable speech worker. Check that a different account cannot open private reports or attachments.

Run `node secureherai-api/smoke.mjs` against a disposable test database with `LOCAL_EMAIL_CODE_AUTH_ENABLED=true` and a standalone Mailpit instance. The smoke script creates accounts and sends test email. Override `SECUREHER_SMOKE_API` and `SECUREHER_SMOKE_MAILPIT` if the local ports differ. Set `SECUREHER_SMOKE_MAPS=available` once Bangladesh search and routing are configured. Set `SECUREHER_SMOKE_VOICE_FILE` and optionally `SECUREHER_SMOKE_NEGATIVE_VOICE_FILE` to test speech with labeled WAV clips. Use `SECUREHER_SMOKE_VOICE_LANGUAGE=bn` and `SECUREHER_SMOKE_VOICE_PHRASE` for a Bangla clip and its expected trigger phrase.

To measure voice phrase detection without creating alerts, run `python secureherai-api/speech/benchmark.py clips.json` against the local speech worker on port 8090. The manifest is a JSON array whose entries contain `file`, `language`, `phrase`, and `positive`. Supply `duration_seconds` on every negative clip in a group to report false triggers per audio hour. The benchmark uses automatic detection by default and groups results by the labeled language and recording condition. Use model language codes such as `bn` with `--language-hints`. Keep actual whisper recordings separate from speech with reduced volume.

For a standalone comparison on the same manifest, run the worker's Whisper model with `python secureherai-api/speech/benchmark.py clips.json --local-whisper sha1779/Faster_BengaliRegionalASR` in the speech worker environment. For Meta OmniASR CTC 300M v2, install CPU PyTorch, PyAV, and Transformers 5.24.1 in a separate Python 3.12 environment and run `python secureherai-api/speech/benchmark.py clips.json --omniasr --revision fb9c4942543c9f3dbfa09df7d448618dd47cd1b5`. Pass a downloaded checkpoint directory to `--omniasr` for offline use. Per-clip timings begin after model initialization. [OmniASR CTC](https://huggingface.co/docs/transformers/v5.24.1/en/model_doc/omniasr_ctc)

For Gemini comparisons, add `GEMINI_API_KEY` to the backend environment. After packaging the API, run this from `secureherai-api`:

```powershell
java '-Dloader.main=com.secureherai.secureherai_api.service.GeminiFixtureBenchmark' -cp target/secureherai-api-0.0.1-SNAPSHOT.jar org.springframework.boot.loader.launch.PropertiesLauncher speech clips.json
```

Mark generated audio entries with `"synthetic": true`. For fabricated PDFs, use `documents` and a manifest with `file`, `synthetic` and `expected` fields. The expected fields are `name`, `agency`, `badgeReference` and `expiresOn`. Use `null` for missing fields. Keep personal recordings and real credentials on the private path. [Gemini API unpaid terms](https://aistudio.google.com/docs/terms#unpaid-services)

### Identity verification

**Optional CPU OCR backup.** With Node.js 24 on the API host, run `npm ci --prefix secureherai-api/ocr` from the repository root, then restart Spring from `secureherai-api`. The install prepares English and Bengali data locally. Use `LOCAL_OCR_DIRECTORY` for a different worker directory or `LOCAL_OCR_ENABLED=false` to disable it. The Java-only Docker image requires Node and this directory added separately. Run `./mvnw "-Docr.integration=true" test` from the API folder to include the synthetic card check.

Open **Settings → Edit profile**. Use **Personal** for your name, birth date, phone and photo, **Medical** for optional information for assigned responders, and **National ID** for your number and review status. All sections share one save action.

Under **National ID**, enter the number or choose **Scan ID**. Check the digits and choose **Save and verify**. A typed number alone is saved without a photo check. If the check fails, try another photo, correct the details or choose **Send for review**.

A scan by itself does not submit a review. A review photo is encrypted for up to seven days and removed on a decision, withdrawal or a change to name, birth date or NID. Protect database backups and keep the encryption key separate.

Gemini 3.1 Flash-Lite can extract the name, date of birth and NID. Spring compares all three with the saved details. A full match earns the green **NID checked** badge and removes the review photo. Only explicit escalations go to **Admin dashboard → Identity reviews**. Reviewers compare the saved fields directly against the submitted document. There is no government lookup. Staff permissions require separate administrator approval.

Set `GEMINI_API_KEY` on the backend only. The regular ID and responder forms offer Google processing when the key is set, the selected model is supported and `GEMINI_DOCUMENT_DAILY_LIMIT` is positive. The scan and upload actions explain Google processing before selection. The app records consent with the submitted document. Previous uploads retain their original consent. Check [Gemini terms](https://aistudio.google.com/docs/terms) before sending any personal data. Use fictional documents when testing with unpaid services.

`GEMINI_DOCUMENT_MODEL` defaults to `gemini-3.1-flash-lite` for extraction. Leave it unchanged. New staff comparisons use `gemini-decision-2` with the same backend key and budget. The daily limit defaults to 50 attempts per API process per UTC day and resets on restart. Set it to 0 to disable cloud document processing. Scanning and comparison are separate requests. See the [upload walkthrough](TEST_GUIDE.md#test-gemini-from-the-regular-upload-screens). The command-line benchmark also accepts `probe` to check two synthetic examples.


### Responder enrollment

Create and verify a personal account, sign in, then open **Settings → Responder access → Apply or check status**. Upload a private work document. Choose Police, Medical, Fire service, Security, or Other and enter your badge or staff ID, station, and work address. An administrator reviews the application under **Settings → Review responder applications** after comparing the current document with the application. For new opt-in uploads, Gemini Decision 2 checks the name, staff ID, service and branch against the credential in one request. The [staff comparison pilot](docs/staff-comparison.md) explains the results and limits. Older opt-ins allow only document extraction. Inspect all pages before approving. A replacement requires a fresh review. After approval, sign in again and set your status to **Available** in **Settings → Edit profile**. Invitations appear in Alerts.

For a new installation without an administrator, an operator can assign the first verified administrator using the Supabase SQL editor or `psql`. Confirm the exact account email before running the update, and use the configured schema if it differs from `secureher`. The administrator signs in again afterward.

```sql
update secureher.users set role = 'ADMIN'
where lower(email) = lower('operator@example.test') and role = 'USER' and is_verified and is_enabled
returning id, email, role;
```

## Optional service credentials

- **Supabase.** Use the host, port `5432`, and username from **Connect → Session pooler**. Set `sslmode=verify-full` in the JDBC URL and point `sslrootcert` to the Supabase CA on this computer. Open the app with the configured `DB_SCHEMA`, and keep that schema outside the exposed Data API schemas. To store media in Supabase, configure a private bucket and supply the S3 endpoint, region, and server-only credentials. [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Supabase TLS](https://supabase.com/docs/guides/platform/ssl-enforcement)
- **Existing attachments.** Keep the original media files when enabling S3. If they were written to a previous container volume, copy them to `MEDIA_DIRECTORY` with their original paths. Set `MEDIA_LEGACY_BACKEND=local` if attachments uploaded before V4 live there, or `s3` if they live in the configured S3 bucket. V4 records the storage backend for new uploads and queues physical deletion after the database commits. When changing S3 buckets, copy existing objects with their original keys before changing the endpoint or bucket.
- **Firebase sign-in.** Set the Firebase client variables in `secureherai-app/.env` and the backend service-account path in `FIREBASE_SERVICE_ACCOUNT_PATH`. Run Spring from `secureherai-api` with the `local` profile to load its `.env`. Firebase handles verification emails, password resets, and Google sign-in. Keep the API's legacy email-code login off for regular use.
- **Google OAuth callback.** Both web sign-in and **Settings → Link Google account** use the Firebase redirect handler `https://secureherai.firebaseapp.com/__/auth/handler`. Add that exact URL under **Google Auth Platform → Clients → Web application → Authorized redirect URIs**. Match the client ID to the value shown in the Google error details and the Google provider in Firebase Authentication. Add `localhost` under **Firebase Authentication → Settings → Authorized domains** for local testing. `OAUTH2_WEB_REDIRECT_URI` belonged to the previous Spring flow. [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin) · [OAuth client setup](https://firebase.google.com/docs/auth/faq-and-troubleshooting)
- **Existing account migration.** Temporarily enable `LOCAL_EMAIL_CODE_AUTH_ENABLED=true` for the migration window. An existing user signs in with their old credentials and email code, then links a verified Google identity with the same email from Settings. A conflicting email on the Firebase sign-in screen does not link an account on its own. Disable the email-code routes again when migration is complete.
- **Android push.** Configure the Firebase Android package `com.cse408project.secureheraiapp`. Put `google-services.json` in `secureherai-app` before prebuild, or set `ANDROID_GOOGLE_SERVICES_FILE` to override its path. Set `FIREBASE_SERVICE_ACCOUNT_PATH` to the backend's private service account JSON path. Enable background notifications in Settings and verify receipt and tap-through on a physical device.
- **Browser push.** Set the backend's VAPID public key, private key, and contact subject. Serve web on HTTPS or localhost. In Settings, enable background notifications, grant permission, background the web app, and send a test alert from a second account. The message opens the Alerts screen.
- **Email.** Use Mailpit for local-only delivery tests. For Gmail SMTP on port 587 use `MAIL_AUTH=true` and `MAIL_STARTTLS=true`. An email address in `MAIL_USERNAME` is used as the sender when `MAIL_FROM` is empty. Set `MAIL_SSL=true` for a provider that requires implicit TLS on port 465.

Keep secrets in ignored local environment files or the backend's secret store. Test provider integration separately from local smoke tests.
