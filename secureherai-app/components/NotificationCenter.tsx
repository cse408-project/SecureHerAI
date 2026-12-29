import { MaterialIcons, Pressable, ScrollView, Text, View, SafeAreaView } from "../display/Primitives";
import { DisplayControls } from "../display/Preferences";
import { demo } from "../services/demo";
import { router } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { Image, Linking, Modal, Platform, StyleSheet } from "react-native";
import { emergencyNumber } from "../constants/emergency";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import { useTrip } from "../context/TripContext";
import api from "../services/api";
import type { NearbyNotice } from "../services/nearby";
import { activityLabel } from "../services/tripActivity";
import { websocketService } from "../services/websocketService";
import type { Notification } from "../types/notification";
import { Action, palette, styles, useDesktopWeb } from "./SafetyUI";

function activeNotice(notice: NearbyNotice, now = Date.now()) {
  return Date.parse(notice.expiresAt) > now;
}

function useLiveNotices() {
  const { nearby, seen, unreadCount } = useNotifications();
  const { trip, level } = useTrip();
  const [now, setNow] = useState(Date.now);
  const active = nearby.filter(n => activeNotice(n, now));
  const expires = Math.min(...active.map(n => Date.parse(n.expiresAt)));
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [expires]);
  const warning = trip && (level === "YELLOW" || level === "RED")
    ? "trip:" + trip.id + ":" + level + ":" + trip.lastNotification : null;
  const keys = active.map(n => n.id);
  if (warning) keys.push(warning);
  return { active, warning, keys, level, generated: trip?.generated, count: unreadCount + keys.filter(k => !seen.includes(k)).length };
}

export function MobileHeader() {
  return <SafeAreaView edges={["top", "left", "right"]} style={local.header}>
    <Image source={require("../assets/images/secureherai_logo.png")} style={{ width: 30, height: 30 }} resizeMode="contain" />
    <Text copy style={[styles.label, { flex: 1, fontSize: 17 }]}>SecureHerAI</Text>
    <DisplayControls />
    <NotificationBell />
  </SafeAreaView>;
}

export function NotificationBell() {
  const { count } = useLiveNotices();
  const desktop = useDesktopWeb();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={"Notifications, " + count + " unread"}
      accessibilityState={{ expanded: open }} onPress={() => setOpen(true)} style={local.icon}>
      <MaterialIcons name="notifications-none" color={palette.accent} size={26} />
      {count > 0 && <Text style={local.badge}>{count > 99 ? "99+" : count}</Text>}
    </Pressable>
    {open && <Modal transparent visible onRequestClose={close} animationType="fade">
      <View style={desktop ? local.overlay : { flex: 1 }}>
        {desktop && <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />}
        <SafeAreaView accessibilityViewIsModal style={desktop ? local.dropdown : local.full}>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Text copy accessibilityRole="header" style={styles.heading}>Notifications</Text>
            <Pressable accessibilityLabel="Close notifications" accessibilityRole="button" style={local.icon} onPress={close}>
              <MaterialIcons name="close" color={palette.ink} size={24} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            <NotificationFeed compact={desktop} onClose={close} />
          </ScrollView>
          {desktop && <Action title="View all notifications" onPress={() => {
            close();
            router.push({ pathname: "/(tabs)/sos", params: { view: "inbox" } });
          }} />}
        </SafeAreaView>
      </View>
    </Modal>}
  </>;
}

const filters = ["All", "Unread", "Nearby"] as const;
type Filter = typeof filters[number];

