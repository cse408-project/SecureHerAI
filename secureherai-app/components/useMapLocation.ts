import { useCallback, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import * as Location from "expo-location";
import { getDevicePosition, recentDeviceLocation, watchDeviceLocation } from "../services/deviceLocation";
import type { Place } from "./PlaceSearch";

export function useMapLocation(onFirstFix: (place: Place) => void) {
  const [current, setCurrent] = useState<Place | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let version = attempt;
    let prompted = false;
    let watcher: Location.LocationSubscription | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      version++;
      clearTimeout(timeout);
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
        let permission = await Location.getForegroundPermissionsAsync();
        if (id !== version) return;
        if (!permission.granted && permission.canAskAgain && !prompted) {
          prompted = true;
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (id !== version) return;
        if (!permission.granted) return unavailable("Allow location access to see your position, or choose a starting point.");
        let first = true;
        let last = 0;
        function show({ coords: { longitude, latitude }, timestamp }: Location.LocationObject) {
          if (id !== version || !Number.isFinite(longitude) || !Number.isFinite(latitude)
              || timestamp <= last || Date.now() - timestamp > 60000) return;
          last = timestamp;
          clearTimeout(timeout);
          const place = { latitude, longitude, label: "My location" };
          setCurrent(place);
          setError("");
          if (first) { onFirstFix(place); first = false; }
        }
        timeout = setTimeout(() => unavailable("Location is unavailable. Check your location settings."), 15000);
        const recent = recentDeviceLocation();
        if (recent) show(recent);
        // A shared watch may not emit until the phone moves again.
        void getDevicePosition().then(show).catch(() => {});
        const subscription = await watchDeviceLocation(show, () => unavailable("Location is unavailable. Check your location settings."));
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
    if (AppState.currentState == null || AppState.currentState === "active") void start();
    return () => { listener.remove(); stop(); };
  }, [attempt, onFirstFix]));
  return { point: current, error, retry: () => setAttempt(n => n + 1) };
}
