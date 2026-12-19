import { act, fireEvent, render } from "@testing-library/react-native";
import { AppState, Platform } from "react-native";
import CaseSummary from "../../components/CaseSummary";
import AlertReportAction from "../../components/AlertReportAction";
import EvidenceAccess from "../../components/EvidenceAccess";
import EvidenceCapture from "../../components/EvidenceCapture";
import media from "../../services/media";
import { linkEvidence } from "../../services/caseEvidence";

const mockPhoto = jest.fn(async () => ({ uri: "file:///photo.jpg" }));
const mockVideo = jest.fn(async () => ({ uri: "file:///video.mp4" }));
const mockConfirm = jest.fn();
jest.mock("../../context/AlertContext", () => ({ useAlert: () => ({ showConfirmAlert: mockConfirm }) }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, useNavigation: () => ({ addListener: () => () => {} }) }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "clip" }));
jest.mock("expo-camera", () => {
  const React = require("react");
  const permissions = () => [null, jest.fn(), async () => ({ granted: true })];
  return {
    useCameraPermissions: permissions, useMicrophonePermissions: permissions,
    CameraView: React.forwardRef(({ onCameraReady }: { onCameraReady(): void }, ref: unknown) => {
      React.useImperativeHandle(ref, () => ({
        takePictureAsync: mockPhoto,
        recordAsync: mockVideo,
        stopRecording: jest.fn(),
      }));
      React.useEffect(() => { onCameraReady(); }, []);
      return null;
    }),
  };
});
jest.mock("expo-file-system", () => ({ File: class { delete() {} } }));
jest.mock("expo-audio", () => {
  const audio = { uri: "file:///clip.m4a", prepareToRecordAsync: jest.fn(), record: jest.fn(),
    getStatus: jest.fn(() => ({ canRecord: false })), stop: jest.fn(async () => {}) };
  return {
    RecordingPresets: { HIGH_QUALITY: {} }, useAudioRecorder: () => audio,
    AudioModule: {
      getRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
      requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: false })),
    },
  };
});
jest.mock("../../components/InputLevel", () => () => null);
jest.mock("../../components/AttachmentViewer", () => () => null);
jest.mock("../../services/media", () => ({ __esModule:true, evidenceLimit: 5 * 1024 * 1024, default: { uploadDraftEvidence: jest.fn(async () => "saved-ref") } }));
jest.mock("../../services/caseEvidence", () => ({ linkEvidence: jest.fn() }));

test("case cards identify the incident and hide the raw automatic trigger message", async () => {
  const ui = await render(<CaseSummary item={{ generated:true, address:"Dhanmondi", triggerMethod:"motion",
    alertMessage:"Device motion trigger at 2026-01-01T00:00:00Z", severity:"HIGH" }} name="Example person" status="En route" />);
  for (const field of ["Example person", "Dhanmondi", "Motion SOS", "High priority", "Generated", "En route"]) {
    expect(ui.getByText(field)).toBeTruthy();
  }
  expect(ui.queryByText(/Device motion/)).toBeNull();
});

test("the inline switch confirms publication and revokes immediately, with no extra visibility line", async () => {
  const onChange = jest.fn();
  const props = { index: 0, onView: jest.fn(), publicReport:false, disabled:false };
  const ui = await render(<EvidenceAccess {...props} published={false} onChange={onChange} voice />);
  expect(ui.getByText("Voice trigger")).toBeTruthy();
  expect(ui.queryByText("Private")).toBeNull();
  await fireEvent(ui.getByLabelText(/Show on public report/),"valueChange",true);
  expect(onChange).not.toHaveBeenCalled();
  expect(mockConfirm.mock.calls[0][0]).toBe("Allow future publication?");
  mockConfirm.mock.calls[0][2]();
  expect(onChange).toHaveBeenCalledWith(true);
  await ui.rerender(<EvidenceAccess {...props} published publicReport onChange={onChange} />);
  await fireEvent(ui.getByLabelText(/Show on public report/),"valueChange",false);
  expect(onChange).toHaveBeenLastCalledWith(false);
  await ui.rerender(<EvidenceAccess {...props} published />);
  expect(ui.queryByLabelText(/Show on public report/)).toBeNull();
});

test("microphone denial stays visible and retries after grant", async () => {
  const {AudioModule} = jest.requireMock("expo-audio");
  AudioModule.getRecordingPermissionsAsync.mockResolvedValueOnce({granted:false});
  const ui = await render(<EvidenceCapture target={{alertId:"one"}} />);
  await fireEvent.press(ui.getByText("Audio"));
  expect(await ui.findByText("Allow microphone access to record audio.")).toBeTruthy();
  await fireEvent.press(ui.getByText("Retry"));
  expect(await ui.findByText("Stop recording")).toBeTruthy();
  await fireEvent.press(ui.getByText("Discard capture"));
});

test("failed recorder start releases the prepared session before retry", async () => {
  const audio = jest.requireMock("expo-audio").useAudioRecorder();
  audio.stop.mockClear();
  audio.record.mockImplementationOnce(() => { throw new Error("Recorder interrupted"); });
  const ui = await render(<EvidenceCapture target={{ alertId: "one" }} />);
  await fireEvent.press(ui.getByText("Audio"));
  expect(await ui.findByText("Recorder interrupted")).toBeTruthy();
  expect(audio.stop).toHaveBeenCalledTimes(1);
  await fireEvent.press(ui.getByText("Retry"));
  expect(await ui.findByText("Stop recording")).toBeTruthy();
  await fireEvent.press(ui.getByText("Discard capture"));
  expect(audio.stop).toHaveBeenCalledTimes(2);
});

