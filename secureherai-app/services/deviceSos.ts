import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { PermissionsAndroid, Platform } from "react-native";
import api, { API_BASE_URL, ApiRequestError } from "./api";
import { snapshotAudio, queueClip, forgetClip, drainClips } from "./triggerClip";
import { emergencyNumber } from "../constants/emergency";
import { readBearer } from "./session";
import type { User } from "../types/auth";
import type { SosPoint } from "./sosLocation";

type DeviceResult = "DEVICE_SENT" | "FAILED" | "UNCONFIRMED";
type NativeSms = {
  snapshotSafetyAudio?(owner:string, request:string):Promise<void>;
  bindSafetyAlert?(owner:string, request:string, alert:string, api:string, token:string):Promise<void>;
  voiceStop?(forget: boolean): Promise<void>;
  voiceContacts?(owner: string, contacts: string): Promise<void>;
  supported(): Promise<boolean>;
  available(): Promise<boolean>;
  send(phone: string, text: string): Promise<DeviceResult>;
};
type Contact = { contactId: string; name: string; relationship: string; phone: string; smsEnabled?: boolean; shareLocation?: boolean };
type Snapshot = { session: string; expiresAt: number; profile: User; contacts: Contact[]; enabled: boolean };
type Attempt = {
  owner: string;
  motionAt?: number; // Preserve retries queued by an earlier app version.
  requestId: string;
  createdAt: number;
  recipients: string[];
  results?: Record<string, DeviceResult>;
  alertId?: string;
};
type WebAttempt = Pick<Attempt, "owner" | "requestId" | "createdAt"> & { voiceAt?: number; motionAt?: number };
export type ManualSosResult = {
  success: boolean; alertId?: string; status?: string; message?: string; latitude?: number; longitude?: number;
};

const native = Platform.OS === "android" ? requireOptionalNativeModule<NativeSms>("SecureHerSafetySms") : null;
const snapshotKey = "secureher.emergency-contacts";
const attemptKey = "secureher.pending-sos";
const snapshotAge = 24 * 60 * 60 * 1000;
const sendWindow = 5 * 60 * 1000;
const retryWindow = (job: WebAttempt) => job.voiceAt != null || job.motionAt != null ? 24 * 60 * 60 * 1000 : sendWindow;
let retry: Promise<ManualSosResult> | undefined;
let retryOwner: string | undefined;
let sending: Promise<void> | undefined;
let androidSubmission: { owner: string; promise: Promise<ManualSosResult> } | undefined;
let webAttempt: WebAttempt | null = null;
let webRequest: Promise<ManualSosResult> | null = null;

function readWebAttempt() {
  try {
    const stored = globalThis.sessionStorage?.getItem(attemptKey);
    return stored ? JSON.parse(stored) as WebAttempt : webAttempt;
  } catch { return webAttempt; }
}

function saveWebAttempt(attempt: WebAttempt | null) {
  webAttempt = attempt;
  try {
    if (attempt) globalThis.sessionStorage?.setItem(attemptKey, JSON.stringify(attempt));
    else globalThis.sessionStorage?.removeItem(attemptKey);
  } catch { /* The confirmed attempt can still be retained in this open tab. */ }
}

async function read<T>(key: string): Promise<T | null> {
  if (Platform.OS !== "android") return null;
  const value = await SecureStore.getItemAsync(key);
  return value ? JSON.parse(value) as T : null;
}

async function write(key: string, value: unknown) {
  await SecureStore.setItemAsync(key, JSON.stringify(value));
}

function sessionId(bearer: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, bearer);
}

async function snapshot(bearer: string) {
  const saved = await read<Snapshot>(snapshotKey);
  return saved && saved.expiresAt > Date.now() && saved.session === await sessionId(bearer) ? saved : null;
}

export async function clearDeviceSos() {
  if (Platform.OS === "web") {
    saveWebAttempt(null);
    drainClips(null);
    try { localStorage.removeItem("secureher.voice.v1.armed-v2"); } catch { /* Private browsing */ }
  }
  if (Platform.OS !== "android") return;
  await native?.voiceStop?.(true).catch(() => {});
  await Promise.all([SecureStore.deleteItemAsync(snapshotKey), SecureStore.deleteItemAsync(attemptKey)]);
}

export async function offlineEmergencyProfile(bearer: string) {
  return (await snapshot(bearer))?.profile ?? null;
}

export async function offlineTrustedContacts() {
  const bearer = await readBearer();
  return bearer ? (await snapshot(bearer))?.contacts ?? null : null;
}

