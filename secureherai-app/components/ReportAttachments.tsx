import { Text, View } from "../display/Primitives";
import { useLayoutEffect, useRef, useState } from "react";
import * as Crypto from "expo-crypto";
import { useAuth } from "../context/AuthContext";
import media, { type MediaAsset } from "../services/media";
import EvidenceCapture, { discardCapture } from "./EvidenceCapture";
import { Action, Panel, styles } from "./SafetyUI";

type Attachment = MediaAsset & { id: string; name: string; reference?: string; captured?: boolean };

export function useReportAttachments(target: string) {
  const { user } = useAuth();
  const recoveryScope = user ? JSON.stringify([user.userId, target]) : undefined;
  const [files, setFiles] = useState<Attachment[]>([]);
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

  async function pick() {
    if (inPicker.current) return;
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
    setFiles(previous => [...previous, { ...asset, id: Crypto.randomUUID(), name: asset.fileName ?? "Capture", captured: true }]);
  }

  return { files, picking, error, progress, pick, upload, remove, discard, keep };
}

export default function ReportAttachments({ attachments, disabled, optional, startAudio }: {
  attachments: ReturnType<typeof useReportAttachments>; disabled?: boolean; optional?: boolean; startAudio?: boolean;
}) {
  const locked = Boolean(disabled || attachments.picking);
  return <Panel>
    <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>{optional ? "Attachments (optional)" : "Attachments"}</Text>
    <Text copy style={styles.body}>Add images, audio, video, or PDFs. Reselect the same large file to resume an interrupted upload.</Text>
    <View style={styles.row}>
      <Action title="Choose files" icon="attach-file" disabled={locked} onPress={() => { void attachments.pick(); }} />
    </View>
    <EvidenceCapture onKeep={attachments.keep} disabled={locked} startAudio={startAudio} />
    {attachments.progress && <Text accessibilityLiveRegion="polite" style={styles.body}>
      {attachments.progress.percent < 100 ? `Uploading ${attachments.progress.name} · ${attachments.progress.percent}%` :
        `Finishing ${attachments.progress.name}…`}
    </Text>}
    {attachments.error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{attachments.error}</Text> : null}
    {attachments.files.map((file) => <View key={file.id} style={styles.pageTitle}>
      <Text style={[styles.label, { flexShrink: 1 }]}>{file.name}</Text>
      <Action title={`Remove ${file.name}`} variant="quiet" disabled={locked} onPress={() => attachments.remove(file)} />
    </View>)}
  </Panel>;
}
