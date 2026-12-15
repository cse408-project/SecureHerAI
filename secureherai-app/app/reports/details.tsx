import { Text, View } from "../../display/Primitives";
import GeneratedFlag from "../../components/GeneratedFlag";
import { useCallback, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import api from "../../services/api";
import media from "../../services/media";
import MediaImage from "../../components/MediaImage";
import AttachmentViewer from "../../components/AttachmentViewer";
import ReportCollaboration from "../../components/ReportCollaboration";
import { Action, Field, PageTitle, Panel, SafetyScreen, styles } from "../../components/SafetyUI";
import LocationSelectionModal, { type SelectedLocation } from "../../components/LocationSelectionModal";
import { useAlert } from "../../context/AlertContext";
import { useAuth } from "../../context/AuthContext";
import type { ReportDetails, UpdateReportRequest } from "../../types/report";
import { reportTypes, reportVisibilities } from "../../types/report";

export default function ReportDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { showConfirmAlert } = useAlert();
  const { user } = useAuth();
  const [report, setReport] = useState<ReportDetails | null>(null);
  const [draft, setDraft] = useState<UpdateReportRequest | null>(null);
  const [location, setLocation] = useState<SelectedLocation>();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<string>();

  const load = useCallback(async () => {
    if (!id) { setMessage("Choose a report to view."); return; }
    try {
      const result = await api.getReportDetails(id);
      if (!result.success || !result.report) throw new Error(result.error ?? "Report could not be opened.");
      setReport(result.report);
      setMessage("");
    } catch (error) {
      setReport(null);
      setPreview(undefined);
      setDraft(null);
      setMessage(error instanceof Error ? error.message : "Report could not be opened.");
    }
  }, [id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const result = await api.updateReport({
        ...draft, ...(location ? { location: { latitude: String(location.latitude), longitude: String(location.longitude) },
          address: location.address } : {}),
      });
      if (!result.success) throw new Error(result.error ?? "Changes could not be saved.");
      setDraft(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Changes could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteEvidence(reference: string) {
    if (!report) return;
    try {
      const result = await api.deleteEvidence(report.reportId, reference);
      if (!result.success) throw new Error(result.error ?? "Attachment could not be removed.");
      await media.deleteFileByUrl(reference).catch(() => {});
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Attachment could not be removed.");
    }
  }

  return <SafetyScreen>
    <PageTitle title="Incident report"
      action={<Action title="Back" icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/reports")} />} />
    {message ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{message}</Text> : null}
    {!report && !message ? <Text copy style={styles.body}>Loading report...</Text> : null}
    {report && <Panel>
      {draft ? <>
        <Text copy style={styles.heading}>Edit report</Text>
        <Field label="Incident description" value={draft.description} multiline
          style={{ minHeight: 100, textAlignVertical: "top" }} maxLength={2000}
          onChangeText={(description) => setDraft({ ...draft, description })} />
        {!report.narrativeOnly && report.canManageReport && <>
        <Text copy style={styles.label}>Incident type</Text>
        <View style={styles.row}>
          {reportTypes.map(([type, label]) => <Action key={type} title={label} selected={draft.incidentType === type}
            onPress={() => setDraft({ ...draft, incidentType: type })} />)}
        </View>
        <Text copy style={styles.label}>Visibility</Text>
        <View style={styles.row}>
          {reportVisibilities.map(([value, label]) => <Action key={value} title={label} selected={draft.visibility === value}
            onPress={() => setDraft({ ...draft, visibility: value })} />)}
        </View>
        <View style={styles.row}>
          <Action title="Report anonymously" selected={draft.anonymous} onPress={() => setDraft({ ...draft, anonymous: !draft.anonymous })} />
        </View>
        </>}
        {!report.narrativeOnly && <Action title="Change location" icon="place" onPress={() => setPicking(true)} />}
        {location ? <Text style={styles.body}>{location.address || `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`}</Text> : null}
        <View style={styles.row}>
          <Action title="Cancel" disabled={busy} onPress={() => setDraft(null)} />
          <Action title={busy ? "Saving..." : "Save changes"} primary disabled={busy || (draft.description?.trim().length ?? 0) < 10} onPress={() => { void save(); }} />
        </View>
      </> : <>
        {report.generated && <GeneratedFlag />}
        <Text style={styles.heading}>{reportTypes.find(([value]) => value === report.incidentType)?.[1] ?? report.incidentType}</Text>
        <Text style={styles.body}>{report.description}</Text>
        <Text style={styles.body}>{new Date(report.incidentTime).toLocaleString()} · {reportVisibilities.find(([key]) => key === report.visibility)?.[1]}</Text>
        <Text style={[styles.label, { textTransform: "capitalize" }]}>{report.status.toLowerCase().replaceAll("_", " ")}</Text>
        {report.location?.latitude != null && report.location?.longitude != null && <Text style={styles.body}>
          {report.address || `${report.location.latitude}, ${report.location.longitude}`}
        </Text>}
        {(report.canEdit || report.canAddEvidence || report.canManageReport) && <View style={styles.row}>
          {report.canManageReport && user?.userId === report.userId && <Action title="Link district history" icon="history"
            onPress={() => router.push({ pathname: "/archive", params: { report: report.reportId } })} />}
          {report.canEdit && <Action title={report.narrativeOnly ? "Edit description" : "Edit report"} onPress={() => {
            setLocation(undefined);
            setDraft({ reportId: report.reportId, description: report.description, expectedUpdatedAt: report.updatedAt,
              ...(report.canManageReport ? { incidentType: report.incidentType as UpdateReportRequest["incidentType"],
                visibility: report.visibility as UpdateReportRequest["visibility"], anonymous: report.anonymous } : {}) });
          }} />}
          {report.canAddEvidence && <Action title="Add attachments" onPress={() => router.push({ pathname: "/reports/evidence", params: { id: report.reportId, reportId: report.reportId } })} />}
          {report.canManageReport && user?.userId === report.userId ? <Action title="Delete report" onPress={() => showConfirmAlert("Delete report", "Remove this incident report?",
            () => {
              void api.deleteReport(report.reportId).then(async (result) => {
                if (!result.success) throw new Error(result.error ?? "Report could not be deleted.");
                await Promise.allSettled(report.evidence.map(media.deleteFileByUrl));
                router.dismissTo("/(tabs)/reports");
              }).catch((error) => setMessage(error.message));
            }, undefined, "error")} /> : null}
        </View>}
      </>}
    </Panel>}
    {report && !draft && <ReportCollaboration key={JSON.stringify([report.reportId, report.visibility, report.anonymous])} reportId={report.reportId} visibility={report.visibility}
      anonymous={report.anonymous} refreshReport={load} />}
    {report?.evidence?.length ? <Panel>
      <Text copy style={styles.heading}>Attachments</Text>
      {report.evidence.map((reference, index) => <View key={reference} style={{ gap: 6 }}>
        {/\.(jpg|jpeg|png|webp|gif)$/i.test(reference) ? <MediaImage source={{ uri: reference }}
          style={{ height: 180, width: "100%", borderRadius: 10 }} resizeMode="contain" /> : null}
        <View style={styles.row}>
          <Action title={`View attachment ${index + 1}`} onPress={() => setPreview(reference)} />
          {report.removableEvidence?.includes(reference) ? <Action title="Remove attachment" onPress={() => showConfirmAlert("Remove attachment", "Remove this file from the report?",
            () => { void deleteEvidence(reference); }, undefined, "error")} /> : null}
        </View>
      </View>)}
    </Panel> : null}
    {!!(preview) && <AttachmentViewer reference={preview} onClose={() => setPreview(undefined)} />}
    <LocationSelectionModal visible={picking} onClose={() => setPicking(false)} onLocationSelect={setLocation}
      initialLocation={location ?? report?.location} />
  </SafetyScreen>;
}
