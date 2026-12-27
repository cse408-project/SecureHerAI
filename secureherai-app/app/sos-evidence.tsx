import { Text, View } from "../display/Primitives";
import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import ReportAttachments, { useReportAttachments } from "../components/ReportAttachments";
import AttachmentViewer from "../components/AttachmentViewer";
import { Action, PageTitle, Panel, SafetyScreen, styles } from "../components/SafetyUI";
import EvidenceAccess from "../components/EvidenceAccess";
import { useAlert } from "../context/AlertContext";
import { linkEvidence } from "../services/caseEvidence";
import api from "../services/api";

import { useCaseFiles, type Evidence } from "../components/LinkedEvidence";

export default function SosEvidence() {
  const { id, access } = useLocalSearchParams<{ id?: string; access?: string }>();
  const { showConfirmAlert } = useAlert();
  const [busy, setBusy] = useState(false);
  const { files, owner, canEdit, view, setView, path, load, error, setError } = useCaseFiles(id);
  const attachments = useReportAttachments(`sos-evidence:${id ?? ""}`, Math.max(0, 2 - files.filter(file => !file.reportId).length));

  function back() {
    if (router.canGoBack()) router.back();
    else router.replace(!access ? "/(tabs)" : "/(tabs)/sos");
  }

  async function save() {
    if (!id || busy || attachments.capturing || attachments.picking || !attachments.files.length) return;
    setBusy(true);
    setError("");
    try {
      const references = await attachments.upload();
      for (const reference of references) await linkEvidence({alertId: id}, reference);
      attachments.committed();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the evidence.");
    } finally {
      setBusy(false);
    }
  }

  async function update(item: Evidence, allow?: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (item.reportId) {
        if (allow === undefined) {
          const result = await api.deleteEvidence(item.reportId, item.reference);
          if (!result.success) throw new Error(result.error);
        } else await api.request("/report/evidence/visibility", { method: "PUT",
          body: JSON.stringify({ reportId: item.reportId, reference: item.reference, allow }) });
      } else if (allow === undefined) await api.request<void>(`${path}/${item.id}`, { method: "DELETE" });
      else await api.request<void>(`${path}/${item.id}/public?allow=${allow}`, { method: "PUT" });
      await load();
    } catch {
      setError("Could not update this attachment.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="SOS evidence"
      action={<Action title="Back" icon="arrow-back" disabled={busy || attachments.capturing || attachments.picking} onPress={() => {
        void attachments.discard();
        back();
      }} />} />
    {!!(error) && <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    {files.length ? <Panel>
      <Text copy style={styles.heading}>Saved attachments</Text>
      {files.map((item, index) => <View key={item.id} style={{ gap: 6 }}>
        <EvidenceAccess index={index} published={item.publicAllowed} publicReport={item.publicReport} voice={item.voiceTrigger} disabled={busy}
          icon={item.contentType?.startsWith("audio/") ? "headphones" : item.contentType?.startsWith("video/") ? "videocam"
            : item.contentType === "application/pdf" ? "picture-as-pdf" : "image"}
          onView={() => setView(item.reference)}
          onRemove={(canEdit && (item.mine ?? owner)) || (owner && item.reportId) ? () => showConfirmAlert("Remove attachment",
            "Remove this file from the SOS and report?", () => void update(item), undefined, "error") : undefined}
          onChange={canEdit && (item.mine ?? owner) ? allow => void update(item, allow) : undefined} />
        {!item.sharedWithResponders && <Text copy style={styles.body}>Previously saved without responder access.</Text>}
      </View>)}
    </Panel> : canEdit === false && !error ? <Panel><Text copy style={styles.body}>No evidence has been shared with you.</Text></Panel> : null}
    {canEdit == null && !error && <Text copy style={styles.body}>Loading...</Text>}
    {canEdit == null && !!error && <Action title="Retry" onPress={() => void load()} />}
    {!!id && canEdit && <>
      <ReportAttachments attachments={attachments} target={{ alertId: id }} onSaved={load} disabled={busy} />
      {attachments.files.length > 0 && <Action loading={busy} title={busy ? "Saving..." : "Save evidence"}
        primary disabled={busy || attachments.capturing || attachments.picking} onPress={() => void save()} />}
    </>}
    {!!(view) && <AttachmentViewer reference={view} onClose={() => setView(undefined)} />}
  </SafetyScreen>;
}
