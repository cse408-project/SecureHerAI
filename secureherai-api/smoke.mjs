import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const api = process.env.SECUREHER_SMOKE_API ?? "http://localhost:8080/api";
const origin = process.env.SECUREHER_SMOKE_ORIGIN ?? "http://localhost:8081";
const mailbox = process.env.SECUREHER_SMOKE_MAILPIT ?? "http://localhost:8025";
const testMailFile = process.env.SECUREHER_SMOKE_MAIL_FILE;
const suffix = randomInt(10_000_000, 99_999_999);
const password = "Local-Smoke-Test-42!";

async function request(path, { method = "GET", body, token, cookie, web = false, status } = {}) {
  const headers = new Headers();
  if (Buffer.isBuffer(body)) {
    headers.set("Content-Type", "application/octet-stream");
  } else if (body && !(body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(body);
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (cookie) headers.set("Cookie", cookie);
  if (web) {
    headers.set("Origin", origin);
    headers.set("X-SecureHer-Client", "web");
  }
  const response = await fetch(api + path, { method, headers, body, redirect: "manual" });
  const raw = await response.text();
  let data = {};
  try { data = JSON.parse(raw); } catch {}
  if (status !== undefined) assert.equal(response.status, status, `${method} ${path}: ${data.error ?? data.message ?? data.detail ?? raw}`);
  else assert(response.ok, `${method} ${path} returned ${response.status}: ${data.error ?? data.message ?? data.detail ?? raw}`);
  return { data, response };
}

async function findOtp(email) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (testMailFile) {
      const text = await readFile(testMailFile, "utf8");
      const message = text.split("\n===\n").findLast((item) => item.includes(email) && item.includes("Login Verification Code"));
      const code = message?.replace(/=\r?\n/g, "").replaceAll("=3D", "=").match(/code=(\d{6})/)?.[1];
      if (code) return code;
    } else {
      const list = await fetch(`${mailbox}/api/v1/messages`).then((result) => result.json());
      const entry = list.messages?.find((item) => item.Subject.includes("Login Verification Code")
        && item.To.some((recipient) => recipient.Address === email));
      if (entry) {
        const item = await fetch(`${mailbox}/api/v1/message/${entry.ID}`).then((result) => result.json());
        const code = (item.HTML || item.Text).match(/code=(\d{6})/)?.[1];
        if (code) return code;
      }
    }
    await delay(500);
  }
  throw new Error("No email verification code reached the local mailbox.");
}

async function account(number, web) {
  const email = `secureher-${suffix}-${number}@example.test`;
  await request("/auth/register", { method: "POST", body: { email, password, role: "USER",
    phoneNumber: `+8801${number}${suffix}`, fullName: `Smoke user ${number}` } });
  return signIn(number, web);
}

async function signIn(number, web) {
  const email = `secureher-${suffix}-${number}@example.test`;
  await request("/auth/login", { method: "POST", body: { email, password }, web });
  const loginCode = await findOtp(email);
  const { data, response } = await request("/auth/verify-login-code", { method: "POST", web, body: { email, loginCode } });
  if (!web) {
    assert(data.token);
    return { token: data.token };
  }
  assert(!data.token, "The web response must keep the credential in the cookie.");
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("secureher_session="));
  assert(cookie?.includes("HttpOnly"));
  return { web: true, cookie: cookie.split(";")[0] };
}

