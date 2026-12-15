import { Text, View, MaterialIcons } from "../display/Primitives";
import { demo } from "../services/demo";
import { useState } from "react";
import { Platform } from "react-native";
import { useTrip } from "../context/TripContext";
import { activityLabel } from "../services/tripActivity";
import { Action, Panel, SafetySwitch, palette, styles, useDesktopWeb } from "./SafetyUI";
import EvidenceCapture, { discardCapture } from "./EvidenceCapture";
import type { MediaAsset } from "../services/media";
import api from "../services/api";

const colors = { UNKNOWN: palette.muted, GREEN: "#247452", YELLOW: "#8a5600", RED: palette.danger };
const icons = { UNKNOWN: "help-outline", GREEN: "check-circle-outline", YELLOW: "warning-amber", RED: "error-outline" } as const;
const durations = [30, 60, 120];

export default function TripCard({ compact = false }: { compact?: boolean }) {
  const wide = useDesktopWeb() && !compact;
  const { trip, pending, paused, level, error, start, stop } = useTrip();
  const [duration, setDuration] = useState(60);
  const [background, setBackground] = useState(false);
  const [desktopNotice, setDesktopNotice] = useState("");
  const [voice, setVoice] = useState(false);
  const [checking, setChecking] = useState(false);
  const [heard, setHeard] = useState("");
  const [expanded, setExpanded] = useState(false);
  if (!trip && compact && !expanded) return <Action title="Trip alerts" icon="notifications-active" onPress={() => setExpanded(true)} />;

  async function checkPhrase(asset: MediaAsset) {
    setChecking(true);
    setHeard("");
    try {
      const form = new FormData();
      if (Platform.OS === "web") {
        const blob = await fetch(asset.uri).then(response => response.blob());
        form.append("audio", blob, asset.fileName ?? "check-in.webm");
      } else {
        form.append("audio", { uri: asset.uri, name: asset.fileName ?? "check-in.m4a",
          type: asset.mimeType ?? "audio/mp4" } as unknown as Blob);
      }
      const reply = await api.request<{ recognized: boolean }>("/safety/check-in/voice", { method: "POST", body: form });
      setHeard(reply.recognized ? "Phrase recognized. Tap I'm safe to confirm the end of your trip." :
        "Phrase missed. Try again or tap I'm safe.");
    } catch {
      setHeard("Voice check-in is unavailable. Tap I'm safe to finish the trip.");
    } finally {
      discardCapture(asset.uri);
      setChecking(false);
    }
  }

  return <Panel>
    <View style={styles.pageTitle}>
      <View style={styles.row}>
        <MaterialIcons aria-hidden name="directions-walk" size={24} color={palette.accent} />
        <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>{trip ? "Going outside" : "Trip alerts"}</Text>
      </View>
      {compact && !trip && <Action title="Close setup" variant="quiet" onPress={() => setExpanded(false)} />}
    </View>
    {trip ? <>
      <View style={styles.row}>
        <MaterialIcons aria-hidden name={icons[level]} size={23} color={colors[level]} />
        <Text copy accessibilityLiveRegion="polite" style={[styles.label, { color: colors[level] }]}>
          {paused ? "Monitoring paused" : activityLabel(level, trip?.generated)}
        </Text>
      </View>
      <Text copy style={styles.body}>Public reports from the past 90 days. {level === "UNKNOWN" ? "A current fix and enough local reports are needed. " : ""}
        Trip ends at {new Date(trip.endsAt).toLocaleTimeString()}.</Text>
      {trip.lastUpdate && !paused ? <Text copy style={styles.body}>GPS updated {new Date(trip.lastUpdate).toLocaleTimeString()}</Text> : null}
      <View style={styles.row}>
        <Action title="I'm safe" icon="check-circle-outline" primary onPress={() => {
          setExpanded(false); setVoice(false); setHeard(""); void stop();
        }} />
        {!compact && <Action title={voice ? "Close voice check-in" : "Voice check-in"} icon="mic-none"
          onPress={() => { setVoice(!voice); setHeard(""); }} />}
        {!demo && Platform.OS === "web" && typeof Notification !== "undefined" && Notification.permission !== "granted" &&
          <Action title="Enable desktop alerts" icon="notifications-none" onPress={() => {
            void Notification.requestPermission().then(permission => setDesktopNotice(permission === "granted"
              ? "Desktop alerts enabled while this page is visible." : "Desktop alert permission was declined."));
          }} />}
      </View>
      {voice && !compact && <View style={{ gap: 8 }}>
        <Text copy style={styles.body}>Say “I’m safe”, “I am safe”, or “আমি নিরাপদে আছি”.</Text>
        <EvidenceCapture audioOnly disabled={checking} onKeep={asset => { void checkPhrase(asset); }} />
        {!!(heard) && <Text style={styles.body} accessibilityLiveRegion="polite">{heard}</Text>}
      </View>}
      {desktopNotice ? <Text style={styles.body}>{desktopNotice}</Text> : null}
    </> : <>
      <View style={{ gap: 14, flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch" }}>
      <Text copy style={[styles.body, wide && { flex: 1 }]}>Choose a duration to get warnings in areas with elevated or high reported activity. You can stop at any time.</Text>
      <View style={styles.row}>
        {durations.map(minutes => <Action key={minutes} title={minutes === 30 ? "30 minutes" : minutes === 60 ? "1 hour" : "2 hours"}
          selected={duration === minutes} onPress={() => setDuration(minutes)} disabled={pending} />)}
      </View>
      {Platform.OS === "android" && <View style={styles.row}>
        <SafetySwitch accessibilityLabel="Keep monitoring when the screen is off" value={background} onValueChange={setBackground} disabled={pending} />
        <Text copy style={[styles.body, { flex: 1 }]}>Keep monitoring when the screen is off</Text>
      </View>}
      <Action title={pending ? "Starting trip..." : "Going outside"} icon="directions-walk" primary disabled={pending}
        onPress={() => { void start(duration, background); }} />
      </View>
    </>}
    {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
  </Panel>;
}
