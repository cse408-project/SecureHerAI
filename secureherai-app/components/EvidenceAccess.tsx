import { MaterialIcons, Pressable, Text, View } from "../display/Primitives";
import { useDisplay } from "../display/Preferences";
import { useAlert } from "../context/AlertContext";
import { palette, SafetySwitch, styles, type SafetyIcon } from "./SafetyUI";

export default function EvidenceAccess({ index, icon = "attach-file", published, publicReport, voice, disabled, onChange, onView, onRemove }: {
  index: number; icon?: SafetyIcon; published: boolean; publicReport: boolean; voice?: boolean; disabled: boolean;
  onChange?(allow: boolean): void; onView(): void; onRemove?(): void;
}) {
  const { showConfirmAlert } = useAlert();
  const { t } = useDisplay();
  const title = `View attachment ${index + 1}`;
  function toggle(allow: boolean) {
    if (disabled || !onChange || allow === published) return;
    if (!allow) onChange(false);
    else showConfirmAlert(publicReport ? "Publish this file?" : "Allow future publication?",
      publicReport ? "Anyone who can open the public report can view and copy this file. Check for faces, voices and addresses first."
        : "This file stays private until the linked report is public. It will then be visible to everyone who can read that report.",
      () => onChange?.(true), undefined, "error");
  }
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onView}
      style={({pressed}) => [{flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8}, pressed && styles.pressed]}>
      <MaterialIcons aria-hidden name={icon} size={21} color={palette.accent} />
      <Text copy style={[styles.label, { flexShrink: 1, color: palette.accent }]}>{voice ? "Voice trigger" : title}</Text>
    </Pressable>
    <MaterialIcons aria-hidden name={published ? "public" : "lock-outline"} size={18} color={published ? palette.accent : palette.muted} />
    {onChange && <SafetySwitch value={published} disabled={disabled}
      accessibilityLabel={t("Show on public report") + " · " + t(title)} onValueChange={toggle} />}
    {onRemove && <Pressable accessibilityRole="button" accessibilityLabel={t("Remove attachment") + " · " + (index+1)}
      disabled={disabled} onPress={onRemove} style={({pressed}) => [{ width:44, height:44, alignItems:"center", justifyContent:"center" }, pressed && styles.pressed]}>
      <MaterialIcons aria-hidden name="delete-outline" size={21} color={palette.danger} />
    </Pressable>}
  </View>;
}