function fixturePdf() {
  const content = "BT /F1 18 Tf 72 620 Td (Synthetic training document - no personal data) Tj ET\n";
  const sections = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];
  let document = "%PDF-1.4\n";
  const offsets = [];
  for (const [index, section] of sections.entries()) {
    offsets.push(document.length);
    document += `${index + 1} 0 obj\n${section}\nendobj\n`;
  }
  return Buffer.from(document + `xref\n0 6\n0000000000 65535 f \n`
    + offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")
    + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${document.length}\n%%EOF\n`);
}

await request("/isOk");
const auth = await request("/auth/firebase/config");
assert.equal(auth.data.emailCodeEnabled, true, "Enable the local email-code flow for this smoke test.");
const owner = await account(1, true);
const stranger = await account(2, false);
const ownerId = (await request("/user/profile", owner)).data.data.userId;
await request("/sos/manual", { ...stranger, method: "POST", status: 409, body: { requestId: randomUUID(), expectedOwner: ownerId } });
await request("/user/profile", { ...stranger, method: "PUT", body: { clearPhoneNumber: true } });
assert.equal((await request("/user/profile", stranger)).data.data.phoneNumber ?? null, null);
await request("/sos/manual", { cookie: owner.cookie, method: "POST", status: 403, body: { requestId: randomUUID() } });

const inputPlace = { placeName: "Smoke place", latitude: 23.8103, longitude: 90.4125, address: "Dhaka", img_url: "" };
await request("/favorite_place/add", { ...owner, method: "POST", body: { place_info: inputPlace } });
const placeList = await request("/favorite_place", owner);
const place = placeList.data.favoritePlaces.find((item) => item.placeName === inputPlace.placeName);
assert(place?.id, "The saved-place list must return the new place ID.");
const placePath = "/favorite_place/get_one?" + new URLSearchParams({ place_id: place.id });
await request(placePath, { ...stranger, status: 404 });
const homePath = "/user/safety-setup/home";
assert.equal((await request("/user/safety-setup", owner)).data.hasContact, false);
await request(homePath, { ...stranger, method: "PUT", body: { placeId: place.id }, status: 404 });
await request(homePath, { ...owner, method: "PUT", body: { placeId: place.id }, status: 204 });
assert.equal((await request("/user/safety-setup", owner)).data.homeId, place.id);
await request("/favorite_place/update", { ...owner, method: "PUT", body: {
  place_id: place.id, place_info: { ...inputPlace, placeName: "Updated smoke place" },
} });
assert.equal((await request(placePath, owner)).data.favoritePlace.placeName, "Updated smoke place");
await request("/favorite_place/delete", { ...owner, method: "DELETE", body: { place_id: place.id } });
assert.equal((await request("/user/safety-setup", owner)).data.homeId, null);
await request("/user/emergency-profile", { ...owner, method: "PUT", status: 204,
  body: { bloodGroup: "O+", allergies: "Synthetic fixture", medicalNotes: "For smoke testing", removeNid: false } });
assert.equal((await request("/user/safety-setup", owner)).data.reviewed, true);

await request(placePath, { ...owner, status: 404 });
console.log("Saved place creation, private lookup, editing, and removal verified.");

const smokeContactEmail = `secureher-contact-${suffix}@example.test`;
await request("/contacts/add", { ...owner, method: "POST",
  body: { contact: { name: "Smoke contact", relationship: "Friend", phone: "+8801555000000",
    email: smokeContactEmail, shareLocation: Boolean(testMailFile) } } });
if (process.env.SECUREHER_SMOKE_SMS === "fake") {
  for (const [phone, smsEnabled] of [["01855000000", true], ["01955000000", false]]) {
    await request("/contacts/add", { ...owner, method: "POST",
      body: { contact: { name: "SMS smoke contact", relationship: "Friend", phone, smsEnabled } } });
  }
  await request("/settings/notifications", { ...owner, method: "PUT", body: { preferences: { smsAlerts: true } } });
}

const requestId = randomUUID();
const started = performance.now();
const results = await Promise.all([1, 2].map(() => request("/sos/manual",
  { ...owner, method: "POST", body: { requestId, expectedOwner: ownerId } })));
const alertId = results[0].data.alertId;
assert.equal(results[1].data.alertId, alertId);
assert.equal(results[0].data.latitude ?? null, null);
console.log(`SOS write and idempotent retry verified in ${Math.round(performance.now() - started)} ms.`);

const alertPath = "/sos/alerts/" + alertId;
await request(alertPath + "/delivery", { ...stranger, status: 404 });
await request(alertPath + "/details", { ...stranger, status: 404 });
await request(alertPath + "/location", { ...stranger, method: "PUT", status: 404,
  body: { latitude: 23.8103, longitude: 90.4125 } });
const initialPath = alertPath + "/initial-location";
const freshFix = { latitude: 23.8103, longitude: 90.4125, observedAt: new Date().toISOString(), accuracyMeters: 22 };
await request(initialPath, { ...stranger, method: "PUT", status: 404, body: freshFix });
const stale = await request(initialPath, { ...owner, method: "PUT",
  body: { ...freshFix, observedAt: new Date(Date.now() - 120000).toISOString() } });
assert.equal(stale.data.attached, false);
const imprecise = await request(initialPath, { ...owner, method: "PUT", body: { ...freshFix, accuracyMeters: 900 } });
assert.equal(imprecise.data.attached, false);
const late = await request(initialPath, { ...owner, method: "PUT", body: freshFix });
assert.equal(late.data.attached, true);
await request(initialPath, { ...owner, method: "PUT", body: { ...freshFix, latitude: 23.7 } });
const retryWithLocation = await request("/sos/manual", { ...owner, method: "POST", body: { requestId } });
assert.equal(retryWithLocation.data.alertId, alertId);
assert.equal(retryWithLocation.data.latitude, freshFix.latitude);
for (let n = 0; n < 12; n += 1) {
  const { data } = await request(`/sos/alerts/${alertId}/delivery`, owner);
  const accepted = data.find((item) => item.channel === "EMAIL" && item.state === "PROVIDER_ACCEPTED");
  if (accepted) {
    assert.equal(accepted.count, 1, "The idempotent SOS must enqueue a single email.");
    assert(Number.isFinite(Date.parse(accepted.firstAcceptedAt)), "Expected an SMTP acceptance timestamp.");
    break;
  }
  if (n === 11) throw new Error("Email delivery did not reach provider acceptance.");
  await delay(750);
}
console.log("Cookie and bearer sign-in, optional GPS, delivery isolation, and SOS email verified.");
let verifiedLocation;
if (testMailFile) {
  const message = (await readFile(testMailFile, "utf8")).split("\n===\n")
    .findLast((item) => item.includes(smokeContactEmail) && item.includes("SOS from a trusted contact"))
    ?.replace(/=\r?\n/g, "").replaceAll("=3D", "=");
  const invite = message?.match(/trusted-alert\?invite=([0-9a-f-]{36})/)?.[1];
  assert(invite && !message.includes("openstreetmap.org"), "Only an invitation should appear in the SOS email.");
  assert(!message.includes("Phone:"), "SOS email must omit the optional profile phone number.");
  await request("/trusted-alert/location", { method: "POST", body: { invite, token: "x".repeat(43) }, status: 404 });
  await request("/trusted-alert/code", { method: "POST", body: { invite }, status: 204 });
  const code = (await readFile(testMailFile, "utf8")).split("\n===\n")
    .findLast((item) => item.includes(smokeContactEmail) && item.includes("your location access code"))
    ?.replace(/=\r?\n/g, "").match(/verification code is (\d{6})/)?.[1];
  assert(code);
  const wrongCode = code === "000000" ? "000001" : "000000";
  await request("/trusted-alert/verify", { method: "POST", body: { invite, code: wrongCode }, status: 404 });
  const result = await request("/trusted-alert/verify", { method: "POST", body: { invite, code } });
  verifiedLocation = { invite, token: result.data.token };
  const { data: viewed, response } = await request("/trusted-alert/location", { method: "POST", body: verifiedLocation });
  assert.equal(viewed.location.latitude, freshFix.latitude);
  assert.equal(response.headers.get("cache-control"), "no-store");
  await request("/trusted-alert/verify", { method: "POST", body: { invite, code }, status: 404 });
}
if (process.env.SECUREHER_SMOKE_SMS === "fake") {
  for (let n = 0; n < 20; n += 1) {
    const { data } = await request(alertPath + "/delivery", owner);
    const sms = data.filter((item) => item.channel === "SMS_DEVICE");
    if (sms.length === 1 && sms[0].state === "UNAVAILABLE" && sms[0].count === 2) break;
    if (n === 19) throw new Error("Expected one unavailable phone delivery per eligible unique Bangladesh number.");
    await delay(500);
  }
  await request("/settings/notifications", { ...owner, method: "PUT", body: { preferences: { smsAlerts: false } } });
  console.log("SMS simulation verified per-contact opt-out, Bangladesh normalization, and single sends across SOS retries.");
}

const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==", "base64");
const uploadPath = `/media/uploads/${randomUUID()}`;
const chunkSize = 1024 * 1024;
const source = Buffer.alloc(chunkSize + 124, 17);
source.write("RIFF", 0);
source.writeUInt32LE(source.length - 8, 4);
source.write("WAVEfmt ", 8);
source.writeUInt32LE(16, 16);
source.writeUInt16LE(1, 20); // PCM
source.writeUInt16LE(1, 22); // Mono
source.writeUInt32LE(8000, 24);
source.writeUInt32LE(16000, 28);
source.writeUInt16LE(2, 32);
source.writeUInt16LE(16, 34);
source.write("data", 36);
source.writeUInt32LE(source.length - 44, 40);
const beginning = { method: "PUT", body: { sizeBytes: source.length } };
await request(uploadPath, { ...beginning, status: 401 });
const initial = await request(uploadPath, { ...owner, ...beginning });
assert.equal(initial.data.receivedBytes, 0);
assert.equal(initial.data.chunkSize, chunkSize);
await request(uploadPath, { ...owner, method: "PUT", body: { sizeBytes: source.length + 1 }, status: 409 });
await request(uploadPath + "/complete", { ...owner, method: "POST", status: 409 });
const prefix = { method: "PUT", body: source.subarray(0, chunkSize) };
const tail = { method: "PUT", body: source.subarray(chunkSize) };
await request(`${uploadPath}/chunks/${chunkSize}`, { ...owner, ...tail, status: 409 });
await request(`${uploadPath}/chunks/0`, { ...stranger, ...prefix, status: 404 });
await request(uploadPath, { ...stranger, method: "DELETE", status: 204 });
await request(`${uploadPath}/chunks/0`, { ...owner, method: "PUT", body: Buffer.alloc(chunkSize + 1), status: 413 });
assert.equal((await request(`${uploadPath}/chunks/0`, { ...owner, ...prefix })).data.receivedBytes, chunkSize);
assert.equal((await request(uploadPath, { ...owner, ...beginning })).data.receivedBytes, chunkSize);
assert.equal((await request(`${uploadPath}/chunks/0`, { ...owner, ...prefix })).data.receivedBytes, chunkSize);
await request(`${uploadPath}/chunks/0`, { ...owner, method: "PUT", body: Buffer.alloc(chunkSize), status: 409 });
assert.equal((await request(`${uploadPath}/chunks/${chunkSize}`, { ...owner, ...tail })).data.receivedBytes, source.length);
const completions = await Promise.all([1, 2].map(() => request(uploadPath + "/complete", { ...owner, method: "POST" })));
const resumedReference = completions[0].data.reference;
assert.equal(completions[1].data.reference, resumedReference);
assert.equal((await request(uploadPath, { ...owner, ...beginning })).data.reference, resumedReference);
await request("/media/access", { ...stranger, method: "POST", body: { reference: resumedReference }, status: 404 });
const resumedTicket = (await request("/media/access", { ...owner, method: "POST", body: { reference: resumedReference } })).data.path;
const storageOrigin = new URL(api).origin;
const resumedUrl = storageOrigin + resumedTicket;
const downloaded = await fetch(resumedUrl);
assert.match(downloaded.headers.get("content-type"), /^audio\/(?:x-)?wav$/);
assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), source);
const meta = await fetch(resumedUrl, { method: "HEAD", headers: { Range: "bytes=0-3" } });
assert.equal(meta.status, 200);
assert.equal(meta.headers.get("content-length"), String(source.length));
assert.equal(meta.headers.get("accept-ranges"), "bytes");
assert.equal(meta.headers.get("cache-control"), "no-store");
assert.equal((await meta.arrayBuffer()).byteLength, 0);
assert.equal((await fetch(storageOrigin + resumedReference, { method: "HEAD" })).status, 404);
assert.equal((await fetch(storageOrigin + resumedReference, { headers: { Range: "bytes=0-3" } })).status, 404);
const bounded = await fetch(resumedUrl, { headers: { Range: "bytes=1048570-1048580", "If-Range": meta.headers.get("etag") } });
assert.equal(bounded.status, 206);
assert.equal(bounded.headers.get("content-range"), `bytes 1048570-1048580/${source.length}`);
assert.equal(bounded.headers.get("content-length"), "11");
assert.deepEqual(Buffer.from(await bounded.arrayBuffer()), source.subarray(1048570, 1048581));
const last = await fetch(resumedUrl, { headers: { Range: "bytes=-9" } });
assert.equal(last.status, 206);
assert.deepEqual(Buffer.from(await last.arrayBuffer()), source.subarray(-9));
const openEnded = await fetch(resumedUrl, { headers: { Range: `bytes=${source.length - 12}-` } });
assert.equal(openEnded.status, 206);
assert.deepEqual(Buffer.from(await openEnded.arrayBuffer()), source.subarray(-12));
const invalidRange = await fetch(resumedUrl, { headers: { Range: `bytes=${source.length}-` } });
assert.equal(invalidRange.status, 416);
assert.equal(invalidRange.headers.get("content-range"), `bytes */${source.length}`);
assert.equal((await invalidRange.arrayBuffer()).byteLength, 0);
const changed = await fetch(resumedUrl, { headers: { Range: "bytes=0-3", "If-Range": '"different-version"' } });
assert.equal(changed.status, 200);
assert.deepEqual(Buffer.from(await changed.arrayBuffer()), source);
const multiple = await fetch(resumedUrl, { headers: { Range: "bytes=0-3,8-11" } });
assert.equal(multiple.status, 206);
const boundary = multiple.headers.get("content-type").match(/^multipart\/byteranges;\s*boundary=([^;]+)$/i)?.[1];
assert(boundary);
const parts = Buffer.from(await multiple.arrayBuffer()).toString("latin1");
assert(parts.includes(`Content-Range: bytes 0-3/${source.length}\r\n\r\nRIFF\r\n`));
assert(parts.includes(`Content-Range: bytes 8-11/${source.length}\r\n\r\nWAVE\r\n`));
assert(parts.endsWith(`--${boundary}--\r\n`));
const cors = await fetch(resumedUrl, { method: "OPTIONS", headers: { Origin: origin,
  "Access-Control-Request-Method": "HEAD", "Access-Control-Request-Headers": "range,if-range" } });
assert(cors.ok);
assert.match(cors.headers.get("access-control-allow-methods"), /\bHEAD\b/);
console.log("Authorized media streaming verified HEAD, single and multipart ranges, suffixes, If-Range and access isolation.");
const abandonedUpload = `/media/uploads/${randomUUID()}`;
await request(abandonedUpload, { ...owner, ...beginning });
await request(abandonedUpload + "/chunks/0", { ...owner, ...prefix });
await request(abandonedUpload, { ...owner, method: "DELETE", status: 204 });
await request(abandonedUpload + "/complete", { ...owner, method: "POST", status: 404 });
console.log("Resumable evidence verified ownership, interrupted progress, chunk replay, type detection, concurrent completion and discard.");

const attachment = new FormData();
attachment.append("file", new Blob([jpeg], { type: "image/jpeg" }), "smoke.jpg");
const uploaded = await request("/media", { ...owner, method: "POST", body: attachment });
const reference = uploaded.data.reference;
const mediaPath = reference.slice("/api".length);
const accountPhoto = (await request("/media", { ...owner, method: "POST", body: attachment })).data.reference;
await request("/user/profile", { ...owner, method: "PUT", body: { profilePicture: accountPhoto } });
assert.equal((await request("/user/profile", owner)).data.data.profilePicture, accountPhoto);
await request("/user/profile", { ...stranger, method: "PUT", body: { profilePicture: accountPhoto }, status: 400 });
const emergencyPath = "/user/emergency-profile";
const identityEnabled = (await request(emergencyPath, owner)).data.nidAvailable;
if (identityEnabled) {
  if (process.env.SECUREHER_SYNTHETIC_NID_PNG) {
    const form = new FormData();
    form.append("file", new Blob([await readFile(process.env.SECUREHER_SYNTHETIC_NID_PNG)], { type: "image/png" }), "fixture.png");
    await request(emergencyPath + "/scan", { ...owner, method: "POST", body: form, status: 400 });
    assert.equal((await request(emergencyPath, owner)).data.nidSuffix, null);
  assert.equal((await request("/user/verification", owner)).data.identityVerified, false);
  }
  await request(emergencyPath, { ...owner, method: "PUT", body: { bloodGroup: "O+", nid: "1234567890" }, status: 204 });
  const masked = (await request(emergencyPath, owner)).data;
  assert.equal(masked.nidSuffix, "7890");
  assert.equal(masked.nid, undefined);
}

const report = await request("/report/submit", { ...owner, method: "POST", body: {
  incidentType: "other", description: "Disposable smoke test incident.", visibility: "private",
  anonymous: true, incidentTime: new Date().toISOString().slice(0, 19), evidence: [reference],
} });
const reportId = report.data.reportId;
assert(reportId);
const detail = await request(`/report/details?reportId=${reportId}`, owner);
assert(detail.data.report.evidence.includes(reference));
for (let retry = 0; retry < 2; retry++) {
  await request("/report/upload-evidence", { ...owner, method: "POST", body: { reportId, evidence: [resumedReference] } });
}
const withResumedEvidence = await request(`/report/details?reportId=${reportId}`, owner);
assert.equal(withResumedEvidence.data.report.evidence.filter(item => item === resumedReference).length, 1);
await request(uploadPath, { ...owner, method: "DELETE", status: 409 });
await request("/media/access", { ...owner, method: "POST", body: { reference: resumedReference } });
assert.equal((await request(uploadPath, { ...owner, ...beginning })).data.reference, resumedReference);
await request("/media/access", { ...stranger, method: "POST", body: { reference }, status: 404 });
await request(mediaPath, { ...stranger, method: "DELETE", status: 404 });
await request(mediaPath, { ...owner, method: "DELETE", status: 409 });
const signed = await request("/media/access", { ...owner, method: "POST", body: { reference } });
const bytes = await fetch(`${new URL(api).origin}${signed.data.path}`).then((result) => result.arrayBuffer());
assert.equal(Buffer.from(bytes).compare(jpeg), 0);
const portion = await fetch(`${new URL(api).origin}${signed.data.path}`, { headers: { Range: "bytes=0-5" } });
assert.equal(portion.status, 206);
assert.deepEqual(Buffer.from(await portion.arrayBuffer()), jpeg.subarray(0, 6));
await request(alertPath + "/evidence", { ...owner, method: "POST", body: { reference, sharedWithResponders: false } });
assert.equal((await request(alertPath + "/evidence", owner)).data[0].reference, reference);
await request(alertPath + "/evidence", { ...stranger, status: 404 });
const unusedAttachment = await request("/media", { ...owner, method: "POST", body: attachment });
const unusedPath = unusedAttachment.data.reference.slice("/api".length);
await request(unusedPath, { ...owner, method: "DELETE", status: 204 });
await request(unusedPath, { ...owner, status: 404 });
await request("/sos/cancel", { ...owner, method: "POST", body: { alertId } });
await request(initialPath, { ...owner, method: "PUT", status: 404, body: freshFix });
if (verifiedLocation) {
  await request("/trusted-alert/location", { method: "POST", body: verifiedLocation, status: 404 });
  console.log("Verified contact access accepted a single-use email code and ended with SOS cancellation.");
}
if (process.env.SECUREHER_SMOKE_SMS === "fake") {
  await request("/settings/notifications", { ...owner, method: "PUT", body: { preferences: { smsAlerts: true } } });
  const phones = ["+8801555000000", "+8801855000000"];
  const attempt = randomUUID();
  const device = await request("/sos/manual", { ...owner, method: "POST",
    body: { requestId: attempt, deviceSmsRecipients: phones } });
  const path = "/sos/alerts/" + device.data.alertId;
  const receipt = (account, phone, result, status = 204) =>
    request(path + "/device-sms", { ...account, method: "POST", body: { phone, result }, status });
  await receipt(stranger, phones[0], "DEVICE_SENT", 404);
  await receipt(owner, phones[0], "DEVICE_SENT");
  await receipt(owner, phones[1], "FAILED");
  await receipt(owner, phones[1], "FAILED");
  const { data } = await request(path + "/delivery", owner);
  for (const state of ["DEVICE_SENT", "FAILED"]) {
    assert(data.some(item => item.channel === "SMS_DEVICE" && item.state === state && item.count === 1));
  }
  assert.equal(data.filter(item => item.channel.startsWith("SMS")).length, 2);
  await request("/sos/cancel", { ...owner, method: "POST", body: { alertId: device.data.alertId } });
  await request("/settings/notifications", { ...owner, method: "PUT", body: { preferences: { smsAlerts: false } } });
  console.log("Each number retained one phone delivery after repeated SIM results.");
}
console.log("Private report, attachment authorization and retrieval, and SOS cancellation verified.");

await request("/settings/notifications", { ...owner, method: "PUT", body: { preferences: { emailAlerts: false } } });
const silentAlert = await request("/sos/manual", { ...owner, method: "POST", body: { requestId: randomUUID() } });
const silentDelivery = await request(`/sos/alerts/${silentAlert.data.alertId}/delivery`, owner);
assert(!silentDelivery.data.some((item) => item.channel === "EMAIL"), "Email opt-out must prevent queued email.");
await request("/sos/cancel", { ...owner, method: "POST", body: { alertId: silentAlert.data.alertId } });
await request("/settings/notifications", { ...owner, method: "PUT", body: { preferences: { emailAlerts: true } } });
console.log("Contact email delivery respects the account preference.");

const voiceFile = process.env.SECUREHER_SMOKE_VOICE_FILE;
const negativeVoiceFile = process.env.SECUREHER_SMOKE_NEGATIVE_VOICE_FILE;
const expectSpeechUnavailable = process.env.SECUREHER_SMOKE_SPEECH_UNAVAILABLE === "1";

async function voiceAttempt(file, requestId, status, armed = true) {
  if (armed) await request("/sos/voice-arming/" + requestId, { ...owner, method: "POST", status: 204 });
  const audio = await readFile(file);
  const form = new FormData();
  form.append("audio", new Blob([audio], { type: "audio/wav" }), "voice.wav");
  form.append("requestId", requestId);
  form.append("language", process.env.SECUREHER_SMOKE_VOICE_LANGUAGE ?? "en");
  return request("/sos/voice-command", { ...owner, method: "POST", body: form, status });
}

if (voiceFile && expectSpeechUnavailable) {
  const voiceId = randomUUID();
  await voiceAttempt(voiceFile, voiceId, 409, false);
  await voiceAttempt(voiceFile, voiceId, 503);
  await request("/sos/voice-arming/" + voiceId, { ...owner, method: "DELETE", status: 204 });
  await voiceAttempt(voiceFile, voiceId, 409, false);
  console.log("Unavailable transcription returned an error. Manual SOS passed independently.");
} else if (voiceFile) {
  const testPhrase = process.env.SECUREHER_SMOKE_VOICE_PHRASE?.trim();
  if (testPhrase) {
    await request("/settings/sos-keyword", { ...owner, method: "PUT", body: { sosKeyword: testPhrase } });
  }
  const historyBeforePractice = (await request("/sos/alerts", owner)).data.alerts.length;
  const practice = new FormData();
  practice.append("audio", new Blob([await readFile(voiceFile)], { type: "audio/wav" }), "voice.wav");
  const practiced = await request("/sos/voice-practice", { ...owner, method: "POST", body: practice });
  assert.equal(practiced.data.recognized, true);
  assert.equal((await request("/sos/alerts", owner)).data.alerts.length, historyBeforePractice);
  console.log("Voice practice recognized the phrase and created no alert.");
  const voiceRequestId = randomUUID();
  const speechStart = performance.now();
  const voice = await voiceAttempt(voiceFile, voiceRequestId, 201);
  const speechMillis = Math.round(performance.now() - speechStart);
  assert(voice.data.alertId, voice.data.message ?? "Voice SOS did not trigger.");
  const repeated = await voiceAttempt(voiceFile, voiceRequestId, 201, false);
  assert.equal(repeated.data.alertId, voice.data.alertId);
  await request("/sos/cancel", { ...owner, method: "POST", body: { alertId: voice.data.alertId } });
  if (negativeVoiceFile) {
    const rejected = await voiceAttempt(negativeVoiceFile, randomUUID(), 200);
    assert.equal(rejected.data.success, false, "An unrelated phrase triggered a voice SOS.");
  }
  console.log(`Voice SOS created one alert in ${speechMillis} ms and recovered it on retry.`);
}

if (process.env.SECUREHER_SMOKE_NEARBY === "1") {
  const third = await account(3, false);
  const area = { latitude: 23.8171, longitude: 90.4125 };
  for (const author of [owner, stranger, third]) {
    await request("/report/submit", { ...author, method: "POST", body: {
      incidentType: "theft", description: "Disposable activity coverage report.", visibility: "public", anonymous: true,
      incidentTime: new Date(Date.now() - 600000).toISOString().slice(0, 19), location: area,
    } });
  }
  await request("/nearby/preferences", { ...owner, method: "PUT", body: { shareArea: true, receiveNotices: false } });
  await request("/nearby/preferences", { ...stranger, method: "PUT", body: { shareArea: false, receiveNotices: true } });
  const presence = await request("/nearby/presence", { ...stranger, method: "POST", body: { minutes: 15 } });
  const areaUpdate = { latitudeCell: 2381, longitudeCell: 9041, observedAt: new Date().toISOString(), accuracyMeters: 20 };
  await request("/nearby/presence/" + presence.data.id, { ...stranger, method: "PUT", body: areaUpdate, status: 204 });
  const created = await request("/sos/manual", { ...owner, method: "POST", body: { requestId: randomUUID() } });
  const path = "/sos/alerts/" + created.data.alertId;
  const fix = { ...area, observedAt: new Date().toISOString(), accuracyMeters: 20 };
  assert.equal((await request(path + "/initial-location", { ...owner, method: "PUT", body: fix })).data.attached, true);
  let notice;
  for (let n = 0; n < 15 && !notice; n++) {
    const { data } = await request("/nearby/notices", stranger);
    assert(data.length < 2);
    notice = data[0];
    if (!notice) await delay(500);
  }
  assert(notice, "A late fix in a corroborated area should send a notice.");
  assert.deepEqual(Object.keys(notice).sort(), ["expiresAt", "id", "latitude", "longitude", "time"]);
  assert.equal(notice.latitude, 23.815);
  assert.equal(notice.longitude, 90.415);
  const activity = await request("/safety/area-activity?latitudeCell=2381&longitudeCell=9041", stranger);
  assert.equal(activity.data.days, 90);
  const zones = (await request("/safety/zones", stranger)).data;
  assert(zones.every(cell => cell.level !== "UNKNOWN" && cell.score != null));
  const here = cell => cell.latitudeCell === 2381 && cell.longitudeCell === 9041;
  assert.deepEqual(zones.find(here), activity.data.cells.find(here));
  console.log("Map zone matches the trip alert cell for a new viewer.");
  assert.equal(activity.data.cells.find(cell => cell.latitudeCell === 2381 && cell.longitudeCell === 9041)?.level, "YELLOW");
  await request("/nearby/notices/" + notice.id, { ...third, status: 404 });
  await request(path + "/participant-location", { ...stranger, status: 404 });
  await request("/responder/accept-alert", { ...stranger, method: "PUT", body: { alertId: created.data.alertId }, status: 403 });
  await request("/sos/cancel", { ...owner, method: "POST", body: { alertId: created.data.alertId } });
  await request("/nearby/notices/" + notice.id, { ...stranger, status: 404 });

  // Toggling sharing deletes the notice, including after cancellation. The sender cooldown must survive this cleanup.
  const shareArea = shareArea => request("/nearby/preferences", { ...owner, method: "PUT", body: { shareArea, receiveNotices: false } });
  await shareArea(false);
  await shareArea(true);
  const second = await request("/sos/manual", { ...owner, method: "POST", body: {
    requestId: randomUUID(), location: { ...fix, observedAt: new Date().toISOString() },
  } });
  assert(second.data.alertId);
  for (let check = 0; check < 6; check++) {
    await delay(850);
    assert.deepEqual((await request("/nearby/notices", stranger)).data, [], "Opt-out cleanup must not reset a sender's cooldown.");
  }
  await request("/sos/cancel", { ...owner, method: "POST", body: { alertId: second.data.alertId } });
  await request("/nearby/presence/" + presence.data.id, { ...stranger, method: "DELETE", status: 204 });

  const newPresence = (await request("/nearby/presence", { ...stranger, method: "POST", body: { minutes: 15 } })).data.id;
  const locate = observedAt => request("/nearby/presence/" + newPresence, { ...stranger, method: "PUT",
    body: { ...areaUpdate, observedAt }, status: 204 });
  const nearbyAlerts = () => request("/nearby/notices", stranger).then(result => result.data);
  const thirdSos = () => request("/sos/manual", { ...third, method: "POST", body: {
    requestId: randomUUID(), location: { ...fix, observedAt: new Date().toISOString() },
  } }).then(result => result.data.alertId);
  await request("/nearby/preferences", { ...third, method: "PUT", body: { shareArea: true, receiveNotices: false } });
  await locate(new Date(Date.now() - 10 * 60_000).toISOString());
  const staleAlert = await thirdSos();
  for (let check = 0; check < 6; check++) {
    await delay(850);
    assert.deepEqual(await nearbyAlerts(), [], "An out-of-date location must not qualify for a nearby notice.");
  }
  await request("/sos/cancel", { ...third, method: "POST", body: { alertId: staleAlert } });
  await locate(new Date().toISOString());
  const freshAlert = await thirdSos();
  let freshNotice;
  for (let check = 0; check < 15 && !freshNotice; check++) {
    [freshNotice] = await nearbyAlerts();
    if (!freshNotice) await delay(500);
  }
  assert(freshNotice, "A fresh location should qualify without a cooldown from a no-recipient attempt.");
  await request("/nearby/preferences", { ...stranger, method: "PUT", body: { shareArea: false, receiveNotices: false } });
  await request("/nearby/notices/" + freshNotice.id, { ...stranger, status: 404 });
  await request("/nearby/presence", { ...stranger, method: "POST", body: { minutes: 15 }, status: 403 });
  await request("/sos/cancel", { ...third, method: "POST", body: { alertId: freshAlert } });
  console.log("Nearby notices verified coarse location, a late fix, sender cooldown, stale presence, opt-out, cancellation and responder-role isolation.");
}

const mapMode = process.env.SECUREHER_SMOKE_MAPS;
if (mapMode === "unavailable") {
  await request("/map/search?q=Dhaka", { ...owner, status: 503 });
  console.log("Unavailable map search returned an error. Manual SOS passed independently.");
} else if (mapMode === "available") {
  const location = { longitude: 90.41351, latitude: 23.81063 };
  const submitMapReport = async (incidentType, visibility, point) => (await request("/report/submit", {
    ...owner, method: "POST", body: { incidentType, visibility, anonymous: true,
      description: "Disposable map test incident.", incidentTime: new Date(Date.now() - 300000).toISOString().slice(0, 19), location: point },
  })).data.reportId;
  const publicPin = await submitMapReport("harassment", "public", location);
  const privatePin = await submitMapReport("theft", "private", location);
  const withoutLocation = await submitMapReport("other", "public");
  const { data: incidents } = await request("/map/incidents", stranger);
  assert.deepEqual(incidents.find(({ id }) => id === publicPin), {
    id: publicPin, longitude: 90.41, latitude: 23.81, incidentType: "harassment",
  });
  assert(!incidents.some(({ id }) => id === privatePin || id === withoutLocation));
  assert((await request("/report/user-reports", owner)).data.reports.some(({ reportId }) => reportId === privatePin));
  assert(!(await request("/report/user-reports", stranger)).data.reports.some(({ reportId }) => reportId === privatePin));
  console.log("Public map incidents have approximate coordinates. Private and unlocated reports are omitted.");
  const results = await request("/map/search?q=Dhaka", owner);
  assert(results.data.some((result) => result.label.includes("Dhaka")));
  for (const mode of ["walking", "cycling", "driving"]) {
    const trip = await request("/map/route", { ...owner, method: "POST", body: {
      origin: { latitude: 23.7937, longitude: 90.4066 },
      destination: { latitude: 23.7806, longitude: 90.4193 },
      mode,
    } });
    assert(trip.data.coordinates.length > 1 && trip.data.seconds > 0);
  }
  console.log("Bangladesh search and all three routing modes passed.");
}

if (process.env.SECUREHER_SMOKE_ADMIN_TOKEN) {
  const admin = { token: process.env.SECUREHER_SMOKE_ADMIN_TOKEN };
  await request("/admin/stats", { ...owner, status:403 });
  assert((await request("/admin/stats",admin)).data.accounts > 0);
  const lookup = { method:"POST",body:{email:(await request("/user/profile",owner)).data.data.email} };
  await request("/admin/users/lookup",{...owner,...lookup,status:403});
  const accountInfo=(await request("/admin/users/lookup",{...admin,...lookup})).data;
  assert.equal(accountInfo.role,"USER");
  assert.deepEqual(Object.keys(accountInfo).sort(),["enabled","fullName","role","verified"]);
  if (process.env.SECUREHER_SMOKE_ARCHIVE === "1") {
    assert(!(await request("/map/incidents",stranger)).data.some(pin=>pin.id.startsWith("source-")));
    const queue = "/admin/archive";
    const stage = () => request(queue + "/import", { ...admin, method: "POST" });
    await request(queue, { ...owner, status: 403 });
    assert.equal((await stage()).data.changed, 72);
    assert.equal((await stage()).data.changed, 0);
    const staged = (await request(queue, admin)).data;
    assert.equal(staged.length,72);
    assert.equal(staged.reduce((n,row)=>n+row.records,0),705);
    assert.deepEqual((await request("/archive", owner)).data, []);
    const {id,records} = staged[0];
    const decide = (revision,state,status=204,changes={}) => request(queue+"/"+id, {
      ...admin,method:"PUT",body:{revision,state,...changes},status
    });
    const feedback = "/archive/"+id+"/feedback";
    await request(feedback,{...owner,method:"POST",body:{note:"Test"},status:404});
    await decide(0,"PUBLISHED");
    await decide(0,"WITHDRAWN",409);
    assert.equal((await request("/archive",owner)).data.length,1);
    await request(feedback,{...owner,method:"POST",body:{note:"Fixture correction"},status:204});
    assert.deepEqual((await request(queue,admin)).data[0].feedback,["Fixture correction"]);
    assert.equal((await request("/archive",stranger)).data[0].feedback,undefined);
    const path="/archive/report/"+reportId;
    await request(path+"/"+id,{...stranger,method:"PUT",status:404});
    await request(path+"/"+id,{...owner,method:"PUT",status:204});
    assert.equal((await request(path,owner)).data.id,id);
    assert.deepEqual((await request(path,stranger)).data,{});
    await decide(1,"STAGED",400,{records:2});
    await decide(1,"STAGED",204,{records:records+1});
    assert.deepEqual((await request(path,owner)).data,{});
    await decide(2,"PUBLISHED");
    await stage();
    assert.equal((await request("/archive",owner)).data[0].records,records+1);
    await decide(3,"WITHDRAWN");
    await decide(4,"REMOVED");
    await stage();
    assert.equal((await request(queue,admin)).data.length,71);
    assert.deepEqual((await request("/archive",owner)).data,[]);
    console.log("Archive verified 72 summaries, staging, private correction, owner links, stale edits and removal.");
  }
  if (identityEnabled && process.env.SECUREHER_SYNTHETIC_NID_PNG) {
    const verify = "/user/verification";
    const photo = new FormData();
    photo.append("file", new Blob([await readFile(process.env.SECUREHER_SYNTHETIC_NID_PNG)], { type: "image/png" }), "fixture.png");
    const queue = "/admin/identities";
    const submit = async () => {
      await request(verify, { ...owner, method: "POST", body: photo, status: 204 });
      const entry = (await request(queue, admin)).data.find(row => row.email.includes(String(suffix)));
      assert.equal(entry.status, "PENDING");
      return queue + "/" + entry.version;
    };
    await request(queue, { ...owner, status: 403 });
    await request("/user/profile", { ...owner, method: "PUT", body: { dateOfBirth: "1995-03-04" } });
    const first = await submit();
    await request(verify, { ...owner, method: "POST", body: photo, status: 409 });
    const confirm = { ...admin, method: "PUT", body: { status: "APPROVED", detailsConfirmed: true }, status: 204 };
    await request(first, { ...confirm, status: 409 });
    await request(first + "/check", { ...stranger, method: "POST", status: 403 });
    const check = await request(first + "/check", { ...admin, method: "POST" });
    assert.equal(check.data.fields.NID, false);
    assert.equal(check.data.fields.Name, false);
    assert.equal((await request(verify, owner)).data.identityVerified, false);
    await request(first, { ...confirm, body: { status: "APPROVED" }, status: 400 });
    await request(first, { ...confirm, body: { status: "DECLINED" } });
    const next = await submit();
    await request(first, { ...confirm, status: 409 });
    await request(next + "/check", { ...admin, method: "POST" });
    await request(next, confirm);
    assert.equal((await request(verify, owner)).data.identityVerified, true);
    await request(next + "/check", { ...admin, method: "POST", status: 409 });
    await request(next, { ...confirm, body: { status: "REVOKED" } });
    assert.equal((await request(verify, owner)).data.identityVerified, false);
    const stale = await submit();
    await request("/user/profile", { ...owner, method: "PUT", body: { dateOfBirth: "1995-03-05" } });
    await request(stale + "/check", { ...admin, method: "POST", status: 409 });
    await submit();
    await request(verify, { ...owner, method: "DELETE", status: 204 });
    const current = await submit();
    await request(current + "/check", { ...admin, method: "POST" });
    await request(current, confirm);
    console.log("Verified private NID review, mismatches, revocation, withdrawal and changed details.");
  }
  const applicant = await account(4, false);
  const pdf = fixturePdf();
  const form = new FormData();
  form.append("file", new Blob([pdf], { type: "application/pdf" }), "training.pdf");
  const uploadPath = "/responder-application/document";
  const saved = await request(uploadPath, { ...applicant, method: "POST", body: form });
  assert.equal(saved.data.type, "application/pdf");
  const reference = "/api/media/" + saved.data.id + ".pdf";
  await request("/media/access", { ...applicant, method: "POST", body: { reference }, status: 404 });
  assert.equal((await request(uploadPath + "/preview", applicant)).data.pages, 1);
  const preview = await fetch(api + uploadPath + "/content?page=1", { headers: { Authorization: `Bearer ${applicant.token}` } });
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("content-type"), "image/png");
  const requestBody = { responderType: "MEDICAL", badgeNumber: `FIXTURE-${suffix}`, branchName: "Fixture organization", address: "Test only" };
  await request("/responder-application", { ...stranger, method: "POST", body: requestBody, status: 400 });
  const application = await request("/responder-application", { ...applicant, method: "POST", body: requestBody });
  const reviewPath = "/admin/responder-applications/" + application.data.userId;
  await request(reviewPath + "/document/preview", { ...stranger, status: 403 });
  assert.equal((await request(reviewPath + "/document/preview", admin)).data.pages, 1);
  const requestedChanges = await request(reviewPath, { ...admin, method: "PUT", body: {
    decision: "CHANGES_NEEDED", documentVersion: saved.data.id, note: "Please replace the blurred credential.",
  } });
  assert.equal(requestedChanges.data.status, "CHANGES_NEEDED");
  await request("/responder-application", { ...applicant, method: "POST", body: requestBody, status: 409 });
  const broken = new FormData();
  broken.append("file", new Blob(["unrecognized file"]), "invalid.txt");
  await request(uploadPath, { ...applicant, method: "POST", body: broken, status: 415 });
  assert.equal((await request(uploadPath, applicant)).data.id, saved.data.id);
  const replacement = await request(uploadPath, { ...applicant, method: "POST", body: form });
  const resubmitted = await request("/responder-application", { ...applicant, method: "POST", body: requestBody });
  assert.equal(resubmitted.data.status, "PENDING");
  await request(reviewPath, { ...admin, method: "PUT", status: 409, body: {
    decision: "APPROVED", detailsConfirmed: true, reviewedName: "Smoke user 4", documentVersion: saved.data.id,
  } });
  await request(reviewPath, { ...admin, method: "PUT", status: 400, body: {
    decision: "APPROVED", detailsConfirmed: false, documentVersion: replacement.data.id,
  } });
  const compare = () => request(reviewPath + "/check?version=" + replacement.data.id, { ...admin, method: "POST" });
  assert.equal((await compare()).data.Badge, false);
  const approved = await request(reviewPath, { ...admin, method: "PUT", body: {
    decision: "APPROVED", detailsConfirmed: true, reviewedName: "Smoke user 4", documentVersion: replacement.data.id,
  } });
  assert.equal(approved.data.status, "APPROVED");
  await request(reviewPath + "/document/preview", { ...admin, status: 404 });

  const credentialPath = "/admin/responder-access/" + application.data.userId + "/revoke";
  const firstCredential = (await request("/admin/responder-access", admin)).data
    .find(responder => responder.userId === application.data.userId);
  assert(firstCredential);
  const serving = await signIn(4, false);
  await request("/admin/stats", { ...serving, status:403 });
  assert.equal((await request("/user/verification", serving)).data.responderVerified, true);
  await request("/responder/availability", { ...serving, method: "PUT", body: { status: "AVAILABLE" } });
  const incident = (await request("/sos/manual", { ...owner, method: "POST", body: { requestId: randomUUID() } })).data.alertId;
  const incidentPath = "/sos/alerts/" + incident;
  for (let n = 0; n < 12; n += 1) {
    const inbox = await request("/responder/pending-alerts", serving);
    if (inbox.data.data.some(event => event.id === incident)) break;
    if (n === 11) throw new Error("The approved responder did not receive the revocation test invitation.");
    await delay(750);
  }
  const team = "/sos/alerts/" + incident + "/team";
  assert.deepEqual((await request(team, owner)).data, []);
  await request("/responder/accept-alert", { ...serving, method: "PUT", body: { alertId: incident } });
  assert.equal((await request(team, owner)).data[0].verified,true);
  assert.deepEqual((await request(team, stranger)).data, []);
  const evidence = uploaded.data.reference;
  await request(incidentPath + "/evidence", { ...owner, method: "POST", body: { reference: evidence, sharedWithResponders: true } });
  const responderTicket = (await request("/media/access", { ...serving, method: "POST", body: { reference: evidence } }))
    .data.path.slice("/api".length);
  await request(responderTicket);

  const revokeBody = { accessVersion: firstCredential.accessVersion, reason: "Credential expired during the disposable test." };
  await request(credentialPath, { ...stranger, method: "PUT", body: revokeBody, status: 403 });
  await request(credentialPath, { ...admin, method: "PUT", body: revokeBody, status: 204 });
  assert((await request("/sos/alerts", owner)).data.alerts.some(event => event.id === incident && event.status === "WAITING"));
  assert.deepEqual((await request(team, owner)).data, []);
  await request("/responder/profile", { ...serving, status: 401 });
  await request(responderTicket, { status: 404 });
  const personal = await signIn(4, false);
  assert.equal((await request("/responder-application", personal)).data.status, "REVOKED");
  assert.equal((await request("/user/verification", personal)).data.responderVerified, false);
  await request("/responder-application", { ...personal, method: "POST", body: requestBody });
  await compare();
  await request(reviewPath, { ...admin, method: "PUT", body: {
    decision: "APPROVED", detailsConfirmed: true, reviewedName: "Smoke user 4", documentVersion: replacement.data.id,
  } });
  const restored = await signIn(4, false);
  await request("/responder/profile", restored);
  await request("/responder/profile", { ...serving, status: 401 });
  await request("/media/access", { ...restored, method: "POST", body: { reference: evidence }, status: 404 });
  await request(responderTicket, { status: 404 });
  await request(credentialPath, { ...admin, method: "PUT", body: revokeBody, status: 409 });
  await request("/sos/cancel", { ...owner, method: "POST", body: { alertId: incident } });
  console.log("Responder review, replacement, revocation, reassignment and stale-session rejection verified.");
}

if (process.env.SECUREHER_SMOKE_RESPONDER_TOKEN) {
  const token = process.env.SECUREHER_SMOKE_RESPONDER_TOKEN;
  const created = await request("/sos/manual", { ...owner, method: "POST", body: { requestId: randomUUID() } });
  const id = created.data.alertId;
  const acknowledgedSince = performance.now();
  for (let n = 0; n < 12; n += 1) {
    const pending = await request("/responder/pending-alerts", { token });
    if (pending.data.data.some((event) => event.id === id)) break;
    if (n === 11) throw new Error("The responder did not receive their invitation.");
    await delay(750);
  }
  const profilePath = "/responder/alerts/" + id + "/emergency-profile";
  await request(profilePath, { token, status: 404 });
  await request(profilePath, { ...stranger, status: 403 });
  await request("/responder/accept-alert", { token, method: "PUT", body: { alertId: id } });
  const emergency = await request(profilePath, { token });
  assert.equal(emergency.data.bloodGroup, "O+");
  assert.equal(emergency.data.profilePicture, accountPhoto);
  const photo = await request("/media/access", { token, method: "POST", body: { reference: accountPhoto } });
  const photoUrl = new URL(photo.data.path, api);
  assert.equal((await fetch(photoUrl)).status, 200);
  assert.equal(emergency.data.nid, undefined);
  if (identityEnabled && process.env.SECUREHER_SYNTHETIC_NID_PNG && process.env.SECUREHER_SMOKE_ADMIN_TOKEN)
    assert.equal(emergency.data.identityVerified, true);
  if (identityEnabled) assert.equal((await request(profilePath + "?revealNid=true", { token })).data.nid, "1234567890");
  const sharedPoint = { latitude: 23.81, longitude: 90.41, observedAt: new Date().toISOString(), accuracyMeters: 15 };
  await request("/sos/alerts/" + id + "/location", { ...owner, method: "PUT", body: sharedPoint, status: 204 });
  assert.equal((await request(profilePath, { token })).data.current.latitude, sharedPoint.latitude);
  await request("/sos/alerts/" + id + "/location", { ...owner, method: "DELETE", status: 204 });
  assert.equal((await request(profilePath, { token })).data.current, null);
  assert(emergency.data.contacts.length > 0);
  assert.equal(emergency.response.headers.get("cache-control"), "no-store");

  const history = await request("/sos/alerts", owner);
  assert(history.data.alerts.some((event) => event.id === id && event.status === "ACTIVE"));
  assert(Date.parse(history.data.timelines[id].firstResponderAcceptedAt) >= Date.parse(history.data.timelines[id].recordedAt));
  assert(Date.parse(history.data.timelines[alertId].firstProviderAcceptedAt) >= Date.parse(history.data.timelines[alertId].recordedAt));
  console.log(`Responder acknowledgment reached the sender in ${Math.round(performance.now() - acknowledgedSince)} ms.`);
  for (const status of ["EN_ROUTE", "ARRIVED", "RESOLVED"]) {
    await request("/responder/update-status", { token, method: "PUT", body: { alertId: id, status } });
  }
  await request(profilePath, { token, status: 404 });
  assert.equal((await fetch(photoUrl)).status, 404);
  await request(emergencyPath, { ...owner, method: "PUT", body: { removeNid: true }, status: 204 });
  assert.equal((await request(emergencyPath, owner)).data.nidSuffix, null);
  console.log("Responder emergency profile, photo, live location, and access revocation verified.");
}

const collaborationReport = (await request("/report/submit", {
  ...owner, method: "POST", body: { incidentType: "other", visibility: "public", anonymous: true,
    description: "Disposable report collaboration check.", incidentTime: new Date(Date.now() - 86400000).toISOString().slice(0, 19) },
})).data.reportId;
const collaborationPath = `/report/collaboration/${collaborationReport}`;
const claimRequest = { ...stranger, method: "POST", body: { note: "I participated in this test incident." } };
await request(collaborationPath, { ...owner, method: "POST", body: claimRequest.body, status: 409 });
const [claim, retryClaim] = await Promise.all([1, 2].map(() => request(collaborationPath, claimRequest)));
assert.equal(claim.data.myClaim.id, retryClaim.data.myClaim.id);
const claimPath = `${collaborationPath}/${claim.data.myClaim.id}`;
const approveClaim = { method: "PATCH", body: { action: "APPROVE" } };
await request(claimPath, { ...stranger, ...approveClaim, status: 404 });
await Promise.all([1, 2].map(() => request(claimPath, { ...owner, ...approveClaim, status: 204 })));
const coauthorReports = (await request("/report/user-reports", stranger)).data.reports;
assert.equal(coauthorReports.filter(report => report.reportId === collaborationReport).length, 1);
const collaborationDetails = "/report/details?reportId=" + collaborationReport;
assert.equal((await request(collaborationDetails, stranger)).data.report.narrativeOnly, true);
const amend = { method: "PUT", body: { reportId: collaborationReport, description: "An update by a verified co-author." } };
await request("/report/update", { ...stranger, ...amend });
await request("/report/update", { ...stranger, ...amend, body: { ...amend.body, visibility: "private" }, status: 400 });
await request(claimPath, { ...owner, method: "PATCH", body: { action: "REMOVE" }, status: 204 });
assert.equal((await request(collaborationDetails, stranger)).data.report.canEdit, false);
await request("/report/update", { ...stranger, ...amend, status: 400 });
console.log("Report collaboration verified concurrent claims and approvals, one listed report, narrative access, and removal.");

if (process.env.SECUREHER_SMOKE_DELETE === "1") {
  const confirmationText = "DELETE MY ACCOUNT";
  await request("/auth/delete-account", { ...owner, method: "DELETE", status: 400,
    body: { password: "", confirmationText } });
  for (const session of [stranger, owner]) {
    const deleted = await request("/auth/delete-account", { ...session, method: "DELETE",
      body: { password, confirmationText } });
    assert.equal(deleted.data.success, true);
    await request("/user/profile", { ...session, status: 401 });
  }
  await request(signed.data.path.slice("/api".length), { status: 404 });
  console.log("Deleted the two smoke accounts and verified that their sessions stopped working.");
} else {
  for (const session of [stranger, owner]) {
    await request("/auth/logout", { ...session, method: "POST", status: 204 });
    await request("/user/profile", { ...session, status: 401 });
  }
  console.log("Signing out revoked both the Android bearer and the web session.");
}
