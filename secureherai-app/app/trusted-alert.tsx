import { Text } from "../display/Primitives";
import { useEffect, useState } from "react";
import { Linking } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Action, Field, PageTitle, Panel, SafetyScreen, styles } from "../components/SafetyUI";
import { API_BASE_URL } from "../services/api";

type Location = { latitude: number; longitude: number; observedAt: string };

async function request(path: string, body: object, signal?: AbortSignal) {
  return fetch(`${API_BASE_URL}/trusted-alert${path}`, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export default function TrustedAlert() {
  const { invite } = useLocalSearchParams<{ invite: string }>();
  const validInvite = typeof invite === "string" && /^[\da-f-]{36}$/i.test(invite);
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [requested, setRequested] = useState(false);
  const [point, setPoint] = useState<Location | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!token || !validInvite) return;
    const controller = new AbortController();
    let pending = false;
    async function update() {
      if (pending) return;
      pending = true;
      try {
        const result = await request("/location", { invite, token }, controller.signal);
        if (result.status === 404) {
          setPoint(null);
          setToken("");
          setError("Location access expired or the SOS has ended.");
          return;
        }
        if (!result.ok) throw new Error("Unavailable");
        const view = await result.json() as { location?: Location };
        if (!controller.signal.aborted) {
          setPoint(view.location ?? null);
          setNotice(view.location ? "" : "Location is pending.");
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setPoint(null);
          setError("Could not refresh SOS location. Trying again.");
        }
      } finally {
        pending = false;
      }
    }
    void update();
    const interval = setInterval(() => { void update(); }, 10000);
    return () => { controller.abort(); clearInterval(interval); };
  }, [invite, token, validInvite]);

  async function submit(verify: boolean) {
    if (busy || !validInvite) return;
    setBusy(true);
    setError("");
    try {
      const response = await request(verify ? "/verify" : "/code", verify ? { invite, code } : { invite });
      if (!response.ok) {
        setError(verify ? "That code is invalid or expired." : "Could not request a code. Try again.");
        return;
      }
      if (verify) {
        const result = await response.json() as { token: string };
        setToken(result.token);
        setCode("");
        setNotice("Checking location…");
      } else {
        setRequested(true);
        setNotice("If the SOS is active, check the inbox that received the alert.");
      }
    } catch {
      setError("Could not reach SecureHerAI. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="Trusted contact SOS" description="Verify your email to view the location shared with you." />
    <Panel>
      {!validInvite ? <Text copy style={styles.error}>Open the link from your SOS email.</Text> : token ? <>
        {point && <>
          <Text copy style={styles.heading}>Shared location</Text>
          <Text copy style={styles.body}>Updated {new Date(point.observedAt).toLocaleString()}</Text>
          <Action title="Open in OpenStreetMap" icon="map" primary onPress={() => {
            const { latitude, longitude } = point;
            void Linking.openURL(`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`)
              .catch(() => setError("Could not open the map."));
          }} />
        </>}
      </> : <>
        {requested && <>
          <Field value={code} label="Verification code" keyboardType="number-pad" onChangeText={setCode} />
          <Action title="Verify email" primary disabled={busy || !/^\d{6}$/.test(code)}
            onPress={() => { void submit(true); }} />
        </>}
        <Action title={requested ? "Request another code" : "Email a verification code"} primary={!requested}
          disabled={busy} onPress={() => { void submit(false); }} />
      </>}
      {notice ? <Text copy style={styles.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    </Panel>
  </SafetyScreen>;
}
