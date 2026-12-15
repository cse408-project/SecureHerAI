import { demo } from "../services/demo";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { router } from "expo-router";
import api, { authEvents, AUTH_EVENTS } from "../services/api";
import { deleteBearer, readBearer, saveBearer, WEB_SESSION } from "../services/session";
import pushNotifications from "../services/pushNotificationService";
import {
  emailSignIn, emailSignUp, firebaseAuthMessage, firebaseClientConfigured, firebasePasswordReset,
} from "../services/firebaseClient";
import { firebaseGoogleIdToken } from "../services/firebaseGoogle";
import { clearDeviceSos, offlineEmergencyProfile, reconcileDeviceSos, syncTrustedContacts } from "../services/deviceSos";
import { unlinkAndroidSmsRelay } from "../services/androidSmsRelay";
import { forgetDeviceLocation } from "../services/deviceLocation";
import { dismissAndroidTrip } from "../services/androidTrip";
import { AuthContextType, User } from "../types/auth";

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: React.PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setSession] = useState<string | null>(null);
  const [isLoading, setLoading] = useState(true);
  const [firebaseEnabled, setFirebaseEnabled] = useState(false);
  const [emailCodeEnabled, setEmailCodeEnabled] = useState(false);

  const revision = useRef(0);
  const signingOut = useRef(false);
  const checkAuthState = useCallback(async () => {
    if (signingOut.current) return;
    const request = ++revision.current;
    let bearer: string | null = null;
    let next: User | null = null;
    try {
      bearer = Platform.OS === "web" && !demo ? WEB_SESSION : await readBearer();
      if (bearer && request === revision.current) {
        const profile = await api.getUserProfile();
        if (request !== revision.current) return;
        if (profile.success && profile.data) {
          next = profile.data;
          void syncTrustedContacts(profile.data).catch(() => {});
        }
      }
    } catch {
      if (request === revision.current && bearer && Platform.OS === "android") {
        next = await offlineEmergencyProfile(bearer).catch(() => null);
      }
    }
    if (request !== revision.current) return;
    setUser(next);
    setSession(next ? bearer : null);
    setLoading(false);
  }, []);

  const setToken = useCallback(async (bearer: string) => {
    if (Platform.OS === "android" && bearer !== await readBearer()) await clearDeviceSos().catch(() => {});
    await saveBearer(bearer);
    await checkAuthState();
  }, [checkAuthState]);

  const logout = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    revision.current++;
    try {
      if (Platform.OS === "web") await clearDeviceSos().catch(() => {});
      await dismissAndroidTrip().catch(() => {});
      forgetDeviceLocation();
      if (Platform.OS === "android") await unlinkAndroidSmsRelay(true).catch(() => {});
      await pushNotifications.deactivateToken().catch(() => {});
      await api.logoutSession();
    } finally {
      await Promise.resolve(deleteBearer()).catch(() => {});
      await clearDeviceSos().catch(() => {});
      setUser(null);
      setSession(null);
      setLoading(false);
      signingOut.current = false;
      router.replace("/(auth)");
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const invalidateSession = () => { revision.current++; };
    void api.request<{ enabled: boolean; emailCodeEnabled: boolean }>("/auth/firebase/config")
      .then(({ enabled, emailCodeEnabled }) => {
        if (!mounted) return;
        setFirebaseEnabled(enabled && firebaseClientConfigured);
        setEmailCodeEnabled(emailCodeEnabled);
      }).catch(() => {});
    void checkAuthState();
    const expired = () => {
      invalidateSession();
      setLoading(false);
      forgetDeviceLocation();
      void Promise.resolve(deleteBearer()).catch(() => {});
      void clearDeviceSos().catch(() => {});
      setUser(null);
      setSession(null);
    };
    authEvents.on(AUTH_EVENTS.UNAUTHORIZED, expired);
    return () => {
      mounted = false;
      invalidateSession();
      authEvents.removeListener(AUTH_EVENTS.UNAUTHORIZED, expired);
    };
  }, [checkAuthState]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const owner = user?.userId;
    const reconnect = () => {
      if (owner) void reconcileDeviceSos(owner).catch(() => {});
      else void checkAuthState();
    };
    if (owner) reconnect();
    window.addEventListener("online", reconnect);
    const timer = owner ? window.setInterval(reconnect, 15000) : undefined;
    return () => {
      window.removeEventListener("online", reconnect);
      window.clearInterval(timer);
    };
  }, [user?.userId, checkAuthState]);

  useEffect(() => {
    const owner = user?.userId;
    if (Platform.OS !== "android" || !owner) return;
    const reconnect = () => {
      if (AppState.currentState === "active") void reconcileDeviceSos(owner).catch(() => {});
    };
    reconnect();
    const appState = AppState.addEventListener("change", reconnect);
    const timer = setInterval(reconnect, 15000);
    return () => { appState.remove(); clearInterval(timer); };
  }, [user?.userId]);

  async function establishFirebaseSession(idToken: string) {
    const result = await api.request<{ token?: string }>("/auth/firebase/session", {
      method: "POST", body: JSON.stringify({ idToken }),
    });
    if (result.token) await setToken(result.token);
    else await checkAuthState();
  }

  async function initiateGoogleLogin(link = false) {
    if (!firebaseEnabled) throw new Error("Firebase sign-in is unavailable.");
    const idToken = await firebaseGoogleIdToken();
    if (!idToken) return false;
    if (link) {
      await api.request<void>("/auth/firebase/link", { method: "POST", body: JSON.stringify({ idToken }) });
      setUser(current => current && current.userId === user?.userId ? { ...current, googleLinked: true } : current);
      return true;
    }
    await establishFirebaseSession(idToken);
    router.replace("/(tabs)");
    return true;
  }

  const signInUnavailable = { success: false, error: "Sign-in is unavailable. Check the service configuration." };

  const value: AuthContextType = {
    user, token, isLoading, firebaseEnabled, emailCodeEnabled, checkAuthState, setToken, initiateGoogleLogin, logout,
    login: async (email, password, useEmailCode) => {
      if (!firebaseEnabled || useEmailCode) return emailCodeEnabled ? api.login(email, password) : signInUnavailable;
      try {
        await establishFirebaseSession(await emailSignIn(email, password));
        return { success: true, signedIn: true };
      } catch (error) {
        return { success: false, error: firebaseAuthMessage(error) };
      }
    },
    register: async (data) => {
      if (!firebaseEnabled) return emailCodeEnabled ? api.register(data) : signInUnavailable;
      try {
        await emailSignUp(data.email, data.password, data.fullName);
        return { success: true, message: "Check your inbox for a verification link before signing in." };
      } catch (error) {
        return { success: false, error: firebaseAuthMessage(error) };
      }
    },
    forgotPassword: async (email, useEmailCode) => {
      if (!firebaseEnabled || useEmailCode) return emailCodeEnabled ? api.forgotPassword(email) : signInUnavailable;
      try {
        await firebasePasswordReset(email);
        return { success: true, message: "Check your inbox for a password reset link." };
      } catch (error) {
        return { success: false, error: firebaseAuthMessage(error) };
      }
    },
    resetPassword: async (code, password) => emailCodeEnabled ? api.resetPassword(code, password) : signInUnavailable,
    verifyLoginCode: async (email, code) => {
      if (!emailCodeEnabled) return signInUnavailable;
      const response = await api.verifyLoginCode(email, code);
      if (response.success) {
        if (response.token) await setToken(response.token);
        else await checkAuthState();
      }
      return response;
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is required");
  return value;
}

export default AuthProvider;