export async function syncTrustedContacts(user: User) {
  if (Platform.OS !== "android") return;
  const bearer = await readBearer();
  if (!bearer) return;
  const [preferences, result] = await Promise.all([
    api.request<{ settings: { smsAlerts: boolean } }>("/settings"),
    api.getTrustedContacts(),
  ]);
  if (!result.success || bearer !== await readBearer()) return;
  const contacts: Contact[] = (result.data.contacts ?? []).map(({ contactId, name, relationship, phone, smsEnabled, shareLocation }: Contact) =>
    ({ contactId, name, relationship, phone, smsEnabled, shareLocation }));
  const profile = { userId: user.userId, role: user.role, email: user.email,
    fullName: user.fullName, phoneNumber: user.phoneNumber };
  await write(snapshotKey, { session: await sessionId(bearer), profile, contacts, enabled: preferences.settings.smsAlerts,
    expiresAt: Date.now() + snapshotAge });
  await native?.voiceContacts?.(user.userId, JSON.stringify(await voiceRecipients(bearer)));
}

export async function voiceRecipients(bearer: string) {
  const saved = await snapshot(bearer);
  const phones = saved?.enabled ? smsRecipients(saved.contacts) : [];
  return { phones, expires: saved?.expiresAt ?? 0,
    mapPrefixes: Object.fromEntries(phones.map(phone => [phone, mapPrefix(saved, phone)])),
    messages: Object.fromEntries(phones.map(phone => [phone, smsText(saved, phone)])) };
}

export async function enableDirectSms() {
  if (!native || !await native.supported()) return false;
  const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS);
  return permission === PermissionsAndroid.RESULTS.GRANTED && await native.available();
}

export async function directSmsSupported() {
  return await native?.supported().catch(() => false) ?? false;
}

export async function directSmsSetup() {
  const supported = await directSmsSupported();
  if (!supported || !native) return { supported: false, simReady: false, savedRecipients: null };
  const bearer = await readBearer();
  const [simReady, saved] = await Promise.all([
    native.available().catch(() => false), bearer ? snapshot(bearer).catch(() => null) : null,
  ]);
  return { supported, simReady, savedRecipients: saved?.enabled ? smsRecipients(saved.contacts).length : null };
}

export async function deviceSosState(owner: string) {
  if (Platform.OS === "web") {
    const job = readWebAttempt();
    return job?.owner === owner ? { expired: Date.now() - job.createdAt >= retryWindow(job), voice: job.voiceAt ? true : undefined, motion: job.motionAt ? true : undefined, sent: 0, unconfirmed: 0 } : null;
  }
  const job = await read<Attempt>(attemptKey);
  if (!job || job.owner !== owner || job.alertId) return null;
  const results = Object.values(job.results ?? {});
  return { expired: Date.now() - job.createdAt >= retryWindow(job), voice: undefined, motion: job.motionAt ? true : undefined, sent: results.filter(result => result === "DEVICE_SENT").length,
    unconfirmed: results.filter(result => result === "UNCONFIRMED").length };
}

function bangladeshMobile(value?: string) {
  const phone = value?.replace(/[\s()-]/g, "") ?? "";
  if (/^01[3-9]\d{8}$/.test(phone)) return `+88${phone}`;
  if (/^8801[3-9]\d{8}$/.test(phone)) return `+${phone}`;
  return /^\+8801[3-9]\d{8}$/.test(phone) ? phone : "";
}

function smsRecipients(contacts: Contact[]) {
  return [...new Set(contacts.filter(contact => contact.smsEnabled !== false)
    .map(contact => bangladeshMobile(contact.phone)).filter(Boolean))];
}

export const sosTextFromPhone = `SecureHerAI SOS. I need help. Please call me. If urgent, call ${emergencyNumber}.`;

type Coordinates = Pick<SosPoint, "latitude" | "longitude">;

