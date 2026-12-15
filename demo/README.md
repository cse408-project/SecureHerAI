# Bangladesh test data

## With a normal account

Open **Reports → All reports** or **Safety map** after signing in. Purple report pins, cards and details identify generated incidents. Select **See all** to fit Bangladesh. In Layers enable **Report density**. Pins hide by default in this view. You can show both by enabling **Incident pins**. All public reports contribute to density. Recent reports contribute to activity zones and real trip alerts when **Going outside** is active. Trip warnings indicate when they include generated reports.

The data lives in the application tables. Each person has their own contacts, saved places, reports, SOS history and inbox. Existing accounts retain their own records. Administrators can review the generated documents in the usual queues. Generated people have reserved test addresses and locked accounts. Generated responders do not take live dispatch slots. Use the standalone simulation below to operate the fictional accounts and try their entire workflow.

For a fresh, designated development project, start the API once to apply migrations. Run `npm.cmd run upload --prefix demo` with the private database and identity key configured. This runs the isolated scenario first, validates it and imports one complete dataset in a transaction. Repeat runs verify existing data. It creates no additional administrators. Seeded inbox entries belong to their original recipients. Importing historical events does not dispatch them again. New SOS events use normal recipient, location, opt-in and delivery rules.

Use a separate empty database for public deployment. Generated data changes actual statistics and warnings and must be excluded from research on observed incidents.

## Standalone interactive simulation

For a full cross-tab exercise, this local training build uses a separate Spring process, PostgreSQL cluster and media directory. No Docker or Supabase setup is required. Each launch generates a fresh population. No demo login route or generator ships in the normal API. The demo never reads the live API configuration. All participants, locations of incidents, credentials, route estimates and notifications are fictional.

## Start on Windows

Use the same Node and JDK as the project. From the repository root, install the dependencies once.

```powershell
npm.cmd ci --prefix secureherai-app
npm.cmd ci --prefix secureherai-api/ocr
npm.cmd ci --prefix demo
```

For microphone practice, run `.\secureherai-api\speech\start.cmd` in its own terminal. The demo only uses the local speech worker. Then start the simulation.

```powershell
npm.cmd start --prefix demo
```

