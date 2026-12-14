# Responder access and identity review

Use a signed-in session. Web uses the session cookie and Android uses a bearer token. Paths below include the API prefix. Role and account checks run on the server.

Check `GET /api/user/document-processing` for cloudScan. On an eligible billed project, send multipart `consent=true` only when the person agrees to send the corresponding file to Google Gemini. No file uploaded before V24 is eligible. A complete NID match can automatically approve the document check. Professional access always requires review.

## Personal identity

1. Update the name and birth date with `PUT /api/user/profile`. Save the NID with `PUT /api/user/emergency-profile`. The optional multipart scan at `POST /api/user/emergency-profile/scan` suggests a number without starting a review.
2. Read readiness and badges with `GET /api/user/verification`. Submit a consented JPEG or PNG in multipart field `file` to `POST /api/user/verification`. Withdraw with `DELETE /api/user/verification`.
3. A different administrator lists pending and approved entries with `GET /api/admin/identities`. Use `POST /api/admin/identities/{version}/check` for the private image, saved number, birth date and field results. Never log the response.
4. Use `PUT /api/admin/identities/{version}` with status `APPROVED`, `DECLINED` or `REVOKED`. Approval requires `detailsConfirmed: true` after independent checks. A decision removes the submitted image. Changing name, birth date or NID clears approval.

## Professional credentials

1. An email-confirmed personal account uploads a private credential with `POST /api/responder-application/document` using multipart field `file`. Submit service, badge, branch and address to `POST /api/responder-application`. Read status using GET on the same path.
2. Administrators use `GET /api/admin/responder-applications` and inspect the current document at `GET /api/admin/responder-applications/{userId}/document/preview` and `/content`. Run `POST /api/admin/responder-applications/{userId}/check?version={documentVersion}` before approval. Check every page manually. Gemini can compare the image or PDF when enabled and consented.
3. Apply a decision with `PUT /api/admin/responder-applications/{userId}`. Send decision, documentVersion and optional note. APPROVED requires reviewedName and detailsConfirmed after independent checks. CHANGES_NEEDED requires a note and a new upload. DECLINED permits a new application.
4. List staff with `GET /api/admin/responder-access`. Revoke using `PUT /api/admin/responder-access/{userId}/revoke` with reason and accessVersion. This ends assignments and invalidates previous sessions.

## During an SOS

After approval sign in again and set availability with `PUT /api/responder/availability`. Read pending and accepted assignments at `GET /api/responder/pending-alerts` and `GET /api/responder/accepted-alerts`. Use PUT on `/api/responder/accept-alert`, `/api/responder/reject-alert` and `/api/responder/update-status` with the alert ID and applicable status.

Only the assigned responder on an active alert can read `GET /api/responder/alerts/{alertId}/emergency-profile`. Explicit NID reveal is audited. The sender can see the active response team and professional badges with `GET /api/sos/alerts/{alertId}/team`. Identity status never changes SOS priority.
