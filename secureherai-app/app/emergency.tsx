import { Redirect } from "expo-router";
import { useAuth } from "../context/AuthContext";

export default function EmergencyShortcut() {
  const { user } = useAuth();
  return <Redirect href={user ? { pathname: "/(tabs)", params: { openSos: "1" } } : "/(auth)/login"} />;
}
