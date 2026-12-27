/** @jest-environment jsdom */
import api from "../../services/api";
import { browserPushActive, enableBrowserPush } from "../../services/browserPush";

jest.mock("../../services/api", () => ({ request: jest.fn() }));
const request = jest.mocked(api.request);
const key = new Uint8Array(65);
key[0] = 4;
const vapidPublicKey = btoa(String.fromCharCode(...key)).replace(/=+$/, "");
const permission = { permission: "granted", requestPermission: jest.fn() };
const subscription = {
  endpoint: "https://fcm.googleapis.com/example",
  options: { applicationServerKey: key.buffer },
  toJSON: () => ({ endpoint: "https://fcm.googleapis.com/example" }),
  unsubscribe: jest.fn(),
};
const pushManager = { getSubscription: jest.fn(), subscribe: jest.fn() };
const registration = { pushManager };
const worker = {
  register: jest.fn(), ready: Promise.resolve(registration),
  getRegistration: jest.fn().mockResolvedValue(registration),
};
const define = (target: object, name: string, value: unknown) =>
  Object.defineProperty(target, name, { configurable: true, value });

beforeEach(() => {
  jest.clearAllMocks();
  define(window, "isSecureContext", true);
  define(window, "Notification", permission);
  define(window, "PushManager", Object);
  define(navigator, "serviceWorker", worker);
  define(navigator, "brave", undefined);
  permission.permission = "granted";
  request.mockResolvedValue({ vapidPublicKey });
  worker.register.mockResolvedValue(registration);
  pushManager.getSubscription.mockResolvedValue(null);
  pushManager.subscribe.mockResolvedValue(subscription);
});

it("requests permission on the user gesture and confirms the subscription with the API", async () => {
  permission.permission = "default";
  permission.requestPermission.mockResolvedValue("granted");
  const result = enableBrowserPush(true);
  expect(permission.requestPermission).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  await expect(result).resolves.toBe(subscription.endpoint);
  expect(request).toHaveBeenLastCalledWith("/push/web", { method: "PUT", body: JSON.stringify(subscription.toJSON()) });
});

it("explains Brave push service failures without treating them as permission errors", async () => {
  define(navigator, "brave", { isBrave: async () => true });
  pushManager.subscribe.mockRejectedValue(new DOMException("Registration failed - push service error", "AbortError"));
  await expect(enableBrowserPush(true)).rejects.toThrow("Use Google services for push messaging");
  expect(request).toHaveBeenCalledTimes(1);
});

it("does not silently resubscribe on launch or claim permission alone means readiness", async () => {
  await expect(enableBrowserPush(false)).resolves.toBeNull();
  await expect(browserPushActive()).resolves.toBe(false);
  expect(pushManager.subscribe).not.toHaveBeenCalled();
  expect(permission.requestPermission).not.toHaveBeenCalled();
});

it("reuses an existing subscription and distinguishes API failures from browser errors", async () => {
  pushManager.getSubscription.mockResolvedValue(subscription);
  request.mockResolvedValueOnce({ vapidPublicKey }).mockRejectedValueOnce(new Error("network error"));
  await expect(enableBrowserPush(false)).rejects.toThrow("Could not register this browser");
  expect(pushManager.subscribe).not.toHaveBeenCalled();
});

it("renews a stale browser key only after an explicit click", async () => {
  const stale = { ...subscription, options: { applicationServerKey: new Uint8Array(65).buffer } };
  pushManager.getSubscription.mockResolvedValue(stale);
  stale.unsubscribe.mockResolvedValue(true);
  await expect(enableBrowserPush(false)).resolves.toBeNull();
  expect(stale.unsubscribe).not.toHaveBeenCalled();
  await expect(enableBrowserPush(true)).resolves.toBe(subscription.endpoint);
  expect(stale.unsubscribe).toHaveBeenCalledTimes(1);
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
});

it("handles denied permission without contacting the server", async () => {
  permission.permission = "denied";
  await expect(enableBrowserPush(true)).rejects.toThrow("Allow notifications");
  expect(request).not.toHaveBeenCalled();
});
