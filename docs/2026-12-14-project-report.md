# SecureHerAI project report

14 December 2026

> Historical snapshot. Use the [current setup](../README.md) and [test guide](../TEST_GUIDE.md) for today’s build.

## Final project status

The core rebuild is complete and committed in `c7f9a90`. The project is ready for **real-device testing and a controlled pilot**, but I would not consider it production-ready for emergency use yet.

I rechecked [PLAN.md](../PLAN.md), the implementation and the recorded verification results.

**465 automated application tests passed**, along with three dataset tests, TypeScript, ESLint, Android and web exports.

## 1. What is already completed

| Feature | Status |
|---|---|
| Firebase email and Google authentication | ✅ Implemented |
| Supabase PostgreSQL and migrations through V27 | ✅ Verified |
| Supabase private document and evidence storage | ✅ Verified |
| Administrator account `secureherai@gmail.com` | ✅ Configured |
| User, responder and administrator interfaces | ✅ Verified |
| Emergency profile, Home and trusted contacts | ✅ Implemented |
| Manual SOS and automatic location attachment | ✅ Verified |
| Responder assignment and acknowledgment | ✅ Verified |
| WebSocket real-time updates | ✅ Verified |
| Email notifications | ✅ Tested |
| Android Firebase push | ✅ Emulator verified |
| Personal SIM automatic SMS | 🟡 Physical testing required |
| Nearby user notifications | 🟡 Configuration and field testing |
| Going outside and activity warnings | 🟡 Field testing required |
| OpenStreetMap, routing, pins and density | ✅ Implemented |
| District history and monthly collection | ✅ Implemented |
| Report ownership claims and co-authorship | ✅ Verified |
| Evidence recording, uploading and playback | ✅ Verified |
| Identity and responder document review | ✅ Implemented |
| Multilingual voice SOS | 🟡 Partially complete |
| Android Assistant integration | 🟡 Prototype |
| Web Push notifications | 🟡 Live verification required |
| Production deployment | ⏳ Intentionally deferred |

---

## 2. What you need to do manually

### Priority 1 — Test with a physical Android phone

This is the most important remaining task.

You need:

- An Android phone with Google Play services.
- An active Bangladesh SIM with sufficient SMS balance.
- USB debugging enabled.
- A second phone or consenting trusted contact for receiving test messages.

Connect the phone and run:

```powershell
adb devices
adb reverse tcp:8080 tcp:8080
```

Then build the native application:

```powershell
cd secureherai-app
npm run android
```

Use the native development build for these checks. Expo Go cannot exercise the custom SIM module.

### Priority 2 — Verify these environment settings

Check these against your existing private environment files. I have not reread your credential values during this review.

**Backend**

| Variable | Required configuration |
|---|---|
| `SOS_SMS_ANDROID_RELAY_ENABLED` | `true` |
| `NEARBY_NOTICES_ENABLED` | `true` if enabling nearby notifications |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Existing service-account path |
| `EMERGENCY_NID_KEY` | Stable encryption key, privately backed up |
| `VAPID_PUBLIC_KEY` | Web Push public key |
| `VAPID_PRIVATE_KEY` | Web Push private key |
| `VAPID_SUBJECT` | Contact email URI |
| `MAIL_HOST` | Working SMTP provider |
| `GEMINI_API_KEY` | Backend only |
| `SPEECH_URL` | Running speech service endpoint |

**Frontend**

| Variable | Required configuration |
|---|---|
| `ANDROID_DIRECT_SMS_ENABLED` | `true` before native build |
| `EXPO_PUBLIC_API_BASE_URL` | `http://localhost:8080` with USB reverse |

Your existing Firebase and Supabase configurations should remain in place.

You do **not** need Docker, Twilio, BulkSMSBD or Google Maps to run the current architecture.

### Priority 3 — Configure automatic SMS inside the app

After installing the Android application:

1. Sign in.
2. Set a default SMS SIM in Android settings.
3. Add at least one trusted contact with a Bangladesh mobile number.
4. Enable automatic texts for that contact.
5. Enable **Text trusted contacts during SOS** in Settings.
6. Grant SMS and notification permissions.
7. Select **Sync offline contacts**.
8. Link the Android phone for online SOS delivery.

Then perform these controlled tests.

