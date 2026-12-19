import { MaterialIcons, Pressable, ScrollView, Text, TextInput, View, SafeAreaView } from "../display/Primitives";
import { useReducedMotion } from "./Motion";
import React from "react";
import { ActivityIndicator, Modal, Platform, StyleSheet, Switch, useWindowDimensions, type StyleProp, type SwitchProps, type TextInputProps, type ViewStyle } from "react-native";
import palette from "../constants/palette.json";

export { palette };

export type SafetyIcon = React.ComponentProps<typeof MaterialIcons>["name"];

export function useDesktopWeb() {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= 960;
}

export function SafetyScreen({ children }: React.PropsWithChildren) {
  const desktop = useDesktopWeb();
  return <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.scroll, desktop && styles.desktopScroll]}>
      <View style={styles.content}>{children}</View>
    </ScrollView>
  </SafeAreaView>;
}

export function PageTitle({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  const desktop = useDesktopWeb();
  return <View style={styles.pageTitle}>
    <View style={styles.titleCopy}>
      <Text copy accessibilityRole="header" aria-level={1} style={[styles.title, desktop && styles.desktopTitle]}>{title}</Text>
      {description ? <Text copy style={styles.body}>{description}</Text> : null}
    </View>
    {action}
  </View>;
}

export function Panel({ children, style }: React.PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

export function EmptyState({ icon, title, message, children }: React.PropsWithChildren<{
  icon: SafetyIcon; title: string; message: string;
}>) {
  return <Panel style={styles.empty}>
    <IconTile icon={icon} />
    <Text copy accessibilityRole="header" aria-level={2} style={[styles.heading, styles.center]}>{title}</Text>
    <Text copy style={[styles.body, styles.center, { maxWidth: 440 }]}>{message}</Text>
    {children}
  </Panel>;
}

export function Dialog({ visible, title, onClose, children }: React.PropsWithChildren<{
  visible: boolean; title: string; onClose: () => void;
}>) {
  const reduced = useReducedMotion();
  if (!visible) return null;
  return <Modal transparent visible animationType={reduced ? "none" : "fade"} onRequestClose={onClose}>
    <View style={styles.dialogOverlay}>
      <View style={styles.dialog} accessibilityViewIsModal>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialogContent}>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>{title}</Text>
          {children}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

export function Field({ label, style, secureTextEntry, ...props }: TextInputProps & { label: string }) {
  const [visible, setVisible] = React.useState(false);
  const password = !!secureTextEntry;
  return <View style={styles.fieldGroup}>
    <Text copy style={styles.label}>{label}</Text>
    <View>
      <TextInput accessibilityLabel={label} placeholderTextColor={palette.muted}
        {...(password ? { autoCapitalize: "none", autoCorrect: false, secureTextEntry: !visible } as const : {})}
        {...props} style={[styles.field, password && { paddingRight: 48 }, style]} />
      {password && <Pressable accessibilityRole="button" accessibilityLabel={(visible ? "Hide " : "Show ") + label.toLowerCase()}
        onPress={() => setVisible(previous => !previous)} style={styles.reveal}>
        <MaterialIcons aria-hidden name={visible ? "visibility-off" : "visibility"} size={21} color={palette.accent} />
      </Pressable>}
    </View>
  </View>;
}

export function SafetySwitch(props: Pick<SwitchProps, "accessibilityLabel" | "value" | "disabled" | "onValueChange">) {
  const webColors = Platform.OS === "web" ? { activeThumbColor: palette.accent } : {};
  return <Switch {...props} {...webColors} trackColor={{ false: palette.line, true: palette.controlTrack }}
    thumbColor={Platform.OS !== "web" && props.value ? palette.accent : palette.muted} />;
}

export function Preference({ label, ...props }: Omit<React.ComponentProps<typeof SafetySwitch>, "accessibilityLabel"> & { label: string }) {
  return <View style={styles.preference}>
    <Text copy style={[styles.label, { flex: 1 }]}>{label}</Text>
    <SafetySwitch accessibilityLabel={label} {...props} />
  </View>;
}

export function Action({ loading, literal, title, onPress, disabled, primary, variant, icon, selected, style }: {
  loading?: boolean; literal?: boolean; title: string; onPress: () => void; disabled?: boolean; primary?: boolean; selected?: boolean;
  variant?: "primary" | "secondary" | "danger" | "quiet" | "destructive"; icon?: SafetyIcon; style?: StyleProp<ViewStyle>;
}) {
  const kind = variant ?? (primary ? "primary" : "secondary");
  const destructive = kind === "destructive";
  const solid = kind === "primary" || kind === "danger";
  return <Pressable android_ripple={{ color: solid ? "#ffffff38" : "#9067c52b" }}
    accessibilityRole="button" accessibilityLabel={literal ? undefined : title}
    accessibilityState={{ disabled, busy: loading, selected: Platform.OS === "web" ? undefined : selected }}
    aria-pressed={Platform.OS === "web" ? selected : undefined} onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.action, styles[kind], selected && styles.selected,
      pressed && styles.pressed, disabled && styles.disabled, style]}>
    {loading ? <ActivityIndicator size="small" color={solid ? palette.paper : palette.accent} /> : icon ? <MaterialIcons aria-hidden name={icon} size={18} color={solid ? palette.paper : destructive ? palette.danger : palette.accent} /> : null}
    <Text copy={!literal} style={[styles.actionText, solid && styles.solidText, destructive && { color: palette.danger }]}>{title}</Text>
  </Pressable>;
}

