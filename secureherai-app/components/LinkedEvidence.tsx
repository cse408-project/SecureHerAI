import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Text } from "../display/Primitives";
import { Panel, styles } from "./SafetyUI";
import EvidenceAccess from "./EvidenceAccess";
import AttachmentViewer from "./AttachmentViewer";
import api, { ApiRequestError } from "../services/api";

export type Evidence = { id: string; reference: string; sharedWithResponders: boolean;
  publicAllowed: boolean; voiceTrigger: boolean; publicReport: boolean; contentType: string; reportId?: string; mine?: boolean };

export function useCaseFiles(id?: string) {
  const [workspace, setWorkspace] = useState<{ id: string; files: Evidence[]; owner: boolean; canEdit: boolean }>();
  const currentCase = workspace && workspace.id === id ? workspace : undefined;
  const files = currentCase?.files ?? [];
  const [view, setView] = useState<string>();
  const generation = useRef(0);
  const [error, setError] = useState("");
  const path = `/sos/alerts/${id}/evidence`;

  const load = useCallback(async () => {
    if (!id) return;
    const current = ++generation.current;
    try {
      const access = await api.request<{ files: Evidence[]; owner: boolean; canEdit: boolean }>(path + "/workspace");
      if (current !== generation.current) return;
      setWorkspace({ ...access, id });
      setView(old => access.files.some(item => item.reference === old) ? old : undefined);
      setError(old => old === "Could not open evidence for this SOS." ? "" : old);
    } catch (cause) {
      if (current !== generation.current) return;
      if (cause instanceof ApiRequestError && [401, 403, 404, 410].includes(cause.status)) {
        setWorkspace(undefined);
        setView(undefined);
      }
      setError("Could not open evidence for this SOS.");
    }
  }, [id, path]);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => { generation.current++; clearInterval(timer); setWorkspace(undefined); setView(undefined); };
  }, [id, load]));

  return { files, owner: currentCase?.owner, canEdit: currentCase?.canEdit, view: currentCase && view, setView, path, load, error, setError };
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
