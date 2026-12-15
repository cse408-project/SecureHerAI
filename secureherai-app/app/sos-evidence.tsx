import { Text, View } from "../display/Primitives";
import { useCallback, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import ReportAttachments, { useReportAttachments } from "../components/ReportAttachments";
import AttachmentViewer from "../components/AttachmentViewer";
import { Action, PageTitle, Panel, SafetyScreen, SafetySwitch, styles } from "../components/SafetyUI";
import api from "../services/api";

type Evidence = { id: string; reference: string; sharedWithResponders: boolean };

export default function SosEvidence() {
  const { id, record, access } = useLocalSearchParams<{ id?: string; record?: string; access?: string }>();
  const canEdit = access !== "responder";
  const attachments = useReportAttachments(`sos-evidence:${id ?? ""}`);
  const [files, setFiles] = useState<Evidence[]>([]);
  const [view, setView] = useState<string>();
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/sos/alerts/${id}/evidence`;

  const load = useCallback(async () => {
    if (!id) return;
    try { setFiles(await api.request<Evidence[]>(path)); }
    catch { setError("Could not open evidence for this SOS."); }
  }, [id, path]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  function back() {
    if (router.canGoBack()) router.back();
    else router.replace(canEdit ? "/(tabs)" : "/(tabs)/sos");
  }

  async function save() {
    if (!id || busy || !attachments.files.length) return;
    setBusy(true);
    setError("");
    try {
      const references = await attachments.upload();
      for (const reference of references) {
        await api.request<Evidence>(path, { method: "POST", body: JSON.stringify({ reference, sharedWithResponders: share }) });
      }
      back();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the evidence.");
    } finally {
      setBusy(false);
    }
  }

  async function update(item: Evidence, remove = false) {
    if (busy) return;
    setBusy(true);
    try {
      if (remove) await api.request<void>(`${path}/${item.id}`, { method: "DELETE" });
      else await api.request<Evidence>(path, { method: "POST", body: JSON.stringify({
        reference: item.reference, sharedWithResponders: !item.sharedWithResponders,
      }) });
      await load();
    } catch {
      setError("Could not update this attachment.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="SOS evidence" description="Photos, recordings, video and PDFs for this alert."
      action={<Action title="Back" icon="arrow-back" disabled={busy} onPress={() => {
        void attachments.discard();
        back();
      }} />} />
    {!!(error) && <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    {files.length ? <Panel>
      <Text copy style={styles.heading}>Saved attachments</Text>
      {files.map((item, index) => <View key={item.id} style={styles.row}>
        <Action title={`View attachment ${index + 1}`} icon="visibility" onPress={() => setView(item.reference)} />
        {canEdit && <>
          <Action title={item.sharedWithResponders ? "Stop sharing" : "Share with assigned responders"} disabled={busy}
            onPress={() => { void update(item); }} />
          <Action title="Remove" disabled={busy} onPress={() => { void update(item, true); }} />
        </>}
      </View>)}
    </Panel> : !canEdit ? <Panel><Text copy style={styles.body}>No evidence has been shared with you.</Text></Panel> : null}
    {!!(id && canEdit) && <>
      <ReportAttachments attachments={attachments} disabled={busy} startAudio={record === "1"} />
      <Panel>
        <View style={styles.row}>
          <SafetySwitch accessibilityLabel="Share with assigned responders" value={share} onValueChange={setShare} disabled={busy} />
          <Text copy style={[styles.body, { flex: 1 }]}>Share new evidence with assigned responders while this SOS is active</Text>
        </View>
        <Action title={busy ? "Saving..." : "Save evidence"} primary disabled={busy || !attachments.files.length}
          onPress={() => { void save(); }} />
      </Panel>
    </>}
    {!!(view) && <AttachmentViewer reference={view} onClose={() => setView(undefined)} />}
  </SafetyScreen>;
}
