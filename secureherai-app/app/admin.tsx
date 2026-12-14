import { useRefreshOnFocus } from "../components/useRefreshOnFocus";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { Action, Field, IconTile, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb, type SafetyIcon } from "../components/SafetyUI";
import { AccountRole } from "../components/AccountRole";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import type { User } from "../types/auth";

type Stats = Record<"accounts" | "identities" | "applications" | "responders" | "staged" | "published" | "corrections", number>;
type Account = { fullName?: string; role?: User["role"]; verified?: boolean; enabled?: boolean };
const queues: { key: keyof Stats; title: string; icon: SafetyIcon; detail: string; href: Href }[] = [
  { key:"identities", title:"Identity reviews", icon:"verified-user", detail:"Pending NID checks", href:{ pathname:"/verification",params:{ review:"1" } } },
  { key:"applications", title:"Responder applications", icon:"badge", detail:"Pending staff credentials", href:"/responder-access" },
  { key:"staged", title:"District archive", icon:"inventory-2", detail:"Summaries awaiting publication", href:{ pathname:"/archive",params:{mode:"review"} } },
  { key:"corrections", title:"Private corrections", icon:"rate-review", detail:"Reader notes awaiting review", href:{ pathname:"/archive",params:{mode:"corrections"} } },
];

export default function AdminDashboard() {
  const { user } = useAuth();
  const desktop = useDesktopWeb();
  const [stats,setStats] = useState<Stats>();
  const [error,setError] = useState("");
  const [email,setEmail] = useState("");
  const [busy,setBusy] = useState(false);
  const [account,setAccount] = useState<Account>();
  const [lookupError,setLookupError] = useState("");
  const refresh = useRefreshOnFocus(useCallback(() => {
    if (user?.role !== "ADMIN") return () => {};
    let active=true;
    setStats(undefined);
    setError("");
    void api.request<Stats>("/admin/stats").then(data => {
      if (active) setStats(data);
    }).catch(() => { if (active) setError("Could not load review counts. Check your session and refresh."); });
    return () => { active=false; setAccount(undefined); setEmail(""); };
  },[user?.role]));
  async function lookup() {
    setBusy(true);
    setAccount(undefined);
    setLookupError("");
    try {
      setAccount(await api.request<Account>("/admin/users/lookup", { method:"POST",body:JSON.stringify({email:email.trim()}) }));
    } catch { setLookupError("Could not look up that address. Check the email and try again."); }
    finally { setBusy(false); }
  }
  if (user?.role !== "ADMIN") return null;
  return <SafetyScreen>
    <PageTitle title="Admin dashboard" description="Review documents, manage responder access and publish district summaries."
      action={<View style={styles.row}>
        <Action title="Overview" icon="home" onPress={() => router.dismissTo("/(tabs)")} />
        <Action title="Refresh counts" icon="refresh" onPress={refresh} />
      </View>} />
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:14}}>
      {queues.map(queue => <Panel key={queue.key} style={{flexBasis:desktop?"22%":"100%",flexGrow:1}}>
        <View style={styles.row}>
          <IconTile icon={queue.icon} />
          <Text style={styles.heading}>{stats?.[queue.key] ?? "..."}</Text>
        </View>
        <Text style={[styles.body,{flexGrow:1}]}>{queue.detail}</Text>
        <Action title={queue.title} onPress={() => router.push(queue.href)} />
      </Panel>)}
    </View>
    <View style={{flexDirection:desktop?"row":"column",gap:16}}>
      <Panel style={desktop && {flex:1}}>
        <Text style={styles.heading}>Access and publication</Text>
        <Text style={styles.body}>{stats?.responders != null ? stats.responders+" responders with access" : "Responder access"}</Text>
        <Action title="Manage responders" icon="groups" onPress={() => router.push({pathname:"/responder-access",params:{view:"active"}})} />
        <Text style={styles.body}>{stats?.published != null ? stats.published+" published summaries" : "Published summaries"}</Text>
        <Action title="View public archive" icon="history" onPress={() => router.push("/archive")} />
      </Panel>
      <Panel style={desktop && {flex:1}}>
        <Text style={styles.heading}>Account lookup</Text>
        <Text style={styles.body}>{stats?.accounts != null ? stats.accounts+" enabled accounts. " : ""}Use the complete sign-in email to check access.</Text>
        <Field label="Account email" value={email} editable={!busy} autoCapitalize="none" keyboardType="email-address"
          onChangeText={value=>{setEmail(value);setAccount(undefined);setLookupError("");}} />
        <Action title="Find account" primary icon="search" disabled={busy || !email.trim()} onPress={() => { void lookup(); }} />
        {!!(lookupError) && <Text style={styles.error}>{lookupError}</Text>}
        {account && (account.role ? <>
          <Text style={styles.label}>{account.fullName}</Text>
          <AccountRole role={account.role} />
          <Text style={styles.body}>{account.enabled?"Enabled":"Disabled"} / {account.verified?"Email verified":"Email unverified"}</Text>
        </> : <Text style={styles.body}>No matching account.</Text>)}
      </Panel>
    </View>
  </SafetyScreen>;
}
