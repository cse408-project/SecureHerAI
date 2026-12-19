import { Platform } from "react-native";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import { nativeNotifications } from "./nativeNotifications";
import api from "./api";
import { checkArea, coarseFix, shouldNotify, type TripCheck } from "./tripActivity";

export type TripSession = TripCheck & {
  id: string;
  owner: string;
  endsAt: number;
  presence?: string;
  presenceEndsAt?: number;
  untilStopped?: boolean;
  lastPresence?: number;
  background: boolean;
  locationPaused?: boolean;
  voice?: boolean;
  tilt?: boolean;
  result?: string;
  issue?: boolean;
};

// Retire the old Expo location task and its separate sticky notification on upgrade.
export async function dismissAndroidTrip() {
  if (Platform.OS !== "android") return;
  const old = await SecureStore.getItemAsync("secureher.trip");
  if (!old) return;
  const task = "secureher-trip-location";
  if (await Location.hasStartedLocationUpdatesAsync(task)) await Location.stopLocationUpdatesAsync(task);
  await nativeNotifications().dismissNotificationAsync("secureher-trip-status");
  await nativeNotifications().dismissNotificationAsync("secureher-trip-warning");
  await SecureStore.deleteItemAsync("secureher.trip");
}

export async function endTripPresence(presence: string) {
  await api.request<void>(`/nearby/presence/${presence}`, { method: "DELETE", keepalive: true }).catch(() => {});
}

export function unsetTripLocation(trip: TripSession): TripSession {
  return { ...trip, level: "UNKNOWN", generated: false, lastUpdate: undefined, pendingLevel: undefined, pendingSince: undefined,
    presence: undefined, lastPresence: undefined, locationPaused: true };
}

export async function sampleTrip(trip: TripSession, location: Location.LocationObject) {
  const fix = coarseFix(location);
  let lastPresence = trip.lastPresence;
  if (trip.presenceEndsAt && trip.presenceEndsAt <= Date.now()) {
    trip = { ...trip, presence: undefined, presenceEndsAt: undefined };
    lastPresence = undefined;
  }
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

export function applyTripSample(current: TripSession, previous: TripSession, next: TripSession): TripSession {
  if (current.id !== previous.id || current.background !== previous.background || current.lastUpdate !== previous.lastUpdate ||
      current.locationPaused !== previous.locationPaused) return current;
  if (current.presence === previous.presence) return next;
  return { ...next, presence: current.presence, presenceEndsAt: current.presenceEndsAt, lastPresence: current.lastPresence };
}