function mapPrefix(saved: Snapshot | null, phone: string) {
  const contacts = saved?.contacts.filter(c => bangladeshMobile(c.phone) === phone);
  if (!saved?.enabled || !contacts?.length || !contacts.every(c => c.shareLocation === true)) return "";
  const name = (saved.profile.fullName || "").replace(/\s+/g, " ").trim();
  const relation = (contacts[0].relationship || "").replace(/\s+/g, " ").trim();
  const full = `SOS from ${name} to my ${relation || "contact"}. Please call me. Emergency: ${emergencyNumber}. `;
  if (/^[a-zA-Z0-9 .,:()'+-]+$/.test(full) && full.length <= 112) return full;
  // Leave room for a map URL in one Unicode SMS.
  const short = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "").trim();
  return `SOS ${short(name, 9)} (${short(relation, 6)}) `;
}

function smsText(saved: Snapshot | null, phone: string, point?: Coordinates | null) {
  if (point && Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180) {
    const prefix = mapPrefix(saved, phone);
    if (prefix) return prefix + `https://maps.google.com/?q=${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`;
  }
  const contact = saved?.contacts.find(item => item.smsEnabled !== false && bangladeshMobile(item.phone) === phone);
  if (!saved?.enabled || !contact || !saved.profile.fullName) return sosTextFromPhone;
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  const name = clean(saved.profile.fullName);
  const relation = clean(contact.relationship || "contact");
  const full = `SecureHerAI SOS from ${name}. You are my ${relation}. I need help. Please call me. Emergency: ${emergencyNumber}.`;
  if (/^[a-zA-Z0-9 .,:()'+-]+$/.test(full) && full.length <= 160) return full;
  // Stay within one Unicode SMS, including when the name is in Bangla.
  const short = (value: string, length: number) => value.slice(0, length).replace(/[\uD800-\uDBFF]$/, "");
  return `SOS: ${short(name, 21)}. To my ${short(relation, 12)}. Please call me. ${emergencyNumber}`;
}

export async function androidSimReady() {
  return await native?.available().catch(() => false) ?? false;
}

export async function sendFromAndroidSim(phone: string, point?: Coordinates | null, text?: string): Promise<DeviceResult> {
  if (!native) return "FAILED";
  if (!text) {
    const bearer = await readBearer();
    if (!bearer) return "FAILED";
    text = smsText(await snapshot(bearer).catch(() => null), phone, point);
  }
  return native.send(phone, text).catch(() => "UNCONFIRMED");
}

function dispatch(job: Attempt, bearer: string, saved: Snapshot | null, location: SosPoint | null, fix?: Promise<SosPoint | null>) {
  if (!native || !job.recipients.length || job.results || sending) return;
  sending = (async () => {
    const results: Record<string, DeviceResult> = Object.fromEntries(job.recipients.map(phone => [phone, "UNCONFIRMED"]));
    job.results = results;
    await write(attemptKey, job);
    // Give GPS a short head start for the text without delaying the API request.
    if (!location && fix && job.recipients.some(phone => mapPrefix(saved, phone))) {
      location = await Promise.race([fix.catch(() => null), new Promise<null>(resolve => setTimeout(() => resolve(null), 1500))]);
    }
    if (bearer !== await readBearer()) return;
    await Promise.all(job.recipients.map(async (phone) => {
      results[phone] = await sendFromAndroidSim(phone, null, smsText(saved, phone, location));
    }));
    if (bearer !== await readBearer()) return;
    const stored = await read<Attempt>(attemptKey);
    if (stored?.requestId === job.requestId) await write(attemptKey, { ...stored, results });
  })().catch(() => {}).finally(() => { sending = undefined; });
}

async function submit(body: { requestId: string; location?: SosPoint | null; expectedOwner?: string; voiceAt?: number; motionAt?: number; deviceSmsRecipients?: string[] }, bearer?: string) {
  return api.request<ManualSosResult>("/sos/manual", {
    method: "POST", body: JSON.stringify(body),
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
  });
}

export function stopWebSosRetry(owner: string) {
  const job = Platform.OS === "web" && readWebAttempt();
  if (job && job.owner === owner) { forgetClip(job.requestId); saveWebAttempt(null); }
}

function recordWebSos(job: WebAttempt, location?: SosPoint | null) {
  if (webRequest) return webRequest;
  const forget = () => {
    if (readWebAttempt()?.requestId === job.requestId) saveWebAttempt(null);
  };
  webRequest = submit({ requestId: job.requestId, expectedOwner: job.owner, voiceAt: job.voiceAt, motionAt: job.motionAt, location }).then(result => {
    if (result.alertId) {
      drainClips(job.owner,job.requestId,result.alertId);
      forget();
    }
    return result;
  }).catch(error => {
    if (error instanceof ApiRequestError && error.status < 500 && error.status !== 408 && error.status !== 429) {
      forgetClip(job.requestId);
      forget();
    }
    throw error;
  }).finally(() => { webRequest = null; });
  return webRequest;
}

export async function sendManualSos(user: Pick<User, "userId"> | null, requestId: string, location: SosPoint | null, voiceAt?: number, pcm?: Int16Array, fix?: Promise<SosPoint | null>) {
  if (Platform.OS === "web" && user) {
    const saved = readWebAttempt();
    if (saved?.owner === user.userId && Date.now() - saved.createdAt < retryWindow(saved)) return recordWebSos(saved, location);
    if (saved?.owner === user.userId && saved.requestId === requestId) {
      throw new Error("Confirm a new SOS. The saved attempt expired.");
    }
    if (webRequest) throw new Error("An SOS request is still being checked.");
    const job = { owner: user.userId, requestId, createdAt: Date.now(), voiceAt };
    saveWebAttempt(job);
    if (!voiceAt) { try { snapshotAudio(user.userId, requestId); } catch { /* SOS takes priority. */ } }
    const pending = recordWebSos(job, location);
    if (voiceAt && pcm) {
      try { queueClip(user.userId, requestId, pcm); } catch { /* SOS must not depend on storage. */ }
    }
    return pending;
  }
  if (Platform.OS !== "android" || !user) return submit({ requestId, location });
  if (androidSubmission?.owner === user.userId) return androidSubmission.promise;
  if (androidSubmission) throw new Error("A previous SOS is still being checked.");
  const promise = sendAndroidSos(user, requestId, location, fix).finally(() => { androidSubmission = undefined; });
  androidSubmission = { owner: user.userId, promise };
  return promise;
}

async function sendAndroidSos(user: Pick<User, "userId">, requestId: string, location: SosPoint | null, fix?: Promise<SosPoint | null>) {
  const bearer = await readBearer();
  if (!bearer) return submit({ requestId, location });
  const saved = await snapshot(bearer).catch(() => null);
  const stored = await read<Attempt>(attemptKey).catch(() => null);
  const current = stored?.owner === user.userId && Date.now() - stored.createdAt < retryWindow(stored) ? stored : null;
  if (!current && stored?.owner === user.userId && stored.requestId === requestId) {
    throw new Error("This SOS attempt expired. Go back to confirm a new alert, or call 999.");
  }
  if (retry) return retryOwner === user.userId ? retry : submit({ requestId, location }, bearer);
  const recipients = !current && saved?.enabled && saved.profile.userId === user.userId && await androidSimReady()
    ? smsRecipients(saved.contacts) : [];
  const job = current ?? { owner: user.userId, requestId, createdAt: Date.now(), recipients };
  try {
    await write(attemptKey, job);
  } catch {
    return submit({ requestId: job.requestId, motionAt: job.motionAt, location, deviceSmsRecipients: current?.recipients }, bearer);
  }
  if (!current) {
    dispatch(job, bearer, saved, location, fix);
    void native?.snapshotSafetyAudio?.(user.userId, requestId).catch(() => {});
  }
  return record(job, bearer, location);
}

function record(job: Attempt, bearer: string, location?: SosPoint | null) {
  if (retry) return retry;
  const writeAlert = (async () => {
    const result = await submit({ requestId: job.requestId, motionAt: job.motionAt, location, deviceSmsRecipients: job.recipients }, bearer);
    if (result.alertId) {
      job.alertId = result.alertId;
      void native?.bindSafetyAlert?.(job.owner, job.requestId, result.alertId, API_BASE_URL, bearer).catch(() => {});
      if (bearer === await readBearer()) {
        const stored = await read<Attempt>(attemptKey).catch(() => null);
        if (stored?.requestId === job.requestId) await write(attemptKey, { ...stored, alertId: result.alertId }).catch(() => {});
      }
    }
    return result;
  })();
  retry = writeAlert;
  retryOwner = job.owner;
  void writeAlert.finally(() => {
    retry = undefined;
    retryOwner = undefined;
    if (job.alertId) void reconcileDeviceSos(job.owner).catch(() => {});
  }).catch(() => {});
  return writeAlert;
}

export async function reconcileDeviceSos(owner: string, location?: SosPoint | null) {
  if (Platform.OS === "web") {
    drainClips(owner);
    const job = readWebAttempt();
    if (!job) return null;
    if (job.owner !== owner) { saveWebAttempt(null); return null; }
    if (Date.now() - job.createdAt >= retryWindow(job) || globalThis.navigator?.onLine === false) return null;
    return recordWebSos(job, location);
  }
  if (Platform.OS !== "android" || retry) return null;
  const bearer = await readBearer();
  if (!bearer) return null;
  const job = await read<Attempt>(attemptKey);
  if (!job || job.owner !== owner || Date.now() - job.createdAt >= retryWindow(job)) return null;
  if (!job.alertId) return record(job, bearer, location);
  if (sending) return null;
  for (const phone of job.recipients) {
    await api.request<void>(`/sos/alerts/${job.alertId}/device-sms`, {
      headers: { Authorization: `Bearer ${bearer}` },
      method: "POST", body: JSON.stringify({ phone, result: job.results?.[phone] ?? "UNCONFIRMED" }),
    });
  }
  const latest = await read<Attempt>(attemptKey);
  if (latest?.requestId === job.requestId && bearer === await readBearer()) await SecureStore.deleteItemAsync(attemptKey);
  return null;
}
