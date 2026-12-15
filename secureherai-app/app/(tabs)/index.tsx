import { Pressable, Text, View, MaterialIcons } from "../../display/Primitives";
import { demo } from "../../services/demo";
import CancelSos from "../../components/CancelSos";
import { AccountRole } from "../../components/AccountRole";
import { AssignedTeam } from "../../components/Verification";
import SafetySetup from "../../components/SafetySetup";
import { emergencyNumber } from "../../constants/emergency";
import LiveLocation from "../../components/LiveLocation";
import TripCard from "../../components/TripCard";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, Share, StyleSheet } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as Crypto from "expo-crypto";
import * as Clipboard from "expo-clipboard";
import { File } from "expo-file-system";
import * as Location from "expo-location";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import api from "../../services/api";
import { getDevicePosition } from "../../services/deviceLocation";
import { prepareSosLocation } from "../../services/sosLocation";
import { deviceSosState, reconcileDeviceSos, sendManualSos, sosTextFromPhone, stopWebSosRetry, type ManualSosResult } from "../../services/deviceSos";
import { websocketService } from "../../services/websocketService";
import { useAuth } from "../../context/AuthContext";
import { Action, IconTile, PageTitle, Panel, SafetyScreen, palette, styles, useDesktopWeb, type SafetyIcon } from "../../components/SafetyUI";

type Point = { latitude: number; longitude: number };
type Alert = {
  id: string;
  status: string;
  latitude?: number;
  longitude?: number;
  triggeredAt?: string;
};

function locationLink(point: Point) {
  return `https://www.openstreetmap.org/?mlat=${point.latitude}&mlon=${point.longitude}#map=16/${point.latitude}/${point.longitude}`;
}

