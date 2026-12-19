import { Text } from "../../display/Primitives";
import { useState } from "react";
import { router } from "expo-router";
import { useAuth } from "../../context/AuthContext";
import AuthScreen from "../../components/AuthScreen";
import { Action, Field, styles } from "../../components/SafetyUI";

export default function RegisterScreen() {
  const { register, initiateGoogleLogin, firebaseEnabled, emailCodeEnabled } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const localPhone = phone.trim().replace(/[\s()-]/g, "");
    const phoneNumber = /^01\d{9}$/.test(localPhone) ? "+88" + localPhone : localPhone;
    if (!firebaseEnabled && !/^\+[1-9]\d{8,14}$/.test(phoneNumber)) {
      setMessage("Enter a phone number with its country code.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await register({
        fullName: name.trim(), email: email.trim().toLowerCase(), phoneNumber,
        password, role: "USER", dateOfBirth: "",
      });
      if (!result.success) throw new Error(result.error ?? "Could not create your account.");
      router.dismissTo({ pathname: "/(auth)/login", params: { email: email.trim(), ...(firebaseEnabled && result.message ? { notice: result.message } : {}) } });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Registration failed.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthScreen title="Create an account" description={firebaseEnabled ? "Use your email or continue with Google." : "Use your email to get started."}>
        <Text copy style={styles.body}>Police, medical, fire, and security staff can apply from Settings after signing in.</Text>
        <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" />
        <Field label="Email" value={email} onChangeText={setEmail}
          autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        {!firebaseEnabled && <Field label="Phone number" value={phone} onChangeText={setPhone}
          keyboardType="phone-pad" autoComplete="tel" />}
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password"
          placeholder="At least 8 characters" />
        <Action loading={Boolean(busy)} title={busy ? "Creating account..." : "Create account"} disabled={busy || (!firebaseEnabled && !emailCodeEnabled) || !name.trim() || !email.trim() || (!firebaseEnabled && !phone.trim()) || password.length < 8}
          primary onPress={() => { void submit(); }} />
        {firebaseEnabled && <Action title="Continue with Google" disabled={busy} onPress={() => {
          setBusy(true);
          void initiateGoogleLogin().catch((error) => setMessage(error.message)).finally(() => setBusy(false));
        }} />}
        <Action title="Back to sign-in" variant="quiet" onPress={() => router.dismissTo("/(auth)/login")} />
        {message ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{message}</Text> : null}
  </AuthScreen>;
}
