import api from "../../services/api";
import { bindAudio, snapshotAudio, drainClips, phraseWav, queueClip } from "../../services/triggerClip";

jest.mock("../../services/api", () => ({ request: jest.fn() }));
const settle = () => new Promise(resolve => setTimeout(resolve,0));
afterEach(() => { drainClips(null); jest.clearAllMocks(); });

test("a full alert is terminal for the clip, not a retry loop", async () => {
  queueClip("owner", "full", Int16Array.of(42));
  jest.mocked(api.request).mockRejectedValueOnce({ status: 409 });
  drainClips("owner", "full", "alert");
  await settle();
  drainClips("owner");
  await settle();
  expect(api.request).toHaveBeenCalledTimes(1);
});

test("matched samples are encoded as 16-bit mono PCM at 16 kHz", () => {
  const wav = new DataView(phraseWav(Int16Array.of(-10,20)));
  expect(wav.getUint32(24,true)).toBe(16000);
  expect(wav.getUint32(40,true)).toBe(4);
  expect(wav.getInt16(44,true)).toBe(-10);
  expect(wav.getInt16(46,true)).toBe(20);
});

test("wait for alert acknowledgement, retry a failed attachment, never repeat a saved clip", async () => {
  const pcm = Int16Array.of(98,-96);
  queueClip("owner","request",pcm);
  expect(Array.from(pcm)).toEqual([0,0]);
  drainClips("owner");
  await settle();
  expect(api.request).not.toHaveBeenCalled();
  jest.mocked(api.request).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
  drainClips("owner","request","alert");
  drainClips("owner");
  await settle();
  expect(api.request).toHaveBeenCalledTimes(1);
  drainClips("owner");
  await settle();
  drainClips("owner");
  await settle();
  expect(api.request).toHaveBeenCalledTimes(2);
  expect(api.request).toHaveBeenCalledWith("/sos/alerts/alert/evidence/trigger/request",
    expect.objectContaining({ method: "PUT", body: expect.any(Uint8Array) }));
});

test("sign-out clears the clip even before its alert was acknowledged", async () => {
  queueClip("owner","request",Int16Array.of(98));
  drainClips(null);
  drainClips("owner","request","alert");
  await settle();
  expect(api.request).not.toHaveBeenCalled();
});

test("manual SOS can be acknowledged before the worklet message arrives", async () => {
  let listener: ((event: MessageEvent) => void) | undefined;
  const port = { addEventListener: (_:string,callback:typeof listener) => { listener=callback; },
    removeEventListener: () => { listener=undefined; }, postMessage: jest.fn() } as unknown as MessagePort;
  const unbind = bindAudio("owner",port);
  snapshotAudio("owner","manual");
  drainClips("owner","manual","alert");
  expect(api.request).not.toHaveBeenCalled();
  listener?.({data:{state:"snapshot",pcm:Int16Array.of(8,12)}} as MessageEvent);
  await settle();
  expect(api.request).toHaveBeenCalledWith("/sos/alerts/alert/evidence/trigger/manual",expect.anything());
  unbind();
});

test("overlong audio never enters the retry queue", async () => {
  queueClip("owner","too-long",new Int16Array(16000*20+1));
  drainClips("owner","too-long","alert");
  await settle();
  expect(api.request).not.toHaveBeenCalled();
});

test("a previous version's queued recording retries with only the last 20 seconds", async () => {
  const pcm = new Int16Array(16000 * 21);
  pcm[0] = 9;
  pcm[16000] = 17;
  pcm[pcm.length - 1] = 21;
  const storage = { "secureher.pending-trigger.legacy": JSON.stringify({
    owner: "owner", alertId: "alert", requestId: "legacy", created: Date.now(),
    audio: Buffer.from(phraseWav(pcm)).toString("base64"),
  }) };
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    ...storage, getItem: () => storage["secureher.pending-trigger.legacy"], removeItem: jest.fn(),
  } });
  try {
    drainClips("owner");
    await settle();
    const bytes = jest.mocked(api.request).mock.calls[0][1]?.body as Uint8Array;
    const wav = new DataView(bytes.buffer);
    expect(bytes.length).toBe(640044);
    expect(wav.getUint32(40,true)).toBe(640000);
    expect(wav.getInt16(44,true)).toBe(17);
    expect(wav.getInt16(bytes.length-2,true)).toBe(21);
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
