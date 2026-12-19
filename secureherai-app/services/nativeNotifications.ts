// Importing Expo notifications registers native listeners, even during web rendering.
export function nativeNotifications(): typeof import("expo-notifications") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native startup needs a synchronous handler.
  return require("expo-notifications");
}
