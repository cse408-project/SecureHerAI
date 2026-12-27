import { Text, View } from "../../display/Primitives";
import { useCallback, useRef, useState } from "react";
import { demo, position } from "../../services/demo";
import { travelModes, type Route, type TravelMode } from "../../services/routeChoice";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import api from "../../services/api";
import { getDevicePosition } from "../../services/deviceLocation";
import { Action, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../../components/SafetyUI";
import SafetyMap from "../../components/SafetyMap";
import { pin, type Coordinate } from "../../components/SafetyMap.types";

export default function AlertDirections() {
  const params = useLocalSearchParams<{ alertId?: string }>();
  const router = useRouter();
  const desktop = useDesktopWeb();
  const [target, setTarget] = useState<Coordinate>();
  const [origin, setOrigin] = useState<Coordinate>();
  const [mode, setMode] = useState<TravelMode>("walking");
  const [route, setRoute] = useState<Route>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const alertId = params.alertId;

  useFocusEffect(useCallback(() => {
    if (!alertId) return;
    return () => {
      generation.current++;
      setTarget(undefined);
      setOrigin(undefined);
      setRoute(undefined);
      setMessage("");
      setBusy(false);
    };
  }, [alertId]));

  async function directions(selected: TravelMode) {
    if (!alertId || busy) return;
    const current = ++generation.current;
    setMode(selected);
    setBusy(true);
    setMessage("");
    setTarget(undefined);
    setOrigin(undefined);
    setRoute(undefined);
    try {
      const result = await api.getAlertParticipantLocation(alertId);
      if (current !== generation.current) return;
      const destination = result.participantLocation;
      if (!result.success) throw new Error("Directions are unavailable.");
      if (destination?.latitude == null || destination?.longitude == null) {
        throw new Error("The other participant has not shared a location.");
      }
      setTarget([destination.longitude, destination.latitude]);
      if (!demo && !(await Location.requestForegroundPermissionsAsync()).granted) {
        throw new Error("Location permission is needed for directions from your device.");
      }
      if (current !== generation.current) return;
      const { coords } = demo ? position() : await getDevicePosition();
      if (current !== generation.current) return;
      setOrigin([coords.longitude, coords.latitude]);
      const trip = await api.request<Route>("/map/route", {
        method: "POST", body: JSON.stringify({
          origin: { longitude: coords.longitude, latitude: coords.latitude },
          destination: { longitude: destination.longitude, latitude: destination.latitude }, mode: selected,
        }),
      });
      if (current === generation.current) setRoute(trip);
    } catch (error) {
      if (current === generation.current) setMessage(error instanceof Error ? error.message : "Directions are unavailable.");
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="Alert directions" description="Directions to the last location shared for this alert."
      action={<Action title="Back to alerts" icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : router.dismissTo("/(tabs)/sos")} />} />
    <Panel>
      <View style={{ height: desktop ? 510 : 340, borderRadius: 9, overflow: "hidden" }}>
        <SafetyMap center={target}
          points={target ? { type: "FeatureCollection", features: [pin(target, "destination"), ...(origin ? [pin(origin, "current")] : [])] } : undefined}
          route={route && route.coordinates.length > 1 ? { type: "FeatureCollection", features: [{
            type: "Feature", geometry: { type: "LineString", coordinates: route.coordinates }, properties: null,
          }] } : undefined} />
      </View>
      <View style={styles.row}>
        {travelModes.map(([option, title, icon]) => <Action key={option} title={title} icon={icon}
          selected={mode === option} disabled={busy || !alertId} onPress={() => {
            if (route && option !== mode) void directions(option);
            else setMode(option);
          }} />)}
      </View>
      {route && <Text copy accessibilityLiveRegion="polite" style={styles.body}>
        {`${travelModes.find(([value]) => value === mode)?.[1]} · ${route.kilometers.toFixed(1)} km · about ${Math.ceil(route.seconds / 60)} min`}
      </Text>}
      <Action loading={busy} title={busy ? "Finding directions..." : route ? "Refresh directions" : "Get directions"}
        icon={route ? "refresh" : "directions"} disabled={!alertId || busy} primary onPress={() => void directions(mode)} />
      {!params.alertId || message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message || "Choose an alert to get directions."}</Text> : null}
    </Panel>
  </SafetyScreen>;
}
