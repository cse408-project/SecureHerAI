# Dhaka simulation

This local training build uses a separate Spring process, PostgreSQL cluster and media directory. No Docker or Supabase setup is required. Each launch generates a fresh population. No demo login route or generator ships in the normal API. The demo never reads the live API configuration. All participants, locations of incidents, credentials, route estimates and notifications are fictional.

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

Open [the training site](http://127.0.0.1:8181) once the ready message appears. Use the exact loopback address. Open a fresh tab for each participant. Each tab stores its own temporary sign-in. The usual web app at localhost:8081 and API on 8080 remain separate. The map uses the app's existing online basemap. Place search is restricted to the sample places. Route lines use a local fixture and are unsuitable for real travel.

To try the responsive site on an Android phone with USB debugging enabled, run both commands, then open the same link in Chrome on the phone.

```powershell
adb reverse tcp:8181 tcp:8181
adb reverse tcp:8180 tcp:8180
```

This is a web simulation. Use the [device guide](../TEST_GUIDE.md) separately to test the Android application, notifications, SIM and background behavior.

## Rehearsal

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

The database starts with 150 residents, 30 responders, two training admins, 350 contacts, 300 places, 500 reports, 125 alerts, 15 pending applications, 80 illustrated evidence files and over 1,000 inbox entries. One new training report is added every five minutes. Keep authentic district history in the ordinary app. These samples are for functionality and repeatability studies only. They cannot establish neighborhood risk or real emergency response performance.
