import { bindAudio } from "./triggerClip";
import type { TripSession } from "./androidTrip";
import { requireOptionalNativeModule } from "expo";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { randomUUID } from "expo-crypto";
import api, { API_BASE_URL } from "./api";
import { deviceSosState, sendManualSos, sosTextFromPhone, voiceRecipients } from "./deviceSos";
import { readBearer } from "./session";
import { prepareSosLocation } from "./sosLocation";

type NativeWatch = {
  safetyDisarm(id: string, active: boolean): Promise<void>;
  forgetPattern(): Promise<void>;
  voiceStart(config: string, train: boolean): Promise<void>;
  voiceStatus(owner: string): Promise<string>;
  voiceStop(forget: boolean): Promise<void>;
};
const native = Platform.OS === "android" ? requireOptionalNativeModule<NativeWatch>("SecureHerSafetySms") : null;
type WatchState = "tiltTested" | "testing" | "tested" | "off" | "starting" | "training" | "again" | "practice" | "missed" | "timeout" |
  "ready" | "armed" | "pending" | "sent" | "expired" | "monitoring" | "error" | "blocked" | "rebuild" | "otherTab";
export type SafetyOptions = { id: string; endsAt: number; untilStopped?: boolean; voice: boolean; tilt: boolean; bn: boolean };
export type Watch = { safety?: TripSession | null; state: WatchState; count: number; trained: boolean; level: number; tilt?: boolean; angle?: number; sim?: boolean };
export const idle: Watch = { state: "off", count: 0, trained: false, level: 0 };
export const capturing = (state: WatchState) => ["testing","starting","training","again","practice","missed","armed"].includes(state);
const key = "secureher.voice.v1.";
type Update = (patch: Partial<Watch>) => void;

export class VoiceSession {
  startError = "";
  private stopped = false;
  private run = 0;
  private close?: () => void;
  private state = idle;
  private refreshing = false;
  private save: Update = patch => {
    if (this.stopped) return;
    if (Object.entries(patch).every(([k,v]) => this.state[k as keyof Watch] === v) && this.state !== idle) return;
    this.state = { ...this.state, ...patch };
    this.update(this.state);
  };

  constructor(readonly owner: string, private update: (value: Watch) => void) {}

  dispose() {
    this.stopped = true;
    this.run++;
    this.close?.();
  }

  private practicing = false;

  async stopPractice() {
    if (this.practicing && (capturing(this.state.state) || this.state.state === "blocked")) await this.stop();
  }

  async stop(forget = false) {
    this.practicing = false;
    this.run++;
    this.close?.();
    if (Platform.OS === "web") {
      localStorage.removeItem(key + "armed-v2");
      if (forget) localStorage.removeItem(key + this.owner);
    } else if (forget) await native?.forgetPattern?.();
    else if (native?.voiceStop) await native.voiceStop(false);
    this.save({ ...idle, safety: null, trained: !forget && this.state.trained });
  }

  async refresh(initial = false) {
    if (this.refreshing || this.stopped) return;
    this.refreshing = true;
    try {
      const owner = this.owner;
      if (Platform.OS === "web") {
        if (initial) {
          const trained = Boolean(localStorage.getItem(key + owner));
          this.save({ trained, state: (await deviceSosState(owner))?.voice ? "pending" : "off" });
          localStorage.removeItem(key + "armed-v2");
        } else if (this.state.state === "pending") {
          const job = await deviceSosState(owner);
          if (job?.expired) this.save({ state: "expired" });
          else if (!job) this.save({ state: "off" });
        }
        return;
      }
      if (!native?.voiceStatus || !native.safetyDisarm) { this.save({ state: "rebuild" }); return; }
      if (AppState.currentState !== "active") return;
      const generation = this.run;
      const status: Watch = JSON.parse(await native.voiceStatus(owner));
      if (this.stopped || generation !== this.run) return;
      const same = JSON.stringify(this.state.safety) === JSON.stringify(status.safety);
      this.save({ ...status, safety: same ? this.state.safety : status.safety ?? null,
        level: status.state === "armed" ? 0 : status.level });
    } catch { this.save({ state: "error" }); }
    finally { this.refreshing = false; }
  }

  async disarm(id: string, active: boolean) {
    if (Platform.OS === "android") return native?.safetyDisarm?.(id,active);
    if (this.state.state === "armed" || this.state.state === "blocked" || this.state.state === "starting") await this.stop();
  }

