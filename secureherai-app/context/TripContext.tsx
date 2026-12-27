import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type PropsWithChildren } from "react";
import { AppState, Platform } from "react-native";
import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { demo } from "../services/demo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useDisplay } from "../display/Preferences";
import { useHandsFree } from "../components/HandsFree";
import { capturing } from "../services/voiceWatch";
import { nativeNotifications } from "../services/nativeNotifications";
import api from "../services/api";
import { useAuth } from "./AuthContext";
import type { NearbyPreferences } from "../services/nearby";
import {
  applyTripSample, dismissAndroidTrip, endTripPresence, sampleTrip, unsetTripLocation, type TripSession,
} from "../services/androidTrip";
import { activityLabel, coarseFix, type ActivityLevel } from "../services/tripActivity";
import { getDevicePosition, watchDeviceLocation } from "../services/deviceLocation";

type Choices = { voice: boolean; tilt: boolean; tested: boolean };
const defaults: Choices = { voice: false, tilt: false, tested: false };
type TripContextValue = {
  choices: Choices;
  configured: boolean;
  change(next: Partial<Choices>): Promise<void>;
  alertChanged(active: boolean): void;
  trip: TripSession | null;
  level: ActivityLevel;
  pending: boolean;
  paused: boolean;
  error: string;
  start(minutes: number): Promise<void>;
  stop(): Promise<void>;
};
const Context = createContext<TripContextValue | null>(null);

function visible() {
  return Platform.OS === "web" ? typeof document !== "undefined" && document.visibilityState === "visible" : AppState.currentState === "active";
}

