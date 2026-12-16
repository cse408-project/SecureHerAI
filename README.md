# SecureHerAI

The development database contains [generated Bangladesh data](demo/README.md). Open **All reports** or **Safety map** after signing in. Generated public reports affect density, activity zones and trip warnings. Use the isolated simulation to test all roles without contacting real recipients.

[Web test guide](TEST_GUIDE.md#2-test-the-website) · [Android USB setup](TEST_GUIDE.md#3-test-on-an-android-phone) · [API testing](secureherai-api/TESTING_GUIDE.md) · [Original API list](secureherai-api/endpoints/docs/README.md)

SecureHerAI is an Android and web app for manual and voice SOS, trusted contacts, responder coordination, incident reporting, and maps. The repository contains an Expo client, a Spring Boot API, and an optional local speech worker.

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

With the local Spring profile, a missing or blank `SPEECH_URL` defaults to `http://127.0.0.1:8090`. Set `SPEECH_ENABLED=false` to disable voice processing. Other profiles require an explicit worker URL. Restart the API after changing its environment. [Local service readiness](http://localhost:8080/api/isOk?services) checks the database and speech worker without sending audio.

The first startup downloads the multilingual Whisper Small weights. The CPU worker detects speech language automatically. Set `WHISPER_MODEL` in the worker environment to compare another multilingual checkpoint, including the previous `sha1779/Faster_BengaliRegionalASR` model. Emergency audio stays within your app infrastructure. [Faster Whisper](https://github.com/SYSTRAN/faster-whisper)

Use **Overview → Voice SOS → Practice phrase** to check your normal or quiet voice without creating an alert. **Start listening** arms voice SOS on the dashboard for up to 30 seconds, with short recordings separated by a check. Say the phrase when the status reads **Listening now**. Cancelling or leaving the dashboard ends the listening session. A request already accepted by the API can still create an alert. Whispered speech has yet to be validated across microphones and background noise. Manual SOS remains available while speech is disabled or the worker is starting.

### Optional Docker API check

The image runs the Spring Boot API using the existing Supabase database. Build the JAR first from `secureherai-api`, then run `docker build -t secureherai-api:local .`. Mount `.env`, the Firebase credential, and the Supabase CA as read-only files under `/app`. Supply the same `EMERGENCY_NID_KEY` securely or mount the private safety file at `/app/.local/safety.env` read-only. Mount `.env.local` when using local overrides, and use Linux paths for mounted files in those overrides. Run the `local` profile to load the mounted configuration. Set `SPEECH_URL=http://host.docker.internal:8090` when calling a speech worker running on Windows. Use a volume for `/app/data/media` if storing files locally across container restarts.

### Contact SMS, nearby notices and trips

- After signing in, choose Home in Saved places, add a trusted contact, and review your emergency profile. Enter your NID manually or check the digits after scanning your card. For optional NID storage, set a stable server-only `EMERGENCY_NID_KEY` generated with `openssl rand -base64 32`. Keep a private backup. The local Spring profile reads `secureherai-api/.local/safety.env` before `.env` and `.env.local`. Existing environment variables take precedence.
- Enable **Text trusted contacts during SOS** and select eligible contacts. Set `ANDROID_DIRECT_SMS_ENABLED=true` before Android prebuild and `SOS_SMS_ANDROID_RELAY_ENABLED=true` on the API. On Android, choose a default SMS SIM, grant SMS and notification permissions, sync contacts and link this phone in Settings. Online SOS from either platform uses Firebase push to wake the paired phone. Offline Android uses its synced numbers. Carrier charges apply. [Android SEND_SMS](https://developer.android.com/reference/android/Manifest.permission#SEND_SMS)
- To test nearby notices, enable `NEARBY_NOTICES_ENABLED=true` and opt in separately as a sender and recipient. The recipient enters **Going outside** to establish coarse presence. Enable the PostGIS extension before applying V11 to activate its spatial index. The service can also use the indexed coordinate grid. [Supabase PostGIS](https://supabase.com/docs/guides/database/extensions/postgis)
- Create a separate private Supabase bucket for `MEDIA_S3_DOCUMENT_BUCKET` when using S3. Responder applicants upload a supporting document and administrators review it in the app. Application decisions remain with administrators. [Supabase private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals)

## Bangladesh historical data

Open **Reports > District history** or **Safety map > District history**. Historical imports appear only as district totals. Personal and community reports retain their normal visibility and map behavior.

V27 retires the individual news queue. Spring checks ten minutes after startup and once a day for a missing monthly refresh. It reads [The Daily Star index](https://www.thedailystar.net/sitemap.xml) only when due. No AI service or additional API key is needed. See the [research notes](research/README.md) for the different sources and limitations.

## Windows development server

Run one Metro server on port 8081 for both web and Android. On Windows the app limits Metro to two workers and 32 simultaneous cache operations. After changing Metro configuration, stop the old server and run `npm run web -- --clear` once in `secureherai-app`.

If Windows still reports `EMFILE` during Fast Refresh, use `cmd.exe /c "set CI=1&& npm run web"` in PowerShell for a session without file watching. Restart that session after source edits. The normal `npm run web` command restores Fast Refresh.

## Verify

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

If Ninja reports a long filename or fails to create a CMake directory on Windows, use a short checkout path such as `D:\SecureHerAI` and set `GRADLE_USER_HOME` to a short path such as `D:\gradle-cache`. Install the Expo dependencies within that checkout so the native build also gets a short `node_modules` path.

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

Open **Settings ? Edit profile**. Use **Personal** for your name, birth date, phone and photo, **Medical** for optional information for assigned responders, and **National ID** for your number and review status. All sections share one save action.

Under **National ID**, type the number or use **Scan ID**. Check the digits. To verify your details, select **Request verification** before saving. One photo works for both steps. With a saved number, choose **Add ID photo** to request review. Sharing with Google is optional and requires explicit consent. Without it, the API can use CPU recognition. If cloud comparison returns no fields, the reviewer can receive local suggestions. OCR reads the first PDF page only. Check all pages manually. OCR alone cannot approve a user or responder.

A scan by itself does not submit a review. A review photo is encrypted for up to seven days and removed on a decision, withdrawal or a change to name, birth date or NID. Protect database backups and keep the encryption key separate.

Gemini 3.1 Flash-Lite can extract the name, date of birth and NID. Spring compares all three with the saved details. A full match earns the green **NID checked** badge and removes the review photo. Incomplete comparisons and manual requests go to **Admin dashboard ? Identity reviews**. Reviewers compare the saved fields directly against the submitted document. There is no government lookup. Staff permissions require separate administrator approval.

Set `GEMINI_API_KEY` on the backend only. The regular ID and responder forms offer Google processing when the key is set, the selected model is supported and `GEMINI_DOCUMENT_DAILY_LIMIT` is positive. Each document needs uploader consent. Previous uploads retain their original consent. Check [Gemini terms](https://aistudio.google.com/docs/terms) before sending any personal data. Use fictional documents when testing with unpaid services.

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
