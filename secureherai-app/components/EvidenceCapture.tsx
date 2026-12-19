import { Text, View } from "../display/Primitives";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Platform } from "react-native";
import { useNavigation } from "expo-router";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { File } from "expo-file-system";
import * as Crypto from "expo-crypto";
import media, { evidenceLimit, type MediaAsset } from "../services/media";
import { linkEvidence, type CaseTarget } from "../services/caseEvidence";
import InputLevel from "./InputLevel";
import AttachmentViewer from "./AttachmentViewer";
import { Action, Dialog, palette, styles } from "./SafetyUI";

const maxRecordingSeconds = 20;
const compact = { paddingHorizontal: 8, flexGrow: 1, maxWidth: 150, gap: 5 };
type Mode = "audio" | "picture" | "video";

export function discardCapture(uri: string) {
  try {
    if (Platform.OS === "web") URL.revokeObjectURL(uri);
    else new File(uri).delete();
  } catch {
    // Temporary files can be removed by the OS.
  }
}

export default function EvidenceCapture({ onKeep, disabled, startAudio, photoOnly, audioOnly, onPendingChange, target, onSaved }: {
  target?: CaseTarget;
  onSaved?(): void;
  onKeep?(asset: MediaAsset): void;
  onPendingChange?(pending: boolean): void;
  disabled?: boolean;
  startAudio?: boolean;
  audioOnly?: boolean;
  photoOnly?: boolean;
}) {
  const audio = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const navigation = useNavigation();
  const [, requestCamera, checkCamera] = useCameraPermissions();
  const [, requestMicrophone, checkMicrophone] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const active = useRef(false);
  const prepared = useRef(false);
  const stopping = useRef<Promise<void> | null>(null);
  const next = useRef<MediaAsset | undefined>(undefined);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const startRequested = useRef(false);
  const [mode, setMode] = useState<Mode>();
  const [ready, setReady] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [percent, setPercent] = useState(0);
  const [recording, setRecording] = useState(false);
  const [asset, setAsset] = useState<MediaAsset>();
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState<Mode>();

  const upload = useRef<AbortController | null>(null);
  const draft = useRef<{ id: string; target: CaseTarget; reference?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const pending = Boolean(mode || asset || saving || failed);
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(id);
  }, [recording]);
  useEffect(() => { onPendingChange?.(pending); }, [onPendingChange, pending]);

  const releaseAudio = useCallback(() => {
    if (!prepared.current) return;
    prepared.current = false;
    stopping.current = audio.stop().then(() => {
      if (audio.uri) discardCapture(audio.uri);
    }).catch(() => {});
  }, [audio]);

  const close = useCallback(() => {
    run.current += 1;
    upload.current?.abort();
    upload.current = null;
    draft.current = null;
    setSaving(false);
    setSaved(false);
    setFailed(undefined);
    setError("");
    clearTimeout(timer.current);
    releaseAudio();
    if (active.current) {
      active.current = false;
      camera.current?.stopRecording();
      if (recorder.current?.state === "recording") recorder.current.stop();
    }
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    if (next.current) discardCapture(next.current.uri);
    next.current = undefined;
    setAsset(undefined);
    setMode(undefined);
    setReady(false);
    setCameraReady(false);
    setRecording(false);
    setPreview(false);
  }, [releaseAudio]);

  useEffect(() => navigation.addListener("blur", close), [navigation, close]);
  useEffect(() => () => close(), [close]);
  const pauseCapture = useEffectEvent(() => {
    // A transient Android activity pause must not discard a photo or an upload.
    if (active.current && mode === "audio") void stopAudio(run.current);
    else if (active.current && mode === "video") {
      if (Platform.OS === "web") recorder.current?.stop();
      else camera.current?.stopRecording();
    } else if (!active.current && stream.current) close();
  });
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const app = AppState.addEventListener("change", state => {
      clearTimeout(pending);
      if (state !== "background") return;
      // Expo pauses the Android recorder natively. Don't race its resume during a brief activity switch.
      if (Platform.OS === "android") {
        const generation = run.current;
        pending = setTimeout(() => {
          if (generation === run.current && AppState.currentState === "background") pauseCapture();
        }, 300);
      } else pauseCapture();
    });
    const hidden = () => { if (document.hidden) pauseCapture(); };
    if (Platform.OS === "web") document.addEventListener("visibilitychange", hidden);
    return () => {
      app.remove();
      clearTimeout(pending);
      if (Platform.OS === "web") document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  function captureError(kind: Mode, message: string) {
    close();
    setFailed(kind);
    setError(message);
  }

  async function saveNow(item: MediaAsset, generation: number) {
    const job = draft.current;
    if (!job || upload.current) return;
    const controller = new AbortController();
    upload.current = controller;
    setSaving(true);
    setPercent(job.reference ? 100 : 0);
    setError("");
    try {
      job.reference ??= await media.uploadDraftEvidence(item, job.id, (sent,total) => {
        if (generation === run.current && total) setPercent(Math.min(100, Math.floor(sent * 100 / total)));
      }, controller.signal);
      if (controller.signal.aborted) return;
      await linkEvidence(job.target, job.reference);
      if (generation !== run.current) return;
      draft.current = null;
      setSaved(true);
      onSaved?.();
    } catch (cause) {
      if (generation === run.current) {
        setError(cause instanceof Error && cause.message ? cause.message : "Capture not confirmed. Retry before leaving.");
      }
    } finally {
      if (upload.current === controller) {
        upload.current = null;
        setSaving(false);
      }
    }
  }

  function captured(item: MediaAsset, generation: number) {
    if (generation !== run.current) { discardCapture(item.uri); return; }
    clearTimeout(timer.current);
    active.current = false;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    next.current = item;
    setAsset(item);
    if (target) {
      draft.current = { id: Crypto.randomUUID(), target };
      void saveNow(item,generation);
    }
    setRecording(false);
    setMode(undefined);
    setCameraReady(false);
    setReady(false);
  }

  async function stopAudio(generation: number) {
    if (!active.current || generation !== run.current) return;
    active.current = false;
    clearTimeout(timer.current);
    try {
      prepared.current = false;
      stopping.current = audio.stop();
      await stopping.current;
      if (!audio.uri) throw new Error("No audio was recorded.");
      const uri = audio.uri;
      const format = Platform.OS === "web"
        ? await fetch(uri).then(response => response.headers.get("content-type")?.split(";")[0]).catch(() => null) || "audio/webm"
        : "audio/mp4";
      const suffix = format === "audio/mp4" ? "m4a" : format === "audio/ogg" ? "ogg" : "webm";
      captured({ uri, fileName: `Recording.${suffix}`, mimeType: format }, generation);
    } catch (cause) {
      if (generation === run.current) {
        captureError("audio", cause instanceof Error ? cause.message : "Could not finish the recording.");
      }
    }
  }

  async function begin(kind: Mode) {
    if (mode || asset || saving || disabled) return;
    const generation = ++run.current;
    setFailed(undefined);
    setMode(kind);
    setElapsed(0);
    setSaved(false);
    setError("");
    try {
      if (kind === "audio") {
        if (!(await AudioModule.getRecordingPermissionsAsync()).granted &&
            !(await AudioModule.requestRecordingPermissionsAsync()).granted) throw new Error("Allow microphone access to record audio.");
        if (generation !== run.current) return;
        await stopping.current?.catch(() => {});
        if (generation !== run.current) return;
        // Android can remain prepared after an interruption even when isRecording is false.
        if (Platform.OS === "android" && audio.getStatus().canRecord) {
          await audio.stop();
          if (generation !== run.current) return;
        }
        await audio.prepareToRecordAsync();
        prepared.current = true;
        if (generation !== run.current) {
          releaseAudio();
          return;
        }
        audio.record();
        active.current = true;
        setRecording(true);
        timer.current = setTimeout(() => { void stopAudio(generation); }, (audioOnly ? 5 : maxRecordingSeconds) * 1000);
      } else if (Platform.OS === "web") {
        const media = await navigator.mediaDevices.getUserMedia({ video: kind === "picture"
          ? { width: { ideal: 1600 }, height: { ideal: 1200 } }
          : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } }, audio: kind === "video" });
        if (generation !== run.current) { media.getTracks().forEach(track => track.stop()); return; }
        stream.current = media;
        if (video.current) video.current.srcObject = media;
        setReady(true);
      } else {
        if (!(await checkCamera()).granted && !(await requestCamera()).granted) throw new Error("Allow camera access to take photos or videos.");
        if (generation !== run.current) return;
        if (kind === "video" && !(await checkMicrophone()).granted && !(await requestMicrophone()).granted) throw new Error("Allow microphone access to record video.");
        if (generation === run.current) setReady(true);
      }
    } catch (cause) {
      if (generation === run.current) {
        captureError(kind, cause instanceof Error ? cause.message : "Could not start capture.");
      }
    }
  }

  const beginAudio = useEffectEvent(() => begin("audio"));
  useEffect(() => {
    if (!startAudio || startRequested.current) return;
    startRequested.current = true;
    void beginAudio();
  }, [startAudio]);

  async function captureCamera() {
    if (!ready || !cameraReady || active.current || !mode) return;
    const generation = run.current;
    try {
      if (mode === "picture") {
        if (Platform.OS === "web") {
          if (!video.current?.videoWidth) { setError("Wait for the camera preview."); return; }
          active.current = true;
          const canvas = document.createElement("canvas");
          canvas.width = video.current.videoWidth;
          canvas.height = video.current.videoHeight;
          canvas.getContext("2d")?.drawImage(video.current, 0, 0);
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
          if (!blob) throw new Error("Could not capture the photo.");
          captured({ uri: URL.createObjectURL(blob), fileName: "Photo.jpg", mimeType: "image/jpeg" }, generation);
        } else {
          active.current = true;
          const result = await camera.current?.takePictureAsync({ quality: 0.75, shutterSound: false });
          if (!result) throw new Error("Could not capture the photo.");
          captured({ uri: result.uri, fileName: "Photo.jpg", mimeType: "image/jpeg" }, generation);
        }
        return;
      }
      active.current = true;
      setRecording(true);
      if (Platform.OS === "web") {
        if (!stream.current || typeof MediaRecorder === "undefined") throw new Error("This browser cannot record video.");
        const recording = new MediaRecorder(stream.current, { videoBitsPerSecond: 1_400_000, audioBitsPerSecond: 96_000 });
        recorder.current = recording;
        const chunks: Blob[] = [];
        recording.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recording.onstop = () => {
          const contentType = recording.mimeType.split(";")[0] || "video/webm";
          captured({ uri: URL.createObjectURL(new Blob(chunks, { type: contentType })), mimeType: contentType,
            fileName: contentType === "video/mp4" ? "Video.mp4" : "Video.webm" }, generation);
        };
        recording.start();
        timer.current = setTimeout(() => { if (recording.state === "recording") recording.stop(); }, maxRecordingSeconds * 1000);
      } else {
        const result = await camera.current?.recordAsync({ maxDuration: maxRecordingSeconds, maxFileSize: evidenceLimit - 128 * 1024 });
        if (result) captured({ uri: result.uri, fileName: "Video.mp4", mimeType: "video/mp4" }, generation);
        else if (generation === run.current) throw new Error("No video was recorded.");
      }
    } catch (cause) {
      if (generation === run.current) {
        captureError(mode, cause instanceof Error ? cause.message : "Could not capture this file.");
      }
    }
  }

  return <View style={{ gap: 12 }}>
    {!mode && !asset && !failed ? <View style={styles.row}>
      {!photoOnly && <Action title={target ? "Audio" : "Record audio"} style={target && compact} icon="mic-none" disabled={disabled} onPress={() => { void begin("audio"); }} />}
      {!audioOnly && <>
        <Action title={target ? "Photo" : "Take photo"} style={target && compact} icon="photo-camera" disabled={disabled} onPress={() => { void begin("picture"); }} />
        {!photoOnly && <Action title={target ? "Video" : "Record video"} style={target && compact} icon="videocam" disabled={disabled} onPress={() => { void begin("video"); }} />}
      </>}
    </View> : null}
    {target && !("alertId" in target) && !mode && !asset && <Text copy style={styles.body}>Captures save automatically for the case owner, uploader, assigned responders and admins.</Text>}
    {(mode || failed || asset) && !preview && <Dialog visible title={asset ? (saved ? "Evidence saved" : saving ? "Saving evidence..." : "Preview capture")
      : (mode ?? failed) === "audio" ? "Record audio" : (mode ?? failed) === "video" ? "Record video" : "Take photo"} onClose={close}>
      {mode && <>
      {!recording && !cameraReady && <ActivityIndicator color={palette.accent} />}
      {target && !("alertId" in target) && <Text copy style={styles.body}>Captures save automatically for the case owner, uploader, assigned responders and admins.</Text>}
      {mode !== "audio" && <>
        {Platform.OS === "web" ? <video ref={el => { video.current = el; if (el && stream.current && el.srcObject !== stream.current) el.srcObject = stream.current; }}
          onLoadedData={() => setCameraReady(true)} autoPlay playsInline muted style={{ width: "100%", maxHeight: 300, background: "#161321" }} /> :
          ready && <CameraView ref={camera} onCameraReady={() => setCameraReady(true)}
            onMountError={() => { if (!active.current && !next.current) captureError(mode, "Could not start the camera."); }}
            mode={mode} facing="back" pictureSize={mode === "picture" && Platform.OS === "android" ? "1600x1200" : undefined}
            videoQuality="480p" videoBitrate={1_400_000} style={{ height: 280, width: "100%" }} />}
      </>}
      {recording && mode === "audio" && <InputLevel recorder={audio} />}
      {recording && <View style={{ gap: 8 }}>
        <View style={styles.pageTitle}>
          <Text copy style={[styles.label, { color: palette.danger }]}>Recording</Text>
          <Text style={styles.label}>{elapsed} / {audioOnly ? 5 : maxRecordingSeconds} s</Text>
        </View>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: palette.line, overflow: "hidden" }}>
          <View style={{ height: 4, backgroundColor: palette.danger, width: `${Math.min(100, elapsed * 100 / (audioOnly ? 5 : maxRecordingSeconds))}%` }} />
        </View>
      </View>}
      <View style={styles.row}>
        {recording ? <Action title="Stop recording" icon="stop" primary onPress={() => {
          if (mode === "audio") void stopAudio(run.current);
          else if (Platform.OS === "web") recorder.current?.stop();
          else camera.current?.stopRecording();
        }} /> : mode !== "audio" ? <Action title={mode === "picture" ? "Capture photo" : "Start recording"}
          primary disabled={!ready || !cameraReady} onPress={() => { void captureCamera(); }} /> : null}
        <Action title="Discard capture" onPress={close} />
      </View>
      </>}
      {saving && <View style={styles.row}>
        <ActivityIndicator color={palette.accent} />
        {percent > 0 && percent < 100 && <Text style={styles.label}>{percent}%</Text>}
      </View>}
      {!!error && <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text>}
      {failed && <View style={styles.row}>
        <Action title="Retry" primary onPress={() => void begin(failed)} />
        {Platform.OS === "android" && <Action title="Open app settings" onPress={() => void Linking.openSettings().catch(() => setError("Could not open settings."))} />}
        <Action title="Close" onPress={close} />
      </View>}
    {asset && !saving && <View style={styles.row}>
      <Action title="Preview capture" icon={asset.mimeType?.startsWith("audio/") ? "play-arrow" : "visibility"} onPress={() => setPreview(true)} />
      {saved ? <Action title="Done" primary onPress={close} /> : target ? <Action title="Retry save" icon="refresh" primary onPress={() => { void saveNow(asset, run.current); }} /> :
      <Action title={photoOnly ? "Use photo" : audioOnly ? "Check phrase" : "Add to attachments"} icon="check" primary disabled={disabled} onPress={() => {
        next.current = undefined;
        setAsset(undefined);
        onKeep?.(asset);
      }} />}
      {!saved && <Action title="Discard capture" onPress={close} />}
    </View>}
    </Dialog>}
    {preview && asset && <AttachmentViewer local={asset} title={asset.fileName} onClose={() => setPreview(false)} />}
  </View>;
}
