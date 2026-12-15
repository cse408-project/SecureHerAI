import type { ComponentPropsWithRef } from "react";
import * as Native from "react-native";
import { SafeAreaView as SafeArea } from "react-native-safe-area-context";
import { MaterialIcons as Icon } from "@expo/vector-icons";
import day from "../constants/palette.json";
import { useDisplay } from "./Preferences";

type Display = ReturnType<typeof useDisplay>;
const tokens = new Map(Object.entries(day).map(([name, hex]) => [hex, name as keyof typeof day]));
function color(value: unknown, key: string, display: Display) {
  const name = typeof value === "string" && tokens.get(value);
  if (!display.night || !name) return value;
  if (name === "paper" && key === "color") return value;
  if (key === "backgroundColor") {
    if (name === "accent") return "#7344b5";
    if (name === "danger") return "#bd3454";
    if (name === "verified") return "#14694e";
  }
  return display.colors[name];
}

function themed<T>(input: T, display: Display, text = false): T {
  if (!input || (!display.night && !(display.bn && text))) return input;
  const flat = Native.StyleSheet.flatten(input as Native.StyleProp<Native.TextStyle>);
  if (!flat) return input;
  const overrides: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat)) {
    if (key === "color" || key.endsWith("Color")) {
      const next = color(value, key, display);
      if (next !== value) overrides[key] = next;
    }
  }
  if (display.bn && text) {
    overrides.letterSpacing = 0;
    if (flat.fontSize) overrides.lineHeight = Math.max(flat.lineHeight ?? 0, Math.ceil(flat.fontSize * 1.44));
  }
  return [input, overrides] as T;
}

type Props<T extends React.ElementType> = ComponentPropsWithRef<T>;
export function View(props: Props<typeof Native.View>) {
  const d = useDisplay();
  return <Native.View {...props} style={themed(props.style,d)} />;
}
export function SafeAreaView(props: Props<typeof SafeArea>) {
  const d = useDisplay();
  return <SafeArea {...props} style={themed(props.style,d)} />;
}
export function ScrollView(props: Props<typeof Native.ScrollView>) {
  const d = useDisplay();
  return <Native.ScrollView {...props} style={themed(props.style,d)} contentContainerStyle={themed(props.contentContainerStyle,d)} />;
}
export function Pressable({ style, ...props }: Props<typeof Native.Pressable>) {
  const d = useDisplay();
  return <Native.Pressable {...props} accessibilityLabel={props.accessibilityLabel && d.t(props.accessibilityLabel)}
    style={typeof style === "function" ? state => themed(style(state),d) : themed(style,d)} />;
}
export function Text({ copy, children, ...props }: Props<typeof Native.Text> & { copy?: boolean }) {
  const d = useDisplay();
  const localize = (value: React.ReactNode) => copy && typeof value === "string" ? d.t(value) : value;
  return <Native.Text {...props} style={themed(props.style,d,true)}>
    {Array.isArray(children) ? children.map(localize) : localize(children)}
  </Native.Text>;
}
export function TextInput(props: Props<typeof Native.TextInput>) {
  const d = useDisplay();
  return <Native.TextInput {...props} style={themed(props.style,d,true)}
    placeholderTextColor={d.night ? d.colors.muted : props.placeholderTextColor}
    accessibilityLabel={props.accessibilityLabel && d.t(props.accessibilityLabel)}
    placeholder={props.placeholder && d.t(props.placeholder)} />;
}
export function MaterialIcons(props: Props<typeof Icon>) {
  const d = useDisplay();
  return <Icon {...props} color={color(props.color,"color",d) as typeof props.color} />;
}
