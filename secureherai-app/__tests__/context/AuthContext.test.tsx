import { EventEmitter } from "events";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { Platform } from "react-native";
import { router } from "expo-router";
import { AuthProvider, useAuth } from "../../context/AuthContext";
import api, { authEvents, AUTH_EVENTS } from "../../services/api";
import { deleteBearer, readBearer, saveBearer, WEB_SESSION } from "../../services/session";
import { syncTrustedContacts } from "../../services/deviceSos";
import { firebaseGoogleIdToken } from "../../services/firebaseGoogle";
import { emailSignIn } from "../../services/firebaseClient";
import type { User } from "../../types/auth";

jest.mock("expo-router", () => ({ router: { replace: jest.fn() } }));
jest.mock("expo-crypto", () => ({}));
jest.mock("expo-web-browser", () => ({}));
jest.mock("../../services/firebaseClient", () => ({
  firebaseClientConfigured: true,
  emailSignIn: jest.fn(),
  firebaseAuthMessage: (error: Error) => error.message,
}));
jest.mock("../../services/firebaseGoogle", () => ({ firebaseGoogleIdToken: jest.fn() }));
jest.mock("../../services/pushNotificationService", () => ({
  deactivateToken: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../services/deviceSos", () => ({
  clearDeviceSos: jest.fn().mockResolvedValue(undefined),
  offlineEmergencyProfile: jest.fn().mockResolvedValue(null),
  reconcileDeviceSos: jest.fn().mockResolvedValue(null),
  syncTrustedContacts: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../services/deviceLocation", () => ({ forgetDeviceLocation: jest.fn() }));
jest.mock("../../services/androidSmsRelay", () => ({ unlinkAndroidSmsRelay: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../../services/androidTrip", () => ({ dismissAndroidTrip: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../../services/session", () => ({
  WEB_SESSION: "web",
  readBearer: jest.fn(),
  saveBearer: jest.fn(),
  deleteBearer: jest.fn(),
}));
jest.mock("../../services/api", () => ({
  __esModule: true,
  default: {
    request: jest.fn(),
    getUserProfile: jest.fn(),
    login: jest.fn(),
    logoutSession: jest.fn(),
    verifyLoginCode: jest.fn(),
  },
  authEvents: new (jest.requireActual<typeof import("events")>("events").EventEmitter)(),
  AUTH_EVENTS: { UNAUTHORIZED: "unauthorized" },
}));

const profile: User = { userId: "user-1", email: "user@example.test", fullName: "Test User", role: "USER" };

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = "android";
  jest.mocked(api.request).mockResolvedValue({ enabled: false, emailCodeEnabled: true });
  jest.mocked(readBearer).mockResolvedValue(null);
  jest.mocked(api.getUserProfile).mockResolvedValue({ success: true, data: profile });
});

async function session() {
  const rendered = await renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(rendered.result.current.isLoading).toBe(false));
  return rendered.result;
}

test("password sign-in waits for the verification code before creating a session", async () => {
  const result = await session();
  const response = { success: true, message: "Code sent" };
  jest.mocked(api.login).mockResolvedValue(response);
  await act(async () => {
    await expect(result.current.login(profile.email, "password")).resolves.toEqual(response);
  });
  expect(saveBearer).not.toHaveBeenCalled();
  expect(result.current.user).toBeNull();
});

test("Android verification stores the bearer before loading the profile", async () => {
  const result = await session();
  jest.mocked(api.verifyLoginCode).mockResolvedValue({ success: true, token: "bearer" });
  jest.mocked(saveBearer).mockImplementation(async (bearer) => {
    jest.mocked(readBearer).mockResolvedValue(bearer);
  });

  await act(async () => {
    await result.current.verifyLoginCode(profile.email, "123456");
  });
  expect(saveBearer).toHaveBeenCalledWith("bearer");
  expect(result.current.user).toEqual(profile);
});

test("browser sessions load the authenticated profile without writing a bearer", async () => {
  Platform.OS = "web";
  const result = await session();
  expect(result.current.user).toEqual(profile);
  expect(result.current.token).toBe(WEB_SESSION);
  expect(readBearer).not.toHaveBeenCalled();
  expect(saveBearer).not.toHaveBeenCalled();
});

test("an expired session clears the user and stored bearer", async () => {
  jest.mocked(readBearer).mockResolvedValue("bearer");
  const result = await session();
  expect(result.current.user).toEqual(profile);
  await act(() => { (authEvents as EventEmitter).emit(AUTH_EVENTS.UNAUTHORIZED); });
  expect(deleteBearer).toHaveBeenCalled();
  expect(result.current.user).toBeNull();
});

test.each(["logout", "expiry"])("a slow profile response cannot restore the account after %s", async reason => {
  Platform.OS = "web";
  const result = await session();
  let finish!: (response: { success: true; data: User }) => void;
  jest.mocked(api.getUserProfile).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = result.current.checkAuthState();
  await act(async () => {
    if (reason === "logout") await result.current.logout();
    else (authEvents as EventEmitter).emit(AUTH_EVENTS.UNAUTHORIZED);
    finish({ success: true, data: profile });
    await pending;
  });
  expect(result.current.user).toBeNull();
  expect(result.current.token).toBeNull();
  expect(result.current.isLoading).toBe(false);
  expect(syncTrustedContacts).toHaveBeenCalledTimes(1);
});

test("logout removes the session and returns to sign-in", async () => {
  jest.mocked(readBearer).mockResolvedValue("bearer");
  const result = await session();
  await act(async () => { await result.current.logout(); });
  expect(api.logoutSession).toHaveBeenCalled();
  expect(deleteBearer).toHaveBeenCalled();
  expect(result.current.user).toBeNull();
  expect(router.replace).toHaveBeenCalledWith("/(auth)");
});

test("Firebase email sign-in exchanges the verified ID token before storing the Android session", async () => {
  jest.mocked(api.request).mockImplementation(async <T,>(path: string) =>
    (path === "/auth/firebase/config"
      ? { enabled: true, emailCodeEnabled: false }
      : { token: "app-session" }) as T);
  jest.mocked(emailSignIn).mockResolvedValue("firebase-test-token");
  jest.mocked(saveBearer).mockImplementation(async (bearer) => {
    jest.mocked(readBearer).mockResolvedValue(bearer);
  });
  const result = await session();
  await waitFor(() => expect(result.current.firebaseEnabled).toBe(true));

  await act(async () => {
    await expect(result.current.login(profile.email, "password")).resolves.toEqual({ success: true, signedIn: true });
  });

  expect(api.request).toHaveBeenCalledWith("/auth/firebase/session", {
    method: "POST",
    body: JSON.stringify({ idToken: "firebase-test-token" }),
  });
  expect(saveBearer).toHaveBeenCalledWith("app-session");
  expect(api.login).not.toHaveBeenCalled();
});

test("an unavailable Firebase setup does not activate the local email-code path", async () => {
  jest.mocked(api.request).mockResolvedValue({ enabled: false, emailCodeEnabled: false });
  const result = await session();

  await act(async () => {
    await expect(result.current.login(profile.email, "password")).resolves.toMatchObject({ success: false });
  });

  expect(api.login).not.toHaveBeenCalled();
});

test.each(["web", "android"] as const)("Google linking on %s waits for the API and ignores cancellation", async platform => {
  Platform.OS = platform;
  jest.mocked(readBearer).mockResolvedValue("app-session");
  jest.mocked(api.request).mockResolvedValue({ enabled: true, emailCodeEnabled: false });
  const result = await session();
  await waitFor(() => expect(result.current.firebaseEnabled).toBe(true));

  jest.mocked(firebaseGoogleIdToken).mockResolvedValueOnce(null);
  await act(async () => {
    await expect(result.current.initiateGoogleLogin(true)).resolves.toBe(false);
  });
  expect(api.request).not.toHaveBeenCalledWith("/auth/firebase/link", expect.anything());
  expect(result.current.user?.googleLinked).toBeFalsy();

  jest.mocked(firebaseGoogleIdToken).mockResolvedValue("provider-token");
  jest.mocked(api.request).mockRejectedValueOnce(new Error("Account mismatch"));
  await act(async () => {
    await expect(result.current.initiateGoogleLogin(true)).rejects.toThrow("Account mismatch");
  });
  expect(result.current.user?.googleLinked).toBeFalsy();

  jest.mocked(api.request).mockResolvedValueOnce(undefined);
  await act(async () => {
    await expect(result.current.initiateGoogleLogin(true)).resolves.toBe(true);
  });
  expect(api.request).toHaveBeenCalledWith("/auth/firebase/link", {
    method: "POST", body: JSON.stringify({ idToken: "provider-token" }),
  });
  expect(result.current.user).toEqual({ ...profile, googleLinked: true });
});
