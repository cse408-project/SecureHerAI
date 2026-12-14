import { NotificationType } from "../../types/notification";
import { AssignedTeam } from "../../components/Verification";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Linking, Text, TextInput, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useNotifications } from "../../context/NotificationContext";
import { Action, PageTitle, Panel, SafetyScreen, styles } from "../../components/SafetyUI";
import LiveLocation from "../../components/LiveLocation";
import { websocketService } from "../../services/websocketService";
import { emergencyNumber } from "../../constants/emergency";
import type { NearbyNotice, NearbyPreferences } from "../../services/nearby";

type Alert = { id: string; status: string; triggeredAt: string; severity?: string; canceledAt?: string;
  responderStatus?: string; victimName?: string; alertMessage?: string; timeline?: AlertTimeline; forwardedFrom?: string };
type Responder = { id: string; fullName: string; badgeNumber?: string; branchName?: string };
type AlertTimeline = { recordedAt: string; firstProviderAcceptedAt?: string | null; firstResponderAcceptedAt?: string | null };
type Delivery = { channel: string; state: string; count: number };
type ResponderAlerts = { success: boolean; data: Alert[] };

const readable = (value: string) => value.toLowerCase().replaceAll("_", " ");
const ongoing = (status: string) => ["ACTIVE", "WAITING"].includes(status);

