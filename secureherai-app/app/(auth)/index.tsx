import { Pressable, ScrollView, Text, View, MaterialIcons, SafeAreaView } from "../../display/Primitives";
import { DisplayControls } from "../../display/Preferences";
import { useRef, useState, type ComponentRef } from "react";
import { Image, Linking, StyleSheet, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Action, palette, useDesktopWeb } from "../../components/SafetyUI";

const steps = [
  { icon: "people-outline", title: "Choose your contacts", body: "Add the people you want to reach in an emergency and save important places like home." },
  { icon: "map", title: "Plan your trip", body: "Check recent incident reports on the map. Start Going outside to get area updates along the way." },
  { icon: "notifications-active", title: "Send an SOS", body: "Alert your trusted contacts and nearby responders. With permission, your location goes with the alert." },
] as const;

const guide = [
  ["How do I prepare for an emergency?", "Save Home and at least one trusted contact. Allow location access if you want SOS to include your position. In Overview, use Practice to test your voice phrase without sending an alert."],
  ["When does Voice SOS listen?", "Choose Start listening on Overview to arm it for up to 30 seconds on that screen. Noise or a quiet voice can prevent a match. You can always use the manual SOS button."],
  ["How do I know someone is helping?", "Recorded means the app saved your alert. Check delivery updates in Alerts. A responder has accepted only when you see an assignment. SOS does not call emergency services."],
  ["What do the map colors mean?", "Pins show approximate locations from public community reports. Density shows where pins overlap. Green, yellow and red show lower, elevated and high reported activity over 90 days. Unshaded areas have too little data. Green is no guarantee of safety."],
  ["How do I get trip alerts?", "On the safety map, open Trip alerts and choose Going outside. You can also start from Overview. Allow location access. Keep the page visible on web. Choose I’m safe to end the trip. An active SOS stays open until you end it separately."],
  ["Where are my notifications?", "Open the bell at the top of any signed-in screen. Nearby SOS notices show an approximate area and disappear when they expire. Open Alerts for your own SOS history."],
  ["Where does district history come from?", "District history uses external news and research only. The 2020–2024 summaries come from Mendeley Data. From 2025, we check The Daily Star monthly for articles naming each district. These counts describe coverage and never affect live warnings."],
  ["Who sees my reports?", "Administrators can review all reports. Private limits access to you, administrators and responders who accepted your linked SOS. You can expand access to all approved responders or everyone signed in. Avoid identifying details in public descriptions and attachments."],
];

const team = [
  ["Ahmmad Nur Swapnil", "AN-SWAPNIL", "an-swapnil"],
  ["Ekramul Haque Amin", "Amin-2005022", "ekramul-haque-amin22"],
  ["Most. Sonia Khatun", "Arimotokika", "arimotokika"],
];

function ExternalLink({ label, url, person }: { label: string; url: string; person?: string }) {
  return <Pressable accessibilityRole="link" accessibilityLabel={person ? person + " on " + label : label}
    onPress={() => void Linking.openURL(url)} style={s.external}>
    <Ionicons aria-hidden name={label === "LinkedIn" ? "logo-linkedin" : "logo-github"} size={18} color={palette.accent} />
    <Text copy style={s.link}>{label}</Text>
  </Pressable>;
}

