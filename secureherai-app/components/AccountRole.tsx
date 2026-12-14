import { MaterialIcons } from "@expo/vector-icons";
import { Text, View } from "react-native";
import type { User } from "../types/auth";
import { palette, styles } from "./SafetyUI";

export const roleName = (role?: User["role"]) =>
  role === "ADMIN" ? "Administrator" : role === "RESPONDER" ? "Responder" : "Personal account";

export function AccountRole({ role }: { role: User["role"] }) {
  return <View style={{ alignSelf: "flex-start", flexDirection: "row", gap: 6, alignItems: "center",
    paddingVertical: 5, paddingHorizontal: 10, backgroundColor: palette.pale, borderRadius: 8 }}>
    <MaterialIcons name={role === "ADMIN" ? "admin-panel-settings" : role === "RESPONDER" ? "badge" : "person"}
      size={17} color={palette.accent} />
    <Text style={[styles.label, { color: palette.accent }]}>{roleName(role)}</Text>
  </View>;
}