| Test | Expected result |
|---|---|
| Android SOS with internet | Alert recorded and eligible contacts notified |
| Android SOS without internet but cellular service | SMS sent using synced contacts |
| Web SOS with paired Android online | Paired phone sends SMS |
| Android phone locked | Background delivery works |
| Internet reconnects | No duplicate emergency text |
| Location permission denied | SOS remains usable |
| SMS permission denied | Other delivery channels remain functional |

Use consenting test recipients and clearly identified test alerts.

**Important:** Web-triggered SMS depends on the linked Android phone being reachable. A disconnected phone cannot immediately receive a web-triggered delivery request.

### Priority 4 — Verify real notifications

Test with two separate accounts.

- Android foreground notification.
- Android background notification.
- Android locked-screen notification.
- Browser notification while another tab is active.
- Browser notification after closing the website.
- Notification tap opening the correct alert.
- Trusted-contact email receipt.
- Responder acknowledgment appearing on the sender's dashboard.

Android FCM previously worked on the emulator. Live browser push remains unresolved from the earlier browser tests.

### Priority 5 — Verify the complete responder workflow

Create a disposable second account.

1. Open **Settings → Responder access**.
2. Apply as Police, Medical, Fire service, Security or Other.
3. Upload a fabricated test credential.
4. Sign in with `secureherai@gmail.com`.
5. Review and approve the application.
6. Sign back into the responder account.
7. Set availability to **Available**.
8. Send a controlled SOS from another account.

Verify that the responder can access the appropriate emergency profile, image, location, contact information and response controls.

Also verify that an ordinary nearby user cannot access those privileged details or accept the alert.

---

## 3. What is genuinely incomplete

There are still several areas where the implementation falls short of your original ambition.

### A. Voice SOS — the biggest remaining limitation

The current implementation supports:

- Multilingual speech recognition.
- Custom emergency phrases.
- Practice mode.
- A 30-second armed listening session.
- Automatic SOS creation following a recognized phrase.
- Duplicate prevention.

However, **the live voice SOS implementation still depends on the separate Whisper CPU service**.

Gemini transcription was benchmarked successfully on a small synthetic sample, but it is not the live emergency transcription engine. Adding `GEMINI_API_KEY` alone does not enable voice SOS.

Your original requirement for a fully hosted, multilingual, no-local-model solution therefore remains incomplete.

Other limitations include:

- No reliable always-listening wake phrase.
- No validated whisper detection.
- No proven accuracy across arbitrary languages.
- No verified locked-screen voice activation.
- Android Assistant currently opens the emergency interface for confirmation.

#### Fixture checks on 15 December 2026

| Test | Result |
|---|---|
| Gemini 3.5 Transcribe | Matched a synthetic “help me” in 1.24 seconds and rejected one unrelated sentence in 0.76 seconds. These timings exclude alert creation and delivery. |
| Local Whisper small on CPU | Matched one English phrase at its original level and two quieter copies at −18 and −30 dB. Missed all four recorded Bangla targets and two quieter copies, including a repeat with language hints. |
| Negative examples for local Whisper | No matches in nine trials, including repeated audio at different levels. |

Reducing volume preserves the original speech sounds. Genuine whispered speech still needs separate recordings and tests on phones. These clips are too few to estimate reliability. Use **Practice phrase** for testing and keep manual SOS accessible.

### B. Gemini document verification

On 15 December 2026, the configured Gemini 3.1 Flash-Lite service matched the name, birth date and ID number on one fabricated image. A separate request to 2.5 Flash-Lite returned HTTP 404. The successful test checks extraction only. It cannot establish whether a document was issued by an authority.

