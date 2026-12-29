import CaseSummary from "../../components/CaseSummary";
import SosPath from "../../components/SosPath";
import { Pressable, Text, View, MaterialIcons } from "../../display/Primitives";
import { useDisplay } from "../../display/Preferences";
import { useReducedMotion } from "../../components/Motion";
import { demo } from "../../services/demo";
import { useHandsFree } from "../../components/HandsFree";
import { useTrip } from "../../context/TripContext";
import { useCaseFiles } from "../../components/LinkedEvidence";
import EvidenceCapture from "../../components/EvidenceCapture";
import CancelSos from "../../components/CancelSos";
import { AccountRole } from "../../components/AccountRole";
import { AssignedTeam } from "../../components/Verification";
import SafetySetup from "../../components/SafetySetup";
import { emergencyNumber } from "../../constants/emergency";
import LiveLocation, { refreshLiveAlerts } from "../../components/LiveLocation";
import TripCard from "../../components/TripCard";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, AppState, Easing, Linking, Platform, StyleSheet } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as Crypto from "expo-crypto";
import * as Clipboard from "expo-clipboard";
import * as Location from "expo-location";
import api from "../../services/api";
import { prepareSosLocation } from "../../services/sosLocation";
import { deviceSosState, reconcileDeviceSos, sendManualSos, sosTextFromPhone, stopWebSosRetry, type ManualSosResult } from "../../services/deviceSos";
import { websocketService } from "../../services/websocketService";
import { useAuth } from "../../context/AuthContext";
import { Action, IconTile, PageTitle, Panel, SafetyScreen, palette, styles, useDesktopWeb, type SafetyIcon } from "../../components/SafetyUI";

import AlertReportAction from "../../components/AlertReportAction";

type Alert = {
  reportId?: string;
  id: string;
  status: string;
  latitude?: number;
  longitude?: number;
  triggeredAt?: string;
};

