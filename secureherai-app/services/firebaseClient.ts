import { getApps, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword, inMemoryPersistence, initializeAuth, sendEmailVerification,
  sendPasswordResetEmail, signInWithEmailAndPassword, signOut, updateProfile, type User,
} from "firebase/auth";

const config = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

export const firebaseClientConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);

export function firebaseAuth() {
  if (!firebaseClientConfigured) throw new Error("Firebase sign-in is unavailable.");
  const app = getApps().find(({ name }) => name === "secureherai") ?? initializeApp(config, "secureherai");
  return initializeAuth(app, { persistence: inMemoryPersistence });
}

export async function releaseFirebaseSession() {
  await signOut(firebaseAuth()).catch(() => {});
}

export async function exchangeableToken(user: User) {
  try {
    if (!user.emailVerified) throw new Error("Verify your email using the link in your inbox before signing in.");
    return await user.getIdToken();
  } finally {
    await releaseFirebaseSession();
  }
}

export async function emailSignIn(email: string, password: string) {
  const result = await signInWithEmailAndPassword(firebaseAuth(), email, password);
  return exchangeableToken(result.user);
}

export async function emailSignUp(email: string, password: string, name: string) {
  const result = await createUserWithEmailAndPassword(firebaseAuth(), email, password);
  try {
    await updateProfile(result.user, { displayName: name });
    await sendEmailVerification(result.user);
  } finally {
    await releaseFirebaseSession();
  }
}

export async function resendEmailVerification(email: string, password: string) {
  const result = await signInWithEmailAndPassword(firebaseAuth(), email, password);
  try {
    if (result.user.emailVerified) return false;
    await sendEmailVerification(result.user);
    return true;
  } finally {
    await releaseFirebaseSession();
  }
}

export async function firebasePasswordReset(email: string) {
  await sendPasswordResetEmail(firebaseAuth(), email);
}

export function firebaseAuthMessage(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  switch (code) {
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password": return "Check your email and password and try again.";
    case "auth/email-already-in-use": return "An account already uses this email. Sign in or reset your password.";
    case "auth/too-many-requests": return "Too many attempts. Wait a moment and try again.";
    case "auth/network-request-failed": return "Could not reach Firebase. Check your connection and try again.";
    case "auth/unauthorized-domain": return "Authorize this web hostname in Firebase Authentication settings.";
    default: return error instanceof Error ? error.message : "Sign-in could not be completed.";
  }
}
