import { Text, View } from "../display/Primitives";
import { useLayoutEffect, useRef, useState } from "react";
import * as Crypto from "expo-crypto";
import { useAuth } from "../context/AuthContext";
import media, { evidenceLimit, type MediaAsset } from "../services/media";
import AttachmentViewer from "./AttachmentViewer";
import { Reveal } from "./Motion";
import type { CaseTarget } from "../services/caseEvidence";
import EvidenceCapture, { discardCapture } from "./EvidenceCapture";
import { Action, Panel, palette, styles } from "./SafetyUI";

type Attachment = MediaAsset & { id: string; name: string; reference?: string; captured?: boolean };

export function useReportAttachments(target: string, slots = 2) {
  const { user } = useAuth();
  const recoveryScope = user ? JSON.stringify([user.userId, target]) : undefined;
  const [files, setFiles] = useState<Attachment[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ name: string; percent: number }>();
  const inPicker = useRef(false);
  const inUpload = useRef<AbortController | null>(null);
  const draftUploads = useRef(new Map<string, string>());
  const filesRef = useRef(files);
  const scopeRef = useRef(recoveryScope);
  const [scope, setScope] = useState(recoveryScope);
  if (scope !== recoveryScope) {
    setScope(recoveryScope);
    setFiles([]);
    setProgress(undefined);
    setError("");
  }

  useLayoutEffect(() => {
    scopeRef.current = recoveryScope;
    draftUploads.current.clear();
    return () => {
      inUpload.current?.abort();
      filesRef.current.forEach(file => { if (file.captured) discardCapture(file.uri); });
    };
  }, [recoveryScope]);
  useLayoutEffect(() => { filesRef.current = files; }, [files]);

  const remaining = Math.max(0, slots - files.length);
  const limitMessage = slots === 1 ? "One attachment slot left." : slots === 0 ? "Both attachment slots are full." : "Up to two attachments, 5 MB each.";

  async function pick() {
    if (inPicker.current || !remaining) return;
    inPicker.current = true;
    setPicking(true);
    setError("");
    try {
      const result = await media.pickMultipleFilesFromGallery();
      if (scopeRef.current !== recoveryScope) return;
      if (!result.success) {
        if (!result.canceled) setError(result.error ?? "Could not open the file picker.");
        return;
      }
      if (result.assets.length > remaining) {
        setError(remaining === 1 ? "Choose one more file." : limitMessage);
        return;
      }
      if (result.assets.some(item => (item.fileSize ?? 0) > evidenceLimit)) {
        setError("Choose a file up to 5 MB.");
        return;
      }
      const selected = result.assets.map((asset) => ({
        ...asset, id: Crypto.randomUUID(), name: asset.fileName || "Attachment",
      }));
      setFiles((previous) => [...previous, ...selected]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select files.");
    } finally {
      inPicker.current = false;
      setPicking(false);
    }
  }

  async function upload() {
    if (files.length > slots) throw new Error(limitMessage);
    if (inUpload.current && !inUpload.current.signal.aborted) throw new Error("An attachment upload is already running.");
    const current = new AbortController();
    inUpload.current = current;
    const references: string[] = [];
    try {
      for (const file of files) {
        if (file.reference) {
          references.push(file.reference);
          continue;
        }
        setProgress({ name: file.name, percent: 0 });
        const reference = await media.uploadDraftEvidence(file, file.id, (sent, size, uploadId) => {
          if (current.signal.aborted) return;
          draftUploads.current.set(file.id, uploadId);
          setProgress({ name: file.name, percent: Math.floor(sent / size * 100) });
        }, current.signal, recoveryScope);
        if (current.signal.aborted) throw new Error("File upload was cancelled.");
        draftUploads.current.delete(file.id);
        setFiles((previous) => previous.map((item) => item.id === file.id ? { ...item, reference } : item));
        references.push(reference);
      }
      return [...new Set(references)];
    } finally {
      if (inUpload.current === current) {
        inUpload.current = null;
        setProgress(undefined);
      }
    }
  }

  async function discardFile(file: Attachment) {
    const uploadId = draftUploads.current.get(file.id);
    draftUploads.current.delete(file.id);
    if (file.reference) await media.deleteFileByUrl(file.reference);
    else if (uploadId) await media.discardDraftUpload(uploadId);
  }

  function remove(file: Attachment) {
    const uploadId = draftUploads.current.get(file.id);
    const shared = files.some(item => item.id !== file.id && (file.reference
      ? file.reference === item.reference
      : uploadId && uploadId === draftUploads.current.get(item.id)));
    setFiles((previous) => previous.filter((item) => item.id !== file.id));
    if (shared) draftUploads.current.delete(file.id);
    else void discardFile(file);
    if (file.captured) discardCapture(file.uri);
  }

  function discard() {
    return Promise.all(files.map(discardFile));
  }

  function keep(asset: MediaAsset) {
    setError("");
    setFiles(previous => [...previous, { ...asset, id: Crypto.randomUUID(), name: asset.fileName ?? "Capture", captured: true }]);
  }

  function committed() {
    files.forEach(file => { if (file.captured) discardCapture(file.uri); });
    setFiles([]);
  }

  return { remaining, limitMessage, committed, files, picking, capturing, setCapturing, error, progress, pick, upload, remove, discard, keep };
}

export default function ReportAttachments({ attachments, disabled, optional, target, onSaved }: {
  target?: CaseTarget; onSaved?(): void;
  attachments: ReturnType<typeof useReportAttachments>; disabled?: boolean; optional?: boolean;
}) {
  const [reviewId, setReviewId] = useState<string>();
  const review = attachments.files.find(file => file.id === reviewId);
  const locked = Boolean(disabled || attachments.picking);
  return <Panel>
    <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>{optional ? "Attachments (optional)" : "Attachments"}</Text>
    <Text copy style={styles.body}>{attachments.limitMessage}</Text>
    {!target && <Text copy style={styles.body}>Attachments stay private until you publish each file from the report.</Text>}
    <View style={styles.row}>
      <Action title="Choose files" icon="attach-file" disabled={!attachments.remaining || locked || attachments.capturing} onPress={() => { void attachments.pick(); }} />
    </View>
    <EvidenceCapture target={target} onSaved={onSaved} onPendingChange={attachments.setCapturing} onKeep={attachments.keep} disabled={!attachments.remaining || locked} />
    {attachments.progress && <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: attachments.progress.percent }}
      style={{ height: 6, borderRadius: 3, backgroundColor: palette.line, overflow: "hidden" }}>
      <View style={{ height: 6, width: `${attachments.progress.percent}%`, backgroundColor: palette.accent }} />
    </View>}
    {attachments.progress && <Text accessibilityLiveRegion="polite" style={styles.body}>
      {attachments.progress.percent < 100 ? `Uploading ${attachments.progress.name} · ${attachments.progress.percent}%` :
        `Finishing ${attachments.progress.name}…`}
    </Text>}
    {attachments.error ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{attachments.error}</Text> : null}
    {attachments.files.length > 0 && <Text copy style={styles.label}>Review before saving</Text>}
    {attachments.files.map((file) => <Reveal key={file.id}><View style={styles.pageTitle}>
      <Text style={[styles.label, { flexShrink: 1 }]}>{file.name}</Text>
      <View style={styles.row}>
        <Action title="Preview" disabled={locked || attachments.capturing} icon={file.mimeType?.startsWith("audio/") ? "play-arrow" : "visibility"}
          onPress={() => setReviewId(file.id)} />
        <Action title={`Remove ${file.name}`} variant="quiet" disabled={locked} onPress={() => attachments.remove(file)} />
      </View>
    </View></Reveal>)}
    {review && <AttachmentViewer local={review} title={review.name} onClose={() => setReviewId(undefined)} />}
  </Panel>;
}
