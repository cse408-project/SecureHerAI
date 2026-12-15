import { Text, View } from "../display/Primitives";
import { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { useAlert } from "../context/AlertContext";
import { changeClaim, claimLabels, getReportClaims, type ReportClaim } from "../services/reportCollaboration";
import { reportTypes } from "../types/report";
import { Action, Panel, styles } from "./SafetyUI";

export default function ReportClaimsInbox() {
  const { showConfirmAlert } = useAlert();
  const [inbox, setInbox] = useState<Awaited<ReturnType<typeof getReportClaims>>>();
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");

  useFocusEffect(useCallback(() => {
    let current = true;
    void getReportClaims().then(data => { if (current) { setInbox(data); setError(""); } })
      .catch(() => { if (current) setError("Could not load co-author claims."); });
    return () => { current = false; };
  }, []));

  async function withdraw(claim: ReportClaim, leave = false) {
    try {
      setError("");
      await changeClaim(claim, leave ? "LEAVE" : "WITHDRAW");
      setInbox(await getReportClaims());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update your claim."); }
  }

  const openReport = (reportId: string) => router.push({ pathname: "/reports/details", params: { id: reportId } });
  if (!inbox && !error) return null;

  return <Panel>
    <View style={styles.pageTitle}>
      <Text copy accessibilityRole="header" style={styles.heading}>Co-author claims</Text>
      <Action title={expanded ? "Hide claims" : `View claims${inbox?.received.length ? ` (${inbox.received.length} pending)` : ""}`}
        onPress={() => setExpanded(open => !open)} />
    </View>
    {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {expanded && inbox && <>
      <Text copy style={styles.label}>Awaiting your decision</Text>
      {inbox.received.length ? inbox.received.map(claim => <View key={claim.id} style={{ gap: 8 }}>
        <Text style={styles.body} numberOfLines={3}>{claim.note}</Text>
        <Action title="Review claim" onPress={() => openReport(claim.reportId)} />
      </View>) : <Text copy style={styles.body}>No claims are waiting for you.</Text>}
      <Text copy style={styles.label}>Your requests</Text>
      {inbox.sent.length ? inbox.sent.map(claim => <View key={claim.id} style={{ gap: 8 }}>
        <Text style={styles.body}>{reportTypes.find(([value]) => value === claim.incidentType)?.[1] ?? "Incident report"} · {claimLabels[claim.status]}</Text>
        <View style={styles.row}>
          {!!(claim.incidentType) && <Action title={claim.transferOffered ? "Review ownership offer" : "View report"}
            onPress={() => openReport(claim.reportId)} />}
          {claim.status === "PENDING" && <Action title="Withdraw claim" onPress={() => { void withdraw(claim); }} />}
          {claim.status === "APPROVED" && !claim.incidentType && <Action title="Leave report" onPress={() => showConfirmAlert(
            "Leave report", "End your co-authorship of this report?", () => { void withdraw(claim, true); })} />}
        </View>
      </View>) : <Text copy style={styles.body}>You haven’t requested co-authorship.</Text>}
    </>}
  </Panel>;
}
