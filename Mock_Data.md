# SecureHerAI mock data and responder verification

Updated 15 December 2026 · Bangladesh · 64 districts · Database migration V31

Use your usual account to explore published examples. Use the [standalone web simulation](demo/README.md#standalone-interactive-simulation) to act as a fictional participant, test a responder document or send an SOS without contacting anyone.

## Try guided setup

In the [standalone simulation](demo/README.md#standalone-interactive-simulation), choose **Safety setup**. This fictional nurse has a verified email and trusted contacts. The account starts with 2 of 6 checks complete and no open SOS. A saved place named Home still needs to be selected as the emergency Home.

1. Choose **Edit personal details** to try adding a callback number. Use fictional details only. Choose **Choose Home** to select a saved place.
2. Open **Manage contacts** and **Review medical details**. A profile review can be saved without entering medical details or a National ID.
3. Save a voice phrase. The simulation omits push registration and SMS checks. Real accounts have eight checks, including these two.

Use **Skip for now**, reload, then choose **Continue setup** to return to the first missing item. Switching to **Student** shows a completed profile. Hosted generated accounts stay locked. Use the simulation to sign in as them.

## Test a responder application

[Download the fictional medical document](output/pdf/SecureHerAI-responder-test.pdf). It belongs to **Nila Rahman**, the **Student** in the simulation. A different profile name should produce a name mismatch. Keep your own account details unchanged.

1. Start the simulation using the [Windows instructions](demo/README.md#start-on-windows). If an older simulation is running, finish that session before restarting. Stopping it discards that session’s changes. Run `npm.cmd start --prefix demo` from the project root to build the latest version. Omit `--reuse` after code changes.
2. Open [the local simulation](http://127.0.0.1:8181) in two tabs. Select **Student** in one and **Admin 1** in the other. If you also want to test the Student SOS, do that before approving the application.
3. In Student, open **Settings → Responder access**. Open the application, upload the PDF, and enter the fields below. The optional cloud comparison can stay off.
4. Select **Choose workplace on map** or **Change work pin**. Paste the coordinate pair into search, press **Search** and confirm **Use this workplace**. Keep the written address in the address field.
5. Submit. In Admin 1, open **Admin dashboard → Account directory**, search for `person1@example.test`, then choose **View profile → Review application**. Open the document, compare the details and inspect the work pin. Only approve fictional examples in the simulation.
6. Reopen Student after approval to pick up the new permissions. Check **Settings → Responder details** and the **Response** inbox.

| Form field | Exact value |
|---|---|
| Profile name | Nila Rahman |
| Service | Medical |
| Badge or staff ID | DEMO-7426 |
| Station or branch | Orchid Training Clinic |
| Work address | Unit 14, Demo Centre, Dhaka, Bangladesh |
| Work pin, latitude first | `23.79747, 90.42404` |

The document, clinic and staff ID are fictional. The coordinates are a test point supplied for this exercise. The document comparison checks name, service, badge and branch. The reviewer checks the address and map position separately. Successful text matching alone grants no responder access. Supporting documents expire after 30 days.

### Additional checks

| Scenario | Expected result |
|---|---|
| Select **Applicant** or **Badge mismatch** | The first has a matching document. The second has an incorrect badge. |
| Open a pending review, then edit the application in the applicant tab | The old review is rejected. Refresh and review the latest details. |
| Replace the supporting document during review | A decision based on the previous document version is rejected. |
| Change an approved station, service, badge or pin | The old approved details and duty status stay active during review. Approval updates the workplace without moving live GPS. |
| Use **Declined applicant** | Read the feedback, upload a corrected document and resubmit. |
| Sign in as a personal account | Admin directory and review endpoints remain restricted. |
| Open **Admin dashboard** | Review queues and a seven-day chart appear together. The account directory contains searchable profiles, work pins, verification, document dates, duty status and activity totals. |

## What is in Supabase

Read-only snapshot of the development database on 14 December 2026. Counts can change as accounts submit or review records.

| Record | Count | Where to check |
|---|---:|---|
| Generated accounts | 936 | 780 personal accounts and 156 responders |
| Generated responders | 156 | 75 police, 48 medical, 19 fire service and 14 other |
| Approved workplace pins | 156 | 156 distinct coordinate pairs and 156 fictional addresses |
| Existing administrators | 2 | No additional admin accounts were imported |
| Trusted contact links | 1,610 | Owned by their respective accounts |
| Saved places | 1,560 | Home and other favorite places |
| Reports | 2,079 | 1,808 public, 271 with restricted visibility |
| Report attachments | 206 | Generated illustrations |
| SOS alerts | 440 | Historical and active scenarios |
| Responder assignments | 444 | An SOS can involve several responders |
| Inbox entries for generated accounts | 5,823 | Existing recipients retain ownership |
| Pending generated responder applications | 78 | Admin review queue |

**Normal web and Android apps.** Open **Reports → All reports** or **Safety map → See all**. Generated records use the regular lists, details and map with a Generated label. There is no separate Practice screen. Use **Layers → Report density** for the heatmap. Turn on **Incident pins** to see individual pins over it. District news history stays separate.

**Account boundaries.** Public reports are visible across accounts. Inbox items, contacts, private reports, documents and assignments have owners. Generated identities in Supabase are locked. They count in the generated examples and mapped coverage, and cannot take a live emergency assignment. Importing historical events does not resend them. New SOS events in the ordinary app can contact real recipients.

**Standalone simulation.** The initial population includes two training admins in addition to the 936 fictional people. The simulation starts with 5,694 inbox entries and creates a new training report every five minutes. It uses its own short-lived PostgreSQL database, test storage and role selector. External delivery is disabled. Use [the test guide](TEST_GUIDE.md) for physical Android testing.

## Workplace coverage and recommendations

In **Settings → Edit profile**, enter an occupation, address and workplace pin. A profile photo is optional and helps assigned responders recognize the sender. Home remains a saved place. Workplace density is independent of the current GPS location and of incident activity.

- The app recognizes selected service categories and common English and Bangla job titles such as doctor, nurse, firefighter, police officer and security guard.
- For a personal account without an application, Settings counts mapped responders within 5 km of the saved workplace and shows the relevant service count. Generated entries are identified. The count describes registered workplaces, independent of current duty availability.
- The app suggests applying when fewer than three responders are mapped nearby or the selected service has no local coverage. The 5 km radius and three-person threshold are design choices for testing. No one is signed up automatically.
- Test a recognized job at a busy station and then at an isolated test pin. Move the simulated GPS without changing the workplace. The count should stay the same. Clear the workplace or enter an unrelated job to remove the suggestion.

## Map activity and SOS scenarios

[Area scoring](secureherai-api/src/main/java/com/secureherai/secureherai_api/service/AreaActivityService.java) uses public reports from the last 90 days in 0.01-degree grid cells. Reports from the same contributor, category and day in the same cell count once. The most recent 14 days have weight 1, up to 45 days weight 0.6, and older eligible reports weight 0.3. One contributor adds at most 3 points per cell.

| Indicator | Rule |
|---|---|
| Unknown | Fewer than three distinct contributors |
| Green | At least three contributors and a score below 3 |
| Yellow | Score from 3 to below 8 |
| Red | Score of 8 or more |

In the simulation, start **Going outside** and move through the four scripted stops from south to north. Check Unknown, green, yellow and red in order. Test **I’m safe** separately from resolving an SOS. Use the Student, Trusted contact, Nearby resident and Police tabs to verify approximate nearby notices, authorized profile access, acceptance, arrival and resolution. Include cancellation, multiple responders and reconnection in repeat runs. The [rehearsal](demo/README.md#rehearsal) covers manual and voice activation.

## Reproduce the checks

Run from the repository root with the standalone simulation stopped. The stricter PDF check requires the local OCR dependencies listed in the [setup guide](demo/README.md#start-on-windows).

```powershell
npm.cmd test --prefix demo -- --require-ocr
```

This uses a disposable database. It exercises role restrictions, credential updates, workplace counts, reports, protected evidence, SOS delivery and the sample PDF. The [generator](demo/nationwide.mjs), [seed](demo/seed.sql) and [integration checks](demo/verify.mjs) describe the scenarios. See [publication instructions](demo/README.md#with-a-normal-account) for rebuilding a designated development project. The existing Supabase project already contains the dataset.

## Research limits and reference material

Geographic anchors come from populated places, markets and stations within district boundaries. The [source and licensing notes](demo/README.md#rebuilding-and-publication) describe the inputs. Synthetic pins demonstrate scoring and workflow behavior. They cannot establish crime risk, the location of a real station or real emergency response times. Keep generated records out of observational analyses and use a clean database before public deployment.

These sources from the original plan are leads for separate validation. District-level totals cannot supply exact incident coordinates.

| Source | Potential use |
|---|---|
| [Dhaka Metropolitan Police](https://dmp.gov.bd/crime-data/) | Official crime statistics |
| [Bangladesh Crime Statistics](https://data.mendeley.com/datasets/zt72g9wxh8/1) | Police-division and monthly statistics from 2020–2025 |
| [CrimeDataBD](https://data.mendeley.com/datasets/d7vzpcdzcw/4) | Newspaper-derived crime records |
| [BRAC research](https://www.brac.net/stay-informed/the-good-feed/nudging-bystanders-to-fight-sexual-harassment-make-perpetrators-think-twice/) | Realistic public transport harassment scenarios |
