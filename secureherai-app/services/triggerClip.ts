import api from "./api";

export function phraseWav(pcm: Int16Array) {
  const buffer = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(buffer);
  const text = (start: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(start + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  pcm.forEach((sample,i) => view.setInt16(44 + i*2,sample,true));
  return buffer;
}

type Clip = { owner: string; requestId: string; created: number; audio: string; alertId?: string };
const key = "secureher.pending-trigger.";
const memory = new Map<string, Clip>();
const uploading = new Set<string>();
const snapshots = new Map<string,{owner:string;alertId?:string;cancel:()=>void}>();

function save(clip: Clip) {
  memory.set(clip.requestId,clip);
  try { sessionStorage.setItem(key + clip.requestId, JSON.stringify(clip)); } catch { /* Retry in this tab. */ }
}

export function forgetClip(id: string) {
  snapshots.get(id)?.cancel();
  memory.delete(id);
  try { sessionStorage.removeItem(key + id); } catch { /* Storage may be unavailable. */ }
}

let live: { owner: string; port: MessagePort } | undefined;
export function bindAudio(owner: string, port: MessagePort) {
  live = { owner, port };
  return () => { if (live?.port === port) live = undefined; };
}

export function snapshotAudio(owner: string, requestId: string) {
  if (live?.owner !== owner) return;
  const port = live.port;
  function receive({data}: MessageEvent) {
    if (data.state !== "snapshot") return;
    const pending = snapshots.get(requestId);
    cleanup();
    if (!pending) return;
    queueClip(owner, requestId, data.pcm);
    if (pending.alertId) drainClips(owner, requestId, pending.alertId);
  }
  function cleanup() {
    snapshots.delete(requestId);
    clearTimeout(timer);
    port.removeEventListener("message", receive);
  }
  const timer = setTimeout(cleanup, 2000);
  snapshots.set(requestId,{owner,cancel:cleanup});
  port.addEventListener("message", receive);
  port.postMessage("snapshot");
}

export function queueClip(owner: string, requestId: string, pcm: Int16Array) {
  if (!pcm.length || pcm.length > 16000 * 20) return;
  let binary = "";
  const bytes = new Uint8Array(phraseWav(pcm));
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  save({ owner, requestId, audio: btoa(binary), created: Date.now() });
  pcm.fill(0);
}

export function drainClips(owner: string | null, requestId?: string, alertId?: string) {
  for (const [id,pending] of snapshots) {
    if (!owner || owner !== pending.owner) pending.cancel();
    else if (requestId === id) pending.alertId = alertId;
  }
  try {
    for (const name of Object.keys(sessionStorage).filter(k => k.startsWith(key))) {
      if (memory.has(name.slice(key.length))) continue;
      const item = JSON.parse(sessionStorage.getItem(name) || "null") as Clip | null;
      if (item && !memory.has(item.requestId)) memory.set(item.requestId,item);
    }
  } catch { /* The in-memory queue still works. */ }
  for (const [id,item] of memory) {
    if (!owner || item.owner !== owner || Date.now() - item.created >= 86400000) { forgetClip(id); continue; }
    if (id === requestId && alertId) save({ ...item, alertId });
    const target = id === requestId ? alertId : item.alertId;
    if (!target || uploading.has(id)) continue;
    uploading.add(id);
    void Promise.resolve().then(async () => {
      let body = Uint8Array.from(atob(item.audio), c => c.charCodeAt(0));
      // A pending WAV from an older tab can still hold a longer recording.
      const limit = 20 * 16000;
      if (body.length > 44 + limit * 2) {
        body = new Uint8Array(phraseWav(new Int16Array(body.buffer, body.length - limit * 2, limit)));
      }
      await api.request<void>(`/sos/alerts/${target}/evidence/trigger/${id}`, {
        method: "PUT", headers: { "Content-Type": "audio/wav" }, body, timeoutMs: 30000,
      });
      forgetClip(id);
    }).catch(error => {
      if (error?.status === 409 || error?.status === 404) forgetClip(id);
    }).finally(() => uploading.delete(id));
  }
}
