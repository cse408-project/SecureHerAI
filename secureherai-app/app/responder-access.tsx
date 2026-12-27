import { useDisplay } from "../display/Preferences";
import { Text, View } from "../display/Primitives";
import WorkplaceFields, { WorkPin, hasWorkPoint, serviceFor, services as categories, type Workplace } from "../components/Workplace";
import GeneratedFlag from "../components/GeneratedFlag";
import { FieldResults, type Fields } from "../components/Verification";
import { useCallback, useState, useRef } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { Action, Dialog, Field, PageTitle, Panel, SafetyScreen, SafetySwitch, styles, useDesktopWeb } from "../components/SafetyUI";
import AttachmentViewer from "../components/AttachmentViewer";
import { useAuth } from "../context/AuthContext";
import api, { ApiRequestError } from "../services/api";
import { mediaForm } from "../services/media";

type Category = keyof typeof categories;
type Application = Workplace & {
  userId: string; responderType: Category; badgeNumber: string; branchName: string; address: string;
  status: "PENDING" | "APPROVED" | "DECLINED" | "CHANGES_NEEDED" | "REVOKED"; submittedAt: string; reviewNote?: string;
};
type ReviewItem = { generated?: boolean; fullName: string; email: string; application: Application; documentVersion?: string; matched?: boolean };
type ActiveResponder = { status: string; address?: string; generated?: boolean; userId: string; fullName: string; responderType: Category; badgeNumber: string; branchName?: string; accessVersion: number };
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
  return user ? <AccessWorkspace key={user.userId + user.role} /> : null;
}