export default function Alerts() {
  const { user, checkAuthState } = useAuth();
  const inbox = useNotifications();
  const { view } = useLocalSearchParams<{ view?: string }>();
  const responder = user?.role === "RESPONDER";
  const responding = responder && (!view || view === "response");
  const [changingDuty,setChangingDuty] = useState(false);
  const [dutyError,setDutyError] = useState("");
  const notifications = useRef(inbox);
  useLayoutEffect(() => { notifications.current = inbox; }, [inbox]);
  const [own, setOwn] = useState<Alert[]>([]);
  const [pending, setPending] = useState<Alert[]>([]);
  const [accepted, setAccepted] = useState<Alert[]>([]);
  const [deliveries, setDeliveries] = useState<{ alertId: string; counts: Delivery[] }>();
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [nearby, setNearby] = useState<NearbyNotice[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyAvailable, setNearbyAvailable] = useState<boolean>();

  const load = useCallback(async () => {
    try {
      if (responding) {
        const [invitations, assignments] = await Promise.all([
          api.request<ResponderAlerts>("/responder/pending-alerts"),
          api.request<ResponderAlerts>("/responder/accepted-alerts"),
        ]);
        setPending(invitations.data ?? []);
        setAccepted(assignments.data ?? []);
      } else {
        const self = await api.request<{ alerts: Alert[]; timelines?: Record<string, AlertTimeline> }>("/sos/alerts");
        const history = self.alerts.map((alert) => ({ ...alert, timeline: self.timelines?.[alert.id] }))
          .sort((a, b) => b.triggeredAt.localeCompare(a.triggeredAt));
        setOwn(history);
        const current = history.find((alert) => ongoing(alert.status));
        setDeliveries(current ? { alertId: current.id, counts: await api.request<Delivery[]>(`/sos/alerts/${current.id}/delivery`) } : undefined);
      }
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load alerts.");
    } finally {
      setLoading(false);
    }
  }, [responding]);

  useFocusEffect(useCallback(() => {
    void api.request<NearbyPreferences>("/nearby/preferences")
      .then(preferences => setNearbyAvailable(preferences.available)).catch(() => {});
    if (view === "inbox") {
      void notifications.current.fetchNotifications();
      return;
    }
    if (view === "nearby") {
      let focused = true;
      async function loadNearby() {
        setNearbyLoading(true);
        try {
          const data = await api.request<NearbyNotice[]>("/nearby/notices");
          if (focused) {
            setNearby(data.filter(item => Date.parse(item.expiresAt) > Date.now()));
            setNotice("");
          }
        } catch {
          if (focused) { setNearby([]); setNotice("Could not refresh nearby notices."); }
        } finally {
          if (focused) setNearbyLoading(false);
        }
      }
      void loadNearby();
      const unsubscribe = websocketService.addMessageListener(({ type }) => {
        if (type === "SYSTEM") void loadNearby();
      });
      const timer = setInterval(() => { void loadNearby(); }, 10000);
      return () => { focused = false; clearInterval(timer); unsubscribe(); };
    }
    void load();
    let tick = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = websocketService.addMessageListener(({ type }) => {
      if (type === "RESPONDER_LOCATION" || type === "VICTIM_LOCATION" || refreshTimer) return;
      refreshTimer = setTimeout(() => { refreshTimer = undefined; void load(); }, 150);
    });
    const timer = setInterval(() => { if (++tick % 5 === 0 || !websocketService.isConnected()) void load(); }, 6500);
    return () => { clearInterval(timer); clearTimeout(refreshTimer); unsubscribe(); };
  }, [load, view]));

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
    try {
      await api.request(path, { method, body: JSON.stringify(data) });
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update this alert.");
    }
  }

  async function openReport(alert: Alert) {
    const result = await api.getReportByAlertId(alert.id);
    if (result.success && result.report) {
      router.push({ pathname: "/reports/details", params: { id: result.report.reportId } });
    } else if (result.error?.includes("No report found")) {
      router.push({ pathname: "/reports/submit", params: { alertId: alert.id, triggeredAt: alert.triggeredAt } });
    } else {
      setNotice(result.error ?? "Could not open the incident report.");
    }
  }

  return <SafetyScreen>
    <PageTitle title={responding ? "Responder inbox" : "Alerts"} description={responding ? "Review requests and update your response." : "Track SOS delivery and responder updates."} />
    <View style={styles.row}>
      {responder && <Action title="Response requests" icon="badge" selected={responding} onPress={() => router.setParams({ view:"response" })} />}
      <Action title={responder ? "My SOS history" : "SOS history"} icon="history" selected={!responding && view !== "inbox" && view !== "nearby"} onPress={() => router.setParams({ view: "alerts" })} />
      <Action title={`Notifications${inbox.unreadCount ? ` (${inbox.unreadCount})` : ""}`} icon="notifications-none" selected={view === "inbox"}
        onPress={() => router.setParams({ view: "inbox" })} />
      {nearbyAvailable && <Action title="Nearby notices" icon="near-me" selected={view === "nearby"}
        onPress={() => router.setParams({ view: "nearby" })} />}
    </View>
    {notice ? <Text style={styles.error} accessibilityLiveRegion="polite">{notice}</Text> : null}
    {view === "nearby" ? <>
      {!nearby.length && <Panel><Text style={styles.body}>{nearbyAvailable === false ? "Nearby notices are currently unavailable." :
        nearbyLoading ? "Checking nearby notices..." :
          "No active notices. You can opt in to receive these notices during a trip in Settings."}</Text></Panel>}
      {nearby.map((item) => <Panel key={item.id}>
        <Text style={styles.heading}>An SOS was reported nearby</Text>
        <Text style={styles.body}>Approximate area · {new Date(item.time).toLocaleTimeString()}</Text>
        <View style={styles.row}>
          <Action title="View approximate area" icon="map" onPress={() => {
            void Linking.openURL(`https://www.openstreetmap.org/#map=14/${item.latitude}/${item.longitude}`)
              .catch(() => setNotice("Could not open the map."));
          }} />
          <Action title={`Call ${emergencyNumber}`} icon="call" onPress={() => {
            void Linking.openURL(`tel:${emergencyNumber}`).catch(() => setNotice(`Dial ${emergencyNumber} from a phone.`));
          }} />
        </View>
      </Panel>)}
    </> : view === "inbox" ? <>
      {inbox.error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{inbox.error}</Text> : null}
      {inbox.unreadCount ? <View style={styles.row}><Action title="Mark all as read" onPress={() => { void inbox.markAllAsRead(); }} /></View> : null}
      {!inbox.notifications.length ?
        <Panel><Text style={styles.body}>{inbox.loading ? "Loading notifications..." : "Your notifications will appear here."}</Text></Panel> : null}
      {inbox.notifications.map((notification) => <Panel key={notification.id}>
        <Text style={styles.heading}>{notification.title}</Text>
        <Text style={styles.body}>{notification.message}</Text>
        <Text style={styles.body}>{new Date(notification.createdAt).toLocaleString()}</Text>
        <View style={styles.row}>
          {!notification.isRead ? <Action title="Mark as read" onPress={() => { void inbox.markAsRead(notification.id); }} /> : null}
          {notification.alertId && (responder && [NotificationType.EMERGENCY_NEARBY, NotificationType.EMERGENCY_REQUEST].includes(notification.type)
            ? <Action title="View response requests" onPress={() => router.setParams({ view: "response" })} />
            : <Action title="View alerts" onPress={() => router.setParams({ view: "alerts" })} />)}
          {notification.payload?.reportId && <Action title="Open report" onPress={() => {
            const id = notification.payload?.reportId;
            if (id) router.push({ pathname: "/reports/details", params: { id } });
          }} />}
        </View>
      </Panel>)}
    </> : <>
      {responding ? <Panel>
        <Text style={styles.heading}>{[user.responderInfo?.responderType, user.responderInfo?.branchName].filter(Boolean).join(" / ") || "Responder"}</Text>
        <Text style={styles.label}>Duty status</Text>
        <View style={styles.row}>
          {(["AVAILABLE","BUSY","OFF_DUTY"] as const).map(status =>
            <Action key={status} title={{AVAILABLE:"Available",BUSY:"Busy",OFF_DUTY:"Off duty"}[status]}
              disabled={changingDuty || user.responderInfo?.status===status} selected={user.responderInfo?.status===status}
              onPress={() => { void changeDuty(status); }} />)}
        </View>
        <Text style={styles.body}>Choose Available to receive new SOS invitations.</Text>
        {dutyError && <Text style={styles.error}>{dutyError}</Text>}
        <Text style={styles.label}>{pending.length} invitations / {accepted.length} assignments</Text>
        {!pending.length && !accepted.length ? <Text style={styles.body}>No pending or accepted alerts.</Text> : null}
        {pending.map((alert) => <Panel key={alert.id}>
          <Text style={styles.body}>SOS invitation · {alert.severity ? readable(alert.severity) : "priority unknown"}</Text>
          {alert.forwardedFrom ? <Text style={styles.body}>Forwarded by {alert.forwardedFrom}</Text> : null}
          {alert.responderStatus === "FORWARDED" ? <Text style={styles.body}>Forwarded</Text> : <View style={styles.row}>
            <Action title="Accept" primary onPress={() => { void change("/responder/accept-alert", { alertId: alert.id }); }} />
            <Action title="Decline" onPress={() => { void change("/responder/reject-alert", { alertId: alert.id }); }} />
          </View>}
          <ForwardInvitation alertId={alert.id} onForwarded={load} />
        </Panel>)}
        {accepted.map((alert) => <Panel key={alert.id}>
          <Text style={styles.heading}>{alert.victimName || "Accepted SOS"}</Text>
          <Text style={styles.body}>{readable(alert.responderStatus ?? alert.status)}</Text>
          <View style={styles.row}>
            {(alert.responderStatus === "ACCEPTED" || !alert.responderStatus) && <Action title="En route"
              onPress={() => { void change("/responder/update-status", { alertId: alert.id, status: "EN_ROUTE" }); }} />}
            {alert.responderStatus === "EN_ROUTE" && <Action title="Arrived"
              onPress={() => { void change("/responder/update-status", { alertId: alert.id, status: "ARRIVED" }); }} />}
            <Action title="Resolve" onPress={() => { void change("/responder/update-status", { alertId: alert.id, status: "RESOLVED" }); }} />
            <Action title="Emergency profile" icon="person" onPress={() => router.push({ pathname: "/emergency-profile", params: { alertId: alert.id } })} />
            <Action title="Directions" onPress={() => router.push({ pathname: "/navigation", params: { alertId: alert.id } })} />
            <Action title="Shared evidence" icon="attach-file"
              onPress={() => router.push({ pathname: "/sos-evidence", params: { id: alert.id, access: "responder" } })} />
          </View>
          <LiveLocation alertId={alert.id} />
        </Panel>)}
      </Panel> : <>
      {loading && !own.length ? <Text style={styles.body}>Loading SOS history...</Text> :
        !own.length ? <Text style={styles.body}>Your SOS history will appear here.</Text> : null}
      {own.map((alert) => <Panel key={alert.id}>
        <Text style={styles.heading}>{alert.status === "WAITING" ? "Waiting for a responder" : alert.status === "ACTIVE" ? "Responder accepted" : alert.canceledAt ? "Cancelled" : readable(alert.status)}</Text>
        {alert.status === "ACTIVE" && <AssignedTeam alertId={alert.id} />}
        <Text style={styles.body}>Recorded {new Date(alert.timeline?.recordedAt ?? alert.triggeredAt).toLocaleString()}</Text>
        {alert.timeline?.firstProviderAcceptedAt && <Text style={styles.body}>
          First notification accepted by a provider {new Date(alert.timeline.firstProviderAcceptedAt).toLocaleString()}
        </Text>}
        {alert.timeline?.firstResponderAcceptedAt && <Text style={styles.body}>
          First responder acknowledged {new Date(alert.timeline.firstResponderAcceptedAt).toLocaleString()}
        </Text>}
        {alert.alertMessage ? <Text style={styles.body}>{alert.alertMessage}</Text> : null}
        <View style={styles.row}><Action title="SOS evidence" icon="attach-file"
          onPress={() => router.push({ pathname: "/sos-evidence", params: { id: alert.id } })} /></View>
        {ongoing(alert.status) && <View style={{ gap: 8 }}>
          {deliveries?.alertId === alert.id && (deliveries.counts.length ? deliveries.counts.map((item) => <Text key={`${item.channel}${item.state}`} style={styles.body}>
            {item.count} {item.channel === "SMS_DEVICE" ? "phone SMS" : readable(item.channel)}, {
              item.state === "UNCONFIRMED" ? "delivery unconfirmed" :
                item.state === "SIMULATED" ? "simulated in test mode" :
                  item.state === "DEVICE_SENT" ? "submitted from phone" :
                    item.state === "RELAY_QUEUED" ? "waiting for linked Android phone" : readable(item.state)}
          </Text>) : <Text style={styles.body}>No provider delivery has been recorded yet.</Text>)}
          <View style={styles.row}>
            <Action title="Cancel SOS" onPress={() => { void change("/sos/cancel", { alertId: alert.id }, "POST"); }} />
            {alert.status === "ACTIVE" && <Action title="Directions" onPress={() => router.push({ pathname: "/navigation", params: { alertId: alert.id } })} />}
          </View>
        </View>}
        <View style={styles.row}><Action title="Incident report" icon="description" onPress={() => { void openReport(alert); }} /></View>
      </Panel>)}
      </>}
    </>}
  </SafetyScreen>;
}

