import { Text, View } from "../display/Primitives";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Linking } from "react-native";
import { emergencyNumber } from "../constants/emergency";
import { demo } from "../services/demo";
import api from "../services/api";
import type { TrustedSos } from "../types/notification";
import { Action, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../components/SafetyUI";
import CaseSummary from "../components/CaseSummary";
import SafetyMap from "../components/SafetyMap";
import { pin, type Coordinate } from "../components/SafetyMap.types";

export default function TrustedSosPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const desktop = useDesktopWeb();
  const focused = useIsFocused();
  const [details, setDetails] = useState<TrustedSos>();
  const [failure, setError] = useState("");
  const valid = !!id && /^[0-9]+$/.test(id);
  const error = valid ? failure : "This SOS ended or access expired.";
  const [dialError, setDialError] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    if (!focused || !valid) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await api.getTrustedSos(id, controller.signal);
        if (controller.signal.aborted) return;
        setDetails(result);
        setError("");
        timer = setTimeout(load, 15000);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setDetails(undefined);
        setError((cause as { status?: number })?.status === 404
          ? "This SOS ended or access expired."
          : "Could not load SOS details.");
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); setDetails(undefined); setDialError(false); };
  }, [id, revision, focused, valid]);

  const phone = details?.phone?.replace(/[\s().-]/g, "") ?? "";
  const callable = /^\+?\d{7,15}$/.test(phone);
  const point: Coordinate | undefined = details?.longitude != null && details.latitude != null
    ? [details.longitude, details.latitude] : undefined;
  function dial(number: string) {
    if (demo) return;
    setDialError(false);
    void Linking.openURL("tel:" + number).catch(() => setDialError(true));
  }
  return <SafetyScreen>
    <PageTitle title="Trusted contact SOS" action={<Action title="Back to notifications" icon="arrow-back"
      onPress={() => router.replace({ pathname: "/(tabs)/sos", params: { view: "inbox" } })} />} />
    {details ? <View style={{ flexDirection: desktop ? "row" : "column", gap: 16 }}>
      <View style={desktop && { flex: 1 }}>
        <Panel>
          <CaseSummary item={{ triggerMethod: details.triggerMethod, triggeredAt: details.triggeredAt, generated: details.generated }}
            name={details.name} status={details.status === "FINISHED" ? "Resolved" :
              details.status === "ACTIVE" ? "Responder assigned" : "Waiting for a responder"} />
          {details.status !== "FINISHED" && <>
            {callable ? <Text selectable style={styles.body}>{phone}</Text> :
              <Text copy style={styles.body}>No callback number available.</Text>}
            <View style={styles.row}>
              {callable && <Action primary disabled={demo} title="Call person" icon="phone" onPress={() => dial(phone)} />}
              <Action disabled={demo} title={"Call " + emergencyNumber} icon="call" onPress={() => dial(emergencyNumber)} />
            </View>
            {dialError && <Text copy accessibilityRole="alert" style={styles.error}>Open your phone to dial the number shown.</Text>}
            {!point && <Text copy style={styles.body}>Location isn’t shared for this SOS.</Text>}
          </>}
          {!!details.reportId && <Action title="View incident report" icon="description"
            onPress={() => router.push({ pathname: "/reports/details", params: { id: details.reportId } })} />}
        </Panel>
      </View>
      {point && <View style={desktop && { flex: 1.4 }}>
        <Panel>
          <Text copy style={styles.heading}>{details.live ? "Latest shared location" : "Initial SOS location"}</Text>
          <Text selectable style={styles.body}>{point[1].toFixed(5)}, {point[0].toFixed(5)}
            {details.observedAt ? " · " + new Date(details.observedAt).toLocaleTimeString() : ""}</Text>
          <View style={{ height: desktop ? 330 : 245, borderRadius: 10, overflow: "hidden" }}>
            <SafetyMap center={point} zoom={16} points={{ type: "FeatureCollection", features: [pin(point, "destination")] }} />
          </View>
          <Action title="Directions from my location" primary icon="directions"
            onPress={() => router.push({ pathname: "/navigation", params: { noticeId: id } })} />
        </Panel>
      </View>}
    </View> : <Panel>
      {error ? <>
        <Text copy accessibilityRole="alert" style={styles.body}>{error}</Text>
        {valid && <Action title="Retry" onPress={() => { setError(""); retry(n => n + 1); }} />}
      </> : <Text copy style={styles.body}>Loading...</Text>}
    </Panel>}
  </SafetyScreen>;
}
