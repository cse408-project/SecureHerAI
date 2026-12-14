import * as Location from "expo-location";
import { getDevicePosition, recentDeviceLocation } from "./deviceLocation";

export type SosPoint = {
  latitude: number;
  longitude: number;
  observedAt: string;
  accuracyMeters: number;
};

function usable(position: Location.LocationObject | null): SosPoint | null {
  if (!position) return null;
  const { latitude, longitude, accuracy } = position.coords;
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 250
      || !Number.isFinite(position.timestamp) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const point = { latitude, longitude, observedAt: new Date(position.timestamp).toISOString(), accuracyMeters: accuracy };
  return isRecent(point) ? point : null;
}

function isRecent(point: SosPoint) {
  const age = Date.now() - Date.parse(point.observedAt);
  return age >= -10000 && age <= 30000;
}

export function prepareSosLocation() {
  let latest: SosPoint | null = null;
  let stopped = false;
  let finish: (point: SosPoint | null) => void = () => {};
  const result = new Promise<SosPoint | null>((resolve) => { finish = resolve; });
  const timeout = setTimeout(() => { stopped = true; finish(null); }, 12000);

  void (async () => {
    if (!(await Location.getForegroundPermissionsAsync()).granted || stopped) return null;
    try {
      latest = usable(recentDeviceLocation())
        ?? usable(await Location.getLastKnownPositionAsync({ maxAge: 30000, requiredAccuracy: 250 }));
    } catch {
      // A fresh fix can still be available.
    }
    if (stopped) return null;
    if (latest) return latest;
    const position = await getDevicePosition(Location.Accuracy.High);
    if (stopped) return null;
    latest = usable(position);
    return latest;
  })().then(finish, () => finish(null)).finally(() => clearTimeout(timeout));

  return {
    cached: () => !stopped && latest && isRecent(latest) ? latest : null,
    result,
    stop() {
      stopped = true;
      clearTimeout(timeout);
      finish(null);
    },
  };
}