export default function Welcome() {
  const [open, setOpen] = useState<number>();
  const desktop = useDesktopWeb();
  const { width, height } = useWindowDimensions();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const sections = useRef({ steps: 0, responders: 0, guide: 0 });
  const go = (key: keyof typeof sections.current) => scroll.current?.scrollTo({ y: sections.current[key] });
  const register = () => router.push("/(auth)/register");
  const signIn = () => router.push("/(auth)/login");
  const size = desktop ? Math.min(70, width * 0.05) : Math.min(46, width * 0.102);

  return <SafeAreaView style={s.page}>
    <ScrollView ref={scroll}>
      <View style={[s.wrap, s.header]}>
        <View style={s.brand}>
          <Image source={require("../../assets/images/secureherai_logo.png")} resizeMode="contain" style={s.logo} />
          <Text copy style={s.wordmark}>SecureHerAI</Text>
        </View>
        <View style={[s.nav, width < 425 && { flexGrow: 1, justifyContent: "space-between" }]}>
          {desktop && <>
            <Action title="How it works" variant="quiet" onPress={() => go("steps")} />
            <Action title="Quick guide" variant="quiet" onPress={() => go("guide")} />
            <Action title="For responders" variant="quiet" onPress={() => go("responders")} />
          </>}
          <DisplayControls />
          <Action title="Sign in" primary onPress={signIn} />
        </View>
      </View>
      <View style={s.hero}>
        <View style={desktop ? s.city : { height: Math.max(180, Math.min(340, height * 0.34)), marginBottom: -36 }}>
          <Image source={require("../../assets/images/dhaka-illustration.jpg")} style={s.image}
            accessible={false} resizeMode="cover" />
          <LinearGradient style={StyleSheet.absoluteFill}
            start={{ x: 0, y: 0 }} end={desktop ? { x: 1, y: 0 } : { x: 0, y: 1 }}
            colors={desktop ? [palette.dark, "#21113fc9", "#21113f00"] : ["#21113f00", "#21113f26", palette.dark]}
            locations={desktop ? [0, 0.17, 0.58] : [0, 0.58, 1]} />
        </View>
        <View style={[s.wrap, desktop ? s.wideHero : s.smallHero]}>
          <View style={[s.copy, desktop && { width: "60%" }]}>
            <View style={s.kicker}>
              <MaterialIcons name="location-on" color="#ff94b2" size={18} />
              <Text copy style={s.eyebrow}>PERSONAL SAFETY IN BANGLADESH</Text>
            </View>
            <Text copy accessibilityRole="header" aria-level={1} style={[s.title, { fontSize: size, lineHeight: Math.round(size * 1.1) }]}>
              Your safety circle,{"\n"}<Text copy style={s.highlight}>wherever you go.</Text>
            </Text>
            <Text copy style={[s.intro, desktop && { fontSize: 20, lineHeight: 30 }]}>
              Keep trusted people close, check your route and reach out for help with a single SOS.
            </Text>
            <View style={[s.actions, desktop && { flexDirection: "row" }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Create an account" onPress={register}
                style={({ pressed }) => [s.cta, pressed && { opacity: 0.85 }]}>
                <Text copy style={s.ctaText}>Create an account</Text>
                <MaterialIcons name="arrow-forward" size={21} color={palette.dark} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="How it works" onPress={() => go("steps")} style={s.explore}>
                <Text copy style={s.exploreText}>How it works</Text>
                <MaterialIcons aria-hidden name="arrow-downward" size={18} color={palette.paper} />
              </Pressable>
            </View>
          </View>
        </View>
      </View>
      <View onLayout={e => { sections.current.steps = e.nativeEvent.layout.y; }} style={[s.wrap, s.details]}>
        <Text copy accessibilityRole="header" aria-level={2} style={s.heading}>How it works</Text>
        <View style={[s.steps, desktop && { flexDirection: "row" }]}>
          {steps.map(step => <View key={step.title} style={[s.step, desktop && { flex: 1 }]}>
            <View style={s.tile}><MaterialIcons name={step.icon} color={palette.accent} size={24} /></View>
            <View style={s.stepCopy}>
              <Text copy style={s.stepTitle}>{step.title}</Text>
              <Text copy style={s.body}>{step.body}</Text>
            </View>
          </View>)}
        </View>
      </View>
      <View onLayout={e => { sections.current.responders = e.nativeEvent.layout.y; }} style={s.band}>
        <View style={[s.wrap, s.responders, desktop && { flexDirection: "row", alignItems: "center" }]}>
          <View style={[s.stepCopy, desktop && { flex: 1 }]}>
            <Text copy accessibilityRole="header" aria-level={2} style={s.heading}>For responders</Text>
            <Text copy style={s.body}>Work in emergency services? Create an account, then apply for responder access in Settings. Once approved, you can set your duty status and respond to nearby requests.</Text>
          </View>
          <Action title="Sign in to your account" icon="arrow-forward" primary onPress={signIn} />
        </View>
      </View>
      <View onLayout={e => { sections.current.guide = e.nativeEvent.layout.y; }} style={[s.wrap, s.details]}>
        <Text copy accessibilityRole="header" aria-level={2} style={s.heading}>Quick guide</Text>
        <View>{guide.map(([question, answer], index) => <View key={question} style={s.question}>
          <Pressable accessibilityRole="button" accessibilityLabel={question} accessibilityState={{ expanded: open===index }}
            style={s.toggle} onPress={() => setOpen(open===index ? undefined : index)}>
            <Text copy style={[s.stepTitle,{flex:1}]}>{question}</Text>
            <MaterialIcons aria-hidden name={open===index ? "remove" : "add"} size={22} color={palette.accent} />
          </Pressable>
          {open===index && <Text copy style={[s.body,{maxWidth:780,paddingBottom:18}]}>{answer}</Text>}
        </View>)}</View>
      </View>
      <View style={s.band}>
        <View style={[s.wrap,s.details]}>
          <View style={s.teamHeader}>
            <Text copy accessibilityRole="header" aria-level={2} style={s.heading}>Contributors</Text>
            <ExternalLink label="Project on GitHub" url="https://github.com/Arimotokika/SecureHerAI" />
          </View>
          <View style={[s.steps,desktop && {flexDirection:"row"}]}>{team.map(([name,github,linkedin],i) =>
            <View key={github} style={desktop && {flex:1}}>
              <View style={s.nameRow}>
                <Text style={s.stepTitle}>{name}</Text>
                {i===0 && <Text copy style={s.lead}>Lead</Text>}
              </View>
              <View style={s.nav}>
                <ExternalLink label="GitHub" person={name} url={"https://github.com/"+github} />
                <ExternalLink label="LinkedIn" person={name} url={"https://www.linkedin.com/in/"+linkedin} />
              </View>
            </View>)}</View>
        </View>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  question: { borderBottomWidth: 1, borderColor: palette.line },
  toggle: { flexDirection: "row", gap: 12, alignItems: "center", paddingVertical: 17 },
  teamHeader: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" },
  nameRow: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  lead: { color: palette.accent, backgroundColor: palette.pale, fontWeight: "700", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 },
  external: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  link: { color: palette.accent, fontWeight: "700", fontSize: 15 },
  page: { flex: 1, backgroundColor: palette.paper },
  wrap: { width: "100%", maxWidth: 1248, paddingHorizontal: 22, alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14, flexWrap: "wrap", gap: 8 },
  brand: { flexDirection: "row", gap: 7, alignItems: "center" },
  logo: { width: 36, height: 36 },
  wordmark: { fontSize: 20, fontWeight: "900", letterSpacing: -0.7, color: palette.ink },
  nav: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  hero: { backgroundColor: palette.dark, overflow: "hidden" },
  city: { position: "absolute", right: 0, top: 0, bottom: 0, width: "64%" },
  image: { width: "100%", height: "100%" },
  wideHero: { paddingVertical: 84 },
  smallHero: { paddingBottom: 26, maxWidth: 600 },
  copy: { gap: 18 },
  kicker: { flexDirection: "row", alignItems: "center", gap: 6 },
  eyebrow: { fontWeight: "700", fontSize: 11, letterSpacing: 1.35, flexShrink: 1, color: "#f4dced" },
  title: { color: palette.paper, fontWeight: "800", letterSpacing: -1.5 },
  highlight: { color: "#ff9cba" },
  intro: { maxWidth: 480, fontSize: 17, lineHeight: 25, color: "#eee7fa" },
  actions: { marginTop: 8, gap: 10 },
  cta: { backgroundColor: "#faf8ff", paddingHorizontal: 22, minHeight: 54, borderRadius: 12, flexDirection: "row", gap: 14, justifyContent: "center", alignItems: "center" },
  ctaText: { color: palette.dark, fontWeight: "800", fontSize: 16, flexShrink: 1 },
  explore: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16, minHeight: 44 },
  exploreText: { color: palette.paper, fontWeight: "600", fontSize: 16 },
  details: { paddingVertical: 42, gap: 26 },
  heading: { color: palette.ink, fontWeight: "800", fontSize: 28, letterSpacing: -0.7 },
  steps: { gap: 28 },
  step: { flexDirection: "row", gap: 14 },
  tile: { width: 46, height: 46, borderRadius: 14, backgroundColor: palette.pale, alignItems: "center", justifyContent: "center" },
  stepCopy: { flexShrink: 1, gap: 7, maxWidth: 760 },
  stepTitle: { fontWeight: "700", fontSize: 18, color: palette.ink },
  body: { fontSize: 16, lineHeight: 24, color: palette.muted },
  band: { backgroundColor: palette.background },
  responders: { paddingVertical: 36, justifyContent: "space-between", gap: 24 },
});