**Update after the original audit.** The API now supports an optional English and Bengali CPU OCR backup for draft NID numbers and reviewer hints. It runs on the API host and requires no GPU. It checks the first PDF page only. OCR cannot approve an identity or responder. See [setup](../README.md#identity-verification).

The application implements document extraction, field matching, identity badges and administrator review.

However:

- Real personal documents default to private manual review.
- A configured backend Gemini key, supported model and positive request limit enable optional cloud processing for new uploads. The uploader must opt in for each document. Use fictional data on unpaid services.
- Matching a document does not establish its authenticity through a government database.
- Responders still require administrator approval.

The free Gemini setup is suitable for testing with fabricated documents under the current implementation.

### C. Background safety monitoring

Going outside, activity classification, location updates and the Android service are implemented.

Physical testing is still needed for:

- Screen-off tracking.
- Battery consumption.
- Android battery optimization restrictions.
- GPS drift and inaccurate warnings.
- Permission changes during a trip.
- Automatic trip expiry.

Browsers cannot continuously track a laptop's location after the website is closed.

### D. Map service reliability

The OpenStreetMap implementation is complete, including route selection and report previews.

The remaining issue is production infrastructure. The current architecture supports public demonstration endpoints for testing. A public release should use dependable hosted or self-hosted routing and search endpoints.

### E. Automatic evidence recording

**Send SOS and record audio** is implemented.

Continuous automatic camera recording and invisible background recording are outside the current implementation. Manual photo, video and audio capture are available.

---

## 4. What you do not need to redo

- Create another Supabase project.
- Recreate the database tables.
- Upload the historical district dataset again.
- Create another Firebase project.
- Reassign your administrator role.
- Purchase an SMS gateway.
- Restore Azure.
- Install PostgreSQL through Docker.
- Purchase Google Maps access.

The monthly district collector is already implemented. It requires the backend to run regularly for scheduled collection.

## 5. My recommended next steps

| Priority | Task |
|---|---|
| 1 | Physical Android SIM and background delivery testing |
| 2 | Resolve live browser push |
| 3 | Improve hosted multilingual voice activation |
| 4 | Conduct real-world trip and location tests |
| 5 | Validate responder and identity workflows with test accounts |
| 6 | Deploy a private pilot |
| 7 | Collect research evaluation data |
| 8 | Prepare the paper |

For the paper, I would focus on **privacy-preserving multilingual emergency activation and resilient SOS delivery under intermittent connectivity**, particularly in Bangladesh.

That gives the project a meaningful research direction beyond developing another safety application.

**My honest assessment:** the core software engineering work is substantially complete. Voice activation is the main unfinished technical objective. Physical-device reliability, live delivery verification and research evaluation are the remaining major milestones.

---

# Supplement on Gemini and hands-free voice activation

The following sections extend the voice SOS assessment in section 3A. The proposed Android listening service and new Gemini integrations remain future work.

## 6. Hands-free SOS in different situations

| Situation | What works today | What needs to change |
|---|---|---|
| Overview is visible and **Start listening** was selected | The app checks short clips for up to 30 seconds. A matching phrase can create one SOS without a separate Send press. | Measure missed speech during the gaps between recording and checking clips. |
| Phone locked after starting a trip | Trip location monitoring and voice arming are separate. The dashboard stops voice capture when it loses focus. | Add optional microphone monitoring during the trip and verify it on physical devices. |
| App closed, no trip armed | Try “Hey Google, open SecureHerAI.” The existing SOS shortcut opens confirmation for a signed-in user. | Test Assistant handoff, language support and device unlock requirements. A launch alone must never send an alert. |
| No internet, cellular SMS available | A configured Android device can attempt a manual SOS text from its synced list. Carrier delivery still needs a physical test. | A cloud transcriber cannot recognize an offline command. Offline voice requires recognition on the phone. |
| Browser tab hidden or closed | Web Push can deliver notices when configured. | Keep web voice controls foreground-only. Never present a closed browser as an active microphone monitor. |

**Evidence in this repository.** [Overview](../secureherai-app/app/(tabs)/index.tsx) cancels listening when the app becomes inactive. [VoiceArmingService](../secureherai-api/src/main/java/com/secureherai/secureherai_api/service/VoiceArmingService.java) gives the server attempt 35 seconds. [SpeechRecognitionService](../secureherai-api/src/main/java/com/secureherai/secureherai_api/service/SpeechRecognitionService.java) calls the configured speech worker. [GeminiFixtureBenchmark](../secureherai-api/src/main/java/com/secureherai/secureherai_api/service/GeminiFixtureBenchmark.java) still tests the older `gemini-3.5-transcribe`. Adding a Gemini key does not switch the live recognition engine.

## 7. Gemini transcription costs and capabilities

Yes. Both list Bengali for Bangladesh (`bn-BD`), automatic language detection and switching languages within speech. These are good reasons to test Bangla, English and mixed phrases on the same model. Neither model has been benchmarked in this project yet. Language coverage alone says little about whispered speech through a pocket.

| Google model | Intended input | Published coverage | Estimated paid cost per minute | Best use here |
|---|---|---|---:|---|
| [Gemini Transcribe 1](https://aistudio.google.com/docs/models/gemini-transcribe-1) | Recorded clips | Up to 93 languages | $0.0032 | First experiment with practice phrases and short candidate clips |
| [Gemini Transcribe Live 1](https://aistudio.google.com/docs/models/gemini-transcribe-live-1) | Streaming audio, interim and final text | 88 languages | $0.0064 | Compare recognition delay and gaps during a short armed window |
| [Gemini 3.5 Transcribe](https://aistudio.google.com/docs/models/gemini-3.5-transcribe) | Recorded clips | Over 85 languages | $0.0050 | Preserve the existing benchmark as a baseline |

Google's published estimates make the new recorded model about **36% cheaper** than the previous recorded model. The estimates include typical transcript output. Actual token counts, quotas and billing can differ. Live 1 allows up to ten minutes per continuous session, so longer use requires reconnection and handling gaps.

| Example workload | Approximate paid cost in USD |
|---|---:|
| 1,000 five-second recorded clips | $0.27 |
| 1,000 thirty-second Live sessions | $3.20 |
| Live audio for two hours daily over 30 days, one user | $23.04 |
| Same continuous use for 100 users | $2,304.00 |

**Cost and privacy decision.** Send as little audio as possible. Google lists free tiers for both new models and [Bangladesh as an available region](https://aistudio.google.com/docs/available-regions). Check the project's actual [rate limits](https://aistudio.google.com/docs/rate-limits) before a trial. The [Gemini API terms](https://aistudio.google.com/docs/terms) exclude personal, confidential and sensitive inputs from unpaid services. Use synthetic, non-sensitive clips and fabricated documents there. Do not send real emergency audio, bystanders' conversations or personal IDs to the free API.

Before any real-data pilot, review the applicable service terms, consent, storage, access, deletion and audience. Google also restricts API clients directed at or likely to be accessed by people under 18. This matters for a public safety app. Billing alone does not resolve that restriction. Keep the Gemini key on the backend only. If a real key has ever been bundled into a client or published, rotate it.

## 8. How to trigger an SOS without touching the phone

### A. Try the existing Android assistant route today

1. Install the native build, sign in, and set a distinctive phrase. Start with **Practice phrase**, which cannot create an SOS.
2. With the app in the background, try “Hey Google, open SecureHerAI.” Test the unlocked and locked states separately. Record any unlock prompt.
3. Try the SOS shortcut and the [configured App Action](../secureherai-app/plugins/withEmergencyShortcut.js). The [emergency route](../secureherai-app/app/emergency.tsx) opens confirmation or login. The direct Assistant invocation remains a prototype.
4. For an accessibility trial, use [Android Voice Access](https://support.google.com/accessibility/android/answer/6151854?hl=en) to operate visible controls by name. Try “Tap Practice phrase” on Overview. Check whether the microphone transfers successfully before attempting any controlled live test.

This can reduce tapping for someone who can speak openly. It still opens the app and depends on system settings. [Gemini Device assistance](https://support.google.com/gemini/answer/15235441?hl=en) and [Android App Actions](https://developer.android.com/reference/app-actions/built-in-intents/common/open-app-feature) are independent of the backend transcription API.

### B. Build an optional hands-free trip mode

**Proposed user flow** — At the start of a trip, the user chooses a duration and explicitly enables **Listen for my SOS phrase**. Show a microphone check, the phrase, the listening status and how to stop. Leave ordinary trips location-only by default.

1. **Start visibly.** While the activity is visible, obtain microphone permission and start an Android foreground service declared for microphone use. Show a persistent notification with the remaining time and **Stop listening**. Handle location permissions separately. Never silently start listening after a reboot.
2. **Choose the processing boundary.** With no custom on-device model, simple audio-level checks can find possible speech for short cloud requests. They cannot distinguish the phrase from strangers speaking, and quiet whispers may fall below the threshold. Test this approach on synthetic audio first. For less audio sharing or offline activation, compare a small on-device phrase detector only if the no-local-model requirement changes. Neither approach requires a GPU on the development PC.
3. **Separate recognition from authorization.** Use [verbatim transcription](https://aistudio.google.com/docs/transcribe) and a tested, language-aware comparison with the enrolled phrase. Preserve meaningful words and negation. Require a complete utterance match. Never dispatch from an interim transcript, a vague distress score or a substring such as “help” inside another sentence. Do not assume a phrase identifies its speaker.
4. **Keep an explicit session.** Create a time-limited trip listening permission bound to the account and device. Give each candidate utterance its own short-lived attempt. Recheck authorization before creating an SOS. Reject stale results after cancellation, expiry or sign-out. The current 35-second server arm cannot simply be reused for a two-hour trip.
5. **Reuse existing SOS delivery.** After a valid match, submit once using the same request ID for retries. Record immediately, attach a recent location or a later fix, and use the existing contact and responder delivery paths. Do not wait for a summary, evidence upload or second model. An ambiguous phrase should leave manual SOS available.
6. **Show failures honestly.** Distinguish listening, interrupted, offline, stopped and alert recorded. If the microphone becomes unavailable, a call interrupts it, the network fails or quota runs out, stop claiming protection. End capture on expiry, sign-out or **I'm safe**. Stopping a trip must never cancel an existing SOS.

Android generally restricts starting microphone capture from the background. A user-started foreground service can continue capture while the app is backgrounded, subject to permissions and device behavior. Android's ordinary speech recognizer is unsuitable for a permanent listening loop. Becoming the system's selected voice assistant would be a much larger product change. See [microphone services](https://developer.android.com/develop/background-work/services/fgs/service-types#microphone), [background start restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start), [SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer) and [VoiceInteractionService](https://developer.android.com/reference/android/service/voice/VoiceInteractionService).

### C. Use AI beyond transcription

| Task | Recommended behavior |
|---|---|
| Phrase enrollment | Let users practice several times. Show the words heard, warn about common or easily confused phrases and offer a retry. Never dispatch in practice. |
| Trigger decision | Keep a predictable phrase rule. Evaluate a second model on ambiguous cases offline before considering any live use. A generative model must not decide that someone is safe or suppress a manual SOS. |
| After an alert | With separate consent and eligible processing, offer a short translated transcript or summary for assigned responders. Mark generated text, preserve uncertainty and use device coordinates for location. |
| Evidence | Keep emergency capture separate from listening. Discard temporary audio by default. Preserve recordings only through the user's evidence controls. |
| Document review | Compare name, date of birth and NID, or responder name, staff ID, service and branch. An extracted match cannot establish authenticity. Keep responder approval with an administrator. |

## 9. Voice research and implementation order

1. **Reproduce the baseline.** The earlier Gemini 3.5 synthetic pilot matched four positive clips across English, Bangla and Spanish and rejected two near misses. One combined run hit quota. The local model missed Bangla targets. Six synthetic clips cannot establish whisper reliability.
2. **Compare the new models without sending alerts.** Use a separate benchmark for Transcribe 1 and Live 1. Feed identical synthetic clips in real time to the streaming version, score only finalized text, and keep the existing phrase rule fixed. Compare against the existing worker. Track quota errors and unrecognized speech separately.
3. **Build the Android trip prototype in practice mode.** Start with explicit consent and a persistent stop control. Test lock, pocket, Bluetooth, incoming calls, switching apps, loss of connectivity, cancellation during an in-flight check and microphone conflicts. Record gaps when a stream reconnects.
4. **Measure real-world performance under an appropriate data arrangement.** Use consenting adults and simulated scenarios. Keep speakers separate between development and evaluation. Include actual whispers, quiet speech, Bangla regional accents, mixed-language phrases, traffic, fans, television, unrelated talk and recordings of the target phrase. Never treat reduced volume as a whisper.
5. **Decide whether to enable automatic dispatch.** Report missed triggers, false activations per listening hour, median and 95th-percentile time from phrase end to saved alert, recipient delay, duplicate sends, battery drain, uploaded audio seconds and cost per trip. Define acceptable limits before the pilot. Stop expansion if an expired session can dispatch, an interruption leaves a false listening indicator, or retries create duplicate alerts.

**Suggested paper question:** Can short, selectively uploaded voice clips match streaming recognition for Bangla and mixed-language SOS phrases while reducing accidental activations, audio exposure, cost and battery use? Measure the result through confirmed recipient delivery under unstable connectivity. Separate recognition failures from notification failures so the findings show where the system needs improvement.
