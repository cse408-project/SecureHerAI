import { Text, View, MaterialIcons } from "../display/Primitives";
import { demo } from "../services/demo";
import { useState } from "react";
import { Linking, Platform } from "react-native";
import { router } from "expo-router";
import { useTrip } from "../context/TripContext";
import { activityLabel } from "../services/tripActivity";
import { useHandsFree } from "./HandsFree";
import { Action, Panel, palette, styles } from "./SafetyUI";

const colors = { UNKNOWN: palette.muted, GREEN: "#24865c", YELLOW: "#c38712", RED: palette.danger };
const icons = { UNKNOWN: "help-outline", GREEN: "check-circle-outline", YELLOW: "warning-amber", RED: "error-outline" } as const;

function Zone() {
  const { level, paused, trip } = useTrip();
  return <View style={styles.row}>
    <MaterialIcons aria-hidden name={icons[level]} size={22} color={colors[level]} />
    <Text copy style={[styles.label, { flexShrink: 1 }]} accessibilityLiveRegion="polite">
      {paused ? "Zone monitoring paused" : activityLabel(level, trip?.generated)}
    </Text>
  </View>;
}

export function SafetyBanner() {
  const { trip, stop, level } = useTrip();
  const { watch } = useHandsFree();
  if (Platform.OS !== "web" || !trip) return null;
  return <View style={[styles.row, { backgroundColor: palette.paper, borderBottomWidth: 2,
    borderBottomColor: colors[level], paddingHorizontal: 14, paddingVertical: 5, justifyContent: "center" }]}>
    <Text copy style={styles.label}>Safety Mode</Text>
    <Zone />
    {trip.voice && <Text copy style={styles.body}>{watch.state === "armed" ? "Listening for your phrase"
      : watch.state === "pending" ? "SOS pending" : watch.state === "sent" ? "SOS recorded" : "Voice off"}</Text>}
    <Action title="Stop monitoring" variant="quiet" icon="stop" onPress={() => void stop()} />
  </View>;
}

