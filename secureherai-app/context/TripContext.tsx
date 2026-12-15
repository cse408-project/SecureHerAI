import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type PropsWithChildren } from "react";
import { AppState, Platform } from "react-native";
import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { demo } from "../services/demo";
import * as Notifications from "expo-notifications";
import api from "../services/api";
import { useAuth } from "./AuthContext";
import type { NearbyPreferences } from "../services/nearby";
import {
  applyTripSample, configureAndroidTrip, dismissAndroidTrip, endTripPresence, isAndroidTripServiceRunning, readAndroidTrip,
  sampleTrip, showAndroidTrip, startAndroidTrip, TRIP_STOP_ACTION, unsetTripLocation, updateAndroidTrip, switchToForegroundTrip, type TripSession,
} from "../services/androidTrip";
import { activityLabel, coarseFix, type ActivityLevel } from "../services/tripActivity";
import { getDevicePosition, recentDeviceLocation, watchDeviceLocation } from "../services/deviceLocation";

type TripContextValue = {
  trip: TripSession | null;
  level: ActivityLevel;
  pending: boolean;
  paused: boolean;
  error: string;
  start(minutes: number, background: boolean): Promise<void>;
  stop(): Promise<void>;
};
const Context = createContext<TripContextValue | null>(null);

function visible() {
  return Platform.OS === "web" ? typeof document !== "undefined" && document.visibilityState === "visible" : AppState.currentState === "active";
}

