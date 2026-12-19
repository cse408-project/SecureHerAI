import { Text } from "../../display/Primitives";
import { useCallback, useRef, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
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
  const [capacity, setCapacity] = useState<{ id: string; slots: number }>();
  const slots = capacity && capacity.id === target ? capacity.slots : undefined;
  const generation = useRef(0);
  const attachments = useReportAttachments(`report-evidence:${target ?? ""}`, slots);
  const refreshSlots = useCallback(async () => {
    if (!target) return;
    const request = ++generation.current;
    try {
      const result = await api.getReportDetails(target);
      if (request !== generation.current) return;
      if (!result.report) throw new Error(result.error);
      setCapacity({ id: target, slots: result.report.attachmentSlots ?? (result.report.canAddEvidence ? 2 : 0) });
      setError("");
    } catch {
      if (request === generation.current) setError("Report could not be opened.");
    }
  }, [target]);
  useFocusEffect(useCallback(() => {
    void refreshSlots();
    return () => { generation.current++; };
  }, [refreshSlots]));

  function openReport() {
    router.dismissTo(target ? { pathname: "/reports/details", params: { id: target } } : "/(tabs)/reports");
  }

  async function save() {
    if (!target || inFlight.current || attachments.capturing || attachments.picking || !attachments.files.length) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const evidence = await attachments.upload();
      const result = await api.uploadEvidence({ reportId: target, evidence, description: description.trim() || undefined });
      if (!result.success) throw new Error(result.error ?? "Could not attach evidence.");
      attachments.committed();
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
      action={<Action title="Back" icon="arrow-back" disabled={busy || attachments.picking || attachments.capturing} onPress={() => {
        void attachments.discard().then(openReport);
      }} />} />
    {!target ? <Text copy style={styles.error}>Choose a report before adding evidence.</Text> : <>
      <Panel>
        <Field label="Evidence description (optional)" value={description} onChangeText={setDescription}
          multiline style={{ minHeight: 90, textAlignVertical: "top" }} editable={!busy} />
      </Panel>
      <ReportAttachments attachments={attachments} target={{reportId: target, description: description.trim() || undefined}} onSaved={refreshSlots} disabled={busy || slots == null} />
      {error ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
      {attachments.files.length > 0 && <Action loading={Boolean(busy)} title={busy ? "Saving evidence..." : "Save evidence"} icon="check" primary
        disabled={busy || attachments.capturing || attachments.picking || !attachments.files.length} onPress={() => { void save(); }} />}
    </>}
  </SafetyScreen>;
}
