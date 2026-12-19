import { VoiceSession } from "../../services/voiceWatch";
import { sendManualSos } from "../../services/deviceSos";

jest.mock("expo", () => ({}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "test-voice-id" }));
jest.mock("react-native", () => ({ Platform: { OS: "web" } }));
jest.mock("../../services/session", () => ({}));
jest.mock("../../services/api", () => ({}));
jest.mock("../../services/deviceSos", () => ({
  deviceSosState: async () => null,
  sendManualSos: jest.fn(async () => ({ alertId: "alert", latitude: 23 })),
}));
jest.mock("../../services/sosLocation", () => ({
  prepareSosLocation: () => ({ cached: () => null, stop: jest.fn() }),
}));

let message: (event: { data: { state: string; pcm?: Int16Array } }) => void;
const stop = jest.fn();
const storage = new Map<string,string>();
const define = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, value });

beforeEach(() => {
  jest.clearAllMocks();
  storage.clear();
  storage.set("secureher.voice.v1.owner","[[],[],[]]");
  define("localStorage", {
    getItem: (k: string) => storage.get(k), setItem: (k: string,v: string) => storage.set(k,v),
    removeItem: (k: string) => storage.delete(k),
  });
  define("window", { addEventListener: jest.fn(), removeEventListener: jest.fn() });
  const track = { stop };
  define("navigator", { mediaDevices: { getUserMedia: async () => ({
    getAudioTracks: () => [track], getTracks: () => [track],
  }) } });
  define("AudioContext", class {
    state = "running";
    audioWorklet = { addModule: jest.fn() };
    createMediaStreamSource() { return { connect: () => ({ connect: jest.fn() }) }; }
    async close() {}
    async resume() {}
  });
  define("AudioWorkletNode", class {
    port = { set onmessage(fn: typeof message) { message = fn; } };
  });
});

test("a successful hands-free test stops without sending anything", async () => {
  const update = jest.fn();
  const session = new VoiceSession("owner",update);
  await session.start("test");
  message({data:{state:"match"}});
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({state:"tested"}));
  expect(sendManualSos).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalled();
});

const live = () => ({ id: "mode", voice: true, tilt: false, bn: false, endsAt: Date.now()+60000 });

test("an old arming flag never starts the mic on reload and a new session dispatches once", async () => {
  storage.set("secureher.voice.v1.armed-v2","owner");
  const session = new VoiceSession("owner",jest.fn());
  const old = message;
  await session.refresh(true);
  expect(message).toBe(old);
  await session.start(live());
  const pcm = Int16Array.of(100, -120);
  message({data:{state:"match",pcm}});
  message({data:{state:"match",pcm}});
  expect(sendManualSos).toHaveBeenCalledTimes(1);
  expect(sendManualSos).toHaveBeenCalledWith({userId:"owner"},"test-voice-id",null,expect.any(Number),pcm);
  expect(storage.has("secureher.voice.v1.armed-v2")).toBe(false);
});

test("a late match after stopping cannot dispatch", async () => {
  const session = new VoiceSession("owner",jest.fn());
  await session.start(live());
  await session.stop();
  message({data:{state:"match"}});
  expect(sendManualSos).not.toHaveBeenCalled();
});

test("a delayed worklet match after Safety Mode expiry cannot dispatch", async () => {
  const session = new VoiceSession("owner",jest.fn());
  const settings = live();
  await session.start(settings);
  const clock = jest.spyOn(Date,"now").mockReturnValue(settings.endsAt + 1);
  try {
    message({data:{state:"match"}});
    expect(sendManualSos).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  } finally { clock.mockRestore(); }
});
