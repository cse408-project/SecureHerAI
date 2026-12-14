import api from "../../services/api";

jest.mock("expo/virtual/env", () => ({ env: {} }));
jest.mock("../../services/session", () => ({ readBearer: async () => null }));
jest.mock("react-native", () => ({ Platform: { OS: "web" } }));

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test("notification polling recovers after a failed fetch without raising a development error", async () => {
  const errors = jest.spyOn(console, "error");
  globalThis.fetch = jest.fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ unreadCount: 3, nearby: [] }) });
  expect((await api.getNotificationCount()).success).toBe(false);
  expect(await api.getNotificationCount()).toMatchObject({ success: true, data: { unreadCount: 3 } });
  expect(errors).not.toHaveBeenCalled();
});

test("an unresponsive count request releases the poller after ten seconds", async () => {
  jest.useFakeTimers();
  globalThis.fetch = jest.fn((_url, options) => new Promise<Response>((_, reject) => {
    if (!options?.signal) throw new Error("Missing abort signal");
    options.signal.addEventListener("abort", () => reject(new Error("timeout")));
  }));
  const result = api.getNotificationCount();
  await jest.advanceTimersByTimeAsync(10001);
  expect((await result).success).toBe(false);
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
});