function messageFrom(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function Home() {
  const { user } = useAuth();
  const { openSos } = useLocalSearchParams<{ openSos?: string }>();
  const desktop = useDesktopWeb();
  const { watch } = useHandsFree();
  const { alertChanged } = useTrip();
  const [active, setActive] = useState<Alert | null>(null);
  const evidence = useCaseFiles(active?.id);
  const evidenceFull = evidence.files.filter(file => !file.reportId).length >= 2;
  const [alertStatusKnown, setAlertStatusKnown] = useState(false);
  const [locationStatus, setLocationStatus] = useState<{ alertId: string; text: string } | null>(null);
  const [localSos, setLocalSos] = useState<Awaited<ReturnType<typeof deviceSosState>>>(null);
  const [confirming, confirm] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [autoRecord, setAutoRecord] = useState<string>();
  const [locationAllowed, setLocationAllowed] = useState(false);
  const attempt = useRef<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const inFlight = useRef(false);
  const locationCapture = useRef<ReturnType<typeof prepareSosLocation> | null>(null);
  const locationUpload = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.request<{ alerts: Alert[] }>("/sos/alerts");
      const latest = result.alerts.filter((alert) => ["ACTIVE", "WAITING"].includes(alert.status))
        .sort((a, b) => (b.triggeredAt ?? "").localeCompare(a.triggeredAt ?? ""))[0];
      setActive(latest ?? null);
      setAlertStatusKnown(true);
    } catch {
      setAlertStatusKnown(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (watch.state === "sent") void refresh();
  }, [watch.state, refresh]));

  useEffect(() => {
    if (alertStatusKnown && active?.id) alertChanged(true);
  }, [active?.id, alertStatusKnown, alertChanged]);

  const stopLocation = useCallback(() => {
    locationCapture.current?.stop();
    locationCapture.current = null;
    locationUpload.current?.abort();
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
    const owner = user?.userId;
    let focused = true;
    void Location.getForegroundPermissionsAsync().then(permission => {
      if (focused) setLocationAllowed(permission.granted);
    }).catch(() => { if (focused) setLocationAllowed(false); });
    const checkDevice = async () => {
      if (!owner || (Platform.OS !== "android" && Platform.OS !== "web")) return;
      const result = await reconcileDeviceSos(owner, locationCapture.current?.cached()).catch(() => null);
      if (focused && result?.alertId) {
        setStatus("SOS recorded after reconnecting.");
        setError("");
        confirm(false);
        attempt.current = null; setRetrying(false);
        void refresh();
      }
      const local = await deviceSosState(owner).catch(() => null);
      if (focused) setLocalSos(local);
    };
    void checkDevice();
    let tick = 0;
    const unsubscribe = websocketService.addMessageListener(({ type }) => {
      if (type !== "VICTIM_LOCATION" && type !== "RESPONDER_LOCATION") void refresh();
    });
    const interval = setInterval(() => {
      void checkDevice();
      if (++tick % 3 === 0 || !websocketService.isConnected()) void refresh();
    }, 10000);
    const online = () => { void checkDevice(); };
    if (Platform.OS === "web") window.addEventListener("online", online);
    return () => {
      focused = false;
      clearInterval(interval);
      if (Platform.OS === "web") window.removeEventListener("online", online);
      unsubscribe();
    };
  }, [refresh, user?.userId]));

  useFocusEffect(useCallback(() => {
    if (openSos !== "1") return;
    confirm(true);
    router.setParams({ openSos: undefined });
  }, [openSos]));

  useEffect(() => {
    if (Platform.OS !== "web" || !active?.id || localSos || !attempt.current || inFlight.current) return;
    attempt.current = null; setRetrying(false);
    confirm(false);
    setError("");
  }, [active?.id, localSos]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") { stopLocation(); }
      else void Location.getForegroundPermissionsAsync().then(permission => setLocationAllowed(permission.granted)).catch(() => setLocationAllowed(false));
    });
    return () => { subscription.remove(); stopLocation(); };
  }, [stopLocation]);

  async function sendManual(recordEvidence = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    const requestId = attempt.current ?? Crypto.randomUUID();
    attempt.current = requestId;
    setRetrying(true);
    setBusy(true);
    setError("");
    const capture = locationCapture.current ??= prepareSosLocation();
    try {
      const result = await sendManualSos(user ?? null, requestId, capture.cached(), undefined, undefined, capture.result);
      await handleResult(result, capture);
      if (recordEvidence && result.success && result.alertId && AppState.currentState === "active") {
        setAutoRecord(result.alertId);
      }
    } catch (cause) {
      const local = user ? await deviceSosState(user.userId).catch(() => null) : null;
      setLocalSos(local);
      setError(local?.expired ? `The saved SOS expired. Confirm a new alert or call ${emergencyNumber}.` :
        local ? `SecureHerAI has not confirmed your alert. You can retry or call ${emergencyNumber}.` :
        messageFrom(cause, `Could not confirm your alert. You can retry or call ${emergencyNumber}.`));
      void refresh();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function handleResult(result: ManualSosResult, capture: ReturnType<typeof prepareSosLocation> | null) {
    if (!result.success || !result.alertId) {
      setError(result.message ?? "SOS was not created.");
      return;
    }
    const alertId = result.alertId;
    setActive({ id: alertId, status: result.status ?? "WAITING", latitude: result.latitude, longitude: result.longitude });
    setLocalSos(null);
    confirm(false);
    attempt.current = null; setRetrying(false);
    setStatus(result.message === "SOS recorded. Trigger audio could not be saved." ? result.message : "SOS recorded. Open Alerts for response updates.");
    if (result.latitude == null && result.longitude == null && capture && capture === locationCapture.current) {
      setLocationStatus({ alertId, text: "Location pending" });
      void capture.result.then(async (point) => {
        if (capture !== locationCapture.current) return;
        if (!point) {
          setLocationStatus({ alertId, text: "Location unavailable" });
          return;
        }
        const controller = new AbortController();
        locationUpload.current = controller;
        try {
          const { attached } = await api.request<{ attached: boolean }>(`/sos/alerts/${alertId}/initial-location`, {
            method: "PUT", body: JSON.stringify(point), signal: controller.signal,
          });
          if (!controller.signal.aborted) {
            setLocationStatus({ alertId, text: attached ? "Location attached" : "Location unavailable" });
            if (attached) void refresh();
          }
        } catch {
          if (!controller.signal.aborted) setLocationStatus({ alertId, text: "Location upload unconfirmed" });
        } finally {
          if (locationUpload.current === controller) locationUpload.current = null;
        }
      });
    }
    await refresh();
  }

  async function callEmergency() {
    try {
      await Linking.openURL(`tel:${emergencyNumber}`);
    } catch {
      setError(`Dial ${emergencyNumber} from a phone.`);
    }
  }

  const guide = !active && !localSos && !confirming && user ? <SafetySetup /> : null;
  return <SafetyScreen>
    <PageTitle title="Safety overview" description={user?.fullName ? `Welcome, ${user.fullName.trim().split(/\s+/)[0]}.` : undefined}
      action={user && user.role !== "USER" ? <View style={styles.row}>
        <AccountRole role={user.role} />
        {user.role === "ADMIN" && <Action title="Admin dashboard" primary icon="admin-panel-settings" onPress={() => router.push("/admin")} />}
        {user.role === "RESPONDER" && <Action title="Responder inbox" primary icon="badge"
          onPress={() => router.push({ pathname:"/(tabs)/sos",params:{view:"response"} })} />}
      </View> : undefined} />
    <View style={[home.grid, desktop && home.desktopGrid]}>
      <Panel style={[home.emergency, desktop && home.main]}>
        <View style={home.cardTop}>
          <View style={home.cardHeading}>
            <MaterialIcons aria-hidden name="emergency" size={23} color={palette.danger} />
            <Text copy accessibilityRole="header" aria-level={2} style={[styles.heading, home.cardTitle]}>{active ? "Your SOS alert" : confirming ? "Confirm your SOS" : "Emergency SOS"}</Text>
          </View>
          <Text copy style={[home.alertState, !active && { color: palette.muted }]}>
            {active ? (active.status === "ACTIVE" ? "Responder assigned" : "Waiting for response") : alertStatusKnown ? "No active SOS" : "Alert status unconfirmed"}
          </Text>
        </View>
        {active ? <>
          <CaseSummary item={active} status="SOS" name={user?.fullName} />
          <Text copy accessibilityLiveRegion="polite" style={styles.body}>
            {active.latitude != null && active.longitude != null ? "Location attached" :
              locationStatus?.alertId === active.id ? locationStatus.text : "Location unavailable"}
          </Text>
          {active.status === "ACTIVE" && <AssignedTeam alertId={active.id} />}
          <LiveLocation key={"location-" + active.id} alertId={active.id} />
          <SosPath key={"path-" + active.id} id={active.id} active />
          {active.status === "ACTIVE" && <Action title="Directions to responder" icon="directions"
            onPress={() => router.push({ pathname: "/navigation", params: { alertId: active.id } })} />}
          <View style={{ gap: 10, backgroundColor: palette.paper, padding: 14, borderRadius: 12 }}>
            <Text copy style={styles.label}>SOS evidence</Text>
            <EvidenceCapture key={active.id} target={{ alertId: active.id }} startAudio={autoRecord === active.id} disabled={evidenceFull} onSaved={evidence.load}
              onPendingChange={pending => { if (pending && autoRecord) setAutoRecord(undefined); }} />
            {evidenceFull && <Text copy style={styles.body}>Both attachment slots are full.</Text>}
            <Action title="Manage evidence" icon="attach-file"
              onPress={() => router.push({ pathname: "/sos-evidence", params: { id: active.id } })} />
          </View>
          <Action title="Request more responders" icon="group-add" disabled={busy} onPress={() => {
            setBusy(true);
            setError("");
            void api.request<{ message: string }>(`/sos/alerts/${active.id}/poke`, { method: "POST" })
              .then(result => setStatus(result.message))
              .catch(cause => setError(messageFrom(cause, "Could not request more responders.")))
              .finally(() => setBusy(false));
          }} />
          <AlertReportAction alert={active} primary />
          <Action disabled={demo} title={`Call ${emergencyNumber}`} icon="call" onPress={() => { void callEmergency(); }} />
          <CancelSos key={"cancel-" + active.id} disabled={busy} onConfirm={() => {
            setBusy(true);
            void api.cancelAlert(active.id).then((result) => {
              if (!result.success) throw new Error(result.message ?? "The alert could not be cancelled.");
              stopLocation();
              refreshLiveAlerts();
              setActive(null);
              setStatus("SOS cancelled.");
            }).catch((cause) => setError(messageFrom(cause, "Cancellation failed."))).finally(() => setBusy(false));
          }} />
        </> : <>
          <Text copy style={[styles.body, styles.center, home.prompt]}>{confirming
            ? "Sending SOS shares your live location during the alert when permission is available."
            : "Alert your trusted contacts and available responders. You’ll confirm before sending."}</Text>
          <SosButton confirming={confirming} retrying={retrying} busy={busy} onPress={() => {
            if (confirming) { void sendManual(); return; }
            stopLocation();
            locationCapture.current = prepareSosLocation();
            confirm(true);
          }} />
          <View style={[styles.row, home.cardActions]}>
            {confirming ? <>
              <Action title="Send SOS and record audio" icon="mic-none" disabled={busy}
                onPress={() => { void sendManual(true); }} />
              <Action title="Back" disabled={busy} onPress={() => { confirm(false); attempt.current = null; setRetrying(false); stopLocation(); }} />
            </> : null}
            <Action disabled={demo} title={`Call ${emergencyNumber}`} icon="call" onPress={() => { void callEmergency(); }} />
            {!!(confirming && error) && <Action title="Copy SOS message" icon="content-copy" onPress={() => {
              void Clipboard.setStringAsync(sosTextFromPhone).then(() => setStatus("SOS message copied."))
                .catch(() => setError("Could not copy the SOS message."));
            }} />}
          </View>
          <View style={home.location}>
            <MaterialIcons aria-hidden name={locationAllowed ? "location-on" : "location-off"} size={18} color={palette.muted} />
            <Text copy style={[home.detail, styles.center, home.locationLabel]}>{locationAllowed ? "Live location starts with SOS." : "Allow location access when prompted. SOS works without it."}</Text>
          </View>
        </>}
        {status ? <Text copy accessibilityLiveRegion="polite" selectable style={styles.body}>{status}</Text> : null}
        {localSos && <>
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {localSos.expired ? "The saved SOS has expired." : localSos.motion
              ? "Motion SOS pending. Retrying online for up to 24 hours." : Platform.OS === "web"
              ? localSos.voice ? "Voice SOS pending. Retrying online for up to 24 hours." : "SOS queued in this browser tab for up to five minutes. Keep the tab open while reconnecting."
              : "SOS saved on this phone for up to five minutes while reconnecting."}
            {localSos.sent > 0 ? ` SMS sent from phone to ${localSos.sent} contact(s).` : ""}
            {localSos.unconfirmed > 0 ? ` SMS delivery unconfirmed for ${localSos.unconfirmed} contact(s).` : ""}
          </Text>
          {Platform.OS === "web" && user && !localSos.expired && <Action title="Stop retrying SOS" disabled={busy} onPress={() => {
            stopWebSosRetry(user.userId);
            setLocalSos(null);
            setError("");
            attempt.current = null; setRetrying(false);
            confirm(false);
            stopLocation();
            setStatus("Automatic retry stopped. Check Alerts for any request that already reached SecureHerAI.");
          }} />}
        </>}
        {error ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
      </Panel>
      <View style={desktop && home.side}>
        <TripCard stretch={desktop && !active} />
      </View>
    </View>
    {guide}
    <View style={home.shortcuts}>
      <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Quick actions</Text>
      <View style={home.shortcutGrid}>
        <Shortcut title="Trusted contacts" detail="Manage your safety contacts" icon="people-outline" onPress={() => router.push("/(tabs)/contacts")} />
        {user?.role === "USER" && <Shortcut title="Responder access" detail="Apply or check your application" icon="badge" onPress={() => router.push("/responder-access")} />}
        <Shortcut title="File a report" detail="Document an incident" icon="description" onPress={() => router.push("/reports/submit")} />
        <Shortcut title="Open safety map" detail="Find places and directions" icon="map" onPress={() => router.push("/(tabs)/map")} />
      </View>
    </View>
  </SafetyScreen>;
}

function SosButton({ confirming, retrying, busy, onPress }: {
  confirming: boolean; retrying: boolean; busy: boolean; onPress: () => void;
}) {
  const { bn } = useDisplay();
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const label = !confirming ? "Send SOS" : busy ? "Sending SOS..." : retrying ? "Retry SOS" : "Send SOS now";

  useFocusEffect(useCallback(() => {
    if (reduced || confirming || busy) return;
    const breathe = (toValue: number) => Animated.timing(scale, {
      toValue, duration: 1100, easing: Easing.inOut(Easing.sin),
      useNativeDriver: Platform.OS !== "web", isInteraction: false,
    });
    const pulse = Animated.loop(Animated.sequence([breathe(1.055), breathe(1)]));
    pulse.start();
    return () => { pulse.stop(); scale.setValue(1); };
  }, [scale, reduced, confirming, busy]));

  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled: busy }}
    disabled={busy} onPress={onPress} style={home.send}>
    {({ pressed }) => (
      <Animated.View style={[home.disc, { transform: [{ scale }] }]}>
        <View style={[home.ring, pressed && styles.pressed]}>
          <View style={home.face}>
            {confirming ? <>
              {busy ? <ActivityIndicator color={palette.paper} /> :
                <MaterialIcons aria-hidden name="send" size={30} color={palette.paper} />}
              <Text copy style={home.confirmLabel}>{label}</Text>
            </> : <>
              {!bn && <Text style={home.verb}>Send</Text>}
              <Text style={home.sos}>SOS</Text>
              {bn && <Text style={home.verb}>পাঠান</Text>}
            </>}
          </View>
        </View>
      </Animated.View>
    )}
  </Pressable>;
}

