import { createContext, useContext, useEffect, useEffectEvent, useState, type PropsWithChildren } from "react";
import { requireOptionalNativeModule } from "expo";
import { readBearer } from "../services/session";
import { AppState, Platform } from "react-native";
import * as Location from "expo-location";
import { Text } from "../display/Primitives";
import { useDisplay } from "../display/Preferences";
import { useAuth } from "../context/AuthContext";
import { useTrip } from "../context/TripContext";
import { useHandsFree } from "./HandsFree";
import { styles } from "./SafetyUI";
import api, { API_BASE_URL } from "../services/api";
import { demo, position, watchDemo } from "../services/demo";
import { getDevicePosition, watchDeviceLocation } from "../services/deviceLocation";
import { websocketService } from "../services/websocketService";

type NativeTracking = { sosTracking?(api:string,token:string,ids:string[],bn:boolean):Promise<void> };
const native = Platform.OS === "android" ? requireOptionalNativeModule<NativeTracking>("SecureHerSafetySms") : null;
const Status = createContext<Record<string, string>>({});
const refreshers = new Set<() => void>();

export function refreshLiveAlerts() {
  refreshers.forEach(refresh => refresh());
}

export function LiveLocationProvider({children}: PropsWithChildren) {
  const {user} = useAuth();
  const {bn} = useDisplay();
  const {watch} = useHandsFree();
  const {alertChanged, trip} = useTrip();
  const syncDetectors = useEffectEvent((active: boolean) => {
    if (trip && (active || watch.state !== "pending")) alertChanged(active);
  });
  const [messages, setMessages] = useState<Record<string,string>>({});
  const owner = user?.userId;
  const [messageOwner, setMessageOwner] = useState(owner);
  if (owner !== messageOwner) {
    setMessageOwner(owner);
    setMessages({});
  }
  useEffect(() => {
    if (!owner) return;
    let visible = AppState.currentState == null || AppState.currentState === "active";
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let generation = 0;
    let targets = new Set<string>();
    let watcher: Location.LocationSubscription | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let epoch = 0;
    let prompted = false;
    const sent = new Map<string,number>();
    const busy = new Set<string>();
    function stop() {
      epoch++;
      watcher?.remove();
      watcher = undefined;
      clearInterval(heartbeat);
      heartbeat = undefined;
      targets.clear();
      sent.clear();
      if (!disposed) setMessages({});
    }
    function status(id: string, message: string) {
      if (!disposed && targets.has(id)) setMessages(old => ({...old,[id]:message}));
    }
    async function track() {
      const run = ++epoch;
      const current = () => !disposed && visible && epoch === run;
      function warn(message: string) {
        if (current()) targets.forEach(id => status(id,message));
      }
      function update({coords,timestamp}: Location.LocationObject) {
        if (!current()) return;
        if (coords.accuracy == null || coords.accuracy > 250 || Date.now()-timestamp > 30000) {
          warn("Waiting for a more accurate GPS fix.");
          return;
        }
        for (const id of targets) {
          if (busy.has(id) || (!demo && timestamp - (sent.get(id) ?? 0) < 25000)) continue;
          busy.add(id);
          void api.request<void>('/sos/alerts/'+id+'/location', {method:"PUT", body:JSON.stringify({
            latitude:coords.latitude, longitude:coords.longitude, accuracyMeters:coords.accuracy,
            observedAt:new Date(timestamp).toISOString(),
          })}).then(() => {
            if (!current()) return;
            sent.set(id,timestamp);
            status(id,"Live location updated " + new Date(timestamp).toLocaleTimeString());
          }).catch(error => {
            if (current() && error?.status === 404) { void refresh(); return; }
            if (current()) status(id,"Could not update live location. The last shared point expires soon.");
          }).finally(() => busy.delete(id));
        }
      }
      if (demo) {
        watcher = watchDemo(() => update(position()));
        return;
      }
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (!current()) return;
        // Android opens a permission activity even for an already granted request.
        // Returning from that activity restarts tracking.
        if (!permission.granted && permission.canAskAgain && !prompted) {
          prompted = true;
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (!current()) return;
        if (!permission.granted) { warn("Location permission is needed."); return; }
        if (native?.sosTracking) {
          const token = await readBearer();
          if (!current()) return;
          if (token) void native.sosTracking(API_BASE_URL,token,[...targets],bn).catch(() => {});
        }
        const sample = () => void getDevicePosition().then(update).catch(() => warn("Location is unavailable."));
        sample();
        heartbeat = setInterval(sample, 45000);
        const next = await watchDeviceLocation(update, () => warn("Location is unavailable."));
        if (!current()) next.remove();
        else watcher = next;
      } catch { warn("Location is unavailable."); }
    }
    async function refresh() {
      clearTimeout(timer);
      if (!visible || disposed) return;
      const version = ++generation;
      try {
        const alerts = await api.request<{id:string; owner:boolean}[]>("/sos/alerts/live");
        if (disposed || version !== generation) return;
        syncDetectors(alerts.some(alert => alert.owner));
        const next = new Set(alerts.map(a => a.id));
        if (!next.size) void native?.sosTracking?.("","",[],false).catch(() => {});
        if (next.size !== targets.size || [...next].some(id => !targets.has(id))) {
          stop();
          targets = next;
          if (targets.size) void track();
        } else if (!demo && targets.size && !heartbeat && (await Location.getForegroundPermissionsAsync()).granted
                   && !disposed && version === generation) void track();
      } catch { /* The server rejects updates for ended alerts. */ }
      if (!disposed && version === generation) timer = setTimeout(refresh,targets.size ? 30000 : 90000);
    }
    const subscription = AppState.addEventListener("change", state => {
      visible = state === "active";
      if (visible) void refresh();
      else { generation++; stop(); }
    });
    const unsubscribe = websocketService.addMessageListener(({type}) => {
      if (type !== "RESPONDER_LOCATION" && type !== "VICTIM_LOCATION") void refresh();
    });
    refreshers.add(refresh);
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
      stop();
      unsubscribe();
      subscription.remove();
      refreshers.delete(refresh);
    };
  }, [owner,bn]);
  useEffect(() => { if (watch.state === "sent") refreshLiveAlerts(); },[watch.state]);
  useEffect(() => { if (trip?.id) refreshLiveAlerts(); }, [trip?.id]);
  return <Status.Provider value={messages}>{children}</Status.Provider>;
}

export default function LiveLocation({ alertId }: { alertId: string }) {
  const message = useContext(Status)[alertId];
  useEffect(refreshLiveAlerts,[alertId]);
  return message ? <Text copy style={styles.body}>{message}</Text> : null;
}