export default function TripCard({ compact = false, stretch = false }: { compact?: boolean; stretch?: boolean }) {
  const { trip, paused, pending, level, error, start, stop, configured, choices } = useTrip();
  const { watch } = useHandsFree();
  const [duration, setDuration] = useState(60);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState("");
  const android = Platform.OS === "android";
  const voice = trip ? trip.voice && watch.state === "armed" : choices.voice && watch.trained;
  const motion = android && (trip ? trip.tilt : choices.tilt);
  const live = voice || motion;
  if (compact && !expanded) return <Action title={trip ? paused ? "Zone monitoring paused" : activityLabel(level, trip.generated) : "Safety Mode"}
    selected={!!trip} icon={trip ? icons[level] : "shield"} onPress={() => setExpanded(true)} />;
  return <Panel style={[stretch && { flexGrow: 1 }, trip && { borderLeftWidth: 5, borderLeftColor: colors[level] }]}>
    <View style={styles.pageTitle}>
      <View style={styles.row}>
        <MaterialIcons aria-hidden name="shield" size={23} color={palette.accent} />
        <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Safety Mode</Text>
      </View>
      {compact && <Action title="Close" variant="quiet" onPress={() => setExpanded(false)} />}
    </View>
    {trip ? <>
      <Zone />
      <View style={styles.row}>
        {trip.untilStopped ? <Text copy style={styles.label}>Until stopped</Text> : <>
          <Text copy style={styles.body}>Monitoring until</Text>
          <Text style={styles.label}>{new Date(trip.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
        </>}
      </View>
      {level === "UNKNOWN" && <Text copy style={styles.body}>A recent location and enough local reports are needed.</Text>}
      {!!trip.lastUpdate && <View style={styles.row}><Text copy style={styles.body}>Last location</Text>
        <Text style={styles.label}>{new Date(trip.lastUpdate).toLocaleTimeString()}</Text></View>}
    </> : <Text copy style={styles.body}>Get warnings when you enter an area with elevated or high activity in recent reports.</Text>}
    {!demo && <View style={{ gap: 8 }}>
      <View style={styles.row}>
        <MaterialIcons name={voice ? "mic" : "mic-off"} size={18} color={voice ? palette.accent : palette.muted} />
        <Text copy style={styles.label}>{voice ? trip ? "Voice SOS on" : "Voice selected" : "Voice off"}</Text>
        {android && <>
          <MaterialIcons name="screen-rotation" size={18} color={motion ? palette.accent : palette.muted} />
          <Text copy style={styles.label}>{motion ? trip ? "Motion SOS on" : "Motion selected" : "Motion off"}</Text>
        </>}
      </View>
      {!trip && <Action title="Set up detectors" variant="quiet" icon="tune" disabled={pending}
        onPress={() => router.push({ pathname: "/(tabs)/settings", params: { edit: "detectors" } })} />}
    </View>}
    {trip ? <>
      {trip.issue && <Text copy style={styles.error}>A detector could not start. Check permissions and retry.</Text>}
      {android && live && watch.sim === false && <Text copy style={styles.error}>Offline SMS unavailable. Check your SIM, SMS settings and trusted contacts.</Text>}
      {trip.voice && watch.state === "blocked" && <Text copy style={styles.error}>Microphone paused. Check permissions and interact with this page.</Text>}
      {!android && trip.voice && watch.state === "error" && <Text copy style={styles.error}>Voice detection stopped. Restart Safety Mode to try again.</Text>}
      {!!trip.result && <Text copy style={styles.label} accessibilityLiveRegion="polite">{trip.result === "pending" ? "SOS pending"
        : trip.result === "active" ? "SOS active" : trip.result === "sent" ? "SOS recorded"
        : trip.result === "failed" ? "SOS unconfirmed. Use manual SOS." : "Automatic triggers off"}</Text>}
      {!demo && !android && typeof Notification !== "undefined" && Notification.permission !== "granted" &&
        <Action title="Enable desktop alerts" icon="notifications-none" onPress={() => {
          void Notification.requestPermission().then(p => setNotice(p === "granted" ? "Desktop alerts enabled." : "Desktop alerts unavailable."))
            .catch(() => setNotice("Desktop alerts unavailable."));
        }} />}
      {!!notice && <Text copy style={styles.body}>{notice}</Text>}
      <Action title="I'm safe" icon="check-circle-outline" primary onPress={() => { setExpanded(false); void stop(); }} />
      <Text copy style={styles.body}>Stops monitoring. An active SOS stays open.</Text>
    </> : <>
      {voice && <Text copy style={styles.body}>An SOS saves up to 20 seconds of preceding audio.</Text>}
      {live && <Text copy style={styles.body}>A match sends SOS immediately. False triggers are possible. SIM charges may apply.</Text>}
      <Text copy style={[styles.body, stretch && { marginTop: "auto" }]}>{android ? "Start here before locking your phone. Check the ongoing notification."
        : "Keep this page visible for zone updates. Closing the tab stops monitoring."}</Text>
      <View style={styles.row}>
        {[30,60,120,0].map(minutes => <Action key={minutes} title={minutes === 0 ? "Until stopped" : minutes === 30 ? "30 minutes" : minutes === 60 ? "1 hour" : "2 hours"}
          selected={duration === minutes} onPress={() => setDuration(minutes)} disabled={pending} />)}
      </View>
      <Action title={pending ? "Starting…" : "Start Safety Mode"} icon="shield" primary disabled={pending || !configured || watch.state === "starting"}
        onPress={() => { void start(duration); }} />
    </>}
    {!trip && !error && watch.state === "error" && <Text copy style={styles.error}>Could not start Safety Mode. Check permissions and detector settings.</Text>}
    {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {android && !trip && (error.startsWith("Allow ") || watch.state === "error") &&
      <Action title="Open app settings" icon="settings" onPress={() => void Linking.openSettings().catch(() => setNotice("Could not open settings."))} />}
  </Panel>;
}