function messageFrom(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function Home() {
  const { user } = useAuth();
  const { openSos } = useLocalSearchParams<{ openSos?: string }>();
  const desktop = useDesktopWeb();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [active, setActive] = useState<Alert | null>(null);
  const [alertStatusKnown, setAlertStatusKnown] = useState(false);
  const [locationStatus, setLocationStatus] = useState<{ alertId: string; text: string } | null>(null);
  const [localSos, setLocalSos] = useState<Awaited<ReturnType<typeof deviceSosState>>>(null);
  const [confirming, confirm] = useState(false);
  const [voice, setVoice] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [practiceResult, setPracticeResult] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [listening, setListening] = useState(false);
  const [locationAllowed, setLocationAllowed] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const attempt = useRef<string | null>(null);
  const inFlight = useRef(false);
  const recordingRef = useRef(false);
  const armed = useRef<string | null>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const upload = useRef<AbortController | null>(null);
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

  const stopRecording = useCallback(async () => {
    if (!recordingRef.current) return null;
    recordingRef.current = false;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    try { await recorder.stop(); } finally { setRecording(false); }
    return recorder.uri;
  }, [recorder]);

  const clearClip = (uri: string) => {
    try {
      if (Platform.OS === "web") URL.revokeObjectURL(uri);
      else new File(uri).delete();
    } catch {
      // The OS may already have removed the temporary recording.
    }
  };

  const disarmVoice = useCallback(() => {
    const requestId = armed.current;
    armed.current = null;
    if (requestId) void api.request<void>(`/sos/voice-arming/${requestId}`, { method: "DELETE" }).catch(() => {});
  }, []);

  const cancelVoice = useCallback(() => {
    generation.current += 1;
    setListening(false);
    upload.current?.abort();
    disarmVoice();
    void stopRecording().then((uri) => { if (uri) clearClip(uri); }).catch(() => setRecording(false));
  }, [disarmVoice, stopRecording]);

  const stopLocation = useCallback(() => {
    locationCapture.current?.stop();
    locationCapture.current = null;
    locationUpload.current?.abort();
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
    void api.request<{ settings: { sosKeyword: string } }>("/settings")
      .then(({ settings }) => setPhrase(settings.sosKeyword)).catch(() => {});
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
        attempt.current = null;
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
      cancelVoice();
    };
  }, [refresh, cancelVoice, user?.userId]));

  useFocusEffect(useCallback(() => {
    if (openSos !== "1") return;
    confirm(true);
    setVoice(false);
    router.setParams({ openSos: undefined });
  }, [openSos]));

  useEffect(() => {
    if (Platform.OS !== "web" || !active?.id || localSos || !attempt.current || inFlight.current) return;
    attempt.current = null;
    confirm(false);
    setError("");
  }, [active?.id, localSos]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") { cancelVoice(); stopLocation(); }
      else void Location.getForegroundPermissionsAsync().then(permission => setLocationAllowed(permission.granted)).catch(() => setLocationAllowed(false));
    });
    return () => { subscription.remove(); stopLocation(); };
  }, [cancelVoice, stopLocation]);

  async function enableSosLocation() {
    setError("");
    setLocationLoading(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setLocationAllowed(false);
        setError("Location is unavailable. You can still send SOS.");
        return;
      }
      stopLocation();
      locationCapture.current = prepareSosLocation();
      setLocationAllowed(true);
      setError("");
    } catch {
      setError("Location is unavailable. You can still send SOS.");
    } finally {
      setLocationLoading(false);
    }
  }

  async function addLocation() {
    setError("");
    setLocationLoading(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("Location access was declined. You can still send SOS.");
      const recent = await Location.getLastKnownPositionAsync({ maxAge: 30000, requiredAccuracy: 250 });
      let locationTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const location = recent ?? await Promise.race([
          getDevicePosition(),
          new Promise<never>((_, reject) => {
            locationTimer = setTimeout(() => reject(new Error("Location timed out. You can still send SOS.")), 5000);
          }),
        ]);
        const coordinates = { latitude: location.coords.latitude, longitude: location.coords.longitude };
        return coordinates;
      } finally {
        clearTimeout(locationTimer);
      }
    } catch (cause) {
      setError(messageFrom(cause, "Location is unavailable. You can still send SOS."));
      return null;
    } finally {
      setLocationLoading(false);
    }
  }

  async function sendManual(recordEvidence = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    const requestId = attempt.current ?? Crypto.randomUUID();
    attempt.current = requestId;
    setBusy(true);
    setError("");
    const capture = locationCapture.current ??= prepareSosLocation();
    try {
      const result = await sendManualSos(user ?? null, requestId, capture.cached());
      await handleResult(result, capture);
      if (recordEvidence && result.success && result.alertId && AppState.currentState === "active") {
        router.push({ pathname: "/sos-evidence", params: { id: result.alertId, record: "1" } });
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
    setVoice(false);
    attempt.current = null;
    setStatus("SOS recorded. Open Alerts for response updates.");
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

  async function recognize(requestId: string | null, started: number, deadline: number) {
    let uri: string | null = null;
    let retry = false;
    if (!recordingRef.current || generation.current !== started) return;
    inFlight.current = true;
    setBusy(true);
    try {
      uri = await stopRecording();
      if (!uri || generation.current !== started) return;
      const form = new FormData();
      if (Platform.OS === "web") {
        const audio = await fetch(uri).then((response) => response.blob());
        form.append("audio", audio, "sos.webm");
      } else {
        const audio = { uri, name: "sos.m4a", type: "audio/mp4" };
        form.append("audio", audio as unknown as Blob);
      }
      if (requestId) form.append("requestId", requestId);
      const capture = requestId ? (locationCapture.current ??= prepareSosLocation()) : null;
      const point = capture?.cached();
      if (point) {
        form.append("latitude", String(point.latitude));
        form.append("longitude", String(point.longitude));
        form.append("observedAt", point.observedAt);
        form.append("accuracyMeters", String(point.accuracyMeters));
      }
      if (generation.current !== started) return;
      upload.current = new AbortController();
      const options = { method: "POST", body: form, signal: upload.current.signal };
      if (requestId) {
        attempt.current = requestId;
        const result = await api.request<ManualSosResult>("/sos/voice-command", options);
        if (generation.current === started) {
          retry = !result.success && deadline - Date.now() >= 2000;
          if (!result.success) attempt.current = null;
          if (!retry) await handleResult(result, capture);
        }
      } else {
        const result = await api.request<{ recognized: boolean }>("/sos/voice-practice", options);
        if (generation.current === started) setPracticeResult(result.recognized
          ? "Phrase recognized in this practice clip."
          : "Phrase missed. Try again closer to the microphone or use manual SOS.");
      }
    } catch (cause) {
      if (generation.current === started) setError(messageFrom(cause, "Voice SOS failed. Use manual SOS."));
    } finally {
      if (uri) clearClip(uri);
      upload.current = null;
      if (!retry) {
        disarmVoice();
        setListening(false);
        inFlight.current = false;
        setBusy(false);
      }
    }
    if (retry) {
      try {
        await recordClip(requestId, started, deadline);
      } catch (cause) {
        disarmVoice();
        if (generation.current === started) setError(messageFrom(cause, "Listening could not continue. Use manual SOS."));
        setListening(false);
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  async function recordClip(requestId: string | null, started: number, deadline: number) {
    if (started !== generation.current) return;
    await recorder.prepareToRecordAsync();
    if (started !== generation.current) {
      await recorder.stop().catch(() => {});
      if (recorder.uri) clearClip(recorder.uri);
      return;
    }
    recorder.record();
    recordingRef.current = true;
    setRecording(true);
    timer.current = setTimeout(() => { void recognize(requestId, started, deadline); }, Math.min(5000, Math.max(0, deadline - Date.now())));
  }

  async function listen(practice = false) {
    if (inFlight.current || recordingRef.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setPracticeResult("");
    setVoice(true);
    confirm(false);
    const started = generation.current;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (started !== generation.current) return;
      if (!permission.granted) throw new Error("Microphone access was declined. Use manual SOS.");
      const requestId = practice ? null : Crypto.randomUUID();
      if (requestId) {
        locationCapture.current ??= prepareSosLocation();
        const controller = new AbortController();
        upload.current = controller;
        armed.current = requestId;
        setListening(true);
        await api.request<void>(`/sos/voice-arming/${requestId}`, { method: "POST", signal: controller.signal });
        upload.current = null;
        if (started !== generation.current) return;
      }
      setListening(true);
      await recordClip(requestId, started, Date.now() + (practice ? 5000 : 30000));
    } catch (cause) {
      disarmVoice();
      if (started === generation.current) setError(messageFrom(cause, "Could not start recording."));
      setListening(false);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function callEmergency() {
    try {
      await Linking.openURL(`tel:${emergencyNumber}`);
    } catch {
      setError(`Dial ${emergencyNumber} from a phone.`);
    }
  }

  async function shareLocation() {
    const coordinates = await addLocation();
    if (!coordinates) return;
    const text = `My location: ${locationLink(coordinates)}`;
    try {
      if (Platform.OS === "web") {
        if (navigator.share) await navigator.share({ text });
        else if (navigator.clipboard) {
          await navigator.clipboard.writeText(text);
          setStatus("Location link copied.");
        } else setStatus(text);
      } else {
        await Share.share({ message: text });
      }
    } catch (cause) {
      if (!(cause instanceof Error) || cause.name !== "AbortError") setError("Could not open sharing.");
    }
  }

  const guide = !active && !localSos && !confirming && !listening && user ? <SafetySetup /> : null;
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
          <IconTile icon="emergency" danger />
          <Text copy style={[home.alertState, !active && { color: palette.muted }]}>
            {active ? (active.status === "ACTIVE" ? "Responder assigned" : "Waiting for response") : alertStatusKnown ? "No active SOS" : "Alert status unconfirmed"}
          </Text>
        </View>
        <Text copy accessibilityRole="header" aria-level={2} style={home.emergencyTitle}>{active ? "Your SOS alert" : confirming ? "Confirm your SOS" : "Emergency SOS"}</Text>
        {active ? <>
          <Text copy style={styles.body}>{active.status === "ACTIVE" ? "A responder accepted your alert." : "Alert recorded. Waiting for a responder."}</Text>
          <Text copy accessibilityLiveRegion="polite" style={styles.body}>
            {active.latitude != null && active.longitude != null ? "Location attached" :
              locationStatus?.alertId === active.id ? locationStatus.text : "Location unavailable"}
          </Text>
          {active.status === "ACTIVE" && <AssignedTeam alertId={active.id} />}
          <LiveLocation key={"location-" + active.id} alertId={active.id} />
          <Action title="Capture or view evidence" icon="attach-file"
            onPress={() => router.push({ pathname: "/sos-evidence", params: { id: active.id } })} />
          <Action title="Request more responders" icon="group-add" disabled={busy} onPress={() => {
            setBusy(true);
            setError("");
            void api.request<{ message: string }>(`/sos/alerts/${active.id}/poke`, { method: "POST" })
              .then(result => setStatus(result.message))
              .catch(cause => setError(messageFrom(cause, "Could not request more responders.")))
              .finally(() => setBusy(false));
          }} />
          <Action title="View alert history" icon="history" onPress={() => router.push({ pathname: "/(tabs)/sos", params: { view: "alerts" } })} primary />
          <Action disabled={demo} title={`Call ${emergencyNumber}`} icon="call" onPress={() => { void callEmergency(); }} />
          <CancelSos key={"cancel-" + active.id} disabled={busy} onConfirm={() => {
            setBusy(true);
            void api.cancelAlert(active.id).then((result) => {
              if (!result.success) throw new Error(result.message ?? "The alert could not be cancelled.");
              stopLocation();
              setActive(null);
              setStatus("SOS cancelled.");
            }).catch((cause) => setError(messageFrom(cause, "Cancellation failed."))).finally(() => setBusy(false));
          }} />
        </> : <>
          <Text copy style={styles.body}>{confirming
            ? "Send now to alert your trusted contacts and available responders. Recording is optional."
            : "Alert your trusted contacts and available responders. You’ll confirm before sending."}</Text>
          <View style={[styles.row, home.cardActions]}>
            {confirming ? <>
              <Action title={busy ? "Sending SOS..." : attempt.current ? "Retry SOS" : "Send SOS now"} disabled={busy}
                onPress={() => { void sendManual(); }} style={home.send} variant="danger" icon="emergency" />
              <Action title="Send SOS and record audio" icon="mic-none" disabled={busy}
                onPress={() => { void sendManual(true); }} />
              <Action title="Back" disabled={busy} onPress={() => { confirm(false); attempt.current = null; stopLocation(); }} />
            </> : <Action title="Send SOS" style={home.send} disabled={busy && !listening} onPress={() => {
              if (listening) cancelVoice();
              stopLocation();
              locationCapture.current = prepareSosLocation();
              confirm(true);
              setVoice(false);
            }} variant="danger" icon="emergency" />}
            <Action disabled={demo} title={`Call ${emergencyNumber}`} icon="call" onPress={() => { void callEmergency(); }} />
            {!!(confirming && error) && <Action title="Copy SOS message" icon="content-copy" onPress={() => {
              void Clipboard.setStringAsync(sosTextFromPhone).then(() => setStatus("SOS message copied."))
                .catch(() => setError("Could not copy the SOS message."));
            }} />}
          </View>
          <View style={home.location}>
            <MaterialIcons name={locationAllowed ? "location-on" : "location-off"} size={19} color={palette.muted} />
            <Text copy style={[home.detail, { flexGrow: 1, flexBasis: 146 }]}>{locationAllowed ? "SOS includes your location when available." : "You can send an SOS without location."}</Text>
            {!locationAllowed && <Action title="Enable SOS location" variant="quiet" disabled={locationLoading} onPress={() => { void enableSosLocation(); }} />}
          </View>
        </>}
        {status ? <Text copy accessibilityLiveRegion="polite" selectable style={styles.body}>{status}</Text> : null}
        {localSos && <>
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {localSos.expired ? "The saved SOS has expired." : Platform.OS === "web"
              ? "SOS queued in this browser tab for up to five minutes. Keep the tab open while reconnecting."
              : "SOS saved on this phone for up to five minutes while reconnecting."}
            {localSos.sent > 0 ? ` SMS sent from phone to ${localSos.sent} contact(s).` : ""}
            {localSos.unconfirmed > 0 ? ` SMS delivery unconfirmed for ${localSos.unconfirmed} contact(s).` : ""}
          </Text>
          {Platform.OS === "web" && user && !localSos.expired && <Action title="Stop retrying SOS" disabled={busy} onPress={() => {
            stopWebSosRetry(user.userId);
            setLocalSos(null);
            setError("");
            attempt.current = null;
            confirm(false);
            stopLocation();
            setStatus("Automatic retry stopped. Check Alerts for any request that already reached SecureHerAI.");
          }} />}
        </>}
        {error && !voice ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
      </Panel>
      {!desktop && guide}
      <Panel style={[desktop && home.side, desktop && !!active && { alignSelf: "flex-start" }]}>
        <View style={styles.row}>
          <IconTile icon="mic-none" />
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Voice SOS</Text>
        </View>
        <Text copy style={styles.body}>{phrase ? `Say your phrase “${phrase}” after you start listening.` :
          "Say your saved SOS phrase after you start listening. You can edit it in Settings."}</Text>
        <Text copy style={styles.body}>Listening lasts up to 30 seconds on this screen. Practice checks your phrase without sending an alert.</Text>
        {listening ? <Text copy style={styles.label} accessibilityLiveRegion="polite">{recording ? "Listening now" : "Checking the last clip"}</Text> : null}
        <View style={[styles.row, desktop && { marginTop: "auto" }]}>
        <Action title={listening ? "Cancel listening" : "Start listening"}
          icon={listening ? "stop" : "mic"} primary style={home.listen}
          disabled={!listening && (Boolean(active) || busy)} onPress={() => {
            if (listening) {
              cancelVoice();
              stopLocation();
              return;
            }
            void listen();
          }} />
        <Action title="Practice phrase" style={home.listen} disabled={busy || listening} onPress={() => { void listen(true); }} />
        </View>
        {practiceResult && voice ? <Text copy accessibilityLiveRegion="polite" style={styles.body}>{practiceResult}</Text> : null}
        {error && voice ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
      </Panel>
    </View>
    {desktop && guide}
    <TripCard />
    <View style={home.shortcuts}>
      <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Quick actions</Text>
      <View style={home.shortcutGrid}>
        <Shortcut title="Share location" detail="Send a location link" icon="share" disabled={locationLoading} onPress={() => { void shareLocation(); }} />
        <Shortcut title="Trusted contacts" detail="Manage your safety contacts" icon="people-outline" onPress={() => router.push("/(tabs)/contacts")} />
        {user?.role === "USER" && <Shortcut title="Responder access" detail="Apply or check your application" icon="badge" onPress={() => router.push("/responder-access")} />}
        <Shortcut title="File a report" detail="Document an incident" icon="description" onPress={() => router.push("/reports/submit")} />
        <Shortcut title="Open safety map" detail="Find places and directions" icon="map" onPress={() => router.push("/(tabs)/map")} />
      </View>
    </View>
  </SafetyScreen>;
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
  main: { flex: 1.25, padding: 26, minWidth: 0 },
  side: { flex: 1, padding: 26, minWidth: 0 },
  emergency: { backgroundColor: palette.dangerPale, borderColor: palette.dangerLine },
  emergencyTitle: { fontSize: 26, lineHeight: 31, fontWeight: "800", color: palette.ink, letterSpacing: -0.65 },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  alertState: { color: palette.danger, fontWeight: "700", fontSize: 13, flexShrink: 1, textAlign: "right" },
  cardActions: { marginTop: 4 },
  send: { minHeight: 54, flexGrow: 1, flexBasis: 120 },
  location: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, borderTopWidth: 1, borderColor: palette.dangerLine, paddingTop: 12 },
  listen: { flexGrow: 1, flexBasis: 145 },
  shortcuts: { gap: 12 },
  shortcutGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  shortcut: { flexDirection: "row", alignItems: "center", flexGrow: 1, flexBasis: 220, minWidth: 0, padding: 14, gap: 12,
    borderRadius: 12, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.paper },
  shortcutText: { flex: 1, gap: 3, minWidth: 0 },
  detail: { color: palette.muted, fontSize: 13, lineHeight: 18 },
});
