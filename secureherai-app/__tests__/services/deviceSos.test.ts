import api from "../../services/api";
import { clearDeviceSos, directSmsSetup, reconcileDeviceSos, sendManualSos, syncTrustedContacts } from "../../services/deviceSos";
import type { User } from "../../types/auth";
import { requireOptionalNativeModule } from "expo";

const mockKeystore = new Map<string, string>();

jest.mock("expo", () => {
  const module = {
    supported: jest.fn().mockResolvedValue(true),
    available: jest.fn().mockResolvedValue(true),
    isOffline: jest.fn().mockResolvedValue(true),
    send: jest.fn().mockResolvedValue("DEVICE_SENT"),
  };
  return { requireOptionalNativeModule: () => module };
});
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => mockKeystore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { mockKeystore.set(key, value); },
  deleteItemAsync: async (key: string) => { mockKeystore.delete(key); },
}));
jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: async (_: string, value: string) => "fingerprint:" + value,
}));
jest.mock("react-native", () => ({ Platform: { OS: "android" }, PermissionsAndroid: {} }));
jest.mock("../../constants/emergency", () => ({ emergencyNumber: "999" }));
jest.mock("../../services/session", () => ({ readBearer: async () => "test-account-session" }));
jest.mock("../../services/api", () => ({
  __esModule: true,
  default: { request: jest.fn(), getTrustedContacts: jest.fn() },
}));

const owner: User = { userId: "fixture-user", fullName: "Test user", email: "fixture@example.test", role: "USER" };
const mockNative = requireOptionalNativeModule<{ send: jest.Mock; isOffline: jest.Mock }>("SecureHerSafetySms");
const cycle = () => new Promise(resolve => setTimeout(resolve, 0));

test("an offline resend and reconnection keep one SIM send and one SOS attempt", async () => {
  await clearDeviceSos();
  await expect(directSmsSetup()).resolves.toEqual({ supported: true, simReady: true, savedRecipients: null });
  jest.mocked(api.getTrustedContacts).mockResolvedValue({ success: true, data: { contacts: [
    { contactId: "1", name: "One", relationship: "Friend", phone: "01711111111", smsEnabled: true },
    { contactId: "2", name: "Duplicate", relationship: "Friend", phone: "8801711111111", smsEnabled: true },
    { contactId: "3", name: "Disabled", relationship: "Friend", phone: "+8801811111111", smsEnabled: false },
  ] } });
  jest.mocked(api.request).mockResolvedValueOnce({ settings: { smsAlerts: true } });
  await syncTrustedContacts(owner);
  await expect(directSmsSetup()).resolves.toEqual({ supported: true, simReady: true, savedRecipients: 1 });
  jest.mocked(api.request).mockRejectedValue(new Error("offline"));
  await expect(sendManualSos(owner, "first-attempt", null)).rejects.toThrow("offline");
  await cycle();
  await expect(sendManualSos(owner, "new-ui-tap", null)).rejects.toThrow("offline");
  await cycle();

  jest.mocked(api.request).mockImplementation(async path => path === "/sos/manual"
    ? { success: true, alertId: "saved-alert" } as never : undefined as never);
  const saved = await reconcileDeviceSos(owner.userId);
  await cycle();
  expect(saved?.alertId).toBe("saved-alert");
  expect(mockNative?.send).toHaveBeenCalledTimes(1);
  expect(mockNative?.send).toHaveBeenCalledWith("+8801711111111", expect.stringContaining("999"));

  const calls = jest.mocked(api.request).mock.calls.filter(([path]) => path === "/sos/manual");
  expect(calls).toHaveLength(3);
  for (const [, options] of calls) {
    expect(JSON.parse(String(options?.body))).toMatchObject({
      requestId: "first-attempt", deviceSmsRecipients: ["+8801711111111"],
    });
  }
  expect(api.request).toHaveBeenCalledWith("/sos/alerts/saved-alert/device-sms",
    expect.objectContaining({ body: JSON.stringify({ phone: "+8801711111111", result: "DEVICE_SENT" }) }));
});

test("an unverified profile number never becomes the callback number in SIM SMS", async () => {
  await clearDeviceSos();
  mockNative?.send.mockClear();
  const user = { ...owner, phoneNumber: "+8801912345678" };
  jest.mocked(api.request).mockResolvedValueOnce({ settings: { smsAlerts: true } });
  await syncTrustedContacts(user);
  jest.mocked(api.request).mockRejectedValueOnce(new Error("offline"));
  await expect(sendManualSos(user, "without-profile-callback", null)).rejects.toThrow("offline");
  await cycle();
  expect(mockNative?.send).toHaveBeenCalledWith("+8801711111111", expect.stringContaining("Please call me"));
  expect(mockNative?.send.mock.calls[0]?.[1]).not.toContain(user.phoneNumber);
});

test("a lost online response never switches the same Android alert to local SIM", async () => {
  await clearDeviceSos();
  mockNative?.send.mockClear();
  mockNative?.isOffline.mockResolvedValueOnce(false);
  jest.mocked(api.request).mockResolvedValueOnce({ settings: { smsAlerts: true } });
  await syncTrustedContacts(owner);
  jest.mocked(api.request).mockRejectedValue(new Error("response lost"));
  await expect(sendManualSos(owner, "online-attempt", null)).rejects.toThrow("response lost");
  await expect(sendManualSos(owner, "second-tap", null)).rejects.toThrow("response lost");
  expect(mockNative?.send).not.toHaveBeenCalled();
  expect(api.request).toHaveBeenLastCalledWith("/sos/manual", expect.objectContaining({
    body: expect.stringContaining('"requestId":"online-attempt"'),
  }));
});
