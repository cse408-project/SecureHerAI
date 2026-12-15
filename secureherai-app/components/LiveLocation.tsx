import { Text } from "../display/Primitives";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import api from "../services/api";
import { watchDeviceLocation } from "../services/deviceLocation";
import { Action, styles } from "./SafetyUI";

export default function LiveLocation({ alertId }: { alertId: string }) {
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState("");
  const [starting, setStarting] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const watch = useRef<Location.LocationSubscription | null>(null);
  const watching = useRef(false);
  const generation = useRef(0);
  const update = useRef<Promise<unknown>>(Promise.resolve());
  const url = `/sos/alerts/${alertId}/location`;

  const stop = useCallback(() => {
    generation.current += 1;
    if (!watching.current) return;
    watching.current = false;
    watch.current?.remove();
    watch.current = null;
    setSharing(false);
    setLastUpdate(null);
    update.current = update.current.catch(() => {}).then(() => api.request<void>(url, { method: "DELETE" }))
      .catch(() => setMessage("Could not contact SecureHerAI. The last shared point expires soon."));
  }, [url]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => { if (state !== "active") stop(); });
    return () => { stop(); subscription.remove(); };
  }, [stop]);

  async function start() {
    if (starting) return;
    setStarting(true);
    setMessage("");
    const run = generation.current;
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error("Location permission was declined.");
      if (run !== generation.current) return;
      watching.current = true;
      const listener = await watchDeviceLocation(
        ({ coords, timestamp }) => {
          if (run !== generation.current) return;
          if (coords.accuracy == null || coords.accuracy > 250) {
            setMessage("Waiting for a more accurate GPS fix.");
            return;
          }
          update.current = update.current.catch(() => {}).then(async () => {
            if (run !== generation.current) return;
            await api.request<void>(url, { method: "PUT", body: JSON.stringify({
              latitude: coords.latitude, longitude: coords.longitude,
              accuracyMeters: coords.accuracy, observedAt: new Date(timestamp).toISOString(),
            }) });
            if (run === generation.current) {
              setLastUpdate(timestamp);
              setMessage("");
            }
          }).catch(() => {
            if (run === generation.current) setMessage("Could not update live location. The last shared point expires soon.");
          });
        });
      if (run !== generation.current) { listener.remove(); return; }
      watch.current = listener;
      setSharing(true);
    } catch (error) {
      if (run === generation.current) watching.current = false;
      setMessage(error instanceof Error ? error.message : "Could not start live location.");
    } finally {
      setStarting(false);
    }
  }

  return <>
    <Action title={sharing ? "Stop sharing live location" : "Share live location with this alert"}
      disabled={starting} onPress={() => sharing ? stop() : void start()} />
    {sharing && lastUpdate !== null ? <Text copy style={styles.body}>Live location updated {new Date(lastUpdate).toLocaleTimeString()}</Text> : null}
    {message ? <Text copy style={styles.body}>{message}</Text> : null}
  </>;
}