Open [the standalone training site](http://127.0.0.1:8181) once the ready message appears. Use the exact loopback address. Open a fresh tab for each participant. Each tab stores its own temporary sign-in. The usual web app at localhost:8081 and API on 8080 remain separate. The map uses the app's existing online basemap. Place name search uses sample places. You can paste a latitude and longitude pair directly into search. Route lines use a local fixture and are unsuitable for real travel.

To try the responsive site on an Android phone with USB debugging enabled, run both commands, then open the same link in Chrome on the phone.

```powershell
adb reverse tcp:8181 tcp:8181
adb reverse tcp:8180 tcp:8180
```

This is a web simulation. Use the [device guide](../TEST_GUIDE.md) separately to test the Android application, notifications, SIM and background behavior.

## Test the supplied responder PDF

Follow the [sample application](../Mock_Data.md#test-a-responder-application) for the exact form values and pin. It uses the Student account, so complete any Student SOS exercises first. To require all four OCR fields to match, use `npm.cmd test --prefix demo -- --require-ocr` while the simulation is stopped.

## Rehearsal

Choose **Safety setup** for the [first sign-in walkthrough](../Mock_Data.md#try-guided-setup). Use **Controls → Switch role** to move to the other scenarios.

1. Choose **Student**. Select **Controls → Going outside**, then a position. From south to north the four stops exercise unknown, green, yellow and red. Keep the tab visible for at least 30 seconds per change. Real trip monitoring uses a dwell time to avoid repeated warnings.
2. In other tabs choose **Police**, **Trusted contact**, **Nearby resident** and **Admin 1**. The police Response page also has pending examples. The student starts without an active alert.
3. Use manual SOS or practice “help me” before arming Voice SOS. The two assigned contacts and other simulated recipients see in-app updates. The nearby notice exposes only a coarse area. External delivery, browser push registration and phone actions are disabled. No real emergency service receives the alert.
4. Accept the new invitation in Police, view the emergency profile, progress through en route and arrival, then resolve. For a solo run, select **Controls → Automate SOS response** in the student tab before triggering the alert. Wait about 45 seconds. The simulation uses the application's responder transitions. Leave automation off when a human controls the responder.
5. Create a report and attach sample evidence. Examine reports, claims, co-authors, visibility and map activity. Change route modes on the map. To test reconnection, set the student tab to Offline in browser developer tools during a manual SOS. Restore connectivity and retry the pending request within five minutes. Check that the same alert is used.
6. In Admin, review the **Applicant** (person4@example.test) and the **Badge mismatch** (person5@example.test). View the document, compare fields, and decide. The student has a simulated approved identity, the trusted contact has an encrypted pending example, and the nearby resident has a declined example. The synthetic credentials use local CPU OCR when installed. Approval changes the applicant's permissions, so reopen the Applicant session. The **Declined applicant** can submit replacement details. Use **Switch role** to change participants. Use only fictional documents.

## Reset and verify

Close the demo tabs. From the root in another PowerShell terminal, end the run with the stop command below. When the launcher exits, its temporary database and media are discarded. A new launch generates the same scenario IDs and relative dates.

```powershell
npm.cmd run stop --prefix demo
npm.cmd start --prefix demo -- --reuse
```

Wait for the first process to exit before restarting. Omit `--reuse` after changing the API or web app. If a run crashes, keep ports 8180, 8181 and 55439 free for the next run. Generated files stay under the ignored `demo/.runtime` directory.

With the demo stopped, run `npm.cmd test --prefix demo` for a disposable integration test. It uses the regular migrations, application authorization, document review, map scoring, SOS and responder APIs. The two synthetic admins are isolated from the two live administrators. Nothing is imported from live users or sent back to them.

The database starts with 780 residents, 156 responders, two training admins, 1,610 contacts, 1,560 places, 2,079 reports, 440 alerts, 78 pending applications, 206 illustrated evidence files and 5,694 inbox entries. One new training report is added every five minutes. Keep authentic district history in the ordinary app. These samples are for functionality and repeatability studies only. They cannot establish neighborhood risk or real emergency response performance.


## Rebuilding and publication

The committed [anchors](anchors.json) were selected from the Bangladesh [GeoNames gazetteer](https://www.geonames.org/export/) under CC BY 4.0. We retain populated places, markets and stations within the app's existing [geoBoundaries Bangladesh district polygons](https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/). To refresh anchors, download [BD.zip](https://download.geonames.org/export/dump/BD.zip) and run `python demo/anchors.py path/to/BD.zip`. Source updates may change the sample. The ordinary build is reproducible without internet access to the gazetteer.

We reuse 705 historical records aggregated by district from [Reza et al., 2025, Mendeley Data v1](https://doi.org/10.17632/7pmk97ffcs.1) under CC BY 4.0. That study is specific to one type of violence and uses news reports. It cannot estimate general crime rates. Of the 64 districts, 46 have publishable aggregates. Dhaka keeps 180 training reports, including four predictable GPS cells. Selection gives extra weight to broad areas mentioned by [Dhaka Tribune](https://www.dhakatribune.com/bangladesh/418118/muggings-surge-across-dhaka-as-residents-live-in). Each of the other 63 districts gets a coverage floor of 20 reports plus one per retained historical record. Missing or suppressed history gets the floor. No missing value means a district is safe. Locations are sampled around regional hubs with reproducible jitter and checked against boundaries. No source identifies the generated points as incident sites. The ordinary area algorithm scores the fictional public reports at generation time.

Stop the standalone demo before a fresh import. Apply Flyway through V29 first. The upload command writes generated rows to the normal tables of the configured development database. It retains the two existing administrators and does not publish interactive session changes.
