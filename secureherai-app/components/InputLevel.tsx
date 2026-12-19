import { useAudioRecorderState, type AudioRecorder } from "expo-audio";
import { Text, View } from "../display/Primitives";
import { LiveDot, useReducedMotion } from "./Motion";
import { palette, styles } from "./SafetyUI";

export default function InputLevel({ recorder }: { recorder: AudioRecorder }) {
  const reduced = useReducedMotion();
  const { metering, durationMillis } = useAudioRecorderState(recorder, reduced ? 500 : 120);
  const level = metering == null ? null : Math.min(1, Math.max(0, (metering + 60) / 60));
  return <View style={styles.row}>
    <LiveDot />
    <Text style={[styles.label, { fontVariant: ["tabular-nums"] }]}>
      {Math.floor(durationMillis / 1000)} s
    </Text>
    {level != null && <View accessibilityRole="progressbar" accessibilityLabel="Microphone level"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(level * 100) }}
      style={{ flex: 1, minWidth: 80, maxWidth: 220, height: 16, flexDirection: "row", gap: 3, alignItems: "center" }}>
      {Array.from({ length: 14 }, (_, index) => <View key={index} style={{ flex: 1, height: 6 + index * 0.7, borderRadius: 3,
        backgroundColor: index < Math.round(level * 14) ? palette.accent : palette.line }} />)}
    </View>}
    <Text copy style={styles.body}>{level == null ? "Level unavailable" : level > 0 ? "Sound detected" : "Quiet"}</Text>
  </View>;
}
