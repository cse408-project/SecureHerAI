// Metro substitutes this module only in the standalone web demo.
import { position, watchDemo } from "./demo";

export const Accuracy = { Balanced: 3, High: 4 };
export const getForegroundPermissionsAsync = async () => ({ granted: true, status: "granted" });
export const requestForegroundPermissionsAsync = getForegroundPermissionsAsync;
export const getBackgroundPermissionsAsync = async () => ({ granted: false });
export const requestBackgroundPermissionsAsync = getBackgroundPermissionsAsync;
export const hasServicesEnabledAsync = async () => true;
export const getCurrentPositionAsync = async () => position();
export const getLastKnownPositionAsync = getCurrentPositionAsync;
export const watchPositionAsync = async (_: unknown, callback: (p: ReturnType<typeof position>) => void) =>
  watchDemo(() => callback(position()));
