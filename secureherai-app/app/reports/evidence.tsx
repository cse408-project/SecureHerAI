import { Text } from "../../display/Primitives";
import { useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import ReportAttachments, { useReportAttachments } from "../../components/ReportAttachments";
import { Action, Field, PageTitle, Panel, SafetyScreen, styles } from "../../components/SafetyUI";
import api from "../../services/api";

export default function EvidenceUploadScreen() {
  const { reportId, id } = useLocalSearchParams<{ reportId?: string; id?: string }>();
  const target = reportId ?? id;
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const attachments = useReportAttachments(`report-evidence:${target ?? ""}`);

  function openReport() {
    router.dismissTo(target ? { pathname: "/reports/details", params: { id: target } } : "/(tabs)/reports");
  }

  async function save() {
    if (!target || inFlight.current || attachments.picking || !attachments.files.length) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const evidence = await attachments.upload();
      const result = await api.uploadEvidence({ reportId: target, evidence, description: description.trim() || undefined });
      if (!result.success) throw new Error(result.error ?? "Could not attach evidence.");
      openReport();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not attach evidence.");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return <SafetyScreen>
    <PageTitle title="Add evidence" description="Attach files to an existing report."
      action={<Action title="Back" icon="arrow-back" disabled={busy || attachments.picking} onPress={() => {
        void attachments.discard().then(openReport);
      }} />} />
    {!target ? <Text copy style={styles.error}>Choose a report before adding evidence.</Text> : <>
      <Panel>
        <Field label="Evidence description (optional)" value={description} onChangeText={setDescription}
          multiline style={{ minHeight: 90, textAlignVertical: "top" }} editable={!busy} />
      </Panel>
      <ReportAttachments attachments={attachments} disabled={busy} />
      {error ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
      <Action title={busy ? "Saving evidence..." : "Save evidence"} icon="check" primary
        disabled={busy || attachments.picking || !attachments.files.length} onPress={() => { void save(); }} />
    </>}
  </SafetyScreen>;
}
