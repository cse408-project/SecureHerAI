import { Text, View } from "../../display/Primitives";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { demo, position } from "../../services/demo";
import { travelModes, type Route, type TravelMode } from "../../services/routeChoice";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import api from "../../services/api";
import { getDevicePosition } from "../../services/deviceLocation";
import { Action, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../../components/SafetyUI";
import SafetyMap from "../../components/SafetyMap";
import { pin, type Coordinate } from "../../components/SafetyMap.types";

async function trustedLocation(id: string) {
  const sos = await api.getTrustedSos(id);
  return {
    success: true,
    participantInfo: { name: sos.name },
    participantLocation: {
      latitude: sos.latitude, longitude: sos.longitude,
      source: sos.live ? "LIVE" : "INITIAL", lastUpdate: sos.observedAt,
    },
  };
}

export default function AlertDirections() {
  const params = useLocalSearchParams<{ alertId?: string; noticeId?: string }>();
  const router = useRouter();
  const desktop = useDesktopWeb();
  const [target, setTarget] = useState<Coordinate>();
  const [origin, setOrigin] = useState<Coordinate>();
  const [mode, setMode] = useState<TravelMode>("walking");
  const [route, setRoute] = useState<Route>();
  const [message, setMessage] = useState("");
  const [participant, setParticipant] = useState<{name: string; source: string; time?: string}>();
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const { alertId, noticeId } = params;
  const id = noticeId || alertId;
  const focused = useIsFocused();
  const refresh = useEffectEvent((initial: boolean) => {
    if (initial || !busy) void directions(initial ? "walking" : mode, !initial);
  });

  useEffect(() => {
    if (!id || !focused) return;
    const requests = generation;
    refresh(true);
    const timer = setInterval(() => refresh(false), 30000);
    return () => {
      clearInterval(timer);
      requests.current++;
      setTarget(undefined);
      setOrigin(undefined);
      setRoute(undefined);
      setMessage("");
      setParticipant(undefined);
      setBusy(false);
    };
  }, [id, noticeId, focused]);

  async function directions(selected: TravelMode, background = false) {
    if (!id) return;
    const current = ++generation.current;
    setMode(selected);
    setBusy(true);
    setMessage("");
    let checked = false;
    try {
      const result = noticeId ? await trustedLocation(noticeId) : await api.getAlertParticipantLocation(id);
      if (current !== generation.current) return;
      const destination = result.participantLocation;
      if (!result.success) throw new Error("Directions are unavailable.");
      if (destination?.latitude == null || destination?.longitude == null) {
        throw new Error("The other participant has not shared a location.");
      }
      checked = true;
      setParticipant({ name: result.participantInfo?.name, source: destination.source, time: destination.lastUpdate });
      if (background && target?.[0] === destination.longitude && target?.[1] === destination.latitude) {
        if (!route) setMessage(message);
        return;
      }
      setTarget([destination.longitude, destination.latitude]);
      setRoute(undefined);
      setOrigin(undefined);
      if (!demo && !(await (background ? Location.getForegroundPermissionsAsync() : Location.requestForegroundPermissionsAsync())).granted) {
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
      if (current !== generation.current) return;
      if (!checked) {
        setTarget(undefined);
        setParticipant(undefined);
        setOrigin(undefined);
        setRoute(undefined);
      }
      setMessage(!checked && noticeId ? "Location isn’t shared for this SOS." :
        error instanceof Error ? error.message : "Directions are unavailable.");
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="Alert directions" description="Directions to the last location shared for this alert."
      action={<Action title={noticeId ? "Back to SOS" : "Back to alerts"} icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : noticeId ? router.replace({ pathname: "/trusted-sos", params: { id: noticeId } }) : router.dismissTo("/(tabs)/sos")} />} />
    <Panel>
      {participant && <View style={styles.row}>
        <Text style={styles.heading}>{participant.name}</Text>
        <Text copy style={styles.body}>{participant.source === "INITIAL" ? "Initial SOS location" : "Latest shared location"}</Text>
        {!!participant.time && <Text style={styles.body}>{new Date(participant.time).toLocaleString()}</Text>}
      </View>}
      <View style={{ height: desktop ? 510 : 340, borderRadius: 9, overflow: "hidden" }}>
        <SafetyMap center={target}
          points={target ? { type: "FeatureCollection", features: [pin(target, "destination"), ...(origin ? [pin(origin, "current")] : [])] } : undefined}
          route={route && route.coordinates.length > 1 ? { type: "FeatureCollection", features: [{
            type: "Feature", geometry: { type: "LineString", coordinates: route.coordinates }, properties: null,
          }] } : undefined} />
      </View>
      <View style={styles.row}>
        {travelModes.map(([option, title, icon]) => <Action key={option} title={title} icon={icon}
          selected={mode === option} disabled={busy || !id} onPress={() => {
            if (option !== mode) void directions(option);
            else setMode(option);
          }} />)}
      </View>
      {route && <Text copy accessibilityLiveRegion="polite" style={styles.body}>
        {`${travelModes.find(([value]) => value === mode)?.[1]} · ${route.kilometers.toFixed(1)} km · about ${Math.ceil(route.seconds / 60)} min`}
      </Text>}
      <Action loading={busy} title={busy ? "Finding directions..." : route ? "Refresh directions" : "Get directions"}
        icon={route ? "refresh" : "directions"} disabled={!id || busy} primary onPress={() => void directions(mode)} />
      {!id || message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message || "Choose an alert to get directions."}</Text> : null}
    </Panel>
  </SafetyScreen>;
}
