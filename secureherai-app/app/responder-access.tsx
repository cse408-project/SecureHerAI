import { FieldResults, type Fields } from "../components/Verification";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { Action, Dialog, Field, PageTitle, Panel, SafetyScreen, SafetySwitch, styles, useDesktopWeb } from "../components/SafetyUI";
import AttachmentViewer from "../components/AttachmentViewer";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import { mediaForm } from "../services/media";

const categories = { POLICE: "Police", MEDICAL: "Medical", FIRE: "Fire service", SECURITY: "Security", OTHER: "Other" } as const;
type Category = keyof typeof categories;
type Application = {
  userId: string; responderType: Category; badgeNumber: string; branchName: string; address: string;
  status: "PENDING" | "APPROVED" | "DECLINED" | "CHANGES_NEEDED" | "REVOKED"; submittedAt: string; reviewNote?: string;
};
type ReviewItem = { fullName: string; email: string; application: Application; documentVersion?: string };
type ActiveResponder = { userId: string; fullName: string; responderType: Category; badgeNumber: string; branchName?: string; accessVersion: number };
type Review = { item: ReviewItem; decision: "APPROVED" | "DECLINED" | "CHANGES_NEEDED" }
  | { item: ActiveResponder; decision: "REVOKED" };
const reviewTitle = {
  APPROVED: "Confirm responder approval",
  DECLINED: "Decline responder application",
  CHANGES_NEEDED: "Request a new document",
  REVOKED: "Revoke responder access",
};
const reviewAction = {
  APPROVED: "Confirm approval",
  DECLINED: "Confirm decline",
  CHANGES_NEEDED: "Request replacement",
  REVOKED: "Revoke access",
};
type SupportingDocument = { id: string; uploadedAt: string; expiresAt: string };

