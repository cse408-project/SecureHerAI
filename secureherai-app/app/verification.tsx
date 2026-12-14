import { useRefreshOnFocus } from "../components/useRefreshOnFocus";
import { useCallback, useRef, useState } from "react";
import { AppState, Image, Platform, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Action, PageTitle, Panel, SafetyScreen, SafetySwitch, styles } from "../components/SafetyUI";
import { FieldResults, VerificationBadges, type Fields, type Verification } from "../components/Verification";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import media, { mediaForm } from "../services/media";

type Applicant = { version: string; fullName: string; email: string; status: string };
type Check = { image: string; number: string; birth: string; fields: Fields; version: string };

export default function VerificationScreen() {
  const { user } = useAuth();
  const { review } = useLocalSearchParams<{ review?: string }>();
  const admin = review === "1" && user?.role === "ADMIN";
  const [mine, setMine] = useState<Verification>();
  const [queue, setQueue] = useState<Applicant[]>([]);
  const [check, setCheck] = useState<Check>();
  const [cloud, setCloud] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);

  const refresh = useRefreshOnFocus(useCallback((reload) => {
    const clear = () => {
      generation.current++;
      setCheck(undefined);
      setQueue([]);
      setMine(undefined);
      setCloud(false);
      setConfirmed(false);
    };
    clear();
    const current = generation.current;
    setError("");
    setBusy(true);
    const request = admin ? api.request<Applicant[]>("/admin/identities").then(rows => {
      if (current === generation.current) setQueue(rows);
    }) : api.request<Verification>("/user/verification").then(value => {
      if (current === generation.current) setMine(value);
    });
    void request.catch(() => {
      if (current === generation.current) setError("Unable to load verification status.");
    }).finally(() => { if (current === generation.current) setBusy(false); });
    const sub = AppState.addEventListener("change", state => {
      if (!admin) return;
      if (state === "active") reload();
      else clear();
    });
    return () => { sub.remove(); clear(); };
  }, [admin]));

  async function run(task: () => Promise<void>, reloadAfter = true) {
    if (busy) return;
    const current = generation.current;
    setError("");
    setBusy(true);
    try {
      await task();
      if (current === generation.current && reloadAfter) refresh();
    } catch (cause) {
      if (current === generation.current) {
        setCheck(undefined);
        setConfirmed(false);
        setError(cause instanceof Error ? cause.message : "Unable to complete review. Refresh and retry.");
      }
    } finally { if (current === generation.current) setBusy(false); }
  }

  async function submit(camera: boolean) {
    const current = generation.current;
    const selected = await (camera ? media.takePhotoWithCamera() : media.pickImageFromGallery());
    if (!selected.success) {
      if (!selected.canceled) throw new Error("Could not select a photo.");
      return;
    }
    const body = await mediaForm(selected.assets[0]);
    if (cloud && mine?.cloudScan) body.append("consent", "true");
    if (generation.current === current) await api.request("/user/verification", { method: "POST", body });
  }

  function inspect(version: string) {
    const current = generation.current;
    setConfirmed(false);
    setCheck(undefined);
    void run(async () => {
      const data = await api.request<Check>("/admin/identities/" + version + "/check", { method: "POST", timeoutMs: 40000 });
      if (generation.current === current) setCheck({ ...data, version });
    }, false);
  }

  function decide(version: string, status: string) {
    void run(async () => {
      await api.request("/admin/identities/" + version, { method: "PUT", body: JSON.stringify({ status, detailsConfirmed: confirmed }) });
    });
  }

  return <SafetyScreen>
    <PageTitle title={admin ? "Review identities" : "Identity verification"}
      description={admin ? "Check the saved details against the card before approval." : "Optional identity review is separate from email confirmation and professional credentials."}
      action={<Action title={admin ? "Admin dashboard" : "Settings"} icon="arrow-back" onPress={() => router.dismissTo(admin ? "/admin" : "/(tabs)/settings")} />} />
    <View style={styles.row}><Action title="Refresh status" icon="refresh" disabled={busy} onPress={refresh} /></View>
    {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    {busy && <Text style={styles.body} accessibilityLiveRegion="polite">Processing request...</Text>}
    {!admin && mine && <Panel style={{ maxWidth: 740 }}>
      <VerificationBadges {...mine} />
      {mine.status === "PENDING" || mine.identityVerified ? <>
        <Text style={styles.body}>{mine.identityVerified ? "Your NID details were checked. Changing your name, birth date or NID removes this badge." :
          "An administrator will review your submission. The image expires after seven days."}</Text>
        <View style={styles.row}><Action title={mine.identityVerified ? "Remove identity badge" : "Withdraw request"} disabled={busy}
          onPress={() => { void run(async () => { await api.request("/user/verification", { method: "DELETE" }); }); }} /></View>
      </> : <>
        {mine.status !== "NONE" && <Text style={styles.body}>Last review · {mine.status.toLowerCase()}. Check your details before submitting again.</Text>}
        <Text style={styles.heading}>Request an NID review</Text>
        <Text style={styles.body}>Use the name and birth date on your NID. Save the number in Emergency profile. Then submit a clear JPEG or PNG up to 6 MB.</Text>
        <Text style={styles.body}>Your encrypted photo is available to administrators for comparison with your saved details. It is removed on a decision, withdrawal or expiry after seven days. Responders cannot see this photo.</Text>
        {!mine.ready ? <View style={styles.row}>
          <Action title="Edit profile in Settings" onPress={() => router.dismissTo("/(tabs)/settings")} />
          <Action title="Emergency profile" onPress={() => router.push("/emergency-profile")} />
        </View> : <>
          {mine.cloudScan && <View style={styles.row}>
            <SafetySwitch accessibilityLabel="Use Gemini for NID comparison" value={cloud} onValueChange={setCloud} disabled={busy} />
            <Text style={[styles.body, { flex: 1 }]}>Send this photo to Google Gemini for automatic field comparison. Unclear results go to manual review.</Text>
          </View>}
          <View style={styles.row}>
            <SafetySwitch accessibilityLabel="Consent to NID review" value={confirmed} onValueChange={setConfirmed} disabled={busy} />
            <Text style={[styles.body, { flex: 1 }]}>I agree to share this photo for identity review.</Text>
          </View>
          <View style={styles.row}>
            <Action title="Choose and submit photo" primary icon="upload-file" disabled={!confirmed || busy} onPress={() => { void run(() => submit(false)); }} />
            {Platform.OS === "android" && <Action title="Take and submit photo" disabled={!confirmed || busy} onPress={() => { void run(() => submit(true)); }} />}
          </View>
        </>}
      </>}
    </Panel>}
    {admin && !queue.length && !busy && !error && <Text style={styles.body}>No identities to review.</Text>}
    {admin && queue.map(item => <Panel key={item.version} style={{ maxWidth: 820 }}>
      <Text style={styles.heading}>{item.fullName}</Text>
      <Text style={styles.body}>{item.email}</Text>
      {item.status === "APPROVED" ? <>
        <VerificationBadges identityVerified />
        <View style={styles.row}><Action title="Revoke verification" disabled={busy} onPress={() => decide(item.version, "REVOKED")} /></View>
      </> : check?.version === item.version ? <>
        <Image accessibilityLabel="Submitted NID" source={{ uri: check.image }} resizeMode="contain" style={{ width: "100%", height: 360 }} />
        <Text style={styles.label}>Saved birth date · {check.birth}</Text>
        <Text style={styles.label}>Saved NID · {check.number}</Text>
        <FieldResults fields={check.fields} />
        <View style={styles.row}>
          <SafetySwitch accessibilityLabel="NID details match" value={confirmed} onValueChange={setConfirmed} disabled={busy} />
          <Text style={[styles.body, { flex: 1 }]}>The name, birth date and number match the submitted card.</Text>
        </View>
        <View style={styles.row}>
          <Action title="Approve identity" primary disabled={busy || !confirmed} onPress={() => decide(item.version, "APPROVED")} />
          <Action title="Decline" disabled={busy} onPress={() => decide(item.version, "DECLINED")} />
          <Action title="Close" disabled={busy} onPress={() => setCheck(undefined)} />
        </View>
      </> : <View style={styles.row}><Action title="Review NID" disabled={busy} onPress={() => inspect(item.version)} /></View>}
    </Panel>)}
  </SafetyScreen>;
}
