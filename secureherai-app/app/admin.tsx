import CaseSummary, { type CaseInfo } from "../components/CaseSummary";
import { Text, View } from "../display/Primitives";
import { useRefreshOnFocus } from "../components/useRefreshOnFocus";
import { useCallback, useState } from "react";
import { router, type Href } from "expo-router";
import { Action, palette, IconTile, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb, type SafetyIcon } from "../components/SafetyUI";
import { useAuth } from "../context/AuthContext";
import api, { ApiRequestError } from "../services/api";

type Stats = Record<"accounts" | "identities" | "applications" | "responders" | "staged" | "published" | "corrections", number>;
type Day = { day: string; alerts: number; reports: number; generated: number };
const queues: { key: keyof Stats; title: string; icon: SafetyIcon; detail: string; href: Href }[] = [
  { key:"identities", title:"Identity reviews", icon:"verified-user", detail:"Pending NID checks", href:{ pathname:"/verification",params:{ review:"1" } } },
  { key:"applications", title:"Responder applications", icon:"badge", detail:"Pending staff credentials", href:"/responder-access" },
  { key:"staged", title:"District archive", icon:"inventory-2", detail:"Summaries awaiting publication", href:{ pathname:"/archive",params:{mode:"review"} } },
  { key:"corrections", title:"Private corrections", icon:"rate-review", detail:"Reader notes awaiting review", href:{ pathname:"/archive",params:{mode:"corrections"} } },
];

export default function AdminDashboard() {
  const { user } = useAuth();
  const desktop = useDesktopWeb();
  const [stats,setStats] = useState<Stats & { documentSamples?: boolean }>();
  const [error,setError] = useState("");
  const [activity, setActivity] = useState<Day[]>();
  const refresh = useRefreshOnFocus(useCallback(() => {
    if (!user?.userId || user.role !== "ADMIN") return () => {};
    let active=true;
    setStats(undefined);
    setError("");
    void api.request<Stats>("/admin/stats").then(data => {
      if (active) setStats(data);
    }).catch(() => { if (active) setError("Could not load review counts. Check your session and refresh."); });
    setActivity(undefined);
    void api.request<Day[]>("/admin/activity").then(days => {
      if (active) setActivity(days);
    }).catch(() => { if (active) setActivity([]); });
    return () => { active=false; };
  },[user?.role, user?.userId]));
  const max = Math.max(1, ...(activity ?? []).flatMap(day => [day.alerts, day.reports]));
  const examples = activity?.reduce((sum, day) => sum + day.generated, 0);
  if (user?.role !== "ADMIN") return null;
  return <SafetyScreen>
    <PageTitle title="Admin dashboard" description="Review documents, manage responder access and publish district summaries."
      action={<View style={styles.row}>
        <Action title="Overview" icon="home" onPress={() => router.dismissTo("/(tabs)")} />
        <Action title="Refresh counts" icon="refresh" onPress={refresh} />
      </View>} />
    {error ? <Text copy style={styles.error}>{error}</Text> : null}
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:14}}>
      {queues.map(queue => <Panel key={queue.key} style={{flexBasis:desktop?"22%":"100%",flexGrow:1}}>
        <View style={styles.row}>
          <IconTile icon={queue.icon} />
          <Text style={styles.heading}>{stats?.[queue.key] ?? "..."}</Text>
        </View>
        <Text copy style={[styles.body,{flexGrow:1}]}>{queue.detail}</Text>
        <Action title={queue.title} onPress={() => router.push(queue.href)} />
      </Panel>)}
    </View>
    <View style={{flexDirection:desktop?"row":"column",gap:16}}>
      <Panel style={desktop && {flex:1}}>
        <Text copy style={styles.heading}>Accounts and access</Text>
        <Text copy style={styles.body}>{stats?.accounts ?? "…"} enabled accounts</Text>
        <Action title="Account directory" primary icon="search" onPress={() => router.push("/directory")} />
        <Text copy style={styles.body}>{stats?.responders != null ? stats.responders+" responders with access" : "Responder access"}</Text>
        <Action title="Manage responders" icon="groups" onPress={() => router.push({pathname:"/responder-access",params:{view:"active"}})} />
        <Text copy style={styles.body}>{stats?.published != null ? stats.published+" published summaries" : "Published summaries"}</Text>
        <Action title="View public archive" icon="history" onPress={() => router.push("/archive")} />
      </Panel>
      <Panel style={desktop && {flex:1}}>
        <Text copy style={styles.heading}>Last seven days</Text>
        <View style={styles.row}>
          <Text copy style={[styles.label, { color: palette.danger }]}>SOS alerts</Text>
          <Text copy style={[styles.label, { color: palette.accent }]}>Reports</Text>
        </View>
        {activity?.map(day => <View key={day.day} accessible accessibilityLabel={`${day.day}, ${day.alerts} SOS alerts, ${day.reports} reports`}
          style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
          <Text style={[styles.body, { width: 54 }]}>{day.day}</Text>
          <View style={{ flex: 1, gap: 3 }}>
            {[day.alerts, day.reports].map((count, index) => <View key={index} style={{ height: 7, borderRadius: 4, backgroundColor: palette.pale }}>
              <View style={{ height: 7, borderRadius: 4, width: `${100 * count / max}%`, backgroundColor: index ? palette.accent : palette.danger }} />
            </View>)}
          </View>
          <Text style={[styles.label, { color: palette.danger, minWidth: 26 }]}>{day.alerts}</Text>
          <Text style={[styles.label, { color: palette.accent, minWidth: 26 }]}>{day.reports}</Text>
        </View>)}
        {examples ? <Text copy style={styles.body}>Includes {examples} generated entries.</Text> : null}
        {activity?.length === 0 && <Text copy style={styles.body}>Activity unavailable. Refresh counts to try again.</Text>}
      </Panel>
    </View>
    <EvidenceQueue key={user.userId} />
    {stats?.documentSamples && <DocumentTests />}
  </SafetyScreen>;
}

