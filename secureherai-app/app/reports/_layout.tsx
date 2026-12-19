import { Stack } from "expo-router";

export default function ReportsLayout() {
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
          animation: "slide_from_bottom",
        }}
      />
    </Stack>
  );
}