  async start(action: "train" | "test" | "tilt" | SafetyOptions) {
    this.startError = "";
    if (this.stopped || this.state.safety || capturing(this.state.state) || this.state.state === "pending") return false;
    const safety = typeof action === "object" ? action : undefined;
    const train = action === "train";
    const test = action === "test" || action === "tilt";
    const voice = train || action === "test" || safety?.voice === true;
    const tilt = action === "tilt" || safety?.tilt === true;
    if (safety && safety.endsAt <= Date.now()) return false;
    this.practicing = !safety;
    const run = ++this.run;
    this.save({ state: "starting", count: 0, level: 0, tilt });
    try {
      if (Platform.OS === "web") {
        if (!voice || tilt) throw new Error("Unsupported detector");
        await this.web(train,run,test,safety?.endsAt);
        return run === this.run && this.state.state !== "otherTab";
      }
      if (!native?.safetyDisarm || !native.voiceStart || !native.voiceStatus) {
        this.startError = "Update the Android app to use hands-free SOS.";
        this.save({ state: "rebuild" });
        return false;
      }
      const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
      const notify = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
      const allowed = async (permission: typeof mic | typeof notify) => await PermissionsAndroid.check(permission)
        || await PermissionsAndroid.request(permission) === PermissionsAndroid.RESULTS.GRANTED;
      if (voice && !await allowed(mic)) {
        this.startError = "Allow microphone access to train or test your voice phrase.";
      } else if (Number(Platform.Version) >= 33 && !await allowed(notify)) {
        this.startError = "Allow notifications to run SOS detectors and show the stop control.";
      }
      if (this.startError) {
        this.practicing = false;
        this.save({ state: "off" });
        return false;
      }
      const token = safety ? await readBearer() : null;
      if (safety && !token) throw new Error("Sign in again");
      const contacts = token && (voice || tilt) ? await voiceRecipients(token) : { phones: [], expires: 0 };
      if (this.stopped || run !== this.run || (token && token !== await readBearer())) return false;
      await native.voiceStart(JSON.stringify({ owner: this.owner, token, api: API_BASE_URL,
        message: sosTextFromPhone, test, ...safety, voice, tilt, ...contacts }),train);
      await this.refresh();
      return true;
    } catch {
      if (run === this.run) { this.close?.(); this.save({ state: "error" }); }
      return false;
    }
  }

  private async web(train: boolean, run: number, test: boolean, endsAt?: number) {
    const owner = this.owner;
    const current = () => !this.stopped && run === this.run;
    const context = new AudioContext();
    let stream: MediaStream | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let release: (() => void) | undefined;
    const resume = () => { if (current()) void context.resume().catch(() => {}); };
    let unbind: (() => void) | undefined;
    const close = () => {
      unbind?.();
      clearTimeout(timeout);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
      window.removeEventListener("pagehide", hide);
      stream?.getTracks().forEach(track => track.stop());
      context.onstatechange = null;
      void context.close().catch(() => {});
      release?.();
      this.close = undefined;
    };
    const hide = () => { if (current()) void this.stop(); };
    this.close = close;
    if (navigator.locks) {
      const acquired = await new Promise<boolean>((resolve, reject) => {
        void navigator.locks.request("secureher-mic", { ifAvailable: true }, lock => {
          if (!lock || !current()) { resolve(false); return; }
          return new Promise<void>(done => { release = done; resolve(true); });
        }).catch(reject);
      });
      if (!current()) return;
      if (!acquired) { close(); this.save({ state: "otherTab" }); return; }
    }
    window.addEventListener("pointerdown",resume);
    window.addEventListener("keydown",resume);
    window.addEventListener("pagehide",hide);
    const samples = train ? null : JSON.parse(localStorage.getItem(key + owner) || "null");
    if (!train && samples?.length !== 3) throw new Error("Train first");
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, channelCount: 1 } });
    if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
    await context.audioWorklet.addModule("/secureher-voice.js?v=5");
    if (!current()) return;
    const trialMs = train ? 90000 : 30000;
    const node = new AudioWorkletNode(context,"secureher-voice",{ processorOptions: { samples, live: !train && !test, durationMs: endsAt ? Math.max(1, endsAt-Date.now()) : trialMs } });
    const fail = () => {
      if (current()) { this.run++; close(); this.save({ state: "error" }); }
    };
    if (!train && !test) unbind = bindAudio(owner, node.port);
    node.onprocessorerror = fail;
    const track = stream.getAudioTracks()[0];
    track.onended = fail;
    track.onmute = () => { if (current()) this.save({ state: "blocked" }); };
    track.onunmute = () => { if (current()) this.save({ state: train ? "training" : test ? "testing" : "armed" }); };
    node.port.onmessage = ({ data }) => {
      if (!current()) return;
      if (endsAt && Date.now() >= endsAt) { void this.stop(); return; }
      if (train && data.state === "ready") {
        try { localStorage.setItem(key + owner, JSON.stringify(data.samples)); }
        catch { fail(); return; }
        this.run++; close(); this.save({ state: "ready", trained: true, level: 0 });
      } else if (!train && data.state === "match") {
        this.run++; close();
        if (test) { this.save({ state: "tested" }); return; }
        this.save({ state: "pending" });
        void this.trigger(data.pcm);
      } else if (train) this.save(data);
    };
    if (train || test) timeout = setTimeout(() => {
      if (current()) { this.run++; close(); this.save({ state: "timeout" }); }
    },trialMs);
    else if (endsAt && endsAt !== Number.MAX_SAFE_INTEGER) timeout = setTimeout(hide,Math.max(0, endsAt - Date.now()));
    context.createMediaStreamSource(stream).connect(node).connect(context.destination);
    const status = () => {
      if (current()) this.save({ state: context.state === "running" ? (train ? "training" : test ? "testing" : "armed") : "blocked" });
    };
    context.onstatechange = status;
    status();
    resume();
  }

  private async trigger(pcm?: Int16Array) {
    const capture = prepareSosLocation();
    try {
      const result = await sendManualSos({ userId: this.owner },randomUUID(),capture.cached(),Date.now(),pcm);
      this.save({ state: result.alertId ? "sent" : "error" });
      if (result.alertId && result.latitude == null) {
        const location = await capture.result;
        if (location && !this.stopped) await api.request("/sos/alerts/" + result.alertId + "/initial-location", {
          method: "PUT", body: JSON.stringify(location),
        }).catch(() => {});
      }
    } catch {
      this.save({ state: await deviceSosState(this.owner) ? "pending" : "error" });
    } finally { capture.stop(); }
  }
}