function AccessWorkspace() {
  const { t } = useDisplay();
  const { user } = useAuth();
  const desktop = useDesktopWeb();
  const { view, applicant } = useLocalSearchParams<{view?:string; applicant?:string}>();
  const [staffPage, setStaffPage] = useState(0);
  const [staffSearch, setStaffSearch] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const generation = useRef(0);
  const comparison = useRef(0);
  const deciding = useRef(false);
  const [staffOnly,setStaffOnly] = useState(view === "active");
  const admin = user?.role === "ADMIN";
  const responder = user?.role === "RESPONDER";
  const [editing, setEditing] = useState(false);
  const [application, setApplication] = useState<Application>();
  const [cloudScan, setCloudScan] = useState(false);
  const [unmatched, setUnmatched] = useState(false);
  const [document, setDocument] = useState<SupportingDocument>();
  const [viewDocument, setViewDocument] = useState<string>();
  const [nextPage, setNextPage] = useState<number>();
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [active, setActive] = useState<ActiveResponder[]>([]);
  const [category, setCategory] = useState<Category>();
  const [badgeNumber, setBadgeNumber] = useState("");
  const [branchName, setBranchName] = useState("");
  const [workplace, setWorkplace] = useState<Workplace>({});
  const address = workplace.workAddress ?? "";
  const [review, setReview] = useState<Review>();
  const [note, setNote] = useState("");
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [fields, setFields] = useState<Fields>();
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    const id = ++generation.current;
    setLoading(true);
    setError("");
    try {
      if (admin) {
        if (staffOnly) {
          const result = await api.request<{ responders: ActiveResponder[]; hasMore: boolean }>("/admin/responder-access/search",
            { method: "POST", body: JSON.stringify({ page: staffPage, query: staffSearch.trim() }) });
          if (generation.current !== id) return;
          setActive(result.responders);
          setHasMore(result.hasMore);
          if (!result.responders.length && staffPage > 0) setStaffPage(staffPage - 1);
        } else {
          const pending = await api.request<ReviewItem[]>("/admin/responder-applications" +
            (applicant ? "?applicant=" + encodeURIComponent(applicant) : ""));
          if (generation.current !== id) return;
          setItems(pending);
          setNextPage(pending.length === 50 ? 1 : undefined);
        }
      }
      else {
        setUnmatched(false);
        void api.request<{cloudScan: boolean}>("/user/document-processing").then(result => setCloudScan(result.cloudScan))
          .catch(() => setCloudScan(false));
        const [result, uploaded] = await Promise.all([
          api.request<Application | undefined>("/responder-application"),
          api.request<SupportingDocument | undefined>("/responder-application/document"),
        ]);
        if (generation.current !== id) return;
        setEditing(false);
        setApplication(result);
        setDocument(uploaded);
        if (result) {
          setCategory(result.responderType);
          setBadgeNumber(result.badgeNumber);
          setBranchName(result.branchName);
          setWorkplace({ workAddress: result.address, workLatitude: result.workLatitude, workLongitude: result.workLongitude });
        } else {
          const current = user?.responderInfo;
          setCategory(current?.responderType ?? user?.suggestedService ?? serviceFor(user?.occupation));
          setBadgeNumber(current?.badgeNumber ?? "");
          setBranchName(current?.branchName ?? "");
          setWorkplace({ workAddress: current?.address ?? user?.workAddress, workLatitude: current?.workLatitude ?? user?.workLatitude,
            workLongitude: current?.workLongitude ?? user?.workLongitude });
        }
      }
    } catch (cause) {
      if (generation.current !== id) return;
      setActive([]);
      setItems([]);
      setHasMore(false);
      setNextPage(undefined);
      setError(cause instanceof Error ? cause.message : "Responder access is unavailable.");
    } finally {
      if (generation.current === id) setLoading(false);
    }
  }, [admin, user, staffOnly, applicant, staffPage, staffSearch]);

  useFocusEffect(useCallback(() => {
    setLoading(true);
    const timer = setTimeout(() => void load(), staffOnly && staffSearch ? 300 : 0);
    return () => {
      clearTimeout(timer);
      generation.current++;
      comparison.current++;
      setReview(undefined);
      setChecking(false);
      setViewDocument(undefined);
      setFields(undefined);
    };
  }, [load, staffOnly, staffSearch]));

  async function loadMore() {
    if (!nextPage || busy || loading) return;
    const generationId = generation.current;
    setBusy(true);
    try {
      const extra = await api.request<ReviewItem[]>("/admin/responder-applications?page=" + nextPage);
      if (generationId !== generation.current) return;
      setItems(previous => [...previous, ...extra.filter(row =>
        !previous.some(item => item.application.userId === row.application.userId))]);
      setNextPage(extra.length === 50 ? nextPage + 1 : undefined);
    } catch {
      setError("Could not load more applications. Try again.");
    } finally { setBusy(false); }
  }

  function closeReview() {
    if (deciding.current) return;
    comparison.current++;
    setChecking(false);
    setFields(undefined);
    setReview(undefined);
    setError("");
  }

  function openReview(choice: Review) {
    const version = ++comparison.current;
    setFields(undefined);
    if (choice.decision === "APPROVED" && !choice.item.matched) {
      setChecking(true);
      const { application, documentVersion } = choice.item;
      void api.request<Fields>("/admin/responder-applications/" + application.userId + "/check?version=" + documentVersion,
        { method: "POST", timeoutMs: 35000 }).then(data => {
          if (comparison.current === version) setFields(data);
        }).catch(() => {
          if (comparison.current !== version) return;
          setError("Could not compare the current document. Refresh the application and retry.");
        }).finally(() => { if (comparison.current === version) setChecking(false); });
    }
    setNote("");
    setError("");
    setDetailsConfirmed(false);
    setReview(choice);
  }

  async function submit(manual = false) {
    if (busy || !document || !category || !badgeNumber.trim() || !branchName.trim() || !address.trim() || !hasWorkPoint(workplace)) return;
    setBusy(true);
    setError("");
    try {
      setApplication(await api.request<Application>(`/responder-application/submit?version=${document.id}&manual=${manual}`, {
        timeoutMs: 45000,
        method: "POST", body: JSON.stringify({ responderType: category, badgeNumber: badgeNumber.trim(), branchName: branchName.trim(), address: address.trim(),
          workLatitude: workplace.workLatitude, workLongitude: workplace.workLongitude,
          editingSubmission: editing ? application?.submittedAt : undefined }),
      }));
      setUnmatched(false);
      setEditing(false);
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 422) {
        setUnmatched(true);
        return;
      }
      setError(cause instanceof Error ? cause.message : "Could not submit the application.");
    } finally {
      setBusy(false);
    }
  }

  async function decide() {
    if (!review || busy || deciding.current) return;
    deciding.current = true;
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
            submittedAt: review.item.application.submittedAt, documentVersion: review.item.documentVersion, reviewedName: review.item.fullName, detailsConfirmed }),
        });
      }
      setReview(undefined);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not review the application.");
    } finally {
      deciding.current = false;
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
      if (cloudScan) {
        body.append("consent", "true");
        body.append("compareFields", "true");
      }
      setDocument(await api.request<SupportingDocument>("/responder-application/document", { method: "POST", body }));
      setUnmatched(false);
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
      setUnmatched(false);
    } catch {
      setError("Could not remove the supporting document.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title={admin ? staffOnly ? "Manage responders" : "Responder applications" : responder ? "Responder details" : "Responder access"}
      description={admin ? staffOnly ? "Check duty status, view profiles and manage access." : "Review staff credentials from email-confirmed accounts." : responder ? "Update your workplace and credentials. Approved details stay in use during review." : "Apply to receive and respond to SOS invitations."}
      action={<Action title="Back" icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : router.dismissTo(admin ? "/admin" : "/(tabs)/settings")} />} />
    {error && !review ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {loading ? <Text copy style={styles.body} accessibilityLiveRegion="polite">Loading responder access...</Text> : null}
    {admin ? <>
      <View style={styles.row}>
        <Action title={applicant ? "All applications" : "Applications"} selected={!staffOnly && !applicant} onPress={() => { if (applicant) router.setParams({applicant: undefined}); setStaffOnly(false); }} />
        <Action title="Approved responders" selected={staffOnly} onPress={() => setStaffOnly(true)} />
      </View>
      {!staffOnly && !loading && <>
      <Text copy style={styles.body}>Compare each credential with the application before granting access to SOS requests.</Text>
      <View style={styles.row}><Action title="Refresh applications" icon="refresh" onPress={() => { void load(); }} /></View>
      {!items.length && !error ? <Panel><Text copy style={styles.body}>No pending applications.</Text></Panel> : null}
      {items.map((item) => <Panel key={item.application.userId}>
        <Text accessibilityRole="header" style={styles.heading}>{item.fullName}</Text>
        {item.generated && <GeneratedFlag />}
        <Text style={styles.body}>{item.email}</Text>
        <Text style={styles.label}>{t(categories[item.application.responderType])} · {item.application.badgeNumber}</Text>
        <Text style={styles.body}>{item.application.branchName} · {item.application.address}</Text>
        <WorkPin latitude={item.application.workLatitude} longitude={item.application.workLongitude} address={item.application.address} />
        <View style={styles.row}>
          <Action title="View profile" icon="person" onPress={() => router.push({ pathname: "/directory", params: { id: item.application.userId } })} />
          {!!(item.documentVersion) && <Action title="View supporting document" icon="description" onPress={() => {
            setViewDocument(`/admin/responder-applications/${item.application.userId}/document`);
          }} />}
          {item.matched && <Text copy style={styles.label}>Credential details matched</Text>}
          <Action title={item.matched ? "Authorize responder access" : "Review for approval"} disabled={!item.documentVersion || checking} primary onPress={() => openReview({ item, decision: "APPROVED" })} />
          <Action title="Request a new document" onPress={() => openReview({ item, decision: "CHANGES_NEEDED" })} />
          <Action title="Decline application" onPress={() => openReview({ item, decision: "DECLINED" })} />
        </View>
      </Panel>)}
      {nextPage !== undefined && <Action title="Load more applications" disabled={busy || loading} onPress={() => void loadMore()} />}
      </>}
      {staffOnly && <>
      <Field label="Search responders" placeholder="Name, service, badge, branch or address" autoCapitalize="none"
        value={staffSearch} maxLength={120} editable={!busy}
        onChangeText={text => { setStaffSearch(text); setStaffPage(0); }} />
      <View style={styles.row}>
        <Action title="Refresh" icon="refresh" disabled={busy || loading} onPress={() => void load()} />
        {!!staffSearch && <Action title="Clear search" icon="close" onPress={() => { setStaffSearch(""); setStaffPage(0); }} />}
      </View>
      {!loading && !active.length && !error ? <Panel><Text copy style={styles.body}>{staffSearch ? "No matching responders." : "No approved responders."}</Text></Panel> : null}
      {!loading && active.map(item => <Panel key={item.userId}>
        {item.generated && <GeneratedFlag />}
        <Text style={styles.heading}>{item.fullName}</Text>
        <Text style={styles.label}>{t(categories[item.responderType])} · {item.badgeNumber}</Text>
        <Text copy style={styles.label}>{item.status === "AVAILABLE" ? "Available" : item.status === "BUSY" ? "Busy" : "Off duty"}</Text>
        {item.branchName ? <Text style={styles.body}>{item.branchName}</Text> : null}
        {item.address ? <Text style={styles.body}>{item.address}</Text> : null}
        <View style={styles.row}>
          <Action title="View profile" icon="person" onPress={() => router.push({ pathname: "/directory", params: { id: item.userId } })} />
          <Action title="Revoke access" icon="person-remove" onPress={() => openReview({ item, decision: "REVOKED" })} />
        </View>
      </Panel>)}
      {!loading && (staffPage > 0 || hasMore) && <View style={styles.row}>
        <Action title="Previous" disabled={staffPage === 0 || busy} onPress={() => setStaffPage(staffPage - 1)} />
        <Text copy style={styles.body}>Page {staffPage + 1}</Text>
        <Action title="Next" disabled={!hasMore || busy} onPress={() => setStaffPage(staffPage + 1)} />
      </View>}
      </>}
    </> : null}
    {responder ? <Panel>
      <Text copy style={styles.heading}>Your responder access is active</Text>
      {user?.responderInfo && <Text style={styles.body}>{t(categories[user.responderInfo.responderType])} · {user.responderInfo.badgeNumber} · {user.responderInfo.branchName} · {user.responderInfo.address}</Text>}
      <View style={styles.row}><Action title="Open responder inbox" primary onPress={() => router.push({ pathname: "/(tabs)/sos", params: { view: "response" } })} /></View>
    </Panel> : null}
    {!admin && !loading && <View style={{ gap: 16, flexDirection: desktop ? "row" : "column", alignItems: desktop ? "flex-start" : "stretch" }}>
    <Panel style={desktop && { flex: 1 }}>
      <Text copy style={styles.heading}>Supporting document</Text>
      <Text copy style={styles.body}>Upload a work badge or a letter from your organization showing your name, service, staff ID and branch.</Text>
      <Text copy style={styles.body}>Cover unrelated personal details. Your document stays private and expires after 30 days.</Text>
      {cloudScan && <Text copy style={styles.body}>Uploading lets Google Gemini compare the document with your name, staff ID, service and branch when you apply.</Text>}
      {document && <Text copy style={styles.body}>Uploaded {new Date(document.uploadedAt).toLocaleDateString()}</Text>}
      <View style={styles.row}>
        <Action title={document ? "Replace document" : "Upload supporting document"} icon="upload-file"
          disabled={busy} onPress={() => { void uploadDocument(); }} />
        {document && <>
          <Action title="View document" disabled={busy} onPress={() => setViewDocument("/responder-application/document")} />
          <Action title="Remove document" disabled={busy} onPress={() => { void removeDocument(); }} />
        </>}
      </View>
    </Panel>
    {application?.status === "PENDING" && !editing ? <Panel style={desktop && { flex: 1.3 }}>
      <Text copy accessibilityRole="header" style={styles.heading}>Application pending</Text>
      <Text style={styles.body}>{t(categories[application.responderType])} · {application.branchName}</Text>
      <Text style={styles.body}>{application.address}</Text>
      <Text copy style={styles.body}>{responder ? "Your existing credentials stay active during review." : "Sign in again after approval, then set your availability in the responder inbox."}</Text>
      <WorkPin latitude={application.workLatitude} longitude={application.workLongitude} address={application.address} />
      <View style={styles.row}>
        <Action title="Edit application" icon="edit" disabled={busy} onPress={() => setEditing(true)} />
        <Action title="Refresh status" icon="refresh" disabled={busy} onPress={() => { void load(); }} />
      </View>
    </Panel> : null}
    {editing || (application?.status !== "PENDING" && (responder || application?.status !== "APPROVED")) ? <Panel style={desktop && { flex: 1.3 }}>
      <Text copy accessibilityRole="header" style={styles.heading}>{application?.status === "CHANGES_NEEDED" ? "Replace your supporting document" :
        editing ? "Edit application" : responder ? "Update responder details" : application ? "Apply again" : "Apply as a responder"}</Text>
      {application?.status === "DECLINED" ? <Text copy style={styles.body}>{application.reviewNote || "Your last application was declined."}</Text> : null}
      {application?.status === "CHANGES_NEEDED" ? <Text style={styles.body}>{application.reviewNote} Upload a new copy before resubmitting.</Text> : null}
      {application?.status === "REVOKED" ? <Text copy style={styles.body}>{application.reviewNote || "Your responder access was revoked."}</Text> : null}
      <Text copy style={styles.label}>Service</Text>
      <View style={styles.row}>{(Object.keys(categories) as Category[]).map((key) => <Action key={key} title={categories[key]}
        selected={category === key} disabled={busy} onPress={() => setCategory(key)} />)}</View>
      <Field label="Badge or staff ID" value={badgeNumber} onChangeText={setBadgeNumber} autoCapitalize="characters" maxLength={80} editable={!busy} />
      <Field label="Station or branch" value={branchName} onChangeText={setBranchName} maxLength={120} editable={!busy} />
      <WorkplaceFields value={workplace} onChange={setWorkplace} busy={busy} />
      <Text copy style={styles.body}>Choose the station or branch where you work. This pin stays separate from your live location.</Text>
      {unmatched && <>
        <Text copy style={styles.body}>We couldn&apos;t match the credential. Check your details, replace the document or send it for review.</Text>
        <View style={styles.row}>
          <Action title="Replace document" disabled={busy} onPress={() => void uploadDocument()} />
          <Action title="Send for review" disabled={busy} onPress={() => void submit(true)} />
        </View>
      </>}
      <View style={styles.row}><Action title={editing ? "Save application changes" : application?.status === "CHANGES_NEEDED" ? "Resubmit application" : responder ? "Submit changes for review" : "Submit application"} primary
        disabled={busy || !document || !category || !badgeNumber.trim() || !branchName.trim() || !address.trim() || !hasWorkPoint(workplace)} onPress={() => { void submit(); }} />
        {editing && <Action title="Cancel" disabled={busy} onPress={() => void load()} />}
      </View>
    </Panel> : null}
    </View>}
    <Dialog visible={Boolean(review)} onClose={closeReview}
      title={review ? reviewTitle[review.decision] : "Review"}>
      <Text style={styles.body}>{review?.item.fullName}</Text>
      {review?.decision === "REVOKED" ? <Text copy style={styles.body}>This ends their assignments and responder access immediately.</Text> : null}
      <Field label={review?.decision === "REVOKED" ? "Reason for revocation" : review?.decision === "CHANGES_NEEDED"
        ? "What should the applicant replace?" : "Note to applicant (optional)"}
        value={note} onChangeText={setNote} maxLength={300} editable={!busy} />
      {review?.decision === "APPROVED" && <>
        <Text style={styles.label}>{review.item.fullName} · {review.item.application.badgeNumber}</Text>
        {checking && <Text copy style={styles.body}>Comparing credential fields...</Text>}
        {fields && <FieldResults fields={fields} />}
      </>}
      {review?.decision === "APPROVED" && !review.item.matched && <View style={styles.row}>
        <SafetySwitch accessibilityLabel="Staff details match" value={detailsConfirmed}
          disabled={busy} onValueChange={setDetailsConfirmed} />
        <Text copy style={[styles.body, { flex: 1 }]}>I checked the name, staff ID, service and branch against the submitted credential.</Text>
      </View>}
      {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <View style={styles.row}>
        <Action title={review ? reviewAction[review.decision] : "Confirm"} primary
          disabled={busy || (review?.decision === "APPROVED" && !review.item.matched && (!detailsConfirmed || !fields || checking)) ||
            ((review?.decision === "REVOKED" || review?.decision === "CHANGES_NEEDED") && !note.trim())}
          onPress={() => { void decide(); }} />
        <Action title="Cancel review" disabled={busy} onPress={closeReview} />
      </View>
    </Dialog>
    {!!(viewDocument) && <AttachmentViewer title="Supporting document" documentPath={viewDocument} onClose={() => setViewDocument(undefined)} />}
  </SafetyScreen>;
}
