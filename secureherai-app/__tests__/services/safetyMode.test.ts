import { PermissionsAndroid } from "react-native";
import { VoiceSession } from "../../services/voiceWatch";
import { requireOptionalNativeModule } from "expo";
import { voiceRecipients } from "../../services/deviceSos";

jest.mock("expo", () => {
  const native = {
    voiceStart: jest.fn().mockResolvedValue(true), voiceStop: jest.fn(), safetyDisarm: jest.fn(),
    voiceStatus: jest.fn(async () => JSON.stringify({ state: "off", trained: false })),
  };
  return { requireOptionalNativeModule: () => native };
});
jest.mock("expo-crypto", () => ({}));
jest.mock("react-native", () => ({
  AppState: { currentState: "active" }, Platform: { OS: "android", Version: 35 },
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: "mic", POST_NOTIFICATIONS: "notice" },
    RESULTS: { GRANTED: "granted" }, check: jest.fn(async () => true), request: jest.fn(),
  },
}));
jest.mock("../../services/session", () => ({ readBearer: async () => "session" }));
jest.mock("../../services/api", () => ({ API_BASE_URL: "https://example.invalid/api" }));
jest.mock("../../services/deviceSos", () => ({
  voiceRecipients: jest.fn(async () => ({ phones: ["contact"], expires: 99999 })),
}));
jest.mock("../../services/sosLocation", () => ({}));

const native = requireOptionalNativeModule<{ voiceStart: jest.Mock; voiceStop: jest.Mock; safetyDisarm: jest.Mock }>("SecureHerSafetySms")!;
const options = () => ({ id: "one", endsAt: Date.now()+3600000, voice: false, tilt: false, bn: true });
beforeEach(() => jest.clearAllMocks());

test("motion alone needs no microphone or voice training and stopping preserves queued work", async () => {
  const session = new VoiceSession("owner",jest.fn());
  expect(await session.start({ ...options(), tilt:true })).toBe(true);
  expect(PermissionsAndroid.check).not.toHaveBeenCalledWith("mic");
  expect(JSON.parse(native.voiceStart.mock.calls[0][0])).toMatchObject({
    id: "one", owner: "owner", voice: false, tilt: true, test: false, phones: ["contact"],
  });
  await session.disarm("one",true);
  expect(native.safetyDisarm).toHaveBeenCalledWith("one",true);
  await session.stop();
  expect(native.voiceStop).toHaveBeenCalledWith(false);
});

test("zones alone do not ask for microphone access or read contact numbers", async () => {
  const session = new VoiceSession("owner",jest.fn());
  await session.start(options());
  expect(PermissionsAndroid.check).not.toHaveBeenCalledWith("mic");
  expect(voiceRecipients).not.toHaveBeenCalled();
  expect(JSON.parse(native.voiceStart.mock.calls[0][0])).toMatchObject({voice:false,tilt:false,phones:[]});
});

test("a tilt trial never receives an API token or SIM contacts", async () => {
  const session = new VoiceSession("owner",jest.fn());
  await session.start("tilt");
  expect(voiceRecipients).not.toHaveBeenCalled();
  expect(JSON.parse(native.voiceStart.mock.calls[0][0])).toMatchObject({ test:true, tilt:true, voice:false, token:null, phones:[] });
});

test("expired requests and missing microphone permission fail before service startup", async () => {
  const session = new VoiceSession("owner",jest.fn());
  expect(await session.start({ ...options(), endsAt: Date.now()-1 })).toBe(false);
  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(false);
  expect(await session.start({ ...options(), voice:true })).toBe(false);
  expect(session.startError).toContain("microphone");
  expect(native.voiceStart).not.toHaveBeenCalled();
});

test("notification denial explains why tilt cannot start and permits a retry", async () => {
  const session = new VoiceSession("owner",jest.fn());
  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(false);
  expect(await session.start("tilt")).toBe(false);
  expect(session.startError).toContain("notifications");
  expect(native.voiceStart).not.toHaveBeenCalled();
  expect(await session.start("tilt")).toBe(true);
  expect(session.startError).toBe("");
});
