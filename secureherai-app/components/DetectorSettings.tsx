import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import * as Location from "expo-location";
import { Text, View } from "../display/Primitives";
import { useTrip } from "../context/TripContext";
import { capturing } from "../services/voiceWatch";
import { useHandsFree } from "./HandsFree";
import { Action, palette, Preference, styles } from "./SafetyUI";

const messages: Record<string,string> = {
  starting: "Starting detector…",
  training: "Say your phrase, then pause.",
  again: "Try that example again at the same pace.",
  practice: "Practice now. Say it once more. No alert will be sent.",
  missed: "Practice missed. Try again or retrain.",
  timeout: "Test timed out. Try again.",
  ready: "Pattern saved. Switch on Voice SOS to use it in Safety Mode.",
  tested: "Test matched. No alerts or texts sent.",
  tiltTested: "Tilt matched. No SOS or texts sent.",
  blocked: "Check permissions and try again.",
  error: "Detector unavailable. Check permissions and try again.",
  rebuild: "Update the Android app to use hands-free SOS.",
  otherTab: "Another tab is using hands-free SOS.",
};

export default function DetectorSettings() {
  const { choices, change, trip, pending, configured } = useTrip();
  const { watch, session } = useHandsFree();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const testing = capturing(watch.state) || watch.state === "blocked";
  const busy = !configured || pending || saving || !session || watch.state === "pending";
  const tilted = choices.tested || watch.state === "tiltTested";

  useEffect(() => () => { void session?.stopPractice(); }, [session]);

  async function update(patch: Partial<typeof choices>) {
    setError("");
    setSaving(true);
    try { await change(patch); }
    catch { setError("Could not save detector settings."); }
    finally { setSaving(false); }
  }

  async function practice(kind: "train" | "test" | "tilt") {
    setError("");
    try {
      if (kind === "tilt" && !(await Location.getForegroundPermissionsAsync()).granted &&
          !(await Location.requestForegroundPermissionsAsync()).granted) {
        setError("Allow location to test motion with the screen locked."); return;
      }
      if (!await session?.start(kind)) setError(session?.startError || "Check permissions and try again.");
    } catch { setError("Check permissions and try again."); }
  }

  if (trip) return <Text copy style={styles.body}>Stop Safety Mode before changing detectors. An active SOS stays open.</Text>;
  return <View style={{ gap: 12 }}>
    <Text copy style={styles.body}>These settings apply only during Safety Mode on this device. Training and tests never send alerts.</Text>
    <View style={{ gap: 8 }}>
      <Preference label="Voice SOS" value={choices.voice && watch.trained}
        disabled={busy || testing || !watch.trained} onValueChange={voice => void update({ voice })} />
      <Text copy style={styles.body}>Choose a distinctive phrase in any language. Say it three times with a pause, then once more to confirm.</Text>
      <Text copy style={styles.body}>With Voice SOS on, any SOS saves up to 20 seconds of preceding audio for you, assigned responders and admins.</Text>
      {!testing && <View style={styles.row}>
        <Action title={watch.trained ? "Retrain" : "Train voice phrase"} icon="mic" disabled={busy}
          onPress={() => void practice("train")} />
        {watch.trained && <>
          <Action title="Test voice" disabled={busy} icon="hearing" onPress={() => void practice("test")} />
          <Action title="Forget voice pattern" variant="quiet" disabled={busy} onPress={() => {
            void session?.stop(true).then(() => update({ voice: false })).catch(() => setError("Could not remove voice pattern."));
          }} />
        </>}
      </View>}
    </View>
    {Platform.OS === "android" && <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: palette.line, paddingTop: 12 }}>
      <Preference label="Motion SOS" value={choices.tilt} disabled={busy || testing || !tilted}
        onValueChange={tilt => void update({ tilt })} />
      <Text copy style={styles.body}>Hold upright. Tilt to either side, return upright, then tilt the other way. Alternate four times and pause briefly at each side.</Text>
      <Text copy style={styles.body}>Test with the screen locked before enabling. Motion works without the microphone.</Text>
      {!testing && <Action title="Test motion" icon="screen-rotation" disabled={busy} onPress={() => void practice("tilt")} />}
    </View>}
    {testing && !watch.tilt && watch.state !== "testing" && <View style={styles.row}>
      <Text style={styles.label}>{watch.count} / 3</Text>
      <View style={{ flex: 1, height: 6, backgroundColor: palette.line, borderRadius: 4 }}>
        <View style={{ height: 6, width: `${watch.level}%`, backgroundColor: palette.accent, borderRadius: 4 }} />
      </View>
    </View>}
    {!error && !!messages[watch.state] && <Text copy style={styles.label} accessibilityLiveRegion="polite">{messages[watch.state]}</Text>}
    {Platform.OS === "android" && (watch.state === "error" || error.startsWith("Allow ")) &&
      <Action title="Open app settings" icon="settings" onPress={() => void Linking.openSettings().catch(() => setError("Could not open settings."))} />}
    {watch.state === "testing" && <>
      <Text copy style={styles.label}>{watch.tilt
        ? "Tilt slowly. The test ends on a match or after 30 seconds." : "Say your phrase within 30 seconds. No alerts or texts will be sent."}</Text>
      {watch.tilt && <View style={styles.row} accessibilityLiveRegion="polite">
        <Text style={styles.label}>{watch.count} / 4</Text>
        <Text style={styles.label}>{Math.abs(watch.angle ?? 0)}°</Text>
        <Text copy style={styles.label}>{watch.count ? "Return upright, then tilt the other way" : "Tilt at least 30° to either side"}</Text>
      </View>}
    </>}
    {testing && <Action title="Stop test" icon="stop" onPress={() => void session?.stop()} />}
    {error ? <Text copy style={styles.error}>{error}</Text> : null}
  </View>;
}