export function IconTile({ icon, danger }: { icon: SafetyIcon; danger?: boolean }) {
  return <View style={[styles.iconTile, danger && styles.dangerTile]}>
    <MaterialIcons aria-hidden name={icon} size={23} color={danger ? palette.danger : palette.accent} />
  </View>;
}

export const styles = StyleSheet.create({
  center: { textAlign: "center" },
  empty: { paddingVertical: 32, alignItems: "center", gap: 10 },
  preference: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 44 },
  reveal: { position: "absolute", right: 1, top: 1, width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  destructive: { backgroundColor: palette.paper, borderColor: palette.dangerLine },
  safe: { flex: 1, backgroundColor: palette.background },
  scroll: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 22, paddingBottom: 32 },
  desktopScroll: { paddingHorizontal: 36, paddingTop: 36, paddingBottom: 48 },
  content: { gap: 22, width: "100%", maxWidth: 1200, alignSelf: "center" },
  pageTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 14 },
  titleCopy: { gap: 6, flexShrink: 1, minWidth: 0 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", color: palette.ink, letterSpacing: -0.9 },
  desktopTitle: { fontSize: 40, lineHeight: 47, letterSpacing: -1.6 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: "700", color: palette.ink, letterSpacing: -0.35 },
  body: { fontSize: 15, lineHeight: 23, color: palette.muted },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "700", color: palette.ink },
  panel: { backgroundColor: palette.paper, borderWidth: 1, borderColor: palette.line, borderRadius: 16, padding: 20, gap: 14, minWidth: 0 },
  dialogOverlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 16, backgroundColor: "#21113f80" },
  dialog: { maxHeight: "94%", width: "100%", maxWidth: 480, borderRadius: 14,
    overflow: "hidden", backgroundColor: palette.paper },
  dialogContent: { padding: 22, gap: 16 },
  action: { maxWidth: "100%", minHeight: 44, paddingVertical: 10, paddingHorizontal: 14, borderWidth: 1, borderRadius: 8, flexDirection: "row", gap: 8,
    justifyContent: "center", alignItems: "center", borderColor: "transparent" },
  actionText: { color: palette.accent, fontSize: 14, lineHeight: 20, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  secondary: { backgroundColor: palette.paper, borderColor: palette.line },
  quiet: { paddingHorizontal: 8 },
  primary: { backgroundColor: palette.accent },
  danger: { backgroundColor: palette.danger },
  solidText: { color: palette.paper },
  selected: { backgroundColor: palette.pale, borderColor: palette.accent },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  row: { maxWidth: "100%", flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  fieldGroup: { gap: 6, flexShrink: 1, minWidth: 0 },
  field: { minWidth: 0, minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: palette.line, borderRadius: 8, color: palette.ink, backgroundColor: palette.paper, fontSize: 16 },
  error: { fontSize: 14, lineHeight: 21, color: palette.danger },
  iconTile: { width: 42, height: 42, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: palette.pale },
  dangerTile: { backgroundColor: palette.dangerTile },
});
