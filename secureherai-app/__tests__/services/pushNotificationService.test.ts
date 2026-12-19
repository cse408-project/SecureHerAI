import pushNotificationService from "../../services/pushNotificationService";
import { nativeNotifications } from "../../services/nativeNotifications";

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("expo-device", () => ({}));
jest.mock("../../services/browserPush", () => ({}));
jest.mock("../../services/demo", () => ({ demo: false }));
jest.mock("../../services/api", () => ({ request: async () => ({ android: true }) }));
jest.mock("../../services/nativeNotifications", () => {
  const notifications = {
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(),
    scheduleNotificationAsync: jest.fn(),
    AndroidNotificationPriority: { MAX: "max", HIGH: "high" },
    getPermissionsAsync: async () => ({ granted: false }),
    AndroidImportance: { MAX: 5, DEFAULT: 3 },
    AndroidNotificationVisibility: { PRIVATE: 0 },
  };
  return { nativeNotifications: () => notifications };
});

it("routes immediate alerts to Android channels rather than falling back to miscellaneous", async () => {
  await pushNotificationService.showEmergencyNotification("SOS", "Test");
  await pushNotificationService.showNotification("Update", "Test");
  const send = jest.mocked(nativeNotifications().scheduleNotificationAsync);
  expect(send.mock.calls.map(([request]) => request.trigger)).toEqual([
    { channelId: "emergency-alerts" }, { channelId: "general" },
  ]);
});

it("uses Android channel sounds without requesting a custom audio file", async () => {
  await pushNotificationService.initialize();
  const create = jest.mocked(nativeNotifications().setNotificationChannelAsync);
  expect(create.mock.calls.map(([id]) => id)).toEqual(["emergency-alerts", "general"]);
  for (const [, options] of create.mock.calls) {
    expect(options).not.toHaveProperty("sound");
  }
});