function ForwardInvitation({ alertId, onForwarded }: { alertId: string; onForwarded: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [responders, setResponders] = useState<Responder[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function search() {
    if (!query.trim() || busy) return;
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

  if (!open) return <Action title="Forward invitation" icon="forward" onPress={() => setOpen(true)} />;

  return <View style={{ gap: 8 }}>
    <Text style={styles.label}>Forward to another responder</Text>
    <TextInput accessibilityLabel="Find a responder" placeholder="Name, badge, or branch" value={query}
      onChangeText={setQuery} maxLength={100} style={styles.field} onSubmitEditing={() => { void search(); }} />
    <View style={styles.row}>
      <Action title="Find responders" disabled={busy || !query.trim()} onPress={() => { void search(); }} />
      <Action title="Cancel forwarding" disabled={busy} onPress={() => setOpen(false)} />
    </View>
    {responders.map((responder) => <Action key={responder.id} title={[responder.fullName, responder.badgeNumber, responder.branchName].filter(Boolean).join(" · ")}
      selected={selected.includes(responder.id)} disabled={busy || selected.length >= 20 && !selected.includes(responder.id)}
      onPress={() => setSelected((current) => current.includes(responder.id) ? current.filter((id) => id !== responder.id) : [...current, responder.id])} />)}
    {selected.length ? <Action title={`Forward to ${selected.length} responder${selected.length === 1 ? "" : "s"}`}
      primary disabled={busy} onPress={() => { void forward(); }} /> : null}
    {message ? <Text style={styles.body} accessibilityLiveRegion="polite">{message}</Text> : null}
  </View>;
}
