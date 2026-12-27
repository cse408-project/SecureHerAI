import { services } from "../../components/Workplace";
import SafetyMap from "../../components/SafetyMap";
import { activityAreas } from "../../components/mapAreas";
import { useDisplay } from "../../display/Preferences";
import CaseSummary, { type CaseInfo } from "../../components/CaseSummary";
import AlertReportAction from "../../components/AlertReportAction";
import { useAlert } from "../../context/AlertContext";
import { Text, TextInput, View } from "../../display/Primitives";
import CancelSos from "../../components/CancelSos";
import { NotificationFeed } from "../../components/NotificationCenter";
import { AssignedTeam } from "../../components/Verification";
import { useCallback, useRef, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { Action, Dialog, EmptyState, PageTitle, Panel, SafetyScreen, styles } from "../../components/SafetyUI";
import SosPath from "../../components/SosPath";
import LiveLocation, { refreshLiveAlerts } from "../../components/LiveLocation";
import { websocketService } from "../../services/websocketService";
type InvitationPreview = { initials?: string; ageBand?: string; latitudeCell?: number; longitudeCell?: number;
  distanceKm?: number; fromWork: boolean };
type Alert = CaseInfo & { preview?: InvitationPreview; id: string; reportId?: string; status: string; triggeredAt: string; severity?: string; canceledAt?: string;
  responderStatus?: string; victimName?: string; victim?: { fullName?: string; profilePicture?: string; ageBand?: string }; timeline?: AlertTimeline; forwardedFrom?: string };
type Responder = { generated?: boolean; responderType?: keyof typeof services; id: string; fullName: string; badgeNumber?: string; branchName?: string };
type AlertTimeline = { recordedAt: string; firstProviderAcceptedAt?: string | null; firstResponderAcceptedAt?: string | null };
type Delivery = { channel: string; state: string; count: number };
type ResponderAlerts = { success: boolean; data: Alert[] };

const readable = (value = "") => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replaceAll("_", " ");
const ongoing = (status: string) => ["ACTIVE", "WAITING"].includes(status);

export default function Alerts() {
  const { user } = useAuth();
  return user ? <AlertWorkspace key={user.userId + user.role} /> : null;
}

function AlertWorkspace() {
  const { t } = useDisplay();
  const { user, checkAuthState } = useAuth();
  const { showConfirmAlert } = useAlert();
  const [deleting, setDeleting] = useState<string>();
  const { view } = useLocalSearchParams<{ view?: string }>();
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const responder = user?.role === "RESPONDER";
  const showingInbox = view === "inbox" || view === "nearby";
  const responding = responder && (!view || view === "response");
  const [changingDuty,setChangingDuty] = useState(false);
  const [dutyError,setDutyError] = useState("");
  const [own, setOwn] = useState<Alert[]>([]);
  const [pending, setPending] = useState<Alert[]>([]);
  const [accepted, setAccepted] = useState<Alert[]>([]);
  const [deliveries, setDeliveries] = useState<{ alertId: string; counts: Delivery[] }>();
  const generation = useRef(0);
  const acting = useRef(false);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const currentLoad = ++generation.current;
    try {
      if (responding) {
        const [invitations, assignments] = await Promise.all([
          api.request<ResponderAlerts>("/responder/pending-alerts"),
          api.request<ResponderAlerts>("/responder/accepted-alerts"),
        ]);
        if (currentLoad !== generation.current) return;
        setPending(invitations.data ?? []);
        setAccepted(assignments.data ?? []);
      } else {
        const self = await api.request<{ alerts: Alert[]; timelines?: Record<string, AlertTimeline> }>("/sos/alerts");
        const history = self.alerts.map((alert) => ({ ...alert, timeline: self.timelines?.[alert.id] }))
          .sort((a, b) => b.triggeredAt.localeCompare(a.triggeredAt));
        if (currentLoad !== generation.current) return;
        setOwn(history);
        const current = history.find((alert) => ongoing(alert.status));
        const delivery = current ? { alertId: current.id, counts: await api.request<Delivery[]>(`/sos/alerts/${current.id}/delivery`) } : undefined;
        if (currentLoad !== generation.current) return;
        setDeliveries(delivery);
      }
      setNotice("");
    } catch (error) {
      if (currentLoad !== generation.current) return;
      if (responding) { setPending([]); setAccepted([]); }
      setNotice(error instanceof Error ? error.message : "Could not load alerts.");
    } finally {
      if (currentLoad === generation.current) setLoading(false);
    }
  }, [responding]);

  useFocusEffect(useCallback(() => {
    if (view === "inbox" || view === "nearby") return;
    setLoading(true);
    void load();
    let tick = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = websocketService.addMessageListener(({ type }) => {
      if (type === "RESPONDER_LOCATION" || type === "VICTIM_LOCATION" || refreshTimer) return;
      refreshTimer = setTimeout(() => { refreshTimer = undefined; void load(); }, 150);
    });
    const timer = setInterval(() => { if (++tick % 5 === 0 || !websocketService.isConnected()) void load(); }, 6500);
    return () => {
      generation.current++;
      clearInterval(timer);
      clearTimeout(refreshTimer);
      unsubscribe();
      setAccepted([]);
      setPending([]);
    };
  }, [load, view]));

  function askDelete(alert: Alert) {
    if (alert.reportId) {
      const id = alert.reportId;
      showConfirmAlert("Linked report", "Delete the linked report first. Open it now?",
        () => router.push({pathname:"/reports/details",params:{id}}));
      return;
    }
    showConfirmAlert("Delete cancelled alert?",
      "This permanently removes the SOS, its location history and files used only by this alert. Messages already sent cannot be recalled.",
      () => { void deleteCancelled(alert.id); }, undefined, "error");
  }

  async function deleteCancelled(id: string) {
    if (deleting) return;
    setDeleting(id);
    try {
      await api.request<void>("/sos/alerts/" + id, {method:"DELETE"});
      setOwn(previous => previous.filter(item => item.id !== id));
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not delete the alert.");
    } finally { setDeleting(undefined); }
  }

  async function changeDuty(status: string) {
    setChangingDuty(true);
    setDutyError("");
    try {
      await api.request("/responder/availability", { method:"PUT",body:JSON.stringify({status}) });
      await checkAuthState?.();
    } catch {
      setDutyError("Could not change duty status. Check your connection and retry.");
    } finally { setChangingDuty(false); }
  }

  async function change(path: string, data: object, method = "PUT") {
    if (acting.current) return;
    acting.current = true;
    setWorking(true);
    try {
      await api.request(path, { method, body: JSON.stringify(data) });
      refreshLiveAlerts();
      await load();
    } catch (error) {
      await load();
      setNotice(error instanceof Error ? error.message : "Could not update this alert.");
    } finally {
      acting.current = false;
      setWorking(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title={showingInbox ? "Notifications" : responding ? "Responder inbox" : "Alerts"} description={showingInbox ? "Review nearby notices, SOS updates and account activity." : responding ? "Review requests and update your response." : "Track SOS delivery and responder updates."} />
    <View style={styles.row}>
      {responder && <Action title="Response requests" icon="badge" selected={responding} onPress={() => router.setParams({ view:"response" })} />}
      <Action title={responder ? "My SOS history" : "SOS history"} icon="history" selected={!responding && view !== "inbox" && view !== "nearby"} onPress={() => router.setParams({ view: "alerts" })} />
      <Action title="Notifications" icon="notifications-none" selected={view === "inbox" || view === "nearby"}
        onPress={() => router.setParams({ view: "inbox" })} />
    </View>
    {notice && !showingInbox ? <View style={styles.row}>
      <Text copy style={[styles.error,{flexShrink:1}]} accessibilityLiveRegion="polite">{notice}</Text>
      <Action title="Retry" icon="refresh" disabled={working} onPress={() => void load()} />
    </View> : null}
    {view === "nearby" || view === "inbox" ? focused && <NotificationFeed key={view} nearbyOnly={view === "nearby"} /> : <>
      {responding ? <>
        <Panel>
          <Text copy style={styles.heading}>{[user.responderInfo && t(services[user.responderInfo.responderType]), user.responderInfo?.branchName].filter(Boolean).join(" / ") || "Responder"}</Text>
          <View style={styles.row}>
            <Action title="Responder details" icon="badge" onPress={() => router.push("/responder-access")} />
            <Action title="Refresh" icon="refresh" disabled={loading || working} onPress={() => void load()} />
          </View>
          <Text copy style={styles.label}>Duty status</Text>
          <View style={styles.row}>
            {(["AVAILABLE","BUSY","OFF_DUTY"] as const).map(status =>
              <Action key={status} title={{AVAILABLE:"Available",BUSY:"Busy",OFF_DUTY:"Off duty"}[status]}
                disabled={working || changingDuty} selected={user.responderInfo?.status===status}
                onPress={() => { if (user.responderInfo?.status !== status) void changeDuty(status); }} />)}
          </View>
          {user.responderInfo?.status !== "AVAILABLE" &&
            <Text copy style={styles.body}>Choose Available to receive new SOS invitations.</Text>}
          {!!(dutyError) && <Text copy style={styles.error}>{dutyError}</Text>}
          <Text copy style={styles.label}>{pending.length} {pending.length === 1 ? "invitation" : "invitations"} · {accepted.length} {accepted.length === 1 ? "assignment" : "assignments"}</Text>
          {loading && <Text copy style={styles.body}>Loading requests...</Text>}
          {!loading && !notice && !pending.length && !accepted.length ? <Text copy style={styles.body}>No pending or accepted alerts.</Text> : null}
        </Panel>
        {!!accepted.length && <Text copy style={styles.heading}>Active assignments</Text>}
        {accepted.map((alert) => <Panel key={alert.id}>
          <CaseSummary item={alert} name={alert.victim?.fullName || alert.victimName} photo={alert.victim?.profilePicture} ageBand={alert.victim?.ageBand}
            status={readable(alert.responderStatus) || "Accepted SOS"} />
          <View style={styles.row}>
            {(alert.responderStatus === "ACCEPTED" || !alert.responderStatus) && <Action title="En route" disabled={working}
              onPress={() => { void change("/responder/update-status", { alertId: alert.id, status: "EN_ROUTE" }); }} />}
            {alert.responderStatus === "EN_ROUTE" && <Action title="Arrived" disabled={working}
              onPress={() => { void change("/responder/update-status", { alertId: alert.id, status: "ARRIVED" }); }} />}
            <Action title="Resolve" disabled={working} icon="check-circle" onPress={() => showConfirmAlert("Finish your response?",
              "If you are the last responder, this closes the SOS and stops live tracking.",
              () => void change("/responder/update-status", { alertId: alert.id, status: "RESOLVED" }))} />
            <Action title="Withdraw" disabled={working} variant="quiet" onPress={() => showConfirmAlert("Withdraw from this SOS?",
              "You will lose live access. If nobody else is assigned, the SOS will request a replacement.",
              () => void change("/responder/cancel-alert", { alertId: alert.id }), undefined, "error")} />
          </View>
          <View style={styles.row}>
            <Action title="Emergency profile" icon="person" onPress={() => router.push({ pathname: "/emergency-profile", params: { alertId: alert.id } })} />
            <Action title="Directions" icon="directions" onPress={() => router.push({ pathname: "/navigation", params: { alertId: alert.id } })} />
            <AlertReportAction alert={alert} responder />
            <Action title="Shared evidence" icon="attach-file"
              onPress={() => router.push({ pathname: "/sos-evidence", params: { id: alert.id, access: "responder" } })} />
          </View>
          <LiveLocation alertId={alert.id} />
          <SosPath id={alert.id} active />
        </Panel>)}
        {!!pending.length && <Text copy style={styles.heading}>Invitations</Text>}
        {pending.map((alert) => <Panel key={alert.id}>
          <CaseSummary item={{ generated: alert.generated, triggeredAt: alert.triggeredAt, incidentType: alert.incidentType,
            triggerMethod: alert.triggerMethod, severity: alert.severity }} status="SOS invitation"
            name={alert.preview?.initials} ageBand={alert.preview?.ageBand} />
          {alert.preview && <InvitationArea preview={alert.preview} />}
          {alert.forwardedFrom ? <Text copy style={styles.body}>Forwarded by {alert.forwardedFrom}</Text> : null}
          {alert.responderStatus === "FORWARDED" ? <Text copy style={styles.body}>Forwarded</Text> : <View style={styles.row}>
            <Action title="Accept" primary disabled={working || changingDuty || user.responderInfo?.status !== "AVAILABLE"} onPress={() => { void change("/responder/accept-alert", { alertId: alert.id }); }} />
            <Action title="Decline" disabled={working} onPress={() => { void change("/responder/reject-alert", { alertId: alert.id }); }} />
          </View>}
          {alert.responderStatus !== "FORWARDED" && <ForwardInvitation alertId={alert.id} onForwarded={load} disabled={working} />}
        </Panel>)}
        <ResolvedCases key={accepted.map(item => item.id).join(",")} />
      </> : <>
      {loading && !own.length ? <Text copy style={styles.body}>Loading SOS history...</Text> :
        !own.length && !notice ? <EmptyState icon="history" title="No SOS alerts yet" message="After you send an SOS, you can check delivery and responder updates here." /> : null}
      {own.map((alert) => <Panel key={alert.id}>
        <CaseSummary item={alert} name={user?.fullName}
          status={alert.status === "WAITING" ? "Waiting for a responder" : alert.status === "ACTIVE" ? "Responder accepted" :
            alert.canceledAt ? "Cancelled" : readable(alert.status)} />
        <SosPath id={alert.id} active={ongoing(alert.status)} />
        {alert.status === "ACTIVE" && <AssignedTeam alertId={alert.id} />}
        {!!(alert.timeline?.firstProviderAcceptedAt) && <Text copy style={styles.body}>
          First notification accepted by a provider {new Date(alert.timeline.firstProviderAcceptedAt).toLocaleString()}
        </Text>}
        {!!(alert.timeline?.firstResponderAcceptedAt) && <Text copy style={styles.body}>
          First responder acknowledged {new Date(alert.timeline.firstResponderAcceptedAt).toLocaleString()}
        </Text>}
        <View style={styles.row}><Action title="SOS evidence" icon="attach-file"
          onPress={() => router.push({ pathname: "/sos-evidence", params: { id: alert.id } })} /></View>
        {ongoing(alert.status) && <View style={{ gap: 8 }}>
          <LiveLocation alertId={alert.id} />
          {deliveries?.alertId === alert.id && (deliveries.counts.length ? deliveries.counts.map((item) => <Text copy key={`${item.channel}${item.state}`} style={styles.body}>
            {item.count} {item.channel === "SMS_DEVICE" ? "phone SMS" : readable(item.channel)}, {
              item.state === "UNCONFIRMED" ? "delivery unconfirmed" :
                item.state === "SIMULATED" ? "simulated in test mode" :
                  item.state === "DEVICE_SENT" ? "submitted from phone" :
                    item.state === "RELAY_QUEUED" ? "waiting for linked Android phone" : readable(item.state)}
          </Text>) : <Text copy style={styles.body}>No notification delivery has been confirmed yet.</Text>)}
          <View style={styles.row}>
            <CancelSos key={alert.id} onConfirm={() => { void change("/sos/cancel", { alertId: alert.id }, "POST"); }} />
            {alert.status === "ACTIVE" && <Action title="Directions" icon="directions" onPress={() => router.push({ pathname: "/navigation", params: { alertId: alert.id } })} />}
          </View>
        </View>}
        <View style={styles.row}>
          <AlertReportAction alert={alert} />
          {!!alert.canceledAt && alert.status === "DELETED" &&
            <Action title="Delete alert" icon="delete-outline" variant="quiet" loading={deleting === alert.id}
              disabled={!!deleting} onPress={() => askDelete(alert)} />}
        </View>
      </Panel>)}
      </>}
    </>}
  </SafetyScreen>;
}

function InvitationArea({ preview }: { preview: InvitationPreview }) {
  const [show, setShow] = useState(false);
  const { bn, t } = useDisplay();
  const { latitudeCell, longitudeCell, distanceKm, fromWork } = preview;
  if (latitudeCell == null || longitudeCell == null) return <Text copy style={styles.body}>Location unavailable</Text>;
  const distance = distanceKm == null ? null : distanceKm < 1 ? t("Under 1 km")
    : t("About") + " " + distanceKm.toLocaleString(bn ? "bn-BD" : "en-GB") + " " + t("km");
  return <View style={styles.row}>
    {distance ? <Text style={styles.label}>{distance} {t(fromWork ? "from work" : "from you")}</Text> : null}
    <Action title="View area" icon="map" onPress={() => setShow(true)} />
    {show && <Dialog visible title="Approximate area" onClose={() => setShow(false)}>
      <View style={{ height: 280, borderRadius: 12, overflow: "hidden" }}>
        <SafetyMap center={[(longitudeCell + 0.5) / 100, (latitudeCell + 0.5) / 100]} zoom={13}
          areas={activityAreas([{ latitudeCell, longitudeCell, level: "YELLOW" }])} />
      </View>
      <Text copy style={styles.body}>The shaded area is approximate. Accept the SOS to see the available location.</Text>
      <Action title="Close" onPress={() => setShow(false)} />
    </Dialog>}
  </View>;
}

function ResolvedCases() {
  const [open, setOpen] = useState(false);
  const [cases, setCases] = useState<(CaseInfo & Pick<Alert,"id"|"reportId"|"triggeredAt">)[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  useFocusEffect(useCallback(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setError(false);
    void api.request<typeof cases>("/responder/resolved-cases")
      .then(data => { if (current) setCases(data); })
      .catch(() => { if (current) setError(true); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [open]));
  return <>
    <Action title="Resolved alerts" icon={open ? "expand-less" : "expand-more"} selected={open} onPress={() => setOpen(!open)} />
    {open && (loading ? <Text copy style={styles.body}>Loading SOS history...</Text> :
      error ? <Text copy style={styles.error}>Could not load alerts.</Text> :
      !cases.length ? <Text copy style={styles.body}>No resolved alerts yet.</Text> :
      cases.map(item => <Panel key={item.id}>
        <CaseSummary item={item} status="Resolved" />
        <View style={styles.row}>
          <Action title="Shared evidence" icon="attach-file"
            onPress={() => router.push({ pathname: "/sos-evidence", params: { id: item.id, access: "responder" } })} />
          <AlertReportAction alert={item} responder />
        </View>
      </Panel>))}
  </>;
}

function ForwardInvitation({ alertId, onForwarded, disabled }: { alertId: string; disabled: boolean; onForwarded: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const { t } = useDisplay();
  const [query, setQuery] = useState("");
  const [responders, setResponders] = useState<Responder[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function search() {
    if (!query.trim() || busy || disabled) return;
    setBusy(true);
    setMessage("");
    setResponders([]);
    setSelected([]);
    try {
      const result = await api.request<{ data: Responder[] }>(`/responder/search?query=${encodeURIComponent(query.trim())}`);
      setResponders(result.data);
      if (!result.data.length) setMessage("No responders found.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Responder search is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function forward() {
    if (busy || disabled || !selected.length) return;
    setBusy(true);
    setMessage("");
    try {
      await api.request("/responder/forward-alert", { method: "PUT", body: JSON.stringify({ alertId, responderIds: selected }) });
      setOpen(false);
      setQuery("");
      setSelected([]);
      setResponders([]);
      await onForwarded();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not forward the invitation.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <Action title="Forward invitation" disabled={disabled} icon="forward" onPress={() => setOpen(true)} />;

  return <View style={{ gap: 8 }}>
    <Text copy style={styles.label}>Forward to another responder</Text>
    <TextInput accessibilityLabel="Find a responder" placeholder="Name, badge, or branch" value={query}
      editable={!busy && !disabled} onChangeText={value => { setQuery(value); setResponders([]); setSelected([]); setMessage(""); }} maxLength={100} style={styles.field} onSubmitEditing={() => { void search(); }} />
    <View style={styles.row}>
      <Action title="Find responders" disabled={busy || disabled || !query.trim()} onPress={() => { void search(); }} />
      <Action title="Cancel forwarding" disabled={busy} onPress={() => {
        setOpen(false); setSelected([]); setResponders([]); setQuery(""); setMessage("");
      }} />
    </View>
    {responders.map((responder) => <Action key={responder.id} title={[responder.fullName, responder.responderType && t(services[responder.responderType]), responder.badgeNumber, responder.branchName, responder.generated && t("Generated")].filter(Boolean).join(" · ")}
      selected={selected.includes(responder.id)} disabled={busy || selected.length >= 20 && !selected.includes(responder.id)}
      onPress={() => setSelected((current) => current.includes(responder.id) ? current.filter((id) => id !== responder.id) : [...current, responder.id])} />)}
    {selected.length ? <Action title={`Forward to ${selected.length} responder${selected.length === 1 ? "" : "s"}`}
      primary disabled={busy || disabled} onPress={() => { void forward(); }} /> : null}
    {message ? <Text copy style={styles.body} accessibilityLiveRegion="polite">{message}</Text> : null}
  </View>;
}
