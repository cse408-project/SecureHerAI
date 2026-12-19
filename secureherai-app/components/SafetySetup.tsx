import DetectorSettings from "./DetectorSettings";
import { useHandsFree } from "./HandsFree";
import { digits } from "../display/bangla";
import { useDisplay } from "../display/Preferences";
import { Text, View, MaterialIcons } from "../display/Primitives";
import { useCallback, useState } from "react";
import * as Location from "expo-location";
import { router } from "expo-router";
import api from "../services/api";
import { demo } from "../services/demo";
import { directSmsSetup } from "../services/deviceSos";
import { androidSmsRelayStatus } from "../services/androidSmsRelay";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import { readiness, type Setup } from "../utils/readiness";
import { useRefreshOnFocus } from "./useRefreshOnFocus";
import SmsFallbackReminder from "./SmsFallbackReminder";
import { ConfirmedStatus } from "./Verification";
import { Action, Panel, palette, styles } from "./SafetyUI";

export type { Setup } from "../utils/readiness";

const titles = ["Your details", "Emergency contacts and profile", "Safety features"];

export default function SafetySetup({ summary = false }: { summary?: boolean }) {
  const { bn } = useDisplay();
  const { watch } = useHandsFree();
  const { user } = useAuth();
  const { backgroundReady } = useNotifications();
  const [setup, setSetup] = useState<Setup>();
  const [phoneReady, setPhoneReady] = useState(false);
  const [location, setLocation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const refresh = useRefreshOnFocus(useCallback(() => {
    let active = true;
    setFailed(false);
    setMessage("");
    void api.request<Setup>("/user/safety-setup").then(async data => {
      if (!active) return;
      setSetup(data);
      setPhoneReady(false);
      if (!demo && data.textsEnabled && data.hasTextRecipient) {
        const [sim, relay] = await Promise.all([
          directSmsSetup().catch(() => undefined), androidSmsRelayStatus().catch(() => undefined),
        ]);
        if (active) setPhoneReady(!!((sim?.simReady && sim.savedRecipients) ||
          (relay?.available && relay.phone && !relay.thisPhone)));
      }
    }).catch(() => { if (active) setFailed(true); });
    if (!summary && !demo) {
      void Location.getForegroundPermissionsAsync().then(result => {
        if (active) setLocation(result.granted);
      }).catch(() => { if (active) setLocation(false); });
    }
    return () => { active = false; };
  }, [summary]));

  if (failed) return <View style={styles.row}>
    <Text copy style={styles.body}>Safety setup unavailable.</Text>
    <Action title="Retry setup" onPress={refresh} />
  </View>;
  if (!setup) return null;
  const { steps, count, total, percent, next } = readiness({ ...setup, voiceConfigured: watch.trained || demo }, backgroundReady, phoneReady, demo);
  const step = setup.step || 0;
  const complete = count === total;
  if (complete && !summary && !step) return null;
  if (complete && summary) return <ConfirmedStatus label="Safety setup complete" />;

  async function changeStep(value: number) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await api.request("/user/safety-setup", { method: "PUT", body: JSON.stringify({ step: value }) });
      setSetup(previous => previous && { ...previous, step: value });
      if (summary) router.push("/(tabs)");
    } catch {
      setMessage("Couldn’t save this step. Try again when connected.");
    } finally { setBusy(false); }
  }

  function openSettings(edit: string) {
    router.push({ pathname: "/(tabs)/settings", params: { edit, fromSetup: "1" } });
  }

  async function allowLocation() {
    try {
      const result = await Location.requestForegroundPermissionsAsync();
      setLocation(result.granted);
      setMessage(result.granted ? "" : "You can allow location in your device or browser settings.");
    } catch { setMessage("Location access is unavailable on this device."); }
  }

  const expanded = !summary && step > 0 && step <= 3;
  return <>
  <Panel>
    <View style={styles.row}>
      <View style={{ flex: 1, minWidth: 190, gap: 6 }}>
        <View style={styles.row}>
          <Text copy accessibilityRole="header" style={styles.heading}>Safety readiness</Text>
          <Text style={[styles.label, { color: palette.accent }]}>{bn ? digits(`${percent}% · ${total}টির মধ্যে ${count}টি`) : `${percent}% · ${count} of ${total}`}</Text>
        </View>
        <View accessibilityRole="progressbar" accessibilityLabel="Safety setup" aria-valuemin={0} aria-valuemax={total} aria-valuenow={count}
          style={{ height: 6, backgroundColor: palette.pale, borderRadius: 4 }}>
          <View style={{ height: 6, borderRadius: 4, width: `${percent}%`, backgroundColor: complete ? palette.verified : palette.accent }} />
        </View>
      </View>
      {expanded ? <Action title="Skip for now" variant="quiet" disabled={busy} onPress={() => void changeStep(0)} />
        : <Action title="Continue setup" icon="arrow-forward" disabled={busy} onPress={() => void changeStep(step || next || 1)} />}
    </View>
    {expanded && <>
      <Text copy accessibilityLiveRegion="polite" style={styles.label}>{bn ? digits(`ধাপ ${step}/3`) : `Step ${step} of 3`} · {titles[step - 1]}</Text>
      <View style={styles.row}>
        {steps[step - 1].map(item => item.done ? <ConfirmedStatus key={item.label} label={item.label} /> :
          <View key={item.label} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <MaterialIcons name="radio-button-unchecked" size={18} color={palette.muted} />
            <Text copy style={styles.body}>{item.label}</Text>
          </View>)}
      </View>
      {step === 1 && <>
        <Text copy style={styles.body}>Add a callback number and choose Home. Assigned responders can see your details during an SOS.
          {!user?.profilePicture ? " A recent photo helps them recognize you." : ""}</Text>
        <View style={styles.row}>
          <Action title="Edit personal details" icon="person" onPress={() => openSettings("profile")} />
          <Action title={setup.homeId ? "Saved places" : "Choose Home"} icon="home"
            onPress={() => router.push({ pathname: "/places/manage", params: { fromSetup: "1" } })} />
        </View>
      </>}
      {step === 2 && <>
        <Text copy style={styles.body}>Choose someone you trust. Review your profile even if you leave medical details and National ID blank.</Text>
        <View style={styles.row}>
          <Action title={setup.hasContact ? "Manage contacts" : "Add trusted contact"} icon="people"
            onPress={() => router.push({ pathname: "/(tabs)/contacts", params: { fromSetup: "1" } })} />
          <Action title="Review medical details" icon="medical-services" onPress={() => openSettings("medical")} />
          <Action title="National ID (optional)" icon="badge" onPress={() => openSettings("nid")} />
        </View>
      </>}
      {step === 3 && <>
        <Text copy style={styles.body}>Confirm SOS to send an alert. Use Cancel SOS on Overview to stop it. Automatic triggers are optional.</Text>
        <View style={styles.row}>
          {!demo && <Action title="Notifications and texts" icon="notifications" onPress={() => openSettings("delivery")} />}
          {!demo && (location ? <ConfirmedStatus label="Location allowed" /> :
            <Action title="Allow location" icon="place" onPress={() => void allowLocation()} />)}
        </View>
        {!demo && <DetectorSettings />}
        {demo && <Text copy style={styles.body}>This simulation skips device notification and SIM checks.</Text>}
      </>}
      <View style={styles.row}>
        {step > 1 && <Action title="Previous" disabled={busy} onPress={() => void changeStep(step - 1)} />}
        <Action title={step === 3 ? "Finish setup" : "Next step"} icon={step === 3 ? "done" : "arrow-forward"}
          primary disabled={busy} onPress={() => void changeStep(step === 3 ? 0 : step + 1)} />
        <Text copy style={[styles.body, { flexShrink: 1 }]}>You can use SOS at any time.</Text>
      </View>
    </>}
    {!!message && <Text copy style={styles.error} accessibilityLiveRegion="polite">{message}</Text>}
  </Panel>
  {!summary && !expanded && !demo && !phoneReady && <SmsFallbackReminder owner={user?.userId} />}
  </>;
}
