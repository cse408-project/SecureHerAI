import { Text } from "../../display/Primitives";
import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import AuthScreen from "../../components/AuthScreen";
import { Action, Field, styles } from "../../components/SafetyUI";
import { useAuth } from "../../context/AuthContext";

export default function ResetPasswordScreen() {
  const { token: initialToken } = useLocalSearchParams<{ token?: string }>();
  const { resetPassword } = useAuth();
  const [token, setToken] = useState(initialToken ?? "");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    if (busy || !token.trim() || password.length < 6) return;
    if (password !== confirmation) {
      setMessage("Passwords do not match.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await resetPassword(token.trim(), password);
      if (!response.success) throw new Error(response.error ?? "Could not reset your password.");
      router.dismissTo({ pathname: "/(auth)/login", params: { notice: "Password updated. Sign in with your new password." } });
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not reset your password.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthScreen title="Choose a new password">
    <Field label="Reset token" value={token} onChangeText={setToken} autoCapitalize="none" />
    <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="At least 6 characters" />
    <Field label="Confirm new password" value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
    <Action loading={Boolean(busy)} title={busy ? "Updating password..." : "Update password"} primary disabled={busy || !token.trim() || password.length < 6 || !confirmation}
      onPress={() => { void submit(); }} />
    <Action title="Back to sign-in" variant="quiet" onPress={() => router.dismissTo("/(auth)/login")} />
    {message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null}
  </AuthScreen>;
}
