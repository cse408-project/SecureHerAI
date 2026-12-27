import { MaterialIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable } from "react-native";
import { useDisplay } from "../display/Preferences";
import { Text, View } from "../display/Primitives";
import MediaImage from "./MediaImage";
import { Action, Dialog, palette, styles } from "./SafetyUI";

export type CaseInfo = {
  triggeredAt?: string;
  alertMessage?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  generated?: boolean;
  severity?: string;
  incidentType?: string;
  triggerMethod?: string;
};

const label = (value?: string) => {
  const words = value?.trim().toLowerCase().replaceAll("_", " ") ?? "";
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function ProfilePhoto({ photo, name, size = 52 }: { photo: string; name: string; size?: number }) {
  const [preview, setPreview] = useState(false);
  const { t } = useDisplay();
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={t("View photo") + " · " + name} onPress={() => setPreview(true)}>
      <MediaImage source={{ uri: photo }} style={{ width: size, height: size, borderRadius: 14 }} />
    </Pressable>
    {preview && <Dialog visible title={name} onClose={() => setPreview(false)}>
      <MediaImage source={{ uri: photo }} resizeMode="contain" style={{ width: "100%", height: 300 }} />
      <Action title="Close" onPress={() => setPreview(false)} />
    </Dialog>}
  </>;
}

export default function CaseSummary({ item, name, photo, status, ageBand }: {
  item: CaseInfo; name?: string; photo?: string; status: string; ageBand?: string;
}) {
  const { t, bn } = useDisplay();
  const deviceTime = item.alertMessage?.match(/^Device (?:voice|motion) trigger at (\d{4}-\d{2}-\d{2}T[\d:.]+Z)$/)?.[1];
  const time = new Date(deviceTime ?? item.triggeredAt ?? "");
  const when = Number.isFinite(time.getTime()) ? time.toLocaleString(bn ? "bn-BD" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }) : "";
  const place = item.address?.trim() || (item.latitude != null && item.longitude != null
    ? [item.latitude, item.longitude].map(n => Number(n).toFixed(5)).join(", ") : "");
  const method = ({ voice: "Voice SOS", manual: "Manual SOS", motion: "Motion SOS" } as Record<string,string>)[item.triggerMethod?.toLowerCase() ?? ""];
  const priority = ({ HIGH: "High priority", MEDIUM: "Medium priority", LOW: "Low priority", CRITICAL: "Critical priority" } as Record<string,string>)[item.severity?.toUpperCase() ?? ""];
  const facts = [item.generated && "Generated", method, item.incidentType?.toLowerCase() !== "emergency" && label(item.incidentType), priority];
  return <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, flexShrink: 1 }}>
    {photo && name ? <ProfilePhoto photo={photo} name={name} /> : null}
    <View style={{ flexShrink: 1, gap: 5 }}>
      <Text style={styles.heading}>{name?.trim() || t(status)}</Text>
      <View style={styles.row}>
        {name?.trim() ? <Text copy style={styles.label}>{status}</Text> : null}
        {facts.map(fact => fact ? <Text key={fact} copy style={[styles.label, {
          backgroundColor: palette.pale, color: palette.accent, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6,
        }]}>{fact}</Text> : null)}
      </View>
      {ageBand ? <Text style={styles.body}>{t("Age")} {ageBand === "Under 18" ? t(ageBand) :
        bn ? ageBand.replace(/\d/g, digit => Number(digit).toLocaleString("bn-BD")) : ageBand}</Text> : null}
      {when ? <View style={styles.row}>
        <MaterialIcons aria-hidden name="schedule" size={17} color={palette.muted} />
        <Text style={styles.body}>{when}</Text>
      </View> : null}
      {item.alertMessage && !deviceTime && !["Manual SOS", "Spoken SOS phrase recognized"].includes(item.alertMessage)
        ? <Text style={styles.body}>{item.alertMessage}</Text> : null}
      {place ? <View style={styles.row}>
        <MaterialIcons aria-hidden name="place" size={17} color={palette.muted} />
        <Text style={[styles.body, { flexShrink: 1 }]}>{place}</Text>
      </View> : null}
    </View>
  </View>;
}
