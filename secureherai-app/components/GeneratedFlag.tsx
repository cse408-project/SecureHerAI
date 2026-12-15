import { Text } from "react-native";
import { palette, styles } from "./SafetyUI";

export default function GeneratedFlag() {
  return <Text style={[styles.label, { alignSelf: "flex-start", backgroundColor: palette.pale, color: palette.accent,
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }]}>Generated</Text>;
}
