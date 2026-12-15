import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import api from "./api";
import { rememberDeviceLocation } from "./deviceLocation";
import { activityLabel, checkArea, coarseFix, shouldNotify, type TripCheck } from "./tripActivity";

const task = "secureher-trip-location";
const storageKey = "secureher.trip";
const category = "secureher-trip-actions";
const channel = "secureher-trip";
const warningChannel = "secureher-trip-warnings";
const notificationId = "secureher-trip-status";
const warningId = "secureher-trip-warning";
export const TRIP_STOP_ACTION = "secureher-stop-trip";
let storageQueue: Promise<unknown> = Promise.resolve();

export type TripSession = TripCheck & {
  id: string;
  owner: string;
  endsAt: number;
  presence?: string;
  lastPresence?: number;
  background: boolean;
  locationPaused?: boolean;
};

export async function readAndroidTrip(): Promise<TripSession | null> {
  if (Platform.OS !== "android") return null;
  const stored = await SecureStore.getItemAsync(storageKey);
  return stored ? JSON.parse(stored) as TripSession : null;
}

function writeTrip<T>(action: () => Promise<T>) {
  const next = storageQueue.then(action);
  storageQueue = next.catch(() => {});
  return next;
}

async function saveTrip(trip: TripSession) {
  await SecureStore.setItemAsync(storageKey, JSON.stringify(trip));
}

export async function updateAndroidTrip(id: string, change: (trip: TripSession) => TripSession) {
  if (Platform.OS !== "android") return null;
  return writeTrip(async () => {
    const current = await readAndroidTrip();
    if (current?.id !== id || current.endsAt <= Date.now()) return null;
    const next = change(current);
    if (next !== current) await saveTrip(next);
    return next;
  });
}

export async function configureAndroidTrip() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(channel, {
    name: "Going outside",
    importance: AndroidImportance.LOW,
  });
  await Notifications.setNotificationChannelAsync(warningChannel, {
    name: "Changes in nearby report activity",
    importance: AndroidImportance.HIGH,
  });
  await Notifications.setNotificationCategoryAsync(category, [{
    identifier: TRIP_STOP_ACTION, buttonTitle: "I'm safe", options: { opensAppToForeground: true },
  }]);
  if (!(await Notifications.getPermissionsAsync()).granted) await Notifications.requestPermissionsAsync();
}

export async function startAndroidTrip(trip: TripSession) {
  if (Platform.OS !== "android") return trip;
  return writeTrip(async () => {
    await saveTrip(trip);
    if (!trip.background) return trip;
    try {
      await Location.startLocationUpdatesAsync(task, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 30000,
        distanceInterval: 0,
        foregroundService: { notificationTitle: "SecureHerAI trip active",
          notificationBody: "Updating report activity while this trip is active.", killServiceOnDestroy: true },
        showsBackgroundLocationIndicator: true,
      });
      return trip;
    } catch {
      const foreground = { ...trip, background: false };
      await saveTrip(foreground);
      return foreground;
    }
  });
}

export function isAndroidTripServiceRunning() {
  return Location.hasStartedLocationUpdatesAsync(task).catch(() => false);
}

export async function switchToForegroundTrip(id: string) {
  return writeTrip(async () => {
    const trip = await readAndroidTrip();
    if (trip?.id !== id || trip.endsAt <= Date.now()) return null;
    if (await isAndroidTripServiceRunning()) await Location.stopLocationUpdatesAsync(task).catch(() => {});
    const next = { ...unsetTripLocation(trip), background: false };
    await saveTrip(next);
    return next;
  });
}

export async function dismissAndroidTrip(trip?: TripSession | null) {
  if (Platform.OS !== "android") return;
  const presence = await writeTrip(async () => {
    const existing = await readAndroidTrip();
    if (trip === null ? existing : trip && existing?.id !== trip.id) return;
    await SecureStore.deleteItemAsync(storageKey);
    if (await isAndroidTripServiceRunning()) await Location.stopLocationUpdatesAsync(task).catch(() => {});
    await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
    await Notifications.dismissNotificationAsync(warningId).catch(() => {});
    return existing?.presence;
  });
  if (presence) await endTripPresence(presence);
}

