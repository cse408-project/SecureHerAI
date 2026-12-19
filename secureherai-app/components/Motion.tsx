import React, { useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Platform, View } from "react-native";
import palette from "../constants/palette.json";

const web = Platform.OS === "web";
const query = web && typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)");
let reduced = query ? query.matches : true;
const listeners = new Set<() => void>();
function update(value: boolean) {
  reduced = value;
  listeners.forEach(listener => listener());
}
if (query) query.addEventListener?.("change", event => update(event.matches));
else if (!web && AccessibilityInfo?.isReduceMotionEnabled) {
  void AccessibilityInfo.isReduceMotionEnabled().then(update).catch(() => {});
  AccessibilityInfo.addEventListener("reduceMotionChanged", update);
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => reduced, () => true);
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function Reveal({ children }: React.PropsWithChildren) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) { progress.setValue(1); return; }
    const enter = Animated.timing(progress, { toValue: 1, duration: 140, useNativeDriver: !web, isInteraction: false });
    enter.start();
    return () => enter.stop();
  }, [progress, reduced]);
  return <Animated.View style={{ opacity: progress }}>{children}</Animated.View>;
}

export function LiveDot() {
  return <View accessible={false} style={{ width: 14, height: 14, borderRadius: 7, alignItems: "center",
    justifyContent: "center", backgroundColor: palette.dangerPale }}>
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.danger }} />
  </View>;
}
