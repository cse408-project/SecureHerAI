import { Text, View } from "../display/Primitives";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { File } from "expo-file-system";
import type { MediaAsset } from "../services/media";
import AttachmentViewer from "./AttachmentViewer";
import { Action, Panel, styles } from "./SafetyUI";

const maxRecordingSeconds = 20;
type Mode = "audio" | "picture" | "video";

export function discardCapture(uri: string) {
  try {
    if (Platform.OS === "web") URL.revokeObjectURL(uri);
    else new File(uri).delete();
  } catch {
    // Temporary files can be removed by the OS.
  }
}

export default function EvidenceCapture({ onKeep, disabled, startAudio, audioOnly }: {
  onKeep(asset: MediaAsset): void;
  disabled?: boolean;
  startAudio?: boolean;
  audioOnly?: boolean;
}) {
  const audio = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [, requestCamera] = useCameraPermissions();
  const [, requestMicrophone] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const active = useRef(false);
  const next = useRef<MediaAsset | undefined>(undefined);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const startRequested = useRef(false);
  const [mode, setMode] = useState<Mode>();
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [asset, setAsset] = useState<MediaAsset>();
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");

  const close = useCallback(() => {
    run.current += 1;
    clearTimeout(timer.current);
    if (active.current) {
      active.current = false;
      if (audio.isRecording) void audio.stop().then(() => { if (audio.uri) discardCapture(audio.uri); }).catch(() => {});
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
    setRecording(false);
    setPreview(false);
  }, [audio]);

  useFocusEffect(useCallback(() => close, [close]));
  useEffect(() => {
    const app = AppState.addEventListener("change", state => { if (state !== "active") close(); });
    const hidden = () => { if (document.hidden) close(); };
    if (Platform.OS === "web") document.addEventListener("visibilitychange", hidden);
    return () => {
      app.remove();
      if (Platform.OS === "web") document.removeEventListener("visibilitychange", hidden);
    };
  }, [close]);

  function captured(item: MediaAsset, generation: number) {
    if (generation !== run.current) { discardCapture(item.uri); return; }
    clearTimeout(timer.current);
    active.current = false;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    next.current = item;
    setAsset(item);
    setRecording(false);
    setMode(undefined);
  }

  async function stopAudio(generation: number) {
    if (!active.current) return;
    try {
      await audio.stop();
      if (!audio.uri) throw new Error("No audio was recorded.");
      captured({ uri: audio.uri, fileName: Platform.OS === "web" ? "Recording.webm" : "Recording.m4a",
        mimeType: Platform.OS === "web" ? "audio/webm" : "audio/mp4" }, generation);
    } catch (cause) {
      close();
      setError(cause instanceof Error ? cause.message : "Could not finish the recording.");
    }
  }

  async function begin(kind: Mode) {
    if (mode || asset) return;
    const generation = ++run.current;
    setMode(kind);
    setError("");
    try {
      if (kind === "audio") {
        if (!(await AudioModule.requestRecordingPermissionsAsync()).granted) throw new Error("Allow microphone access to record audio.");
        if (generation !== run.current) return;
        await audio.prepareToRecordAsync();
        if (generation !== run.current) return;
        audio.record();
        active.current = true;
        setRecording(true);
        timer.current = setTimeout(() => { void stopAudio(generation); }, (audioOnly ? 5 : maxRecordingSeconds) * 1000);
      } else if (Platform.OS === "web") {
        const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: kind === "video" });
        if (generation !== run.current) { media.getTracks().forEach(track => track.stop()); return; }
        stream.current = media;
        if (video.current) video.current.srcObject = media;
        setReady(true);
      } else {
        if (!(await requestCamera()).granted) throw new Error("Allow camera access to capture evidence.");
        if (kind === "video" && !(await requestMicrophone()).granted) throw new Error("Allow microphone access to record video.");
        if (generation === run.current) setReady(true);
      }
    } catch (cause) {
      if (generation === run.current) {
        close();
        setError(cause instanceof Error ? cause.message : "Could not start capture.");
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
    if (!ready || active.current || !mode) return;
    const generation = run.current;
    try {
      if (mode === "picture") {
        if (Platform.OS === "web") {
          if (!video.current?.videoWidth) { setError("Wait for the camera preview."); return; }
          const canvas = document.createElement("canvas");
          canvas.width = video.current.videoWidth;
          canvas.height = video.current.videoHeight;
          canvas.getContext("2d")?.drawImage(video.current, 0, 0);
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
          if (!blob) throw new Error("Could not capture the photo.");
          captured({ uri: URL.createObjectURL(blob), fileName: "Photo.jpg", mimeType: "image/jpeg" }, generation);
        } else {
          const result = await camera.current?.takePictureAsync({ quality: 0.85 });
          if (result) captured({ uri: result.uri, fileName: "Photo.jpg", mimeType: "image/jpeg" }, generation);
        }
        return;
      }
      active.current = true;
      setRecording(true);
      if (Platform.OS === "web") {
        if (!stream.current || typeof MediaRecorder === "undefined") throw new Error("This browser cannot record video.");
        const recording = new MediaRecorder(stream.current, { videoBitsPerSecond: 1600000 });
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
        const result = await camera.current?.recordAsync({ maxDuration: maxRecordingSeconds });
        if (result) captured({ uri: result.uri, fileName: "Video.mp4", mimeType: "video/mp4" }, generation);
        else if (generation === run.current) throw new Error("No video was recorded.");
      }
    } catch (cause) {
      if (generation === run.current) {
        close();
        setError(cause instanceof Error ? cause.message : "Could not capture this file.");
      }
    }
  }

  return <View style={{ gap: 12 }}>
    {!mode && !asset ? <View style={styles.row}>
      <Action title="Record audio" icon="mic-none" disabled={disabled} onPress={() => { void begin("audio"); }} />
      {!audioOnly && <>
        <Action title="Take photo" icon="photo-camera" disabled={disabled} onPress={() => { void begin("picture"); }} />
        <Action title="Record video" icon="videocam" disabled={disabled} onPress={() => { void begin("video"); }} />
      </>}
    </View> : null}
    {mode && <Panel>
      {mode !== "audio" && <>
        {Platform.OS === "web" ? <video ref={video} autoPlay playsInline muted style={{ width: "100%", maxHeight: 300, background: "#161321" }} /> :
          ready && <CameraView ref={camera} mode={mode} facing="back" videoQuality="720p" style={{ height: 280 }} />}
      </>}
      {recording && <Text copy style={styles.label} accessibilityLiveRegion="polite">Recording · Stops after {audioOnly ? "5" : "20"} seconds</Text>}
      <View style={styles.row}>
        {recording ? <Action title="Stop recording" icon="stop" primary onPress={() => {
          if (mode === "audio") void stopAudio(run.current);
          else if (Platform.OS === "web") recorder.current?.stop();
          else camera.current?.stopRecording();
        }} /> : mode !== "audio" ? <Action title={mode === "picture" ? "Capture photo" : "Start recording"}
          primary disabled={!ready} onPress={() => { void captureCamera(); }} /> : null}
        <Action title="Discard capture" onPress={close} />
      </View>
    </Panel>}
    {asset && <View style={styles.row}>
      <Action title="Preview capture" icon={asset.mimeType?.startsWith("audio/") ? "play-arrow" : "visibility"} onPress={() => setPreview(true)} />
      <Action title={audioOnly ? "Check phrase" : "Use this capture"} icon="check" primary disabled={disabled} onPress={() => {
        next.current = undefined;
        setAsset(undefined);
        onKeep(asset);
      }} />
      <Action title="Discard capture" onPress={close} />
    </View>}
    {!!(error) && <Text copy accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {preview && asset && <AttachmentViewer local={asset} title={asset.fileName} onClose={() => setPreview(false)} />}
  </View>;
}
