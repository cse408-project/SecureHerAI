import api from "../../services/api";
import { clearDeviceSos, directSmsSetup, reconcileDeviceSos, sendManualSos, syncTrustedContacts, voiceRecipients } from "../../services/deviceSos";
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

test("online manual SOS uses the SIM once and retries the same claim after a lost response", async () => {
  await clearDeviceSos();
  mockNative?.send.mockClear();
  mockNative?.isOffline.mockResolvedValueOnce(false);
  jest.mocked(api.request).mockResolvedValueOnce({ settings: { smsAlerts: true } });
  await syncTrustedContacts(owner);
  jest.mocked(api.request).mockRejectedValue(new Error("response lost"));
  await expect(sendManualSos(owner, "online-attempt", null)).rejects.toThrow("response lost");
  await expect(sendManualSos(owner, "second-tap", null)).rejects.toThrow("response lost");
  await cycle();
  expect(mockNative?.send).toHaveBeenCalledTimes(1);
  expect(mockNative?.send).toHaveBeenCalledWith("+8801711111111", expect.stringMatching(/Test user.*Friend/));
  expect(JSON.parse(String(jest.mocked(api.request).mock.calls.at(-1)?.[1]?.body)).deviceSmsRecipients).toEqual(["+8801711111111"]);
  expect(api.request).toHaveBeenLastCalledWith("/sos/manual", expect.objectContaining({
    body: expect.stringContaining('"requestId":"online-attempt"'),
  }));
});

test("only permitted contacts get a map, including a fix obtained just after dispatch", async () => {
  await clearDeviceSos();
  mockNative?.send.mockClear();
  jest.mocked(api.getTrustedContacts).mockResolvedValueOnce({success:true,data:{contacts:[
    {phone:"01711111111",relationship:"Friend",shareLocation:true},
    {phone:"01811111111",relationship:"Family",shareLocation:false},
    {phone:"01911111111",relationship:"Friend",shareLocation:true},
    {phone:"01911111111",relationship:"Friend",shareLocation:false},
  ]}} as never);
  jest.mocked(api.request).mockResolvedValueOnce({ settings: { smsAlerts: true } });
  await syncTrustedContacts(owner);
  const config = await voiceRecipients("test-account-session");
  expect(config.mapPrefixes["+8801711111111"]).toContain("Test user");
  expect(config.mapPrefixes["+8801811111111"]).toBe("");
  expect(config.mapPrefixes["+8801911111111"]).toBe("");
  jest.mocked(api.request).mockRejectedValueOnce(new Error("offline"));
  const fix = Promise.resolve({latitude:23.79747,longitude:90.42404,accuracyMeters:15,observedAt:new Date().toISOString()});
  await expect(sendManualSos(owner,"new-alert",null,undefined,undefined,fix)).rejects.toThrow("offline");
  await cycle();
  expect(mockNative?.send).toHaveBeenCalledWith("+8801711111111",expect.stringContaining("https://maps.google.com/?q=23.79747,90.42404"));
  expect(mockNative?.send).toHaveBeenCalledWith("+8801811111111",expect.not.stringContaining("maps.google"));
  expect(mockNative?.send).toHaveBeenCalledWith("+8801911111111",expect.not.stringContaining("maps.google"));
});
