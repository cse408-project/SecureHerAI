import { Platform } from "react-native";

// Only the standalone loopback web build may enter a simulation.
export const demo = Platform.OS === "web" && process.env.EXPO_PUBLIC_DHAKA_DEMO === "1";
export const demoOrigin = "http://127.0.0.1:8180";
export const stops = ["Shahbagh south", "Shahbagh north", "Farmgate south", "Farmgate north"];
export const actors = [
  [1, "Student"], [2, "Trusted contact"], [3, "Nearby resident"], [151, "Police"],
  [163, "Medical"], [171, "Fire service"], [176, "Other responder"], [4, "Applicant"],
  [5, "Badge mismatch"], [19, "Declined applicant"], [21, "Open SOS"], [26, "Safety setup"], [181, "Admin 1"], [182, "Admin 2"],
] as const;
let stop = 2;
const listeners = new Set<() => void>();

export function moveTo(index: number) {
  stop = index;
  listeners.forEach(refresh => refresh());
}
export function position() {
  return { timestamp: Date.now(), coords: {
    latitude: 23.735 + stop * 0.01, longitude: 90.395, accuracy: 6,
    altitude: null, altitudeAccuracy: null, heading: null, speed: null,
  } };
}
export function watchDemo(refresh: () => void) {
  listeners.add(refresh);
  refresh();
  const heartbeat = setInterval(refresh, 15000);
  return { remove() { clearInterval(heartbeat); listeners.delete(refresh); } };
}
