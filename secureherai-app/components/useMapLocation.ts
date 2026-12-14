import { useCallback, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import * as Location from "expo-location";
import { watchDeviceLocation } from "../services/deviceLocation";
import type { Place } from "./PlaceSearch";

export function useMapLocation(onFirstFix: (place: Place) => void) {
  const [current, setCurrent] = useState<Place | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let version = attempt;
    let watcher: Location.LocationSubscription | undefined;
    const stop = () => {
      version++;
      watcher?.remove();
      watcher = undefined;
      setCurrent(null);
    };
    async function start() {
      const id = ++version;
      setError("");
      const unavailable = (message: string) => {
        if (id !== version) return;
        setCurrent(null);
        setError(message);
      };
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (id !== version) return;
        if (!permission.granted) return unavailable("Allow location access to see your position, or choose a starting point.");
        let first = true;
        const subscription = await watchDeviceLocation(({ coords: { longitude, latitude } }) => {
          if (id !== version || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
          const place = { latitude, longitude, label: "My location" };
          setCurrent(place);
          setError("");
          if (first) { onFirstFix(place); first = false; }
        }, () => unavailable("Location is unavailable. Check your location settings."));
        if (id === version) watcher = subscription;
        else subscription.remove();
      } catch {
        unavailable("Location is unavailable. Check your location settings.");
      }
    }
    const listener = AppState.addEventListener("change", state => {
      stop();
      if (state === "active") void start();
    });
    if (AppState.currentState === "active") void start();
    return () => { listener.remove(); stop(); };
  }, [attempt, onFirstFix]));
  return { point: current, error, retry: () => setAttempt(n => n + 1) };
}
