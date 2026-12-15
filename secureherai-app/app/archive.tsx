import { Text, View } from "../display/Primitives";
import { useRefreshOnFocus } from "../components/useRefreshOnFocus";
import { useCallback, useState } from "react";
import { Linking } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Action, Dialog, Field, PageTitle, Panel, palette, SafetyScreen, styles, useDesktopWeb } from "../components/SafetyUI";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

type Entry = {
  id: string; district: string; period: string; records: number; reviewedAt?: string;
  sourceCount?: number; state?: "PUBLISHED" | "WITHDRAWN" | "STAGED"; revision?: number;
  feedback?: string[]; sent?: boolean;
};
type Mode = "Review" | "Suggest a correction" | "Remove summary";
const limit = 12;
const title = (item: Entry) => item.district + " / " + item.period;

export default function Archive() {
  const { user } = useAuth();
  const { report, district, year, mode: entryMode } = useLocalSearchParams<{ report?: string; district?: string; year?: string; mode?: string }>();
  const desktop = useDesktopWeb();
  const [sources, setSources] = useState(false);
  const canReview = user?.role === "ADMIN" && !report;
  const [review, setReview] = useState(entryMode === "review" || entryMode === "corrections");
  const admin = canReview && review;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [linked, setLinked] = useState<Entry>();
  const [search, setSearch] = useState(district ?? "");
  const periods = ["All periods", ...[...new Set(entries.map(e => e.period))].sort().reverse()];
  const [period, setPeriod] = useState(year ?? periods[0]);
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<Mode>("Review");
  const [current, setCurrent] = useState<Entry>();
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [issues, setIssues] = useState(entryMode === "corrections");
  const reportPath = "/archive/report/" + encodeURIComponent(report ?? "");

  const refresh = useRefreshOnFocus(useCallback(() => {
    let active = true;
    setPending(true);
    setError("");
    setEntries([]);
    setLinked(undefined);
    void Promise.all([api.request<Entry[]>(admin ? "/admin/archive" : "/archive"),
      report ? api.request<Entry>(reportPath) : undefined]).then(([items, link]) => {
      if (!active) return;
      setEntries(items);
      setLinked(link?.id ? link : undefined);
    }).catch(() => { if (active) setError("Could not load district history. Refresh to try again."); })
      .finally(() => { if (active) setPending(false); });
    return () => { active = false; setCurrent(undefined); };
  }, [admin, report, reportPath]));

  async function change(path: string, method: string, message: string, body?: object) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await api.request<{changed?: number} | undefined>(path, { method, body: body && JSON.stringify(body) });
      setCurrent(undefined);
      setNotice(result?.changed != null ? "New or changed summaries staged: " + result.changed : message);
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
    } finally { setBusy(false); }
  }

  function open(item: Entry, action: Mode) {
    setCurrent(item);
    setMode(action);
    setInput(action === "Review" ? String(item.records) : "");
    setError("");
    setNotice("");
  }

  function decision(state: string) {
    if (!current) return;
    void change("/admin/archive/"+current.id, "PUT", title(current)+" updated.", {
      state, revision: current.revision, records: state === "STAGED" ? Number(input) : undefined,
    });
  }

  const filtered = entries.filter(e => (period === periods[0] || e.period === period)
    && e.district.toLowerCase().includes(search.trim().toLowerCase()) && (!admin || !issues || e.feedback?.length));
  const last = Math.max(0, Math.ceil(filtered.length/limit)-1);
  const first = Math.min(page,last)*limit;
  const max = Math.max(1,...filtered.map(e => e.records));
  const changed = input !== String(current?.records);

  return <SafetyScreen>
    <PageTitle title="District history" description="Explore news coverage by district and year."
      action={<Action title="Back" icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/reports")} />} />
    <Panel>
      <Text copy style={styles.body}>These summaries reflect news coverage. They do not affect trip alerts. A missing district can mean too little data.</Text>
      <View style={styles.row}>
        <Action title={sources ? "Hide sources" : "About the counts"} icon={sources ? "expand-less" : "expand-more"}
          selected={sources} onPress={() => setSources(value => !value)} />
        <Action title="Refresh" icon="refresh" disabled={busy} onPress={refresh} />
        {canReview && <Action title={admin ? "Published view" : "Review archive"} icon="fact-check" selected={admin}
          onPress={() => { setPage(0); setNotice(""); setReview(!review); }} />}
      </View>
      {sources && <>
      <Text copy style={styles.body}>From 2025, annual totals count distinct crime articles naming a district in The Daily Star index. Updated monthly. Several articles may cover the same incident.</Text>
      <Text copy style={styles.body}>The 2020-2024 summaries cover news reports of sexual violence from Mendeley Data, adapted from 883 records by MD Selim Reza, Rakib Mia, Abid Khan and Tapon Paul.</Text>
      <Text copy style={styles.body}>The sources measure different things. Counts below five are hidden.</Text>
      <View style={styles.row}>
        <Action title="The Daily Star index" icon="open-in-new" onPress={() => void Linking.openURL("https://www.thedailystar.net/sitemap.xml")} />
        <Action title="Mendeley Data" icon="open-in-new" onPress={() => { void Linking.openURL("https://doi.org/10.17632/7pmk97ffcs.1"); }} />
        <Action title="CC BY 4.0" onPress={() => { void Linking.openURL("https://creativecommons.org/licenses/by/4.0/"); }} />
      </View>
      </>}
    </Panel>
    {admin && <Panel>
      <Text copy style={styles.heading}>Editorial review</Text>
      <Text copy style={styles.body}>Stage the packaged dataset, then check the district, time period and count before publishing each summary. Importing unchanged records preserves existing decisions.</Text>
      <View style={styles.row}>
        <Action title="Stage dataset" icon="inventory-2" primary disabled={busy || pending}
          onPress={() => { void change("/admin/archive/import","POST","Dataset staged."); }} />
        <Action title="Corrections only" selected={issues} onPress={() => { setPage(0); setIssues(!issues); }} />
      </View>
    </Panel>}
    {!!(report) && <Panel>
      <Text copy style={styles.heading}>{linked ? "Linked to " + title(linked) : "Choose a district summary"}</Text>
      <Text copy style={styles.body}>This reference is private to your report. Linking it does not share the report or add to the historical count.</Text>
      {linked && <Action title="Unlink summary" disabled={busy} onPress={() => { void change(reportPath,"DELETE","Reference removed."); }} />}
    </Panel>}
    <View style={{ gap: 12 }}>
      <Field label="Search districts" value={search} onChangeText={text => { setSearch(text); setPage(0); }} />
      <View style={styles.row}>{periods.map(p => <Action key={p} title={p} selected={period===p}
        onPress={() => { setPeriod(p); setPage(0); }} />)}</View>
      {pending ? <Text copy style={styles.body}>Loading summaries...</Text> :
        <Text copy style={styles.label}>{filtered.length ? (first+1)+" to "+Math.min(first+limit,filtered.length)+" of "+filtered.length+" summaries" :
          entries.length ? "No matching summaries." : admin ? "Stage the dataset to start review." : "No district summaries have been published yet."}</Text>}
      {!!(notice) && <Text copy accessibilityLiveRegion="polite" style={styles.label}>{notice}</Text>}
      {!!(error && !current) && <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text>}
    </View>
    <View style={{ flexDirection:"row",flexWrap:"wrap",gap:16 }}>
      {filtered.slice(first,first+limit).map(item => <Panel key={item.id} style={{ flexBasis: desktop ? "31%" : "100%", flexGrow:1 }}>
        <Text style={styles.heading}>{item.district}</Text>
        <Text copy style={styles.label}>{item.period} / {item.records} {item.period.length===4 ? "crime articles" : "historical records"}</Text>
        <View style={{ backgroundColor:palette.pale,height:8,borderRadius:4 }}>
          <View style={{ backgroundColor:palette.accent,height:8,borderRadius:4,width:(100*item.records/max+"%") as `${number}%` }} />
        </View>
        {admin && <Text style={styles.body}>{item.state} / {item.feedback?.length ?? 0} corrections</Text>}
        {!!(item.reviewedAt) && <Text copy style={styles.body}>Updated {new Date(item.reviewedAt).toLocaleDateString()}</Text>}
        <View style={styles.row}>
          {!!(report) && <Action title={linked?.id===item.id ? "Linked" : "Link summary"} primary disabled={busy || linked?.id===item.id}
            onPress={() => { void change(reportPath+"/"+item.id,"PUT","Reference saved."); }} />}
          <Action title={admin ? "Review summary" : item.sent ? "Update correction" : "Suggest a correction"}
            disabled={busy} onPress={() => open(item,admin ? "Review" : "Suggest a correction")} />
        </View>
      </Panel>)}
    </View>
    {last>0 && <View style={styles.row}>
      <Action title="Previous" disabled={first===0} onPress={() => setPage(first/limit-1)} />
      <Action title="Next" disabled={first/limit===last} onPress={() => setPage(first/limit+1)} />
    </View>}
    <Dialog visible={!!current} title={mode} onClose={() => { if (!busy) setCurrent(undefined); }}>
      {current && <>
        <Text style={styles.heading}>{title(current)}</Text>
        {mode === "Suggest a correction" ? <>
          <Text copy style={styles.body}>Only administrators can read your note. Leave out names, addresses and other personal details.</Text>
          <Field label="Correction" multiline maxLength={500} value={input} onChangeText={setInput} />
          <Action title="Send correction" primary disabled={busy || !input.trim()} onPress={() => {
            void change("/archive/"+current.id+"/feedback","POST","Correction sent privately.",{ note:input.trim() });
          }} />
        </> : mode === "Remove summary" ? <>
          <Text copy style={styles.body}>This permanently hides the summary, clears feedback and unlinks reports. Reimporting will keep it hidden.</Text>
          <Action title="Confirm removal" variant="danger" disabled={busy} onPress={() => decision("REMOVED")} />
        </> : <>
          <Text copy style={styles.body}>Original aggregate: {current.sourceCount} records. Check the source and privacy threshold before publication.</Text>
          {current.feedback?.map((note,i) => <Text key={i} style={styles.body}>{note}</Text>)}
          {!!current.feedback?.length && <Action title="Resolve corrections" disabled={busy}
            onPress={() => { void change("/admin/archive/"+current.id+"/feedback","DELETE","Corrections resolved."); }} />}
          <Field label="Reviewed count" value={input} keyboardType="number-pad" maxLength={3} onChangeText={setInput} />
          <View style={styles.row}>
            {changed ? <Action title="Stage correction" primary disabled={busy || !/^[0-9]+$/.test(input) || Number(input)<5 || Number(input)>99999} onPress={() => decision("STAGED")} /> :
              current.state !== "PUBLISHED" && <Action title="Publish summary" primary disabled={busy} onPress={() => decision("PUBLISHED")} />}
            {current.state === "PUBLISHED" && <Action title="Withdraw" disabled={busy} onPress={() => decision("WITHDRAWN")} />}
            <Action title="Remove" disabled={busy} onPress={() => setMode("Remove summary")} />
          </View>
        </>}
        {!!(error) && <Text copy style={styles.error}>{error}</Text>}
        <Action title="Cancel" disabled={busy} onPress={() => setCurrent(undefined)} />
      </>}
    </Dialog>
  </SafetyScreen>;
}
