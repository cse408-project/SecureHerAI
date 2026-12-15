import { ScrollView, Text, View } from "../display/Primitives";
import { useCallback, useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import { Image } from "expo-image";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { VideoView, useVideoPlayer } from "expo-video";
import { Action, Dialog, styles } from "./SafetyUI";
import { inspectMedia, type MediaAsset } from "../services/media";
import api, { API_BASE_URL } from "../services/api";
import { readBearer } from "../services/session";

type Attachment = {
  uri: string;
  contentType: string;
  pages: number;
  pageUrl?: (page: number) => string;
  headers?: Record<string, string>;
  privateDocument?: boolean;
};

function AudioPreview({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  return <View style={{ gap: 10 }}>
    <Text style={styles.body}>{Math.floor(status.currentTime || 0)} s of {Math.floor(status.duration || 0)} s</Text>
    <View style={styles.row}>
      <Action title="Back 10 s" icon="replay-10" onPress={() => { void player.seekTo(Math.max(0, status.currentTime - 10)); }} />
      <Action title={status.playing ? "Pause" : "Play"} icon={status.playing ? "pause" : "play-arrow"} primary
        onPress={() => status.playing ? player.pause() : player.play()} />
      <Action title="Forward 10 s" icon="forward-10" onPress={() => { void player.seekTo(Math.min(status.duration || 0, status.currentTime + 10)); }} />
    </View>
  </View>;
}

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} nativeControls fullscreenOptions={{ enable: true }} style={{ width: "100%", height: 260 }} />;
}

function DocumentImage({ uri, headers, zoom, onError }: {
  uri: string; headers?: Record<string, string>; zoom: boolean; onError(): void;
}) {
  const [webUri, setWebUri] = useState("");
  useEffect(() => {
    if (Platform.OS !== "web" || !headers) return;
    const request = new AbortController();
    let preview = "";
    void fetch(uri, { credentials: "include", headers, signal: request.signal }).then(async response => {
      if (!response.ok) throw new Error("Preview unavailable");
      const blob = await response.blob();
      if (!request.signal.aborted) {
        preview = URL.createObjectURL(blob);
        setWebUri(preview);
      }
    }).catch(() => { if (!request.signal.aborted) onError(); });
    return () => {
      request.abort();
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [uri, headers, onError]);
  if (Platform.OS === "web" && headers && !webUri) return <Text copy style={styles.body}>Loading preview...</Text>;
  return <ScrollView horizontal={zoom} style={{ maxHeight: 380 }}>
    <Image source={webUri || { uri, headers }} cachePolicy="none" contentFit="contain" accessibilityLabel="Attachment preview"
      style={{ width: zoom ? 660 : 350, maxWidth: zoom ? undefined : "100%", height: zoom ? 600 : 360 }}
      onError={onError} />
  </ScrollView>;
}

type ViewerProps = {
  reference?: string;
  documentPath?: string;
  local?: MediaAsset;
  title?: string;
  onClose(): void;
};

export default function AttachmentViewer(props: ViewerProps) {
  const key = JSON.stringify([props.reference, props.documentPath, props.local?.uri, props.local?.mimeType]);
  return <AttachmentContent key={key} {...props} />;
}

function AttachmentContent({ reference, documentPath, local, title = "Attachment", onClose }: ViewerProps) {
  const [attachment, setAttachment] = useState<Attachment>();
  const [problem, setProblem] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(false);
  const previewFailed = useCallback(() => setProblem("Could not display this preview."), []);
  useEffect(() => {
    let active = true;
    async function load(): Promise<Attachment> {
      if (local) return { uri: local.uri, contentType: local.mimeType ?? "", pages: 0 };
      if (documentPath) {
        const meta = await api.request<{ contentType: string; pages: number }>(documentPath + "/preview");
        const token = await readBearer();
        const uri = API_BASE_URL + documentPath + "/content";
        return { ...meta, uri, privateDocument: true, headers: token ? { Authorization: `Bearer ${token}` } : {},
          pageUrl: (index: number) => `${uri}?page=${index}` };
      }
      if (reference?.startsWith("/api/media/")) {
        const item = await inspectMedia(reference);
        return { ...item, pageUrl: (index: number) => {
          const url = new URL(item.uri);
          url.pathname += `/preview/${index}`;
          return url.href;
        } };
      }
      return { uri: reference ?? "", contentType: /\.(png|jpe?g|gif|webp)(\?|$)/i.test(reference ?? "") ? "image/unknown" : "", pages: 0 };
    }
    void load().then(item => { if (active) setAttachment(item); }).catch(() => {
      if (active) setProblem("Could not open the attachment.");
    });
    return () => { active = false; };
  }, [reference, documentPath, local]);

  const isImage = attachment?.contentType.startsWith("image/");
  const isPdf = attachment?.contentType === "application/pdf";
  const previewUri = isPdf ? attachment?.pages ? attachment.pageUrl?.(page) : undefined : isImage ? attachment?.uri : undefined;
  return <Dialog visible onClose={onClose} title={title}>
    {!attachment && !problem ? <Text copy style={styles.body}>Loading attachment...</Text> : null}
    {previewUri ? <>
      <DocumentImage key={previewUri} uri={previewUri} headers={attachment?.headers} zoom={zoom}
        onError={previewFailed} />
      <View style={styles.row}>
        {isPdf && attachment ? <>
          <Action title="Previous page" disabled={page <= 1} onPress={() => { setProblem(""); setPage(page - 1); }} />
          <Text style={styles.body}>{page} of {attachment.pages}</Text>
          <Action title="Next page" disabled={page >= attachment.pages} onPress={() => { setProblem(""); setPage(page + 1); }} />
        </> : null}
        <Action title={zoom ? "Fit to view" : "Zoom in"} icon={zoom ? "zoom-out" : "zoom-in"} onPress={() => setZoom(!zoom)} />
      </View>
    </> : null}
    {attachment?.contentType.startsWith("audio/") && <AudioPreview uri={attachment.uri} />}
    {attachment?.contentType.startsWith("video/") && <VideoPreview uri={attachment.uri} />}
    {attachment && !previewUri && !attachment.contentType.startsWith("audio/") && !attachment.contentType.startsWith("video/") &&
      <Text copy style={styles.body}>This file has no in-app preview.</Text>}
    {problem ? <Text style={styles.error} accessibilityLiveRegion="polite">{problem}</Text> : null}
    <View style={styles.row}>
      <Action title="Close" onPress={onClose} />
      {attachment?.uri && !attachment.privateDocument && !local ? <Action title="Open original" icon="open-in-new" onPress={() => {
        void Linking.openURL(attachment.uri).catch(() => setProblem("Could not open the original file."));
      }} /> : null}
    </View>
  </Dialog>;
}
