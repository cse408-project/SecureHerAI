import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { PermissionsAndroid, Platform } from "react-native";
import api, { ApiRequestError } from "./api";
import { emergencyNumber } from "../constants/emergency";
import { readBearer } from "./session";
import type { User } from "../types/auth";
import type { SosPoint } from "./sosLocation";

type DeviceResult = "DEVICE_SENT" | "FAILED" | "UNCONFIRMED";
type NativeSms = {
  supported(): Promise<boolean>;
  available(): Promise<boolean>;
  isOffline(): Promise<boolean>;
  send(phone: string, text: string): Promise<DeviceResult>;
};
type Contact = { contactId: string; name: string; relationship: string; phone: string; smsEnabled?: boolean };
type Snapshot = { session: string; expiresAt: number; profile: User; contacts: Contact[]; enabled: boolean };
type Attempt = {
  owner: string;
  requestId: string;
  createdAt: number;
  recipients: string[];
  results?: Record<string, DeviceResult>;
  alertId?: string;
};
type WebAttempt = Pick<Attempt, "owner" | "requestId" | "createdAt">;
export type ManualSosResult = {
  success: boolean; alertId?: string; status?: string; message?: string; latitude?: number; longitude?: number;
};

const native = Platform.OS === "android" ? requireOptionalNativeModule<NativeSms>("SecureHerSafetySms") : null;
const snapshotKey = "secureher.emergency-contacts";
const attemptKey = "secureher.pending-sos";
const snapshotAge = 24 * 60 * 60 * 1000;
const sendWindow = 5 * 60 * 1000;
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
  if (Platform.OS === "web") saveWebAttempt(null);
  if (Platform.OS !== "android") return;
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
  const contacts: Contact[] = (result.data.contacts ?? []).map(({ contactId, name, relationship, phone, smsEnabled }: Contact) =>
    ({ contactId, name, relationship, phone, smsEnabled }));
  const profile = { userId: user.userId, role: user.role, email: user.email,
    fullName: user.fullName, phoneNumber: user.phoneNumber };
  await write(snapshotKey, { session: await sessionId(bearer), profile, contacts, enabled: preferences.settings.smsAlerts,
    expiresAt: Date.now() + snapshotAge });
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
    return job?.owner === owner ? { expired: Date.now() - job.createdAt >= sendWindow, sent: 0, unconfirmed: 0 } : null;
  }
  const job = await read<Attempt>(attemptKey);
  if (!job || job.owner !== owner || job.alertId) return null;
  const results = Object.values(job.results ?? {});
  return { expired: Date.now() - job.createdAt >= sendWindow, sent: results.filter(result => result === "DEVICE_SENT").length,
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

export async function androidSimReady() {
  return await native?.available().catch(() => false) ?? false;
}

export async function sendFromAndroidSim(phone: string): Promise<DeviceResult> {
  if (!native) return "FAILED";
  return native.send(phone, sosTextFromPhone).catch(() => "UNCONFIRMED");
}

function dispatch(job: Attempt, bearer: string) {
  if (!native || !job.recipients.length || job.results || sending) return;
  sending = (async () => {
    const results: Record<string, DeviceResult> = Object.fromEntries(job.recipients.map(phone => [phone, "UNCONFIRMED"]));
    job.results = results;
    await write(attemptKey, job);
    if (bearer !== await readBearer()) return;
    await Promise.all(job.recipients.map(async (phone) => {
      results[phone] = await sendFromAndroidSim(phone);
    }));
    if (bearer !== await readBearer()) return;
    const stored = await read<Attempt>(attemptKey);
    if (stored?.requestId === job.requestId) await write(attemptKey, { ...stored, results });
  })().catch(() => {}).finally(() => { sending = undefined; });
}

async function submit(body: { requestId: string; location?: SosPoint | null; expectedOwner?: string; deviceSmsRecipients?: string[] }, bearer?: string) {
  return api.request<ManualSosResult>("/sos/manual", {
    method: "POST", body: JSON.stringify(body),
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
  });
}

export function stopWebSosRetry(owner: string) {
  if (Platform.OS === "web" && readWebAttempt()?.owner === owner) saveWebAttempt(null);
}

function recordWebSos(job: WebAttempt, location?: SosPoint | null) {
  if (webRequest) return webRequest;
  const forget = () => {
    if (readWebAttempt()?.requestId === job.requestId) saveWebAttempt(null);
  };
  webRequest = submit({ requestId: job.requestId, expectedOwner: job.owner, location }).then(result => {
    if (result.alertId) forget();
    return result;
  }).catch(error => {
    if (error instanceof ApiRequestError && error.status < 500 && error.status !== 408 && error.status !== 429) forget();
    throw error;
  }).finally(() => { webRequest = null; });
  return webRequest;
}

export async function sendManualSos(user: User | null, requestId: string, location: SosPoint | null) {
  if (Platform.OS === "web" && user) {
    const saved = readWebAttempt();
    if (saved?.owner === user.userId && Date.now() - saved.createdAt < sendWindow) return recordWebSos(saved, location);
    if (saved?.owner === user.userId && saved.requestId === requestId) {
      throw new Error("Confirm a new SOS. The saved attempt expired.");
    }
    if (webRequest) throw new Error("An SOS request is still being checked.");
    const job = { owner: user.userId, requestId, createdAt: Date.now() };
    saveWebAttempt(job);
    return recordWebSos(job, location);
  }
  if (Platform.OS !== "android" || !user) return submit({ requestId, location });
  if (androidSubmission?.owner === user.userId) return androidSubmission.promise;
  if (androidSubmission) throw new Error("A previous SOS is still being checked.");
  const promise = sendAndroidSos(user, requestId, location).finally(() => { androidSubmission = undefined; });
  androidSubmission = { owner: user.userId, promise };
  return promise;
}

async function sendAndroidSos(user: User, requestId: string, location: SosPoint | null) {
  const bearer = await readBearer();
  if (!bearer) return submit({ requestId, location });
  const saved = await snapshot(bearer).catch(() => null);
  const stored = await read<Attempt>(attemptKey).catch(() => null);
  const current = stored?.owner === user.userId && Date.now() - stored.createdAt < sendWindow ? stored : null;
  if (!current && stored?.owner === user.userId && stored.requestId === requestId) {
    throw new Error("This SOS attempt expired. Go back to confirm a new alert, or call 999.");
  }
  if (retry) return retryOwner === user.userId ? retry : submit({ requestId, location }, bearer);
  const offline = !current && Boolean(await native?.isOffline?.().catch(() => false));
  const recipients = offline && saved?.enabled && await androidSimReady() ? smsRecipients(saved.contacts) : [];
  const job = current ?? { owner: user.userId, requestId, createdAt: Date.now(), recipients };
  try {
    await write(attemptKey, job);
  } catch {
    return submit({ requestId: job.requestId, location, deviceSmsRecipients: current?.recipients }, bearer);
  }
  if (!current) dispatch(job, bearer);
  return record(job, bearer, location);
}

function record(job: Attempt, bearer: string, location?: SosPoint | null) {
  if (retry) return retry;
  const writeAlert = (async () => {
    const result = await submit({ requestId: job.requestId, location, deviceSmsRecipients: job.recipients }, bearer);
    if (result.alertId) {
      job.alertId = result.alertId;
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
    const job = readWebAttempt();
    if (!job) return null;
    if (job.owner !== owner) { saveWebAttempt(null); return null; }
    if (Date.now() - job.createdAt >= sendWindow || globalThis.navigator?.onLine === false) return null;
    return recordWebSos(job, location);
  }
  if (Platform.OS !== "android" || retry) return null;
  const bearer = await readBearer();
  if (!bearer) return null;
  const job = await read<Attempt>(attemptKey);
  if (!job || job.owner !== owner || Date.now() - job.createdAt >= sendWindow) return null;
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
