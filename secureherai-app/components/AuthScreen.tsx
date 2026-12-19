import { Pressable, ScrollView, Text, View, SafeAreaView } from "../display/Primitives";
import { DisplayControls } from "../display/Preferences";
import { router } from "expo-router";
import type { PropsWithChildren } from "react";
import { LinearGradient } from "expo-linear-gradient";
import { Image, StyleSheet } from "react-native";
import { palette, styles, useDesktopWeb } from "./SafetyUI";

export default function AuthScreen({ title, description, children }: PropsWithChildren<{ title: string; description?: string }>) {
  const desktop = useDesktopWeb();
  return <SafeAreaView style={auth.screen}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[auth.scroll, desktop && auth.desktopScroll]}>
      <View style={auth.frame}>
        <View style={auth.column}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <Pressable accessibilityRole="link" accessibilityLabel="SecureHerAI home" onPress={() => router.dismissTo("/(auth)")} style={auth.brand}>
            <Image source={require("../assets/images/secureherai_logo.png")} style={auth.mark} resizeMode="contain" />
            <Text copy style={auth.wordmark}>SecureHerAI</Text>
          </Pressable>
          <DisplayControls />
          </View>
          <View style={auth.form}>
            <View style={auth.intro}>
              <Text copy accessibilityRole="header" aria-level={1} style={[styles.title, desktop && styles.desktopTitle]}>{title}</Text>
              {description ? <Text copy style={styles.body}>{description}</Text> : null}
            </View>
            {children}
          </View>
        </View>
        {desktop ? <View style={auth.art}>
          <Image accessible={false} resizeMode="cover" source={require("../assets/images/dhaka-illustration.jpg")} style={{ position: "absolute", width: "100%", height: "100%" }} />
          <LinearGradient colors={["transparent", "#160b29ef"]} locations={[0.35, 1]} style={auth.artCaption}>
            <Text copy style={auth.artTitle}>Safety tools for Bangladesh</Text>
            <Text copy style={auth.artBody}>Send SOS alerts, reach trusted contacts, and manage incident reports.</Text>
          </LinearGradient>
        </View> : null}
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const auth = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.paper },
  scroll: { flexGrow: 1, padding: 24 },
  desktopScroll: { padding: 28 },
  frame: { flex: 1, flexDirection: "row", width: "100%", maxWidth: 1440, alignSelf: "center", gap: 32 },
  column: { flex: 1, minWidth: 0 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  mark: { width: 40, height: 40 },
  wordmark: { color: palette.ink, fontSize: 22, letterSpacing: -0.6, fontWeight: "800" },
  form: { flexGrow: 1, justifyContent: "center", width: "100%", maxWidth: 410, alignSelf: "center", paddingVertical: 34, gap: 16 },
  intro: { gap: 8, marginBottom: 8 },
  art: { flex: 1, minHeight: 580, borderRadius: 16, overflow: "hidden", backgroundColor: palette.dark },
  artCaption: { flex: 1, justifyContent: "flex-end", gap: 10, padding: 38 },
  artTitle: { fontSize: 34, lineHeight: 40, letterSpacing: -1, fontWeight: "800", color: palette.paper },
  artBody: { fontSize: 16, lineHeight: 24, color: "#f4eafb", maxWidth: 355 },
});
