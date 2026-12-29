import { Text } from "../../display/Primitives";
import { useState } from "react";
import { router } from "expo-router";
import AuthScreen from "../../components/AuthScreen";
import { Action, Field, styles } from "../../components/SafetyUI";
import { useAuth } from "../../context/AuthContext";

export default function VerifyLogin() {
  const { verifyLoginCode } = useAuth();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    if (busy || !email.trim() || code.length !== 6) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await verifyLoginCode(email.trim(), code);
      if (!response.success) throw new Error(response.error ?? "Could not verify the code.");
      router.replace("/(tabs)");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not verify the code.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthScreen title="Verify your email" description="Enter the six-digit sign-in code from your inbox.">
    <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
    <Field label="Verification code" value={code} onChangeText={(value) => setCode(value.replace(/[^0-9]/g, ""))}
      keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" onSubmitEditing={submit} />
    <Action loading={Boolean(busy)} title={busy ? "Verifying..." : "Verify and sign in"} primary disabled={busy || !email.trim() || code.length !== 6}
      onPress={() => { void submit(); }} />
    <Action title="Back to sign-in" variant="quiet" onPress={() => router.dismissTo("/(auth)/login")} />
    {message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null}
  </AuthScreen>;
}
