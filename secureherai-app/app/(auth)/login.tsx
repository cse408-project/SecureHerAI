import { Text, View } from "../../display/Primitives";
import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useAuth } from "../../context/AuthContext";
import { firebaseAuthMessage, resendEmailVerification } from "../../services/firebaseClient";
import AuthScreen from "../../components/AuthScreen";
import { Action, Field, styles } from "../../components/SafetyUI";

export default function LoginScreen() {
  const { email: initialEmail, error: oauthError, notice } = useLocalSearchParams<{ email?: string; error?: string; notice?: string }>();
  const { login, verifyLoginCode, initiateGoogleLogin, firebaseEnabled, emailCodeEnabled } = useAuth();
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [requested, setRequested] = useState(false);
  const [useEmailCode, setUseEmailCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(oauthError ?? "");

  async function resendVerification() {
    setBusy(true);
    setMessage("");
    try {
      const sent = await resendEmailVerification(email.trim(), password);
      setMessage(sent ? "Check your inbox for a new verification link." : "Your email is verified. You can sign in.");
    } catch (error) {
      setMessage(firebaseAuthMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = requested ? await verifyLoginCode(email.trim(), code) : await login(email.trim(), password, useEmailCode);
      if (!result.success) throw new Error(result.error ?? "Sign-in failed.");
      if (requested || result.signedIn) {
        router.replace("/(tabs)");
      } else {
        setRequested(true);
        setPassword("");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthScreen title={requested ? "Verify your email" : "Sign in"}
    description={requested ? `Enter the code sent to ${email.trim()}.` : "Access your alerts, contacts, and reports."}>
        {requested ? <>
          <Field label="Verification code" value={code} onChangeText={(value) => setCode(value.replace(/[^0-9]/g, ""))}
            keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" onSubmitEditing={submit} />
          <Action loading={Boolean(busy)} title={busy ? "Signing in..." : "Verify and sign in"} primary disabled={busy || code.length !== 6} onPress={() => { void submit(); }} />
          <Action title="Use another email" disabled={busy} onPress={() => { setRequested(false); setCode(""); }} />
        </> : <>
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address"
            autoCapitalize="none" autoComplete="email" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry
            autoComplete="current-password" onSubmitEditing={submit} />
          <Action loading={Boolean(busy)} title={busy ? "Signing in..." : "Continue with email"} primary disabled={busy || (!firebaseEnabled && !emailCodeEnabled) || !email.trim() || !password} onPress={() => { void submit(); }} />
          {firebaseEnabled && <Action title="Continue with Google" disabled={busy} onPress={() => {
            setBusy(true);
            void initiateGoogleLogin().catch((error) => setMessage(error.message)).finally(() => setBusy(false));
          }} />}
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Action title="Create an account" variant="quiet" onPress={() => router.push("/(auth)/register")} />
            <Action title="Forgot password?" variant="quiet" onPress={() => router.push({
              pathname: "/(auth)/forgot-password", params: { email: email.trim(), ...(useEmailCode ? { emailCode: "1" } : {}) },
            })} />
          </View>
          {firebaseEnabled && !useEmailCode && email.trim() && password ? <Action title="Resend verification email"
            disabled={busy} onPress={() => { void resendVerification(); }} /> : null}
          {firebaseEnabled && emailCodeEnabled ? <Action title={useEmailCode ? "Sign in with password" : "Use email-code sign-in"}
            disabled={busy} onPress={() => setUseEmailCode(!useEmailCode)} /> : null}
        </>}
        {!firebaseEnabled && !emailCodeEnabled && !message ? <Text copy style={styles.error}>Sign-in is unavailable.</Text> : null}
        {notice && !message ? <Text copy accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
        {message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null}
  </AuthScreen>;
}