test("Android stops a previously prepared recorder before the next take", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  try {
    const audio = jest.requireMock("expo-audio").useAudioRecorder();
    audio.getStatus.mockReturnValueOnce({ canRecord: true, isRecording: false });
    audio.stop.mockClear();
    audio.prepareToRecordAsync.mockClear();
    const ui = await render(<EvidenceCapture target={{ alertId: "one" }} />);
    await fireEvent.press(ui.getByText("Audio"));
    expect(await ui.findByText("Stop recording")).toBeTruthy();
    expect(audio.stop.mock.invocationCallOrder[0]).toBeLessThan(audio.prepareToRecordAsync.mock.invocationCallOrder[0]);
    await fireEvent.press(ui.getByText("Discard capture"));
  } finally {
    os.restore();
  }
});

test("stop saves to the current case, retry reuses the uploaded file", async () => {
  const target = { alertId: "one" };
  const onSaved = jest.fn();
  jest.mocked(linkEvidence).mockRejectedValueOnce(new Error("connection lost"));
  const ui = await render(<EvidenceCapture target={target} onSaved={onSaved} />);
  await fireEvent.press(ui.getByText("Audio"));
  await fireEvent.press(await ui.findByText("Stop recording"));
  expect(await ui.findByText("Retry save")).toBeTruthy();
  expect(onSaved).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText("Retry save"));
  expect(await ui.findByText("Evidence saved")).toBeTruthy();
  expect(ui.getByText("Preview capture")).toBeTruthy();
  await fireEvent.press(ui.getByText("Done"));
  expect(ui.getByText("Audio")).toBeTruthy();
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(media.uploadDraftEvidence).toHaveBeenCalledTimes(1);
  expect(linkEvidence).toHaveBeenCalledTimes(2);
  expect(linkEvidence).toHaveBeenLastCalledWith(target,"saved-ref");
});

test("a photo stays visible for review after the parent refreshes saved evidence", async () => {
  const target = { alertId: "two" };
  const ui = await render(<EvidenceCapture target={target} />);
  await fireEvent.press(ui.getByText("Photo"));
  await fireEvent.press(await ui.findByText("Capture photo"));
  expect(mockPhoto).toHaveBeenCalledWith(expect.objectContaining({ shutterSound: false }));
  expect(await ui.findByText("Evidence saved")).toBeTruthy();
  expect(media.uploadDraftEvidence).toHaveBeenLastCalledWith(
    expect.objectContaining({ uri: "file:///photo.jpg", mimeType: "image/jpeg" }),
    "clip", expect.any(Function), expect.anything()
  );
  expect(linkEvidence).toHaveBeenLastCalledWith(target, "saved-ref");
  await ui.rerender(<EvidenceCapture target={{ ...target }} />);
  expect(ui.getByText("Preview capture")).toBeTruthy();
  await fireEvent.press(ui.getByText("Done"));
  expect(ui.getByText("Photo")).toBeTruthy();
});

test("Android video captures upload to the current SOS", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  try {
    const ui = await render(<EvidenceCapture target={{ alertId: "video" }} />);
    await fireEvent.press(ui.getByText("Video"));
    await fireEvent.press(await ui.findByText("Start recording"));
    expect(mockVideo).toHaveBeenCalledWith({ maxDuration: 20, maxFileSize: 5 * 1024 * 1024 - 128 * 1024 });
    expect(await ui.findByText("Evidence saved")).toBeTruthy();
    expect(media.uploadDraftEvidence).toHaveBeenLastCalledWith(
      expect.objectContaining({ uri:"file:///video.mp4", mimeType:"video/mp4" }),
      "clip", expect.any(Function), expect.anything());
    expect(linkEvidence).toHaveBeenLastCalledWith({alertId:"video"}, "saved-ref");
  } finally { os.restore(); }
});

test("a transient Android activity does not end audio capture", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  const changes = jest.mocked(AppState.addEventListener);
  changes.mockClear();
  try {
    const ui = await render(<EvidenceCapture target={{ alertId: "audio" }} />);
    await fireEvent.press(ui.getByText("Audio"));
    expect(await ui.findByText("Stop recording")).toBeTruthy();
    const change = changes.mock.calls.find(([name]) => name === "change")![1] as (value:string) => void;
    await act(async () => { change("background"); change("active"); });
    expect(ui.getByText("Stop recording")).toBeTruthy();
    await fireEvent.press(ui.getByText("Stop recording"));
    expect(await ui.findByText("Evidence saved")).toBeTruthy();
  } finally { os.restore(); }
});

test("one report action switches from creation to editing the linked report", async () => {
  const {router} = jest.requireMock("expo-router");
  const ui = await render(<AlertReportAction alert={{id:"sos"}} responder />);
  await fireEvent.press(ui.getByText("Create report"));
  expect(router.push).toHaveBeenLastCalledWith({pathname:"/reports/submit", params:expect.objectContaining({alertId:"sos",responder:"1"})});
  await ui.rerender(<AlertReportAction alert={{id:"sos",reportId:"existing"}} />);
  await fireEvent.press(ui.getByText("Edit report"));
  expect(router.push).toHaveBeenLastCalledWith({pathname:"/reports/details", params:{id:"existing",edit:"1"}});
});
