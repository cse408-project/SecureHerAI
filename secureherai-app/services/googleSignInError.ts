export function googleSignInError(error: unknown, stage: "Google" | "Firebase") {
  const raw = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const code = /^(?:-?\d{1,6}|[A-Z_]{2,40}|auth\/[a-z-]{2,50})$/.test(raw) ? raw : "unknown";
  if (stage === "Google" && ["12501", "SIGN_IN_CANCELLED"].includes(code)) return null;

  let message = "Google sign-in failed. Try again or use email.";
  if (["7", "NETWORK_ERROR", "auth/network-request-failed"].includes(code)) {
    message = "Check your internet connection and try signing in again.";
  } else if (code === "PLAY_SERVICES_NOT_AVAILABLE") {
    message = "Enable or update Google Play services and try again.";
  } else if (stage === "Google" && (["10", "12500", "DEVELOPER_ERROR"].includes(code)
    || (error instanceof Error && /non[- ]recoverable sign.?in failure/i.test(error.message)))) {
    message = __DEV__
      ? "Google rejected sign-in. Check the Android package and signing certificate in Firebase."
      : "Google sign-in is unavailable on this device. Please use email.";
  }
  if (__DEV__) {
    console.warn(`[SecureHerAI] ${stage} sign-in code: ${code}`);
    return new Error(`${message} (${stage} ${code})`);
  }
  return new Error(message);
}
