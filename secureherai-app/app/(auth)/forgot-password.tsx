import { Text } from "../../display/Primitives";
import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import AuthScreen from "../../components/AuthScreen";
import { Action, Field, styles } from "../../components/SafetyUI";
import { useAuth } from "../../context/AuthContext";

export default function ForgotPasswordScreen() {
  const { email: initialEmail, emailCode } = useLocalSearchParams<{ email?: string; emailCode?: string }>();
  const { forgotPassword } = useAuth();
  const [email, setEmail] = useState(initialEmail ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function submit() {
    if (busy || !validEmail) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await forgotPassword(email.trim(), emailCode === "1");
      if (!response.success) throw new Error(response.error ?? "Could not send reset instructions.");
      router.dismissTo({ pathname: "/(auth)/login", params: { email: email.trim(), notice: response.message ?? "Check your inbox for password reset instructions." } });
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not send reset instructions.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthScreen title="Reset your password" description="Enter your email to receive password reset instructions.">
    <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
      autoComplete="email" onSubmitEditing={submit} />
    <Action loading={Boolean(busy)} title={busy ? "Sending link..." : "Send reset link"} primary disabled={busy || !validEmail} onPress={() => { void submit(); }} />
    <Action title="Back to sign-in" variant="quiet" onPress={() => router.dismissTo("/(auth)/login")} />
    {message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null}
  </AuthScreen>;
}
