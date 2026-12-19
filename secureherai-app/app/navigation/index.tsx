import { Text, View } from "../../display/Primitives";
import { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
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
  const [route, setRoute] = useState<Coordinate[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function directions() {
    if (!params.alertId || busy) return;
    setBusy(true);
    setMessage("");
    setRoute([]);
    try {
      const result = await api.getAlertParticipantLocation(params.alertId);
      const resultLocation = result.participantLocation;
      if (!result.success || resultLocation?.latitude == null || resultLocation?.longitude == null) {
        throw new Error("The other participant has not shared a location.");
      }
      setTarget([resultLocation.longitude, resultLocation.latitude]);
      if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error("Location permission is needed for directions from your device.");
      const { coords } = await getDevicePosition();
      const trip = await api.request<{ coordinates: Coordinate[] }>("/map/route", {
        method: "POST", body: JSON.stringify({
          origin: { longitude: coords.longitude, latitude: coords.latitude },
          destination: { longitude: resultLocation.longitude, latitude: resultLocation.latitude }, mode: "walking",
        }),
      });
      setRoute(trip.coordinates);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Directions are unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="Alert directions" description="Get walking directions to a location shared for this alert."
      action={<Action title="Back to alerts" icon="arrow-back" onPress={() => router.dismissTo("/(tabs)/sos")} />} />
    <Panel>
      <View style={{ height: desktop ? 510 : 340, borderRadius: 9, overflow: "hidden" }}>
        <SafetyMap center={target}
          points={target ? { type: "FeatureCollection", features: [pin(target, "selected")] } : undefined}
          route={route.length > 1 ? { type: "FeatureCollection", features: [{
            type: "Feature", geometry: { type: "LineString", coordinates: route }, properties: null,
          }] } : undefined} />
      </View>
      <View style={styles.row}><Action loading={Boolean(busy)} title={busy ? "Finding directions..." : "Get walking directions"} icon="directions-walk"
        disabled={!params.alertId || busy} primary onPress={() => { void directions(); }} /></View>
      {!params.alertId || message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message || "Choose an alert to get directions."}</Text> : null}
    </Panel>
  </SafetyScreen>;
}
