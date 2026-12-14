import { Stack } from "expo-router";
import { useDesktopWeb } from "../../components/SafetyUI";

export default function ReportsLayout() {
  const desktop = useDesktopWeb();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: "slide_from_right",
      }}
    >
      <Stack.Screen
        name="submit"
        options={{
          title: "File an incident report",
          presentation: desktop ? "card" : "modal",
          animation: "slide_from_bottom",
        }}
      />
      <Stack.Screen
        name="details"
        options={{
          title: "Incident report",
          animation: "slide_from_right",
        }}
      />
      <Stack.Screen
        name="evidence"
        options={{
          title: "Add evidence",
          presentation: desktop ? "card" : "modal",
          animation: "slide_from_bottom",
        }}
      />
    </Stack>
  );
}
