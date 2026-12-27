import { Text, View } from "../display/Primitives";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { AccountRole, roleName } from "../components/AccountRole";
import { WorkPin } from "../components/Workplace";
import { ProfilePhoto } from "../components/CaseSummary";
import GeneratedFlag from "../components/GeneratedFlag";
import { Action, Field, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../components/SafetyUI";
import { ConfirmedStatus, VerificationBadges } from "../components/Verification";
import { useRefreshOnFocus } from "../components/useRefreshOnFocus";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import type { User } from "../types/auth";

type Member = Pick<User, "fullName" | "email" | "role"> & {
  id: string; enabled: boolean; generated: boolean; branch?: string; service?: string; status?: string;
};
type Details = Member & {
  profilePicture?: string;
  requestedService?: string; requestedBadge?: string; requestedBranch?: string; requestedAddress?: string;
  requestedLatitude?: number; requestedLongitude?: number;
  occupation?: string; workplace?: string; workLatitude?: number; workLongitude?: number;
  verified: boolean; identityVerified: boolean; responderVerified: boolean; unlocked: boolean;
  phone?: string; dob?: string; joined?: string; application?: string; submitted?: string;
  reviewed?: string; note?: string; badge?: string; address?: string; active?: boolean;
  latitude?: number; longitude?: number; statusUpdated?: string; documentExpires?: string;
  documentUploaded?: string; alerts: number; reports: number; responses: number; contacts: number;
};
type Results = { accounts: Member[]; hasMore: boolean };
const day = (value?: string) => value ? new Date(value).toLocaleDateString() : undefined;
const readable = (value?: string) => value?.toLowerCase().replaceAll("_", " ");

function Info({ label, value }: { label: string; value?: string | number }) {
  if (value == null || value === "") return null;
  return <View style={{ gap: 2 }}><Text copy style={styles.label}>{label}</Text><Text selectable style={styles.body}>{value}</Text></View>;
}

function AccountDetails({ data }: { data: Details }) {
  const desktop = useDesktopWeb();
  return <View style={{ flexDirection: desktop ? "row" : "column", gap: 16, alignItems: "flex-start" }}>
    <Panel style={desktop ? { flex: 1 } : { width: "100%" }}>
      <View style={styles.row}>
        <AccountRole role={data.role} />
        {data.generated && <GeneratedFlag />}
        <Text copy style={styles.label}>{!data.enabled ? "Disabled" : !data.unlocked ? "Locked" : "Enabled"}</Text>
      </View>
      {!!data.profilePicture && <ProfilePhoto photo={data.profilePicture} name={data.fullName} size={84} />}
      <Text selectable style={styles.body}>{data.email}</Text>
      {data.verified ? <ConfirmedStatus label="Email verified" /> : <Text copy style={styles.body}>Email unverified</Text>}
      <VerificationBadges {...data} />
      <Info label="Phone" value={data.phone} />
      <Info label="Date of birth" value={data.dob} />
      <Info label="Joined" value={day(data.joined)} />
      <Info label="Occupation" value={data.occupation} />
      {!data.service && <>
        <Info label="Workplace" value={data.workplace} />
        <WorkPin latitude={data.workLatitude} longitude={data.workLongitude} address={data.workplace} />
      </>}
      <Text copy style={styles.heading}>Activity</Text>
      <Text style={styles.body}>{data.alerts} SOS alerts · {data.reports} named reports · {data.contacts} trusted contacts</Text>
      {!!data.service && <Text style={styles.body}>{data.responses} accepted requests</Text>}
    </Panel>
    {!!(data.service || data.application) && <Panel style={desktop ? { flex: 1 } : { width: "100%" }}>
      <Text copy style={styles.heading}>{data.service ? "Responder details" : "Responder application"}</Text>
      {!!data.service && <>
        <Text copy style={styles.label}>{data.service} · {data.active ? readable(data.status) : "Inactive"}</Text>
        <Info label="Duty updated" value={day(data.statusUpdated)} />
        <Info label="Badge or staff ID" value={data.badge} />
        <Info label="Station or branch" value={data.branch} />
        <Info label="Work address" value={data.address} />
        <WorkPin latitude={data.latitude} longitude={data.longitude} address={data.address} />
      </>}
      <Info label="Latest application" value={readable(data.application)} />
      {data.application !== "APPROVED" && !!data.requestedService && <>
        <Text style={styles.body}>{data.requestedService} · {data.requestedBadge} · {data.requestedBranch}</Text>
        <Text style={styles.body}>{data.requestedAddress}</Text>
        <WorkPin latitude={data.requestedLatitude} longitude={data.requestedLongitude} address={data.requestedAddress} />
      </>}
      <Info label="Submitted" value={day(data.submitted)} />
      <Info label="Reviewed" value={day(data.reviewed)} />
      <Info label="Review note" value={data.note} />
      <Info label="Credential uploaded" value={day(data.documentUploaded)} />
      <Info label="Document expires" value={day(data.documentExpires)} />
      {data.application === "PENDING" && <Action title="Review application" icon="badge" onPress={() =>
        router.push({ pathname: "/responder-access", params: { applicant: data.id } })} />}
    </Panel>}
  </View>;
}

export default function Directory() {
  const { user } = useAuth();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<User["role"]>();
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<Results>();
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState(false);
  const refresh = useRefreshOnFocus(useCallback(() => {
    if (!user?.userId || user.role !== "ADMIN") return () => {};
    let current = true;
    setError(false);
    setDetails(undefined);
    setResults(undefined);
    const timer = setTimeout(async () => {
      try {
        if (id) {
          const record = await api.request<Details>("/admin/users/" + encodeURIComponent(id));
          if (current) setDetails(record);
        } else {
          const list = await api.request<Results>("/admin/directory", { method: "POST", body: JSON.stringify({ query, role, page }) });
          if (current) setResults(list);
        }
      } catch { if (current) setError(true); }
    }, !id && query ? 300 : 0);
    return () => { current = false; clearTimeout(timer); setDetails(undefined); setResults(undefined); };
  }, [id, user?.role, user?.userId, query, role, page]));
  if (user?.role !== "ADMIN") return null;
  return <SafetyScreen>
    <PageTitle title={id ? details?.fullName ?? "Account details" : "Account directory"}
      action={<Action title={id ? "Back" : "Admin dashboard"} icon="arrow-back" onPress={() =>
        id && router.canGoBack() ? router.back() : router.dismissTo("/admin")} />} />
    {!id && <Panel>
      <Field label="Search accounts" value={query} maxLength={120} autoCapitalize="none" placeholder="Name, email, phone, branch or staff ID"
        onChangeText={value => { setPage(0); setQuery(value); }} />
      <View style={styles.row}>
        {([undefined, "USER", "RESPONDER", "ADMIN"] as const).map(filter =>
          <Action key={filter ?? "all"} title={filter ? roleName(filter) : "All"} selected={role === filter}
            onPress={() => { setPage(0); setRole(filter); }} />)}
      </View>
    </Panel>}
    {error ? <View style={styles.row}><Text copy style={styles.error}>Couldn’t load account information.</Text>
      <Action title="Retry" onPress={refresh} /></View> : !details && !results ? <Text copy style={styles.body}>Loading…</Text> : null}
    {!!id && details && <AccountDetails data={details} />}
    {!id && results && <Panel>
      {results.accounts.length === 0 && <Text copy style={styles.body}>No matching accounts.</Text>}
      {results.accounts.map(member => <View key={member.id} style={styles.row}>
        <View style={{ flex: 1, minWidth: 150, gap: 4 }}>
          <View style={styles.row}><Text style={styles.label}>{member.fullName}</Text>{member.generated && <GeneratedFlag />}</View>
          <Text style={styles.body}>{member.email}</Text>
          <Text style={styles.body}>{member.service ?? roleName(member.role)}{member.branch ? " · " + member.branch : ""}
            {member.enabled ? member.status ? " · " + readable(member.status) : "" : " · Disabled"}</Text>
        </View>
        <Action title="View profile" icon="person" onPress={() => router.push({ pathname: "/directory", params: { id: member.id } })} />
      </View>)}
      {(page > 0 || results.hasMore) && <View style={styles.row}>
        <Action title="Previous" disabled={page === 0} onPress={() => setPage(page - 1)} />
        <Text copy style={styles.body}>Page {page + 1}</Text>
        <Action title="Next" disabled={!results.hasMore} onPress={() => setPage(page + 1)} />
      </View>}
    </Panel>}
  </SafetyScreen>;
}
