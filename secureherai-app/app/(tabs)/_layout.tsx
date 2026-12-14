import { useAuth } from "../../context/AuthContext";
import { Tabs } from "expo-router";
import { MaterialIcons } from "@expo/vector-icons";
import { Platform, useWindowDimensions, type ColorValue } from "react-native";
import { palette, useDesktopWeb } from "../../components/SafetyUI";

export default function TabsLayout() {
  const { user } = useAuth();
  const desktop = useDesktopWeb();
  const compact = useWindowDimensions().width < 360;
  const icon = (name: React.ComponentProps<typeof MaterialIcons>["name"]) =>
    function TabIcon({ color, size }: { color: ColorValue | null; size: number }) { return <MaterialIcons name={name} color={typeof color === "string" ? color : palette.muted} size={size} />; };

  return <Tabs screenOptions={{
    headerShown: false,
    tabBarStyle: { display: desktop ? "none" : "flex", backgroundColor: palette.paper, borderColor: palette.line,
      ...(Platform.OS === "web" && !desktop ? { height: 64, paddingTop: 4, paddingBottom: 8 } : {}) },
    tabBarLabelStyle: { fontSize: compact ? 10 : 11, letterSpacing: compact ? -0.25 : 0, lineHeight: 15, fontWeight: "600" },
    tabBarActiveTintColor: palette.accent,
    tabBarInactiveTintColor: palette.muted,
    tabBarActiveBackgroundColor: palette.pale,
  }}>
    <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home") }} />
    <Tabs.Screen name="sos" options={{ title: user?.role === "RESPONDER" ? "Respond" : "Alerts", tabBarIcon: icon(user?.role === "RESPONDER" ? "badge" : "emergency") }} />
    <Tabs.Screen name="contacts" options={{ title: "Contacts", tabBarIcon: icon("contacts") }} />
    <Tabs.Screen name="map" options={{ title: "Map", tabBarIcon: icon("map") }} />
    <Tabs.Screen name="reports" options={{ title: "Reports", tabBarIcon: icon("assignment") }} />
    <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: icon("settings") }} />
  </Tabs>;
}
