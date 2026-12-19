import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Text } from "../display/Primitives";
import { Panel, styles } from "./SafetyUI";
import EvidenceAccess from "./EvidenceAccess";
import AttachmentViewer from "./AttachmentViewer";
import api from "../services/api";

export type Evidence = { id: string; reference: string; sharedWithResponders: boolean;
  publicAllowed: boolean; voiceTrigger: boolean; publicReport: boolean; contentType: string; reportId?: string; mine?: boolean };

export function useCaseFiles(id?: string) {
  const [files, setFiles] = useState<Evidence[]>([]);
  const [view, setView] = useState<string>();
  const generation = useRef(0);
  const [error, setError] = useState("");
  const path = `/sos/alerts/${id}/evidence`;

  const load = useCallback(async () => {
    if (!id) return;
    const current = ++generation.current;
    try {
      const next = await api.request<Evidence[]>(path);
      if (current !== generation.current) return;
      setFiles(next);
      setView(old => next.some(item => item.reference === old) ? old : undefined);
      setError(old => old === "Could not open evidence for this SOS." ? "" : old);
    } catch {
      if (current !== generation.current) return;
      setFiles([]);
      setView(undefined);
      setError("Could not open evidence for this SOS.");
    }
  }, [id, path]);

  useFocusEffect(useCallback(() => {
    if (!id) { setFiles([]); return; }
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => { generation.current++; clearInterval(timer); };
  }, [id, load]));

  return { files, view, setView, path, load, error, setError };
}

export default function LinkedEvidence({ id }: { id: string }) {
  const { files, view, setView, error } = useCaseFiles(id);
  if (error) return <Text copy style={styles.error}>{error}</Text>;
  if (!files.length) return null;
  return <Panel>
    <Text copy style={styles.heading}>SOS evidence</Text>
    {files.map((file, index) => <EvidenceAccess key={file.id} index={index} published={file.publicAllowed}
      publicReport={file.publicReport} voice={file.voiceTrigger} disabled={false}
      onView={() => setView(file.reference)} />)}
    {!!view && <AttachmentViewer reference={view} onClose={() => setView(undefined)} />}
  </Panel>;
}