export function NotificationFeed({ nearbyOnly, compact, onClose }: {
  nearbyOnly?: boolean; compact?: boolean; onClose?: () => void;
}) {
  const inbox = useNotifications();
  const { user } = useAuth();
  const { active, warning, level, generated, keys, count } = useLiveNotices();
  const [filter, setFilter] = useState<Filter>(nearbyOnly ? "Nearby" : "All");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Notification[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(v => v + 1);
  const size = compact ? 5 : 12;
  const unread = filter === "Unread";
  const onlyNearby = filter === "Nearby";
  const change = (next: Filter, index = 0) => {
    setFilter(next);
    setPage(index);
    setRows(null);
    setFailed(false);
    setError("");
    refresh();
  };
  const refreshCount = useEffectEvent(() => { void inbox.refreshNotificationCount(); });
  useEffect(() => {
    refreshCount();
    const off = websocketService.addMessageListener(message => {
      if (!message.type.endsWith("_LOCATION")) refresh();
    });
    const timer = setInterval(refresh, 30000);
    return () => { off(); clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (onlyNearby || (Platform.OS === "web" && navigator.onLine === false)) return;
    const request = new AbortController();
    async function load() {
      const result = await (unread ? api.getUnreadNotifications(page, size, request.signal) : api.getNotifications(page, size, request.signal));
      if (request.signal.aborted) return;
      setFailed(!result.success);
      if (!result.success) return;
      const list: Notification[] = result.data.notifications;
      const length = result.data.totalCount ?? list.length;
      if (page && page * size >= length) { setPage(0); return; }
      setTotal(length);
      setRows(list.map(row => ({
        ...row, id: String(row.id), isRead: row.isRead ?? (row.status === "READ" || row.status === "FAILED" || !!row.readAt),
      })));
    }
    void load().catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [revision, onlyNearby, unread, page, size, inbox.unreadCount, inbox.syncFailed]);

  async function mark(id?: string) {
    setError("");
    if (!id) inbox.acknowledge(keys);
    if (id ? await inbox.markAsRead(id) : await inbox.markAllAsRead()) refresh();
    else setError("Couldn't update read status. Please try again.");
  }

  function open(row: Notification) {
    if (!row.isRead) void mark(row.id);
    const { reportId, screen } = row.payload ?? {};
    if (row.type === "EMERGENCY_TRUSTED_CONTACT") {
      onClose?.();
      router.push({ pathname: "/trusted-sos", params: { id: String(row.id) } });
    } else if (reportId) {
      onClose?.();
      router.push({ pathname: "/reports/details", params: { id: String(reportId) } });
    } else if (screen === "identity" || screen === "responder") {
      onClose?.();
      if (screen === "responder") router.push("/responder-access");
      else router.push({ pathname: "/(tabs)/settings", params: { edit: "profile" } });
    } else if (row.alertId || row.payload?.alertId) {
      const response = user?.role === "RESPONDER" && ["EMERGENCY_NEARBY","EMERGENCY_REQUEST"].includes(row.type);
      onClose?.();
      router.push({ pathname: "/(tabs)/sos", params: { view: response ? "response" : "alerts" } });
    }
  }

  async function showArea(id: string) {
    try {
      const area = await api.request<NearbyNotice>("/nearby/notices/" + encodeURIComponent(id));
      if (!activeNotice(area)) throw new Error();
      inbox.acknowledge([id]);
      await Linking.openURL("https://www.openstreetmap.org/#map=14/" + area.latitude + "/" + area.longitude);
    } catch {
      setError("This area is unavailable. The notice may have ended.");
      void inbox.refreshNotificationCount();
    }
  }

  const nearby = page ? [] : active.filter(n => !unread || !inbox.seen.includes(n.id));
  const showTrip = !page && !onlyNearby && warning && (!unread || !inbox.seen.includes(warning));
  return <View style={{ gap: 10 }}>
    <View style={styles.row}>
      {!compact && filters.map(item => <Action key={item} title={item} selected={filter === item}
        onPress={() => change(item)} />)}
      {count > 0 && !onlyNearby && <Action title="Mark all as read" variant="quiet" icon="done-all" onPress={() => void mark()} />}
    </View>
    {inbox.syncFailed && <View style={styles.row}>
      <Text copy style={styles.body} accessibilityLiveRegion="polite">Updates paused. Notifications may be out of date.</Text>
      <Action title="Retry updates" icon="refresh" onPress={() => { void inbox.refreshNotificationCount(); refresh(); }} />
    </View>}
    {!!error && <Text copy accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!!showTrip && !!warning && <View style={[local.item, { backgroundColor: level === "RED" ? palette.dangerPale : "#fff5d8" }]}>
      <Text style={styles.label}>{activityLabel(level, generated)} near you</Text>
      <Action title="Open safety map" icon="map" onPress={() => {
        inbox.acknowledge([warning]);
        onClose?.();
        router.push("/(tabs)/map");
      }} />
    </View>}
    {nearby.map(n => <View key={n.id} style={[local.item, { backgroundColor: palette.dangerPale }]}>
      <Text copy style={styles.label}>{inbox.seen.includes(n.id) ? "Nearby SOS" : "New nearby SOS"}</Text>
      <Text copy style={styles.body}>Approximate area only. Expires at {new Date(n.expiresAt).toLocaleTimeString()}.</Text>
      <View style={styles.row}>
        <Action title="View area" onPress={() => void showArea(n.id)} />
        <Action disabled={demo} title={"Call " + emergencyNumber} icon="call" onPress={() => void Linking.openURL("tel:" + emergencyNumber).catch(() => setError("Open your phone to call " + emergencyNumber + "."))} />
        {!inbox.seen.includes(n.id) && <Action title="Mark as read" variant="quiet" onPress={() => inbox.acknowledge([n.id])} />}
      </View>
    </View>)}
    {!onlyNearby && rows?.map(row => <Pressable key={row.id} accessibilityRole="button" onPress={() => open(row)}
      style={[local.item, !row.isRead && { backgroundColor: palette.pale }]}>
      <Text style={styles.label}>{!row.isRead ? "●  " : ""}{row.title}</Text>
      {row.type === "EMERGENCY_TRUSTED_CONTACT"
        ? <Text copy style={[styles.label, { color: palette.accent }]}>View SOS details and call options</Text>
        : <Text style={styles.body}>{row.message}</Text>}
      <Text style={{ color: palette.muted, fontSize: 13 }}>{new Date(row.createdAt).toLocaleString()}</Text>
    </Pressable>)}
    {inbox.syncFailed ? null : failed ? <Action title="Couldn't load notifications. Retry" onPress={refresh} />
      : !onlyNearby && !rows ? <Text copy style={styles.body}>Loading notifications…</Text>
      : !nearby.length && !showTrip && (onlyNearby || !rows?.length) ?
        <Text copy style={styles.body}>{onlyNearby ? "No active nearby notices." : unread ? "You're all caught up." : "No notifications yet."}</Text> : null}
    {!compact && !onlyNearby && total > size && <View style={styles.row}>
      <Action title="Previous" disabled={!page} onPress={() => change(filter, page - 1)} />
      <Text style={styles.body}>{page + 1} of {Math.ceil(total / size)}</Text>
      <Action title="Next" disabled={(page + 1) * size >= total} onPress={() => change(filter, page + 1)} />
    </View>}
  </View>;
}

const local = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 4,
    backgroundColor: palette.paper, borderBottomWidth: 1, borderBottomColor: palette.line },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: 0, right: 0, minWidth: 18, lineHeight: 18, borderRadius: 10, textAlign: "center",
    paddingHorizontal: 3, color: palette.paper, backgroundColor: palette.danger, fontWeight: "700", fontSize: 11 },
  overlay: { flex: 1, alignItems: "flex-end", paddingTop: 68, paddingRight: "6%", backgroundColor: "#21113f33" },
  dropdown: { width: 420, maxHeight: "86%", padding: 16, borderRadius: 16, gap: 10, backgroundColor: palette.paper },
  full: { flex: 1, backgroundColor: palette.paper, padding: 16, gap: 10 },
  item: { padding: 14, gap: 6, borderRadius: 12, backgroundColor: palette.paper, borderWidth: 1, borderColor: palette.line },
});