export async function endTripPresence(presence: string) {
  await api.request<void>(`/nearby/presence/${presence}`, { method: "DELETE", keepalive: Platform.OS === "web" }).catch(() => {});
}

export async function showAndroidTrip(id: string, alert = false, paused = false) {
  if (Platform.OS !== "android") return;
  await writeTrip(async () => {
    const trip = await readAndroidTrip();
    if (trip?.id === id && trip.endsAt > Date.now()) await notifyTrip(trip, alert, paused);
  });
}

async function notifyTrip(trip: TripSession, alert: boolean, paused: boolean) {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.scheduleNotificationAsync({
    identifier: notificationId,
    content: {
      title: paused ? "SecureHerAI trip paused" :
        trip.level === "UNKNOWN" ? "SecureHerAI trip active" : activityLabel(trip.level, trip.generated),
      body: `Public reports from the past 90 days. Trip ends at ${new Date(trip.endsAt).toLocaleTimeString()}.`,
      sticky: true,
      autoDismiss: false,
      categoryIdentifier: category,
      data: { tripId: trip.id },
    },
    trigger: { channelId: channel },
  });
  if (alert && !paused) {
    await Notifications.scheduleNotificationAsync({
      identifier: warningId,
      content: { title: activityLabel(trip.level, trip.generated), body: "Based on nearby public reports from the past 90 days.",
        categoryIdentifier: category, data: { tripId: trip.id, tripWarning: true } },
      trigger: { channelId: warningChannel },
    });
  }
}

export function unsetTripLocation(trip: TripSession): TripSession {
  return { ...trip, level: "UNKNOWN", generated: false, lastUpdate: undefined, pendingLevel: undefined, pendingSince: undefined,
    presence: undefined, lastPresence: undefined, locationPaused: true };
}

export async function sampleTrip(trip: TripSession, location: Location.LocationObject) {
  const fix = coarseFix(location);
  let lastPresence = trip.lastPresence;
  if (fix && trip.presence && (!lastPresence || Date.now() - lastPresence > 60000)) {
    try {
      await api.request<void>(`/nearby/presence/${trip.presence}`, { method: "PUT", body: JSON.stringify(fix) });
      lastPresence = Date.now();
    } catch {
      // The previous coarse presence expires if connectivity is lost.
    }
  }
  const status = await checkArea(trip, location).catch(() => ({ ...trip, level: "UNKNOWN" as const, generated: false,
    lastUpdate: Math.max(trip.lastUpdate ?? 0, location.timestamp), pendingLevel: undefined, pendingSince: undefined }));
  const alert = shouldNotify(trip, status);
  return { next: { ...trip, ...status, lastPresence, locationPaused: fix ? false : trip.locationPaused,
    ...(alert ? { lastNotification: Date.now() } : {}) }, alert };
}

if (Platform.OS === "android" && !TaskManager.isTaskDefined(task)) {
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(task, async ({ data, error }) => {
    const trip = await readAndroidTrip();
    if (!trip || trip.endsAt <= Date.now()) {
      await dismissAndroidTrip(trip);
      return;
    }
    if (!trip.background) return;
    if (error) {
      const paused = await updateAndroidTrip(trip.id, stored => stored.background ? unsetTripLocation(stored) : stored);
      if (paused && trip.presence && !paused.presence) await endTripPresence(trip.presence);
      await showAndroidTrip(trip.id, false, true).catch(() => {});
      return;
    }
    const point = data?.locations?.at(-1);
    if (!point) return;
    rememberDeviceLocation(point);
    const { next, alert } = await sampleTrip(trip, point);
    const saved = await updateAndroidTrip(trip.id, stored => applyTripSample(stored, trip, next));
    if (saved && (saved.level !== trip.level || saved.generated !== trip.generated || !trip.lastUpdate && saved.lastUpdate)) {
      await showAndroidTrip(trip.id, alert && saved.level === next.level).catch(() => {});
    }
  });
}

export function applyTripSample(current: TripSession, previous: TripSession, next: TripSession): TripSession {
  if (current.id !== previous.id || current.background !== previous.background || current.lastUpdate !== previous.lastUpdate ||
      current.locationPaused !== previous.locationPaused) return current;
  return { ...next, presence: current.presence, lastPresence: current.presence === previous.presence ? next.lastPresence : current.lastPresence };
}