export function TripProvider({ children }: PropsWithChildren) {
  const { user, isLoading } = useAuth();
  const owner = user?.userId;
  const { bn } = useDisplay();
  const { session, watch: detector } = useHandsFree();
  const [browserTrip, setTrip] = useState<TripSession | null>(null);
  const native = Platform.OS === "android";
  const trip = native ? detector.safety ?? null : browserTrip;
  const [saved, setSaved] = useState<{ owner: string; choices: Choices }>();
  const configured = !!owner && (demo || saved?.owner === owner);
  const choices = configured && saved ? saved.choices : defaults;
  const storageKey = "safety-mode.v1." + owner;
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

  useEffect(() => {
    if (!owner || demo) return;
    let mounted = true;
    if (native) void dismissAndroidTrip().catch(() => {});
    void AsyncStorage.getItem(storageKey).then(raw => {
      const data = JSON.parse(raw ?? "{}");
      if (mounted) setSaved({ owner, choices: {
        voice: data.voice === true, tested: native && data.tested === true,
        tilt: native && data.tested === true && data.tilt === true,
      } });
    }).catch(() => { if (mounted) setSaved({ owner, choices: defaults }); });
    return () => { mounted = false; };
  }, [owner, storageKey, native]);

  useEffect(() => {
    if (!native || !owner || !configured || choices.tested || detector.state !== "tiltTested") return;
    const next = { ...choices, tested: true };
    void AsyncStorage.setItem(storageKey, JSON.stringify(next)).then(() => {
      if (ownerRef.current === owner) {
        setSaved(previous => previous?.choices === choices ? { owner, choices: next } : previous);
      }
    }).catch(() => {
      if (ownerRef.current === owner) setError("Could not save detector settings.");
    });
  }, [native, owner, configured, choices, detector.state, storageKey]);

  async function change(patch: Partial<Choices>) {
    if (!owner || !configured || trip || pending) return;
    const next = { ...choices, ...patch };
    if (patch.voice && !detector.trained) return;
    if (patch.tilt && !choices.tested && detector.state !== "tiltTested") return;
    if (patch.tilt) next.tested = true;
    await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    if (ownerRef.current === owner) setSaved({ owner, choices: next });
  }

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
    if (native || existing?.voice) {
      try { await session?.stop(); }
      catch { setError("Could not confirm shutdown. Check the Safety Mode notification."); }
    }
    if (Platform.OS === "web" && typeof navigator !== "undefined") {
      desktopNotification.current?.close();
      desktopNotification.current = null;
      const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
      const notifications = await registration?.getNotifications({ tag: "secureher-trip-status" }).catch(() => []);
      notifications?.filter(notification => notification.data?.tripId === existing?.id).forEach(notification => notification.close());
      if (existing?.presence) await endTripPresence(existing.presence);
    }
  }, [publish, native, session]);

  useEffect(() => {
    if (!native && !isLoading && current.current && current.current.owner !== owner) void stop();
  }, [native, isLoading, owner, stop]);

  useEffect(() => {
    const change = () => setShowing(visible());
    if (Platform.OS === "web") {
      document.addEventListener("visibilitychange", change);
      return () => document.removeEventListener("visibilitychange", change);
    }
    const sub = AppState.addEventListener("change", change);
    return () => sub.remove();
  }, []);

  const tripId = trip?.id;
  const tripOwner = trip?.owner;
  const endsAt = trip?.endsAt;
  useEffect(() => {
    if (!endsAt) return;
    const interval = setInterval(() => setClock(Date.now()), 4000);
    const timer = endsAt === Number.MAX_SAFE_INTEGER ? undefined : setTimeout(() => { void stop(); }, Math.max(0, endsAt - Date.now()));
    return () => { clearTimeout(timer); clearInterval(interval); };
  }, [tripId, endsAt, stop]);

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
      const minutes = Math.min(120, Math.ceil((session.endsAt - Date.now()) / 60000));
      if (minutes < 5) return;
      const presence = await api.request<{ id: string }>("/nearby/presence", { method: "POST", body: JSON.stringify({ minutes }) });
      if (!valid()) {
        await endTripPresence(presence.id);
      } else if (current.current) {
        publish({ ...current.current, presence: presence.id, presenceEndsAt: Date.now() + minutes * 60000 });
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

    if (session.presence) await endTripPresence(session.presence);
  }, [publish]);

  useEffect(() => {
    if (tripId && !native && !showing) void pauseLocation(tripId);
  }, [tripId, native, showing, pauseLocation]);

  useEffect(() => {
    if (native || !tripId || !showing || tripOwner !== owner) return;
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

    };
    const update = async (location: Location.LocationObject) => {
      const session = current.current;
      if (!sessionActive() || !session || checking) return;
      const attempt = generation.current;
      checking = true;
      try {
        const { next, alert } = await sampleTrip(session, location);
        if (!sessionActive() || generation.current !== attempt || !current.current) return;
        const saved = applyTripSample(current.current, session, next);
        if (!saved || !sessionActive() || generation.current !== attempt) return;
        publish(saved);
        if (saved.lastUpdate !== session.lastUpdate) {
          issue = "";
          setLocationIssue("");
          void ensurePresence(saved, location);
        }
        if (!demo && alert && Platform.OS === "web" && typeof Notification !== "undefined" && Notification.permission === "granted") {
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
          await pause(permission.granted ? "Turn on location services to resume Safety Mode." : "Allow location access to resume Safety Mode.");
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
        await pause("Location is unavailable. Zone status is unknown.").catch(() => {});
      } finally {
        reconciling = false;
      }
    };
    void reconcile();
    const interval = setInterval(() => { void reconcile(); }, 8000);
    return () => { active = false; clearInterval(interval); watch?.remove(); };
  }, [tripId, native, tripOwner, owner, showing, ensurePresence, pauseLocation, publish]);

  async function start(minutes: number) {
    if (!owner || opening.current || trip || !configured) return;
    if (!demo && (!session || capturing(detector.state) || detector.state === "pending")) {
      setError("Finish the detector test or pending SOS first.");
      return;
    }
    const attempt = ++generation.current;
    const valid = () => ownerRef.current === owner && generation.current === attempt;
    opening.current = true;
    setPending(true);
    setError("");
    try {
      if (native && !(await nativeNotifications().requestPermissionsAsync()).granted) {
        setError("Allow notifications so you can see and stop Safety Mode."); return;
      }
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!valid()) return;
      if (!permission.granted || !await Location.hasServicesEnabledAsync()) {
        setError("Allow location and turn on location services for Safety Mode."); return;
      }
      if (!valid()) return;
      const id = Crypto.randomUUID();
      const untilStopped = minutes === 0;
      const endsAt = untilStopped ? Number.MAX_SAFE_INTEGER : Date.now() + minutes * 60000;
      const voice = !demo && choices.voice && detector.trained;
      const tilt = native && choices.tilt && choices.tested;
      if (native || voice) {
        const started = await session?.start({ id, endsAt, untilStopped, voice, tilt, bn });
        if (!valid()) { if (started) await session?.stop(); return; }
        if (!started) { setError(session?.startError || "Could not start Safety Mode. Check permissions and detector settings."); return; }
      }
      if (!native) publish({ id, owner, endsAt, untilStopped, level: "UNKNOWN", background: false, voice });
      setClock(Date.now());
    } catch {
      if (valid()) setError("Could not start Safety Mode. Check permissions and detector settings.");
    } finally {
      opening.current = false;
      setPending(false);
    }
  }

  const alertChanged = useCallback((active: boolean) => {
    if (!tripId || !session || tripOwner !== ownerRef.current) return;
    if (native) {
      void session.disarm(tripId, active).catch(() => setError("Check detector settings."));
      return;
    }
    const existing = current.current;
    if (!existing || existing.id !== tripId || existing.endsAt <= Date.now()) return;
    if (active) {
      if (existing.result === "active") return;
      publish({ ...existing, result: "active" });
      void session.disarm(tripId, true).catch(() => setError("Check detector settings."));
    } else if (existing.result === "active") {
      publish({ ...existing, result: undefined });
      if (!existing.voice) return;
      void session.start({ id: tripId, endsAt: existing.endsAt, untilStopped: existing.untilStopped,
        voice: true, tilt: false, bn }).then(started => {
        if (!started && current.current?.id === tripId && !current.current.result)
          setError("Voice detection stopped. Restart Safety Mode to try again.");
      });
    }
  }, [tripId, tripOwner, session, native, bn, publish]);

  const paused = Boolean(trip && (locationIssue || trip.locationPaused || !native && !showing));
  const level = paused || !trip?.lastUpdate || clock - trip.lastUpdate > 180000 ? "UNKNOWN" : trip.level;
  return <Context.Provider value={{ trip, paused, level, start, stop, pending, error: locationIssue || error,
    choices, change, configured, alertChanged }}>{children}</Context.Provider>;
}

export function useTrip() {
  const context = useContext(Context);
  if (!context) throw new Error("TripProvider is missing.");
  return context;
}
