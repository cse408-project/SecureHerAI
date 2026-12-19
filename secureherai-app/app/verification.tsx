import { Text, View } from "../display/Primitives";
import GeneratedFlag from "../components/GeneratedFlag";
import { useRefreshOnFocus } from "../components/useRefreshOnFocus";
import { useCallback, useRef, useState } from "react";
import { AppState, Image } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Action, PageTitle, Panel, SafetyScreen, SafetySwitch, styles } from "../components/SafetyUI";
import { FieldResults, VerificationBadges, type Fields } from "../components/Verification";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

type Applicant = { generated?: boolean; version: string; fullName: string; email: string; status: string };
type Check = { image: string; number: string; birth: string; fields: Fields; version: string };

export default function VerificationScreen() {
  const { user } = useAuth();
  const { review } = useLocalSearchParams<{ review?: string }>();
  if (review !== "1" || user?.role !== "ADMIN") return <Redirect href="/(tabs)/settings" />;
  return <ReviewQueue />;
}

function ReviewQueue() {
  const [queue, setQueue] = useState<Applicant[]>([]);
  const [approved, setApproved] = useState(false);
  const visible = queue.filter(item => (item.status === "APPROVED") === approved);
  const [check, setCheck] = useState<Check>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);

  const refresh = useRefreshOnFocus(useCallback((reload) => {
    const clear = () => {
      generation.current++;
      setCheck(undefined);
      setQueue([]);
      setConfirmed(false);
    };
    clear();
    const current = generation.current;
    setError("");
    setBusy(true);
    const request = api.request<Applicant[]>("/admin/identities").then(rows => {
      if (current === generation.current) setQueue(rows);
    });
    void request.catch(() => {
      if (current === generation.current) setError("Unable to load verification status.");
    }).finally(() => { if (current === generation.current) setBusy(false); });
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") reload();
      else clear();
    });
    return () => { sub.remove(); clear(); };
  }, []));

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
    <PageTitle title="Review identities" description="Check the saved details against the card before approval."
      action={<Action title="Admin dashboard" icon="arrow-back" onPress={() => router.dismissTo("/admin")} />} />
    <View style={styles.row}>
      <Action title="Pending NID checks" selected={!approved} disabled={busy} onPress={() => setApproved(false)} />
      <Action title="Verified identities" selected={approved} disabled={busy} onPress={() => {
        setApproved(true);
        setCheck(undefined);
        setConfirmed(false);
      }} />
      <Action title="Refresh status" icon="refresh" disabled={busy} onPress={refresh} />
    </View>
    {!!(error) && <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    {busy && <Text copy style={styles.body} accessibilityLiveRegion="polite">Processing request...</Text>}
    {!visible.length && !busy && !error && <Text copy style={styles.body}>{approved ? "No verified identities yet." : "No identities to review."}</Text>}
    {visible.map(item => <Panel key={item.version} style={{ maxWidth: 820 }}>
      <Text style={styles.heading}>{item.fullName}</Text>
      {item.generated && <GeneratedFlag />}
        <Text style={styles.body}>{item.email}</Text>
      {item.status === "APPROVED" ? <>
        <VerificationBadges identityVerified />
        <View style={styles.row}><Action title="Revoke verification" disabled={busy} onPress={() => decide(item.version, "REVOKED")} /></View>
      </> : check?.version === item.version ? <>
        <Image accessibilityLabel="Submitted NID" source={{ uri: check.image }} resizeMode="contain" style={{ width: "100%", height: 360 }} />
        <Text copy style={styles.label}>Saved birth date · {check.birth}</Text>
        <Text copy style={styles.label}>Saved NID · {check.number}</Text>
        <FieldResults fields={check.fields} />
        <View style={styles.row}>
          <SafetySwitch accessibilityLabel="NID details match" value={confirmed} onValueChange={setConfirmed} disabled={busy} />
          <Text copy style={[styles.body, { flex: 1 }]}>The name, birth date and number match the submitted card.</Text>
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
