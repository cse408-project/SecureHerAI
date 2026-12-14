import { demo } from "./demo";
import * as Location from "expo-location";
import { Platform } from "react-native";

type Listener = { point: (fix: Location.LocationObject) => void; error?: (message: string) => void };
const listeners = new Set<Listener>();
let pending: Promise<Location.LocationSubscription> | null = null;
let recent: Location.LocationObject | null = null;
let generation = 0;
let watchGeneration = 0;
const requests = new Map<Location.Accuracy, Promise<Location.LocationObject>>();

export function rememberDeviceLocation(point: Location.LocationObject) {
  if (!recent || point.timestamp > recent.timestamp) recent = point;
}

export function recentDeviceLocation() {
  return recent;
}

export function forgetDeviceLocation() {
  generation += 1;
  recent = null;
  requests.clear();
  listeners.clear();
  stopSharedWatch();
}

export function getDevicePosition(accuracy = Location.Accuracy.Balanced) {
  const ongoing = requests.get(accuracy);
  if (ongoing) return ongoing;
  const version = generation;
  const request = Location.getCurrentPositionAsync({ accuracy }).then(point => {
    if (generation === version) rememberDeviceLocation(point);
    return point;
  }).finally(() => {
    if (requests.get(accuracy) === request) requests.delete(accuracy);
  });
  requests.set(accuracy, request);
  return request;
}

function startWatch(point: Listener["point"], error: NonNullable<Listener["error"]>) {
  if (!demo && Platform.OS === "web" && typeof navigator !== "undefined" && navigator.geolocation) {
    const watcher = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
      point({ coords: { latitude: coords.latitude, longitude: coords.longitude, altitude: coords.altitude,
        accuracy: coords.accuracy, altitudeAccuracy: coords.altitudeAccuracy, heading: coords.heading, speed: coords.speed }, timestamp });
    }, failure => error(failure.code === failure.PERMISSION_DENIED ? "Location permission is needed." : "Location is unavailable."),
    { maximumAge: 15000, timeout: 15000 });
    return Promise.resolve({ remove: () => navigator.geolocation.clearWatch(watcher) });
  }
  return Location.watchPositionAsync({
    accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 15,
  }, point, error);
}

function stopSharedWatch() {
  const watcher = pending;
  pending = null;
  watchGeneration += 1;
  if (watcher) void watcher.then(subscription => subscription.remove()).catch(() => {});
}

export async function watchDeviceLocation(point: Listener["point"], error?: Listener["error"]): Promise<Location.LocationSubscription> {
  const listener = { point, error };
  listeners.add(listener);
  let entry: Promise<Location.LocationSubscription> | undefined;
  try {
    if (!pending) {
      const version = ++watchGeneration;
      pending = startWatch(fix => {
        if (version !== watchGeneration || !listeners.size) return;
        rememberDeviceLocation(fix);
        listeners.forEach(callback => callback.point(fix));
      }, message => {
        if (version === watchGeneration) listeners.forEach(callback => callback.error?.(message));
      });
    }
    entry = pending;
    await entry;
    return {
      remove() {
        listeners.delete(listener);
        if (!listeners.size && pending === entry) stopSharedWatch();
      },
    };
  } catch (error) {
    listeners.delete(listener);
    if (pending === entry) stopSharedWatch();
    throw error;
  }
}