export function TripProvider({ children }: PropsWithChildren) {
  const { user, isLoading } = useAuth();
  const owner = user?.userId;
  const [trip, setTrip] = useState<TripSession | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [locationIssue, setLocationIssue] = useState("");
  const [showing, setShowing] = useState(visible);
  const [clock, setClock] = useState(Date.now);
  const current = useRef<TripSession | null>(null);
  const opening = useRef(false);
  const ownerRef = useRef(owner);
  useLayoutEffect(() => { ownerRef.current = owner; }, [owner]);
  const generation = useRef(0);
  const presenceCheck = useRef<{ id: string; at: number } | null>(null);
  const openingPresence = useRef(false);
  const desktopNotification = useRef<Notification | null>(null);

  const publish = useCallback((next: TripSession | null) => {
    current.current = next;
    setTrip(next);
  }, []);

  const stop = useCallback(async () => {
    const existing = current.current;
    generation.current += 1;
    publish(null);
    setError("");
    setLocationIssue("");
    if (Platform.OS === "android") {
      await dismissAndroidTrip(existing).catch(() => {});
    } else if (Platform.OS === "web" && typeof navigator !== "undefined") {
      desktopNotification.current?.close();
      desktopNotification.current = null;
      const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
      const notifications = await registration?.getNotifications({ tag: "secureher-trip-status" }).catch(() => []);
      notifications?.filter(notification => notification.data?.tripId === existing?.id).forEach(notification => notification.close());
      if (existing?.presence) await endTripPresence(existing.presence);
    }
  }, [publish]);

  useEffect(() => {
    if (isLoading) return;
    if (!owner || (current.current && current.current.owner !== owner)) { void stop(); return; }
    if (Platform.OS !== "android" || current.current || opening.current) return;
    let mounted = true;
    void readAndroidTrip().then(async (stored) => {
      if (!mounted || !stored || current.current || opening.current) return;
      if (stored.owner !== owner || stored.endsAt <= Date.now()) { await dismissAndroidTrip(stored); return; }
      publish(stored);
      const response = await Notifications.getLastNotificationResponseAsync().catch(() => null);
      if (response?.actionIdentifier === TRIP_STOP_ACTION && response.notification.request.content.data?.tripId === stored.id) {
        await Notifications.clearLastNotificationResponseAsync().catch(() => {});
        await stop();
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, [isLoading, owner, publish, stop]);

  useEffect(() => {
    const change = () => setShowing(visible());
    if (Platform.OS === "web") {
      document.addEventListener("visibilitychange", change);
      return () => document.removeEventListener("visibilitychange", change);
    }
    const sub = AppState.addEventListener("change", change);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    function handle(response: Notifications.NotificationResponse) {
      if (response.actionIdentifier === TRIP_STOP_ACTION && response.notification.request.content.data?.tripId === current.current?.id) {
        void stop();
      }
    }
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, [stop]);

  const tripId = trip?.id;
  const background = trip?.background;
  const tripOwner = trip?.owner;
  useEffect(() => {
    if (!tripId) return;
    const interval = setInterval(() => {
      setClock(Date.now());
      const item = current.current;
      if (!item) return;
      if (item.endsAt <= Date.now()) { void stop(); return; }
      if (item.background && showing) {
        void readAndroidTrip().then((stored) => {
          if (stored?.background && current.current === item && stored.id === item.id) publish(stored);
        }).catch(() => {});
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [tripId, showing, publish, stop]);

  useEffect(() => {
    if (Platform.OS === "android" && tripId && !background) {
      void showAndroidTrip(tripId, false, !showing || Boolean(locationIssue)).catch(() => {});
    }
  }, [tripId, background, showing, locationIssue]);

  const ensurePresence = useCallback(async (session: TripSession, location?: Location.LocationObject) => {
    if (session.presence || openingPresence.current ||
        (presenceCheck.current?.id === session.id && Date.now() - presenceCheck.current.at < 60000)) return;
    presenceCheck.current = { id: session.id, at: Date.now() };
    openingPresence.current = true;
    const attempt = generation.current;
    const valid = () => attempt === generation.current && current.current?.id === session.id && ownerRef.current === session.owner;
    try {
      const preferences = await api.request<NearbyPreferences>("/nearby/preferences");
      if (!preferences.available || !preferences.receiveNotices || !valid()) return;
      const minutes = Math.ceil((session.endsAt - Date.now()) / 60000);
      if (minutes < 5) return;
      const presence = await api.request<{ id: string }>("/nearby/presence", { method: "POST", body: JSON.stringify({ minutes }) });
      const stored = Platform.OS === "android" && valid()
        ? await updateAndroidTrip(session.id, trip => valid() ? { ...trip, presence: presence.id } : trip) : null;
      if (!valid() || (Platform.OS === "android" && !stored)) {
        await endTripPresence(presence.id);
      } else if (current.current) {
        publish(stored ?? { ...current.current, presence: presence.id });
        const fix = location && coarseFix(location);
        if (fix) await api.request<void>(`/nearby/presence/${presence.id}`, { method: "PUT", body: JSON.stringify(fix) });
      }
    } catch {
      // The trip remains active when nearby notices are unavailable.
    } finally {
      openingPresence.current = false;
    }
  }, [publish]);

  const pauseLocation = useCallback(async (id: string) => {
    const session = current.current;
    if (session?.id !== id) return;
    generation.current += 1;
    presenceCheck.current = null;
    publish(unsetTripLocation(session));
    if (Platform.OS === "android") await updateAndroidTrip(id, unsetTripLocation).catch(() => {});
    if (session.presence) await endTripPresence(session.presence);
  }, [publish]);

  useEffect(() => {
    if (tripId && !background && !showing) void pauseLocation(tripId);
  }, [tripId, background, showing, pauseLocation]);

  useEffect(() => {
    if (!tripId || !showing || tripOwner !== owner) return;
    let active = true;
    let watch: Location.LocationSubscription | undefined;
    let checking = false;
    let reconciling = false;
    let issue = "";
    let refreshAt = Date.now();
    const id = tripId;
    const sessionActive = () => active && current.current?.id === id && ownerRef.current === owner && visible();
    const pause = async (reason: string) => {
      if (!sessionActive() || issue === reason) return;
      issue = reason;
      setLocationIssue(reason);
      await pauseLocation(id);
      if (current.current?.id === id && current.current.background) await showAndroidTrip(id, false, true).catch(() => {});
    };
    const update = async (location: Location.LocationObject) => {
      const session = current.current;
      if (!sessionActive() || !session || checking) return;
      const attempt = generation.current;
      checking = true;
      try {
        const { next, alert } = await sampleTrip(session, location);
        if (!sessionActive() || generation.current !== attempt || !current.current) return;
        const saved = Platform.OS === "android"
          ? await updateAndroidTrip(id, stored => applyTripSample(stored, session, next))
          : applyTripSample(current.current, session, next);
        if (!saved || !sessionActive() || generation.current !== attempt) return;
        publish(saved);
        if (saved.lastUpdate !== session.lastUpdate) {
          issue = "";
          setLocationIssue("");
          void ensurePresence(saved, location);
        }
        if (Platform.OS === "android") {
          if (saved.level !== session.level || saved.generated !== session.generated || !session.lastUpdate && saved.lastUpdate) {
            await showAndroidTrip(id, alert && saved.level === next.level).catch(() => {});
          }
        } else if (!demo && alert && Platform.OS === "web" && typeof Notification !== "undefined" && Notification.permission === "granted") {
          const options = { body: "Based on public reports from the past 90 days.", tag: "secureher-trip-status", data: { tripId: id } };
          if (navigator.serviceWorker?.controller) {
            const worker = await navigator.serviceWorker.getRegistration();
            if (sessionActive() && generation.current === attempt) {
              await worker?.showNotification(activityLabel(saved.level, saved.generated), options).catch(() => {});
              if (current.current?.id !== id) {
                const notifications = await worker?.getNotifications({ tag: options.tag }).catch(() => []);
                notifications?.filter(notification => notification.data?.tripId === id).forEach(notification => notification.close());
              }
            }
          } else {
            try {
              desktopNotification.current?.close();
              desktopNotification.current = new Notification(activityLabel(next.level, next.generated), options);
            } catch { /* The status is visible in the app. */ }
          }
        }
      } finally {
        checking = false;
      }
    };

    const reconcile = async () => {
      if (!sessionActive() || reconciling) return;
      reconciling = true;
      try {
        const [permission, services] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.hasServicesEnabledAsync()]);
        if (!sessionActive()) return;
        if (!permission.granted || !services) {
          watch?.remove();
          watch = undefined;
          await pause(permission.granted ? "Turn on location services to resume this trip." : "Allow location access to resume this trip.");
          return;
        }
        if (current.current?.background) {
          const [running, backgroundPermission] = await Promise.all([
            isAndroidTripServiceRunning(), Location.getBackgroundPermissionsAsync(),
          ]);
          if (!sessionActive()) return;
          if (running && backgroundPermission.granted) {
            if (current.current.lastUpdate) {
              issue = "";
              setLocationIssue("");
              void ensurePresence(current.current, recentDeviceLocation() ?? undefined);
            }
            return;
          }
          const foreground = await switchToForegroundTrip(id);
          if (foreground && sessionActive()) {
            const presence = current.current?.presence;
            generation.current += 1;
            presenceCheck.current = null;
            publish(foreground);
            setError("Screen-off monitoring stopped. Keep the app open during this trip.");
            if (presence) void endTripPresence(presence);
          }
          return;
        }
        if (!watch) {
          let failed = false;
          const subscriber = await watchDeviceLocation(point => { void update(point).catch(() => {}); },
            message => {
              failed = true;
              watch?.remove();
              watch = undefined;
              void pause(message).catch(() => {});
            });
          if (sessionActive() && !failed) watch = subscriber;
          else subscriber.remove();
        }
        const lastFix = current.current?.lastUpdate ?? 0;
        if (watch && Date.now() - Math.max(lastFix, refreshAt) >= 60000) {
          refreshAt = Date.now();
          void getDevicePosition(Location.Accuracy.Balanced).then(update).catch(() => {});
        }
      } catch {
        await pause("Location is unavailable. Trip status is unknown.").catch(() => {});
      } finally {
        reconciling = false;
      }
    };
    void reconcile();
    const interval = setInterval(() => { void reconcile(); }, 8000);
    return () => { active = false; clearInterval(interval); watch?.remove(); };
  }, [tripId, background, tripOwner, owner, showing, ensurePresence, pauseLocation, publish]);

  async function start(minutes: number, background: boolean) {
    if (!owner || opening.current || current.current) return;
    const attempt = ++generation.current;
    const valid = () => ownerRef.current === owner && generation.current === attempt;
    opening.current = true;
    setPending(true);
    setError("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!valid()) return;
      if (!permission.granted) { setError("Allow location to start a trip."); return; }
      const id = Crypto.randomUUID();
      const needsService = Platform.OS === "android" && background;
      if (Platform.OS === "android") await configureAndroidTrip().catch(() => {});
      const enabled = needsService ? await Location.requestBackgroundPermissionsAsync().then(result => result.granted).catch(() => false) : false;
      if (!valid()) return;
      const session = await startAndroidTrip({ id, owner, endsAt: Date.now() + minutes * 60 * 1000, level: "UNKNOWN", background: enabled });
      if (!valid()) { await dismissAndroidTrip(session); return; }
      publish(session);
      setClock(Date.now());
      if (needsService && !session.background) setError("Background location is unavailable. Keep the app open during this trip.");
      if (session.background) {
        void ensurePresence(session);
        await showAndroidTrip(id).catch(() => {});
      }
    } catch {
      if (valid()) setError("Could not start this trip.");
    } finally {
      opening.current = false;
      setPending(false);
    }
  }

  const paused = Boolean(trip && (locationIssue || trip.locationPaused || !trip.background && !showing));
  const level = paused || !trip?.lastUpdate || clock - trip.lastUpdate > 180000 ? "UNKNOWN" : trip.level;
  return <Context.Provider value={{ trip, paused, level, start, stop, pending, error: locationIssue || error }}>{children}</Context.Provider>;
}

export function useTrip() {
  const context = useContext(Context);
  if (!context) throw new Error("TripProvider is missing.");
  return context;
}
