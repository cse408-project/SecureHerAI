import "react-native-get-random-values";
import { DisplayProvider, useDisplay } from "../display/Preferences";
import { demo } from "../services/demo";
import DemoPanel from "../components/DemoPanel";
import { Stack } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { AlertProvider } from "../context/AlertContext";
import { NotificationProvider } from "../context/NotificationContext";
import { TripProvider } from "../context/TripContext";
import { SafetyBanner } from "../components/TripCard";
import { LiveLocationProvider } from "../components/LiveLocation";
import { HandsFreeProvider } from "../components/HandsFree";
import WorkspaceFrame from "../components/WorkspaceFrame";


function Routes() {
  const { colors: palette } = useDisplay();
  const { user, isLoading } = useAuth();
  if (isLoading) return <View style={{ flex: 1, justifyContent: "center", backgroundColor: palette.background }}><ActivityIndicator color={palette.accent} /></View>;

  return (
    <WorkspaceFrame><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.background } }}>
      <Stack.Protected guard={Boolean(user)}>
        <Stack.Screen name="(tabs)" />
        <Stack.Protected guard={user?.role === "ADMIN"}>
          <Stack.Screen name="admin" />
          <Stack.Screen name="directory" />
          <Stack.Screen name="verification" />
        </Stack.Protected>
        <Stack.Screen name="reports" />
        <Stack.Screen name="places" />
        <Stack.Screen name="navigation" />
        <Stack.Screen name="responder-access" />
        <Stack.Screen name="sos-evidence" />
        <Stack.Screen name="trusted-sos" />
        <Stack.Protected guard={user?.role === "RESPONDER"}>
          <Stack.Screen name="emergency-profile" />
        </Stack.Protected>
        <Stack.Screen name="archive" />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Screen name="index" />
      <Stack.Screen name="trusted-alert" />
      <Stack.Screen name="emergency" />
    </Stack></WorkspaceFrame>
  );
}

export default function RootLayout() {
  return <DisplayProvider><AuthProvider><AlertProvider><NotificationProvider><HandsFreeProvider><TripProvider><LiveLocationProvider>
    <SafetyBanner />
    {demo ? <DemoPanel><Routes /></DemoPanel> : <Routes />}
  </LiveLocationProvider></TripProvider></HandsFreeProvider></NotificationProvider></AlertProvider></AuthProvider></DisplayProvider>;
}
