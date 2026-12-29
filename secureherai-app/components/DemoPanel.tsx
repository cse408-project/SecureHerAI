import { Pressable, ScrollView, Text, View } from "../display/Primitives";
import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { router } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { useTrip } from "../context/TripContext";
import api from "../services/api";
import { actors, moveTo, stops } from "../services/demo";
import { Action, palette, styles } from "./SafetyUI";

export default function DemoPanel({ children }: React.PropsWithChildren) {
  const { user, isLoading, setToken, logout } = useAuth();
  const trip = useTrip();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stop, setStop] = useState(2);
  const [auto, setAuto] = useState(false);

  async function enter(id: number) {
    setBusy(true);
    setError("");
    try {
      const result = await api.request<{token:string}>("/demo/login/" + id, { method:"POST" });
      if (!result.token) throw new Error();
      await setToken(result.token);
      setOpen(false);
      router.replace("/(tabs)");
    } catch {
      setError("Could not open this scenario. Check that the demo server is running.");
    } finally { setBusy(false); }
  }

  async function automate(enabled: boolean) {
    await api.request("/simulation/auto/" + enabled, {method:"PUT"});
    setAuto(enabled);
  }

  async function switchUser() {
    setBusy(true);
    try {
      if (trip.trip) await trip.stop();
      if (auto) await automate(false);
      await logout();
      moveTo(2);
      setStop(2);
      setOpen(false);
    } catch { setError("Could not close this session. Try again."); }
    finally { setBusy(false); }
  }

  if (isLoading) return <View style={{ flex:1 }}>{children}</View>;
  return <View style={local.root}>
    <Pressable accessibilityRole="button" disabled={!user} onPress={() => setOpen(!open)}
      style={local.bar} accessibilityState={{ expanded:open }}>
      <Text copy style={local.barText}>Demo mode · Fictional data</Text>
      {!!user && <Text copy style={local.barText}>{open ? "Close" : "Controls"}</Text>}
    </Pressable>
    {(!user || open) && <ScrollView style={local.overlay} contentContainerStyle={local.content}>
      <View style={local.panel}>
        <Text copy style={local.kicker}>SECUREHERAI   /   BANGLADESH</Text>
        <Text copy style={local.title}>{user ? "Scenario controls" : "Choose a role"}</Text>
        <Text copy style={styles.body}>All incidents, routes and people are simulated. Calls and external delivery are disabled. Use sample files only.</Text>
        {!user ? <>
          <Text copy style={styles.label}>Open a separate tab for each participant.</Text>
          <View style={styles.row}>
            {actors.map(([id, role]) => <Action key={id} title={role} disabled={busy}
              primary={id === 1} onPress={() => void enter(id)} />)}
          </View>
          <Text copy style={styles.body}>Start as the student. Open Police in a second tab to accept an SOS, or Admin to review training credentials.</Text>
        </> : <>
          <Text style={styles.label}>{user.fullName} · Simulated GPS</Text>
          <Text copy style={styles.body}>Start Safety Mode, then select a stop. These stops demonstrate Dhaka. Select See all on the safety map to explore all 64 districts.</Text>
          <View style={styles.row}>
            {stops.map((name,index) => <Action key={name} selected={index===stop} title={name}
              onPress={() => { moveTo(index); setStop(index); setOpen(false); }} />)}
          </View>
          <View style={styles.row}>
            <Action title={trip.trip ? "Stop Safety Mode" : "Start Safety Mode"} disabled={trip.pending}
              onPress={() => { void (trip.trip ? trip.stop() : trip.start(30)); }} />
            {user.role === "USER" && <Action title={auto ? "Stop automatic response" : "Automate SOS response"}
              selected={auto} onPress={() => void automate(!auto).catch(() => setError("Could not change the response setting."))} />}
          </View>
          <Text copy style={styles.body}>The practice phrase is “help me”. Automatic response lets an invited responder accept and finish your practice SOS. Leave it off for a second participant.</Text>
          <View style={styles.row}>
            <Action title="Return to app" primary onPress={() => setOpen(false)} />
            <Action title="Switch role" onPress={() => void switchUser()} disabled={busy} />
          </View>
        </>}
        {!!error && <Text copy style={{color:palette.danger}}>{error}</Text>}
      </View>
    </ScrollView>}
    <View style={{flex:1, display:user && !open ? "flex" : "none"}}>{children}</View>
  </View>;
}

const local = StyleSheet.create({
  root:{ flex:1, backgroundColor:palette.background },
  bar:{ flexDirection:"row", justifyContent:"space-between", alignItems:"center", paddingHorizontal:16,
    minHeight:44, backgroundColor:palette.dark, gap:6 },
  barText:{ color:palette.paper, fontWeight:"700", fontSize:13 },
  overlay:{flex:1},
  content:{flexGrow:1, alignItems:"center", justifyContent:"center", padding:18},
  panel:{width:"100%", maxWidth:690, borderRadius:22, borderWidth:1, borderColor:palette.line,
    padding:24, gap:18, backgroundColor:palette.paper},
  kicker:{fontSize:12,fontWeight:"800",letterSpacing:1.5,color:palette.accent},
  title:{fontSize:32,lineHeight:38,fontWeight:"900",color:palette.ink},
});
