import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

export const WEB_SESSION = "web-session";
const sessionKey = "secureher.session";

export async function readBearer(): Promise<string | null> {
  return Platform.OS === "web" ? null : SecureStore.getItemAsync(sessionKey);
}

export async function saveBearer(token: string): Promise<void> {
  if (Platform.OS !== "web") await SecureStore.setItemAsync(sessionKey, token);
}

export async function deleteBearer(): Promise<void> {
  if (Platform.OS !== "web") await SecureStore.deleteItemAsync(sessionKey);
}
