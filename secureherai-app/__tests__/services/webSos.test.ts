import api, { ApiRequestError } from "../../services/api";
import { clearDeviceSos, deviceSosState, reconcileDeviceSos, sendManualSos, stopWebSosRetry } from "../../services/deviceSos";
import type { User } from "../../types/auth";

jest.mock("expo", () => ({}));
jest.mock("expo-secure-store", () => ({}));
jest.mock("expo-crypto", () => ({}));
jest.mock("react-native", () => ({ Platform: { OS: "web" } }));
jest.mock("../../constants/emergency", () => ({ emergencyNumber: "999" }));
jest.mock("../../services/session", () => ({}));
jest.mock("../../services/api", () => ({
  __esModule: true,
  default: { request: jest.fn() },
  ApiRequestError: class extends Error {
    status: number;
    constructor(message: string, statusCode: number) { super(message); this.status = statusCode; }
  },
}));

const user: User = { userId: "test-user", fullName: "Test user", email: "test@example.test", role: "USER" };
const request = jest.mocked(api.request);
const location = { latitude: 23.8, longitude: 90.4, accuracyMeters: 20, observedAt: "2026-12-10T00:00:00Z" };

beforeEach(async () => { await clearDeviceSos(); request.mockReset(); });
afterEach(() => jest.restoreAllMocks());

test("reconnection coalesces retries and submits the same attempt without storing coordinates", async () => {
  request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await expect(sendManualSos(user, "saved-request", location)).rejects.toThrow("Failed to fetch");
  expect(await deviceSosState(user.userId)).toEqual({ expired: false, sent: 0, unconfirmed: 0 });
  request.mockResolvedValueOnce({ success: true, alertId: "recorded-alert" });
  const results = await Promise.all([reconcileDeviceSos(user.userId), reconcileDeviceSos(user.userId)]);
  expect(results.map(result => result?.alertId)).toEqual(["recorded-alert", "recorded-alert"]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({ requestId: "saved-request", expectedOwner: user.userId });
  expect(await deviceSosState(user.userId)).toBeNull();
});

test("expired, dismissed and different-account attempts are never retried", async () => {
  const clock = jest.spyOn(Date, "now").mockReturnValue(10_000);
  request.mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(sendManualSos(user, "expired", null)).rejects.toThrow();
  clock.mockReturnValue(310_000);
  expect((await deviceSosState(user.userId))?.expired).toBe(true);
  await expect(reconcileDeviceSos(user.userId)).resolves.toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  await expect(sendManualSos(user, "new-confirmation", null)).rejects.toThrow();
  stopWebSosRetry(user.userId);
  await expect(reconcileDeviceSos(user.userId)).resolves.toBeNull();
  await expect(sendManualSos(user, "different-session", null)).rejects.toThrow();
  await expect(reconcileDeviceSos("different-user")).resolves.toBeNull();
  await expect(reconcileDeviceSos(user.userId)).resolves.toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
});

test("an account conflict removes the pending retry", async () => {
  request.mockRejectedValueOnce(new ApiRequestError("Account changed", 409));
  await expect(sendManualSos(user, "changed-user", null)).rejects.toThrow("Account changed");
  expect(await deviceSosState(user.userId)).toBeNull();
});

test("hands-free retries keep the trigger time beyond the manual five minute window", async () => {
  const clock = jest.spyOn(Date, "now").mockReturnValue(10000);
  request.mockRejectedValueOnce(new TypeError("Offline"));
  await expect(sendManualSos(user, "voice-request", null, 10000)).rejects.toThrow();
  clock.mockReturnValue(610000);
  request.mockResolvedValueOnce({ success: true, alertId: "voice-alert" });
  await reconcileDeviceSos(user.userId);
  expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
    requestId: "voice-request", voiceAt: 10000, expectedOwner: user.userId,
  });
  expect(await deviceSosState(user.userId)).toBeNull();
});