function Shortcut({ title, detail, icon, onPress, disabled }: {
  title: string; detail: string; icon: SafetyIcon; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail} accessibilityState={{ disabled }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [home.shortcut, pressed && styles.pressed, disabled && styles.disabled]}>
    <IconTile icon={icon} />
    <View style={home.shortcutText}>
      <Text copy style={styles.label}>{title}</Text>
      <Text copy style={home.detail}>{detail}</Text>
    </View>
    <MaterialIcons name="chevron-right" color={palette.muted} size={18} />
  </Pressable>;
}

const home = StyleSheet.create({
  grid: { gap: 16 },
  desktopGrid: { flexDirection: "row", alignItems: "stretch" },
  main: { flex: 1.25, minWidth: 0 },
  side: { flex: 1, minWidth: 0 },
  emergency: { backgroundColor: palette.dangerPale, borderColor: palette.dangerLine },
  cardTop: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  cardHeading: { flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "100%" },
  cardTitle: { flexShrink: 1 },
  alertState: { color: palette.danger, fontWeight: "700", fontSize: 13, flexShrink: 1, marginLeft: "auto", textAlign: "right" },
  prompt: { maxWidth: 395, alignSelf: "center" },
  cardActions: { justifyContent: "center" },
  send: { width: 208, maxWidth: "100%", aspectRatio: 1, alignSelf: "center", borderRadius: 104, padding: 7 },
  disc: { flex: 1 },
  ring: { flex: 1, borderRadius: 100, padding: 9, backgroundColor: palette.dangerTile, borderWidth: 1, borderColor: palette.dangerLine },
  face: { flex: 1, borderRadius: 92, backgroundColor: palette.danger, justifyContent: "center", alignItems: "center", paddingHorizontal: 12 },
  sos: { color: palette.paper, fontSize: 48, fontWeight: "900", lineHeight: 54, letterSpacing: 1, textAlign: "center" },
  verb: { color: palette.paper, fontSize: 18, lineHeight: 23, fontWeight: "700", textAlign: "center" },
  confirmLabel: { color: palette.paper, fontSize: 18, lineHeight: 23, fontWeight: "800", textAlign: "center", marginTop: 6 },
  location: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, borderTopWidth: 1, borderColor: palette.dangerLine, paddingTop: 12 },
  locationLabel: { flexShrink: 1 },
  shortcuts: { gap: 12 },
  shortcutGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  shortcut: { flexDirection: "row", alignItems: "center", flexGrow: 1, flexBasis: 220, minWidth: 0, padding: 14, gap: 12,
    borderRadius: 12, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.paper },
  shortcutText: { flex: 1, gap: 3, minWidth: 0 },
  detail: { color: palette.muted, fontSize: 13, lineHeight: 18 },
});
