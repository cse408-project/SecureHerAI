import * as Crypto from "expo-crypto";
import type * as Notifications from "expo-notifications";
import { nativeNotifications } from "./nativeNotifications";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import api from "./api";
import { androidSimReady, sendFromAndroidSim } from "./deviceSos";
import pushNotifications from "./pushNotificationService";
import { readBearer } from "./session";

type RelayStatus = { available: boolean; phone: string | null; thisPhone: boolean };

const path = "/sos/android-sms";
const key = "secureher.android-sms-device";
const task = "secureher-android-sms-relay";

function storedDeviceKey() {
  return Platform.OS === "android" ? SecureStore.getItemAsync(key) : Promise.resolve(null);
}

export async function androidSmsRelayStatus() {
  const deviceKey = await storedDeviceKey();
  return api.request<RelayStatus>(path, { headers: deviceKey ? { "X-SMS-Device": deviceKey } : undefined });
}

export async function pairAndroidSmsRelay(onPushRegistered: () => void) {
  if (!await androidSimReady()) throw new Error("Set up your default SMS SIM first.");
  const bearer = await readBearer();
  if (!bearer) throw new Error("Sign in again to link this phone.");
  const deviceKey = Crypto.randomUUID();
  const token = await pushNotifications.initialize(true);
  if (!token || bearer !== await readBearer() || !await pushNotifications.registerWithBackend(deviceKey)) {
    throw new Error("Allow Android notifications to link this phone.");
  }
  onPushRegistered();
  if (!await TaskManager.isTaskRegisteredAsync(task)) await nativeNotifications().registerTaskAsync(task);
  if (bearer !== await readBearer()) throw new Error("Sign in again to finish linking this phone.");
  await SecureStore.setItemAsync(key, deviceKey);
  return api.request<RelayStatus>(path, {
    method: "PUT", headers: { Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ deviceKey, token }),
  });
}

export async function unlinkAndroidSmsRelay(onlyThisPhone = false) {
  const deviceKey = await storedDeviceKey();
  if (onlyThisPhone && !deviceKey) return;
  await api.request<void>(path, {
    method: "DELETE", timeoutMs: 3000, headers: onlyThisPhone && deviceKey ? { "X-SMS-Device": deviceKey } : undefined,
  });
}

function relayAlertId(payload: Notifications.NotificationTaskPayload | undefined) {
  if (!payload || !("data" in payload) || !payload.data?.dataString) return null;
  try {
    const alert = JSON.parse(payload.data.dataString)?.smsRelayJob;
    return typeof alert === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(alert) ? alert : null;
  } catch { return null; }
}

if (Platform.OS === "android" && !TaskManager.isTaskDefined(task)) {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(task, async ({ data, error }) => {
    const alertId = !error && relayAlertId(data);
    if (!alertId) return;
    const [bearer, deviceKey, permission, simReady] = await Promise.all([
      readBearer(), storedDeviceKey(), nativeNotifications().getPermissionsAsync(), androidSimReady(),
    ]);
    if (!bearer || !deviceKey || !permission.granted || !simReady) return;
    const headers = { Authorization: `Bearer ${bearer}` };
    const job = `${path}/${alertId}`;
    type Recipient = string | { phone: string; location?: { latitude: number; longitude: number } };
    const phones = await api.request<Recipient[]>(`${job}/claim`, {
      method: "POST", headers, timeoutMs: 5000, body: JSON.stringify({ deviceKey, includeLocation: true }),
    }).catch(() => []);
    if (!phones.length || bearer !== await readBearer()) return;
    await nativeNotifications().scheduleNotificationAsync({
      identifier: `sms-fallback-${alertId}`,
      content: { title: "SecureHerAI", body: "This phone is sending SOS texts." },
      trigger: { channelId: "emergency-alerts" },
    }).catch(() => {});
    await Promise.all(phones.map(async (recipient) => {
      if (bearer !== await readBearer()) return;
      const phone = typeof recipient === "string" ? recipient : recipient.phone;
      const result = typeof recipient === "string" ? await sendFromAndroidSim(phone)
        : await sendFromAndroidSim(phone, recipient.location);
      await api.request<void>(`${job}/result`, {
        method: "POST", headers, timeoutMs: 5000, body: JSON.stringify({ deviceKey, phone, result }),
      }).catch(() => {});
    }));
  });
}