export default function ResponderAccess() {
  const { user } = useAuth();
  const desktop = useDesktopWeb();
  const { view } = useLocalSearchParams<{view?:string}>();
  const [staffOnly,setStaffOnly] = useState(view === "active");
  const admin = user?.role === "ADMIN";
  const responder = user?.role === "RESPONDER";
  const [application, setApplication] = useState<Application>();
  const [cloudScan, setCloudScan] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [document, setDocument] = useState<SupportingDocument>();
  const [viewDocument, setViewDocument] = useState<string>();
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [active, setActive] = useState<ActiveResponder[]>([]);
  const [category, setCategory] = useState<Category>();
  const [badgeNumber, setBadgeNumber] = useState("");
  const [branchName, setBranchName] = useState("");
  const [address, setAddress] = useState("");
  const [review, setReview] = useState<Review>();
  const [note, setNote] = useState("");
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (admin) {
        const [pending, responders] = await Promise.all([
          api.request<ReviewItem[]>("/admin/responder-applications"),
          api.request<ActiveResponder[]>("/admin/responder-access"),
        ]);
        setItems(pending);
        setActive(responders);
      }
      else if (!responder) {
        setCloud(false);
        void api.request<{cloudScan: boolean}>("/user/document-processing").then(result => setCloudScan(result.cloudScan))
          .catch(() => setCloudScan(false));
        const [result, uploaded] = await Promise.all([
          api.request<Application | undefined>("/responder-application"),
          api.request<SupportingDocument | undefined>("/responder-application/document"),
        ]);
        setApplication(result);
        setDocument(uploaded);
        if (result && ["DECLINED", "CHANGES_NEEDED", "REVOKED"].includes(result.status)) {
          setCategory(result.responderType);
          setBadgeNumber(result.badgeNumber);
          setBranchName(result.branchName);
          setAddress(result.address);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Responder access is unavailable.");
    } finally {
      setLoading(false);
    }
  }, [admin, responder]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const [fields, setFields] = useState<Fields>();
  const [checking, setChecking] = useState(false);

  function openReview(choice: Review) {
    setFields(undefined);
    if (choice.decision === "APPROVED") {
      setChecking(true);
      const { application, documentVersion } = choice.item;
      void api.request<Fields>("/admin/responder-applications/" + application.userId + "/check?version=" + documentVersion,
        { method: "POST", timeoutMs: 35000 }).then(setFields).catch(() => {
          setError("Could not compare the current document. Refresh the application and retry.");
        }).finally(() => setChecking(false));
    }
    setNote("");
    setError("");
    setDetailsConfirmed(false);
    setReview(choice);
  }

  async function submit() {
    if (busy || !document || !category || !badgeNumber.trim() || !branchName.trim() || !address.trim()) return;
    setBusy(true);
    setError("");
    try {
      setApplication(await api.request<Application>("/responder-application", {
        method: "POST", body: JSON.stringify({ responderType: category, badgeNumber: badgeNumber.trim(), branchName: branchName.trim(), address: address.trim() }),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit the application.");
    } finally {
      setBusy(false);
    }
  }

  async function decide() {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    try {
      if (review.decision === "REVOKED") {
        await api.request(`/admin/responder-access/${review.item.userId}/revoke`, {
          method: "PUT", body: JSON.stringify({ reason: note.trim(), accessVersion: review.item.accessVersion }),
        });
      } else {
        await api.request(`/admin/responder-applications/${review.item.application.userId}`, {
          method: "PUT", body: JSON.stringify({ decision: review.decision, note: note.trim() || undefined,
            documentVersion: review.item.documentVersion, reviewedName: review.item.fullName, detailsConfirmed }),
        });
      }
      setReview(undefined);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not review the application.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadDocument() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const selected = await DocumentPicker.getDocumentAsync({
        multiple: false, copyToCacheDirectory: true, type: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
      });
      if (selected.canceled) return;
      const file = selected.assets[0];
      if (file.size && file.size > 8 * 1024 * 1024) throw new Error("Choose a document under 8 MB.");
      const body = await mediaForm({ uri: file.uri, mimeType: file.mimeType, fileName: file.name, fileSize: file.size });
      if (cloud && cloudScan) body.append("consent","true");
      setDocument(await api.request<SupportingDocument>("/responder-application/document", { method: "POST", body }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload the supporting document.");
    } finally {
      setBusy(false);
    }
  }

  async function removeDocument() {
    if (busy) return;
    setBusy(true);
    try {
      await api.request<void>("/responder-application/document", { method: "DELETE" });
      setDocument(undefined);
    } catch {
      setError("Could not remove the supporting document.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title={admin ? staffOnly ? "Manage responders" : "Responder applications" : "Responder access"}
      description={admin ? "Review staff credentials from email-confirmed accounts." : "Apply to receive and respond to SOS invitations."}
      action={<Action title={admin ? "Admin dashboard" : "Back to settings"} icon="arrow-back" onPress={() => router.dismissTo(admin ? "/admin" : "/(tabs)/settings")} />} />
    {error && !review ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {loading ? <Text style={styles.body} accessibilityLiveRegion="polite">Loading responder access...</Text> : null}
    {admin && !loading ? <>
      <View style={styles.row}>
        <Action title="Applications" selected={!staffOnly} onPress={() => setStaffOnly(false)} />
        <Action title="Approved responders" selected={staffOnly} onPress={() => setStaffOnly(true)} />
      </View>
      {!staffOnly && <>
      <Text style={styles.body}>Compare each credential with the application before granting access to SOS requests.</Text>
      <View style={styles.row}><Action title="Refresh applications" icon="refresh" onPress={() => { void load(); }} /></View>
      {!items.length && !error ? <Panel><Text style={styles.body}>No pending applications.</Text></Panel> : null}
      {items.map((item) => <Panel key={item.application.userId}>
        <Text accessibilityRole="header" style={styles.heading}>{item.fullName}</Text>
        <Text style={styles.body}>{item.email}</Text>
        <Text style={styles.label}>{categories[item.application.responderType]} · {item.application.badgeNumber}</Text>
        <Text style={styles.body}>{item.application.branchName} · {item.application.address}</Text>
        <View style={styles.row}>
          {!!(item.documentVersion) && <Action title="View supporting document" icon="description" onPress={() => {
            setViewDocument(`/admin/responder-applications/${item.application.userId}/document`);
          }} />}
          <Action title="Review for approval" disabled={!item.documentVersion || checking} primary onPress={() => openReview({ item, decision: "APPROVED" })} />
          <Action title="Request a new document" onPress={() => openReview({ item, decision: "CHANGES_NEEDED" })} />
          <Action title="Decline application" onPress={() => openReview({ item, decision: "DECLINED" })} />
        </View>
      </Panel>)}
      </>}
      <Text accessibilityRole="header" style={styles.heading}>Approved responders</Text>
      {!active.length && !error ? <Panel><Text style={styles.body}>No approved responders.</Text></Panel> : null}
      {active.map(item => <Panel key={item.userId}>
        <Text style={styles.heading}>{item.fullName}</Text>
        <Text style={styles.label}>{categories[item.responderType]} · {item.badgeNumber}</Text>
        {item.branchName ? <Text style={styles.body}>{item.branchName}</Text> : null}
        <View style={styles.row}>
          <Action title="Revoke access" icon="person-remove" onPress={() => openReview({ item, decision: "REVOKED" })} />
        </View>
      </Panel>)}
    </> : null}
    {responder ? <Panel>
      <Text style={styles.heading}>Your responder access is active</Text>
      <Text style={styles.body}>Choose Available in the responder inbox to receive new invitations.</Text>
      <View style={styles.row}><Action title="Open responder inbox" primary onPress={() => router.push({ pathname: "/(tabs)/sos", params: { view: "response" } })} /></View>
    </Panel> : null}
    {!admin && !responder && !loading && <View style={{ gap: 16, flexDirection: desktop ? "row" : "column", alignItems: desktop ? "flex-start" : "stretch" }}>
    <Panel style={desktop && { flex: 1 }}>
      <Text style={styles.heading}>Supporting document</Text>
      <Text style={styles.body}>Upload a work badge or a letter from your organization showing your name, service, staff ID and branch.</Text>
      <Text style={styles.body}>Cover unrelated personal details. Your document stays private and expires after 30 days.</Text>
      {cloudScan && <View style={styles.row}>
        <SafetySwitch accessibilityLabel="Allow automatic document comparison" value={cloud} disabled={busy} onValueChange={setCloud} />
        <Text style={[styles.body, { flex: 1 }]}>Share this document with Google for automatic comparison during review (optional).</Text>
      </View>}
      {document && <Text style={styles.body}>Uploaded {new Date(document.uploadedAt).toLocaleDateString()}</Text>}
      <View style={styles.row}>
        <Action title={document ? "Replace document" : "Upload supporting document"} icon="upload-file"
          disabled={busy} onPress={() => { void uploadDocument(); }} />
        {document && <>
          <Action title="View document" disabled={busy} onPress={() => setViewDocument("/responder-application/document")} />
          <Action title="Remove document" disabled={busy} onPress={() => { void removeDocument(); }} />
        </>}
      </View>
    </Panel>
    {application?.status === "PENDING" ? <Panel style={desktop && { flex: 1.3 }}>
      <Text accessibilityRole="header" style={styles.heading}>Application pending</Text>
      <Text style={styles.body}>{categories[application.responderType]} · {application.branchName}</Text>
      <Text style={styles.body}>An administrator will verify your organization and badge. Sign in again after approval, then set your availability in the responder inbox.</Text>
      <View style={styles.row}><Action title="Refresh status" icon="refresh" onPress={() => { void load(); }} /></View>
    </Panel> : null}
    {application?.status !== "PENDING" && application?.status !== "APPROVED" ? <Panel style={desktop && { flex: 1.3 }}>
      <Text accessibilityRole="header" style={styles.heading}>{application?.status === "CHANGES_NEEDED" ? "Replace your supporting document" :
        application ? "Apply again" : "Apply as a responder"}</Text>
      {application?.status === "DECLINED" ? <Text style={styles.body}>{application.reviewNote || "Your last application was declined."}</Text> : null}
      {application?.status === "CHANGES_NEEDED" ? <Text style={styles.body}>{application.reviewNote} Upload a new copy before resubmitting.</Text> : null}
      {application?.status === "REVOKED" ? <Text style={styles.body}>{application.reviewNote || "Your responder access was revoked."}</Text> : null}
      <Text style={styles.label}>Service</Text>
      <View style={styles.row}>{(Object.keys(categories) as Category[]).map((key) => <Action key={key} title={categories[key]}
        selected={category === key} disabled={busy} onPress={() => setCategory(key)} />)}</View>
      <Field label="Badge or staff ID" value={badgeNumber} onChangeText={setBadgeNumber} autoCapitalize="characters" maxLength={80} editable={!busy} />
      <Field label="Station or branch" value={branchName} onChangeText={setBranchName} maxLength={120} editable={!busy} />
      <Field label="Work address" value={address} onChangeText={setAddress} maxLength={255} editable={!busy} />
      <View style={styles.row}><Action title={application?.status === "CHANGES_NEEDED" ? "Resubmit application" : "Submit application"} primary
        disabled={busy || !document || !category || !badgeNumber.trim() || !branchName.trim() || !address.trim()} onPress={() => { void submit(); }} /></View>
    </Panel> : null}
    </View>}
    <Dialog visible={Boolean(review)} onClose={() => { if (!busy) setReview(undefined); }}
      title={review ? reviewTitle[review.decision] : "Review"}>
      <Text style={styles.body}>{review?.item.fullName}</Text>
      {review?.decision === "REVOKED" ? <Text style={styles.body}>This ends their assignments and responder access immediately.</Text> : null}
      <Field label={review?.decision === "REVOKED" ? "Reason for revocation" : review?.decision === "CHANGES_NEEDED"
        ? "What should the applicant replace?" : "Note to applicant (optional)"}
        value={note} onChangeText={setNote} maxLength={300} editable={!busy} />
      {review?.decision === "APPROVED" && <>
        <Text style={styles.label}>{review.item.fullName} · {review.item.application.badgeNumber}</Text>
        {checking && <Text style={styles.body}>Comparing credential fields...</Text>}
        {fields && <FieldResults fields={fields} />}
      </>}
      {review?.decision === "APPROVED" && <View style={styles.row}>
        <SafetySwitch accessibilityLabel="Staff details match" value={detailsConfirmed}
          disabled={busy} onValueChange={setDetailsConfirmed} />
        <Text style={[styles.body, { flex: 1 }]}>I checked the name, staff ID, service and branch against the submitted credential.</Text>
      </View>}
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <View style={styles.row}>
        <Action title={review ? reviewAction[review.decision] : "Confirm"} primary
          disabled={busy || (review?.decision === "APPROVED" && (!detailsConfirmed || !fields || checking)) ||
            ((review?.decision === "REVOKED" || review?.decision === "CHANGES_NEEDED") && !note.trim())}
          onPress={() => { void decide(); }} />
        <Action title="Cancel review" disabled={busy} onPress={() => setReview(undefined)} />
      </View>
    </Dialog>
    {!!(viewDocument) && <AttachmentViewer title="Supporting document" documentPath={viewDocument} onClose={() => setViewDocument(undefined)} />}
  </SafetyScreen>;
}