function DocumentTests() {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Partial<Record<"NID" | "STAFF", string>>>({});
  async function run(sample: "NID" | "STAFF") {
    if (busy) return;
    setBusy(true);
    const show = (message: string) => setResults(previous => ({ ...previous, [sample]: message }));
    show("Checking sample…");
    try {
      const fields = await api.request<Record<string, boolean>>("/admin/document-samples/" + sample,
        { method: "POST", timeoutMs: 24000 });
      const missing = Object.keys(fields).filter(key => !fields[key]);
      show(missing.length ? "Check these fields — " + missing.join(", ") : "All fields matched — " + Object.keys(fields).join(", "));
    } catch (error) {
      show(error instanceof ApiRequestError && error.status === 429
        ? "Busy or out of requests. Try again later." : "Could not check the sample. Try again.");
    } finally { setBusy(false); }
  }
  return <Panel>
    <Text copy style={styles.heading}>Test document matching</Text>
    <Text copy style={styles.body}>Each test sends one fictional document to Gemini. Account data and verification status stay unchanged.</Text>
    <View style={styles.row}>
      <Action title="Test sample NID" icon="badge" disabled={busy} onPress={() => void run("NID")} />
      <Action title="Test staff credential" icon="work" disabled={busy} onPress={() => void run("STAFF")} />
    </View>
    {!!results.NID && <Text copy accessibilityLiveRegion="polite" style={styles.body}>NID · {results.NID}</Text>}
    {!!results.STAFF && <Text copy accessibilityLiveRegion="polite" style={styles.body}>Staff · {results.STAFF}</Text>}
  </Panel>;
}

type EvidenceCase = CaseInfo & { victimName?: string; status?: string; id: string; kind: "SOS" | "Report"; files: number; recent: string };

function EvidenceQueue() {
  const [rows, setRows] = useState<EvidenceCase[]>();
  const [page, setPage] = useState<number>();
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const refresh = useRefreshOnFocus(useCallback(() => {
    let active = true;
    setError(false);
    setHasMore(false);
    setBusy(page !== undefined);
    if (page !== undefined) {
      void api.request<{ items: EvidenceCase[]; hasMore: boolean }>(`/admin/evidence?page=${page}&paged=true`)
        .then(result => {
          if (!active) return;
          if (page > 0 && !result.items.length) setPage(page - 1);
          setRows(result.items);
          setHasMore(result.hasMore);
        })
        .catch(() => { if (active) setError(true); })
        .finally(() => { if (active) setBusy(false); });
    }
    return () => { active = false; setRows(undefined); };
  }, [page]));
  return <Panel>
    <View style={styles.pageTitle}>
      <Text copy style={styles.heading}>Case evidence</Text>
      <Action title={page !== undefined ? "Close" : "Review files"} icon="folder" loading={busy} disabled={busy}
        onPress={() => setPage(page === undefined ? 0 : undefined)} />
    </View>
    {error && <View style={styles.row}>
      <Text copy style={styles.error}>Could not load case evidence.</Text>
      <Action title="Retry" icon="refresh" onPress={refresh} />
    </View>}
    {rows?.length === 0 && <Text copy style={styles.body}>No case evidence yet.</Text>}
    {rows?.map(item => <View key={item.kind + item.id} style={styles.pageTitle}>
      <View style={{ flex: 1, minWidth: 190, gap: 6 }}>
        <CaseSummary item={item} name={item.victimName} status={item.kind} />
        <View style={styles.row}>
          {!!item.status && <Text copy style={styles.label}>{item.status === "DELETED" ? "Cancelled" :
            item.status.charAt(0).toUpperCase() + item.status.slice(1).toLowerCase().replaceAll("_", " ")}</Text>}
          <Text copy style={styles.label}>Files</Text>
          <Text style={styles.body}>{item.files}</Text>
        </View>
      </View>
      <Action title={item.kind === "SOS" ? "SOS evidence" : "View report"} onPress={() => router.push(item.kind === "SOS"
        ? { pathname: "/sos-evidence", params: { id: item.id, access: "admin" } }
        : { pathname: "/reports/details", params: { id: item.id } })} />
    </View>)}
    {rows && page !== undefined && (page > 0 || hasMore) && <View style={styles.row}>
      <Action title="Previous" disabled={busy || !page} onPress={() => setPage(page - 1)} />
      <Text copy style={styles.body}>Page {page + 1}</Text>
      <Action title="Next" disabled={busy || !hasMore} onPress={() => setPage(page + 1)} />
    </View>}
  </Panel>;
}
