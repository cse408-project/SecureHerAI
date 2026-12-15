import { Text, View } from "../display/Primitives";
import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useAlert } from "../context/AlertContext";
import { ApiRequestError } from "../services/api";
import { changeClaim, claimLabels, claimReport, getCollaboration, setReportAttribution,
  type ClaimAction, type Collaboration, type ReportClaim } from "../services/reportCollaboration";
import { Action, Field, Panel, SafetySwitch, styles } from "./SafetyUI";

export default function ReportCollaboration({ reportId, visibility, anonymous, refreshReport }: {
  reportId: string; visibility: string; anonymous: boolean; refreshReport: () => Promise<void>;
}) {
  const { showConfirmAlert } = useAlert();
  const [data, setData] = useState<Collaboration>();
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [attributed, setAttributed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useFocusEffect(useCallback(() => {
    let active = true;
    setData(undefined);
    setError("");
    void getCollaboration(reportId).then(result => {
      if (active) setData(result);
    }).catch(cause => {
      if (active && !(cause instanceof ApiRequestError && cause.status === 404)) setError("Could not load report co-authorship.");
    });
    return () => { active = false; };
  }, [reportId]));

  async function perform(task: () => Promise<void>, refresh = false) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await task();
      if (refresh) await refreshReport();
      setData(await getCollaboration(reportId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update co-authorship.");
    } finally { setBusy(false); }
  }

  function change(claim: ReportClaim, action: ClaimAction) {
    void perform(() => changeClaim(claim, action), action === "LEAVE" || action === "ACCEPT_TRANSFER");
  }

  if (!data) return error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null;
  if (visibility === "private" && !data.primary && !data.claims.length) return null;
  const own = data.myClaim;
  const canShowName = visibility === "public" && !anonymous;

  return <Panel>
    <Text copy accessibilityRole="header" style={styles.heading}>Report co-authors</Text>
    {data.attribution.length > 0 && <Text style={styles.body}>{data.attribution.join(", ")}</Text>}
    {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {(data.primary || own?.status === "APPROVED") && canShowName && <View style={styles.row}>
      <Text copy style={styles.body}>Show my name on this report</Text>
      <SafetySwitch accessibilityLabel="Show my name on this report" value={data.attributed} disabled={busy}
        onValueChange={value => { void perform(() => setReportAttribution(reportId, value)); }} />
    </View>}
    {data.canClaim && !writing && <Action title="Claim this report" icon="group-add" onPress={() => setWriting(true)} />}
    {data.canClaim && writing && <>
      <Text copy style={styles.body}>The primary author will see your explanation privately.</Text>
      <Field label="Explain how you were involved" value={note} onChangeText={setNote} multiline maxLength={1000} />
      {canShowName && <View style={styles.row}>
        <Text copy style={styles.body}>Show my name if approved</Text>
        <SafetySwitch accessibilityLabel="Show my name if approved" value={attributed} disabled={busy} onValueChange={setAttributed} />
      </View>}
      <View style={styles.row}>
        <Action title="Send claim" primary disabled={busy || !note.trim()} onPress={() => {
          void perform(async () => {
            await claimReport(reportId, note.trim(), canShowName && attributed);
            setWriting(false);
            setNote("");
          });
        }} />
        <Action title="Cancel" disabled={busy} onPress={() => setWriting(false)} />
      </View>
    </>}
    {own && <View style={{ gap: 8 }}>
      <Text copy style={styles.label}>Your claim · {claimLabels[own.status]}</Text>
      {own.status === "PENDING" && <Action title="Withdraw claim" disabled={busy} onPress={() => change(own, "WITHDRAW")} />}
      {own.status === "APPROVED" && <View style={styles.row}>
        <Action title="Leave report" disabled={busy} onPress={() => showConfirmAlert("Leave report",
          "You’ll lose access to edit this report and add attachments.", () => change(own, "LEAVE"))} />
        {own.transferOffered && <Action title="Accept primary authorship" disabled={busy} onPress={() => showConfirmAlert(
          "Accept primary authorship", "You’ll control report visibility, deletion, and decisions on new co-author claims.",
          () => change(own, "ACCEPT_TRANSFER"))} />}
      </View>}
    </View>}
    {data.primary && !data.claims.length && <Text copy style={styles.body}>No co-author claims yet.</Text>}
    {data.claims.map(claim => <View key={claim.id} style={{ gap: 8 }}>
      <Text style={styles.label}>{claimLabels[claim.status]}{claim.flagged ? " · Flagged for review" : ""}</Text>
      {claim.note ? <Text style={styles.body}>{claim.note}</Text> : null}
      {data.primary && <View style={styles.row}>
        {claim.status === "PENDING" && <>
          <Action title="Approve claim" primary disabled={busy || visibility === "private"} onPress={() => showConfirmAlert(
            "Approve co-authorship", "The co-author can edit the incident description and manage their own attachments. Private attachments and linked SOS stay restricted.",
            () => change(claim, "APPROVE"))} />
          <Action title="Decline claim" disabled={busy} onPress={() => change(claim, "DECLINE")} />
        </>}
        {claim.status === "APPROVED" && <>
          <Action title="Remove co-author" disabled={busy} onPress={() => showConfirmAlert("Remove co-author",
            "They’ll lose editing access. Attachments already added to the report stay in place.", () => change(claim, "REMOVE"))} />
          {claim.transferOffered ? <Action title="Cancel transfer offer" disabled={busy} onPress={() => change(claim, "CANCEL_TRANSFER")} /> :
            data.canTransfer && <Action title="Offer primary authorship" disabled={busy} onPress={() => showConfirmAlert(
              "Offer primary authorship", "If they accept, they’ll see the full report location and its attachments. They’ll control visibility and deletion, and you’ll become a co-author.",
              () => change(claim, "OFFER_TRANSFER"))} />}
        </>}
        <Action title={claim.muted ? "Allow future claims" : "Mute future claims"} disabled={busy}
          onPress={() => change(claim, claim.muted ? "UNMUTE" : "MUTE")} />
        {!claim.flagged && <Action title="Flag claim" disabled={busy} onPress={() => change(claim, "FLAG")} />}
      </View>}
    </View>)}
  </Panel>;
}
