import "../../services/androidSmsRelay";
import api from "../../services/api";
import { sendFromAndroidSim } from "../../services/deviceSos";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";

const alertId = "d534468a-a7ed-40bf-9bfa-4e74830f79ed";
const phone = "+8801711111111";
const job = `/sos/android-sms/${alertId}`;
type Wake = { data: { notification: null; data: { dataString: string } }; error: null };

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("expo-crypto", () => ({}));
jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn().mockResolvedValue("fixture-notification"),
}));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn().mockResolvedValue("fixture-device-key") }));
jest.mock("expo-task-manager", () => ({
  isTaskDefined: () => false,
  defineTask: jest.fn(),
}));
jest.mock("../../services/api", () => ({ __esModule: true, default: { request: jest.fn() } }));
jest.mock("../../services/deviceSos", () => ({
  androidSimReady: jest.fn().mockResolvedValue(true),
  sendFromAndroidSim: jest.fn().mockResolvedValue("DEVICE_SENT"),
}));
jest.mock("../../services/pushNotificationService", () => ({}));
jest.mock("../../services/session", () => ({ readBearer: jest.fn().mockResolvedValue("fixture-bearer") }));

const runWake = jest.mocked(TaskManager.defineTask).mock.calls[0][1] as (payload: Wake) => Promise<void>;

function wake(payload: Record<string, unknown>) {
  return { error: null, data: { notification: null, data: { dataString: JSON.stringify(payload) } } } as const;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
});

test("the Android background task sends only the numbers returned by a successful claim", async () => {
  jest.mocked(api.request).mockResolvedValueOnce([phone]).mockResolvedValueOnce(undefined).mockResolvedValueOnce([]);
  await runWake(wake({ smsRelayJob: alertId }));
  await runWake(wake({ smsRelayJob: alertId }));

  expect(api.request).toHaveBeenCalledWith(`${job}/claim`, expect.objectContaining({
    headers: { Authorization: "Bearer fixture-bearer" },
  }));
  expect(sendFromAndroidSim).toHaveBeenCalledTimes(1);
  expect(sendFromAndroidSim).toHaveBeenCalledWith(phone);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  expect(api.request).toHaveBeenCalledWith(`${job}/result`, expect.objectContaining({
    body: JSON.stringify({ deviceKey: "fixture-device-key", phone, result: "DEVICE_SENT" }),
  }));
});

test("the Android task ignores unrelated push and leaves a relay unclaimed without notification permission", async () => {
  await runWake(wake({ screen: "alerts" }));
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce({ granted: false } as never);
  await runWake(wake({ smsRelayJob: alertId }));
  expect(api.request).not.toHaveBeenCalled();
  expect(sendFromAndroidSim).not.toHaveBeenCalled();
});
