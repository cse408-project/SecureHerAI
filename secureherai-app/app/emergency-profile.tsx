import { VerificationBadges, type Badges } from "../components/Verification";
import { useCallback, useRef, useState } from "react";
import { AppState, Linking, Platform, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Action, Field, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../components/SafetyUI";
import MediaImage from "../components/MediaImage";
import api from "../services/api";
import media, { mediaForm } from "../services/media";

type Point = { latitude: number | null; longitude: number | null; observedAt?: string; lastUpdate?: string; triggeredAt?: string; address?: string };
type Profile = Badges & {
  fullName: string; phone?: string; email: string; dateOfBirth?: string; profilePicture?: string;
  bloodGroup?: string; allergies?: string; medicalNotes?: string;
  cloudScan?: boolean; nidAvailable?: boolean; nidSuffix?: string; nid?: string;
  trigger?: Point; current?: Point;
  contacts?: { name: string; phone: string; relationship: string; email?: string }[];
  places?: (Point & { name: string; home: boolean })[];
};

function Position({ label, point }: { label: string; point?: Point }) {
  const timestamp = point?.lastUpdate || point?.observedAt || point?.triggeredAt;
  return <View style={{ gap: 4 }}>
    <Text style={styles.label}>{label}</Text>
    <Text selectable style={styles.body}>{point?.latitude != null && point.longitude != null
      ? [point.latitude, point.longitude].join(", ") : "No location available"}</Text>
    {point?.address && <Text style={styles.body}>{point.address}</Text>}
    {timestamp && <Text style={styles.body}>{new Date(timestamp).toLocaleString()}</Text>}
  </View>;
}

export default function EmergencyProfile() {
  const { alertId } = useLocalSearchParams<{ alertId?: string }>();
  const desktop = useDesktopWeb();
  const path = alertId ? "/responder/alerts/" + encodeURIComponent(alertId) + "/emergency-profile" : "/user/emergency-profile";
  const [profile, setProfile] = useState<Profile>();
  const [nid, setNid] = useState("");
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef(0);

  const load = useCallback(async (reveal = false) => {
    const version = ++generation.current;
    setError("");
    try {
      const result = await api.request<Profile>(path + (reveal ? "?revealNid=true" : ""));
      if (generation.current === version) setProfile(result);
    } catch {
      if (generation.current === version) {
        setProfile(undefined);
        setError(alertId ? "This profile requires an active assignment and a connection." : "Could not load emergency details.");
      }
    }
  }, [alertId, path]);

  useFocusEffect(useCallback(() => {
    setNid("");
    setRemove(false);
    setNotice("");
    void load();
    const clear = () => {
      generation.current++;
      setProfile(undefined);
      setNid("");
    };
    const subscription = AppState.addEventListener("change", state => {
      if (!alertId) return;
      if (state === "active") void load();
      else clear();
    });
    const timer = alertId ? setInterval(() => {
      if (AppState.currentState === "active") void load();
    }, 30000) : undefined;
    return () => { clearInterval(timer); subscription.remove(); clear(); };
  }, [alertId, load]));

  async function scan(camera: boolean) {
    const version = generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const selected = await (camera ? media.takePhotoWithCamera() : media.pickImageFromGallery());
      if (!selected.success) {
        if (!selected.canceled) setError(selected.error || "Could not open the photo.");
        return;
      }
      if (generation.current !== version) return;
      const result = await api.request<{ nid: string }>(path + "/scan?consent=true", {
        method: "POST", body: await mediaForm(selected.assets[0]),
      });
      if (generation.current === version) {
        setNid(result.nid);
        setRemove(false);
        setNotice("Check each digit against the card before saving.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Scan failed. Enter the number manually.");
    } finally { setBusy(false); }
  }

  async function save() {
    if (!profile || alertId || busy) return;
    setError("");
    setNotice("");
    const digits = nid.replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6)).replace(/[ -]/g, "");
    if (digits && !/^(?:[0-9]{10}|[0-9]{13}|[0-9]{17})$/.test(digits)) {
      setError("Use 10, 13 or 17 digits for your NID.");
      return;
    }
    setBusy(true);
    try {
      await api.request(path, { method: "PUT", body: JSON.stringify({
        bloodGroup: profile.bloodGroup, allergies: profile.allergies, medicalNotes: profile.medicalNotes,
        nid: digits || undefined, removeNid: remove,
      }) });
      setNid("");
      router.dismissTo("/(tabs)");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your emergency profile.");
    } finally { setBusy(false); }
  }

  return <SafetyScreen>
    <PageTitle title="Emergency profile" description={alertId ? "For this active response only. Access is recorded." :
      "During an active SOS, assigned responders can see your profile, saved places and trusted contacts."}
      action={<Action title="Back" icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/settings")} />} />
    {!profile && !error && <Text style={styles.body}>Loading emergency profile…</Text>}
    {!profile && error && <Action title="Try again" onPress={() => { void load(); }} />}
    {profile && <View style={{ gap: 16, flexDirection: desktop ? "row" : "column", alignItems: desktop ? "flex-start" : "stretch" }}>
      <View style={{ gap: 16, flex: desktop ? 1 : undefined }}>
        <Panel>
          {profile.profilePicture && <MediaImage source={{ uri: profile.profilePicture }} style={{ height: 136, width: 136, borderRadius: 12 }} />}
          <Text style={styles.heading}>{profile.fullName}</Text>
          <VerificationBadges {...profile} />
          <Text selectable style={styles.body}>{[profile.phone, profile.email, profile.dateOfBirth].filter(Boolean).join(" · ")}</Text>
          {!alertId && <Action title="Edit personal details and photo in Settings" icon="edit" onPress={() => router.push("/(tabs)/settings")} />}
          {alertId && profile.phone && <Action title="Call person" icon="phone" onPress={() => { void Linking.openURL("tel:" + profile.phone); }} />}
        </Panel>
        {alertId && <Panel>
          <Text style={styles.heading}>SOS locations</Text>
          <Position label="Initial SOS location" point={profile.trigger} />
          <Position label="Latest shared location" point={profile.current} />
          <Action title="Refresh details" icon="refresh" onPress={() => { void load(); }} />
        </Panel>}
      </View>
      <View style={{ gap: 16, flex: desktop ? 1.4 : undefined }}>
        {alertId ? <>
          <Panel>
            <Text style={styles.heading}>Medical and identity details</Text>
            <Text selectable style={styles.body}>Blood group · {profile.bloodGroup || "Unknown"}</Text>
            <Text selectable style={styles.body}>Allergies · {profile.allergies || "Not provided"}</Text>
            <Text selectable style={styles.body}>Medical notes · {profile.medicalNotes || "Not provided"}</Text>
            {profile.nidSuffix && <>
              <Text style={styles.body}>NID · {profile.nid || "•••• " + profile.nidSuffix}</Text>
              <Action title={profile.nid ? "Hide NID" : "Reveal NID"} onPress={() => {
                if (profile.nid) setProfile({ ...profile, nid: undefined });
                else void load(true);
              }} />
            </>}
          </Panel>
          <Panel>
            <Text style={styles.heading}>Trusted contacts</Text>
            {!profile.contacts?.length && <Text style={styles.body}>No contacts added.</Text>}
            {profile.contacts?.map(contact => <View key={contact.phone} style={{ gap: 5 }}>
              <Text style={styles.label}>{contact.name} · {contact.relationship}</Text>
              {contact.email && <Text selectable style={styles.body}>{contact.email}</Text>}
              <Action title={"Call " + contact.phone} icon="phone" onPress={() => { void Linking.openURL("tel:" + contact.phone); }} />
            </View>)}
          </Panel>
          <Panel>
            <Text style={styles.heading}>Saved places</Text>
            {!profile.places?.length && <Text style={styles.body}>No saved places.</Text>}
            {profile.places?.map((place, index) => <Position key={index} label={(place.home ? "Home · " : "") + place.name} point={place} />)}
          </Panel>
        </> : <Panel>
          <Text style={styles.heading}>Medical information</Text>
          <Text style={styles.body}>These details are optional. Leave anything you’re unsure about blank.</Text>
          <Text style={styles.label}>Blood group</Text>
          <View style={styles.row}>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(group =>
            <Action key={group} title={group} selected={profile.bloodGroup === group} disabled={busy}
              onPress={() => setProfile({ ...profile, bloodGroup: profile.bloodGroup === group ? "" : group })} />)}</View>
          <Field label="Allergies" editable={!busy} maxLength={500} value={profile.allergies ?? ""} onChangeText={allergies => setProfile({ ...profile, allergies })} />
          <Field label="Medical notes" editable={!busy} multiline maxLength={1000} value={profile.medicalNotes ?? ""} onChangeText={medicalNotes => setProfile({ ...profile, medicalNotes })} />
          <Text style={styles.heading}>National ID</Text>
          <Text style={styles.body}>Saving a number does not verify your identity. Request review from Settings after saving. Changing your NID, name or birth date clears verification.</Text>
          {profile.nidSuffix && <Action title={remove ? "Undo NID removal" : "Remove NID ending in " + profile.nidSuffix} disabled={busy}
            onPress={() => { setRemove(!remove); setNid(""); setNotice(""); }} />}
          {profile.nidAvailable && !remove ? <>
            <Text style={styles.body}>Responders must explicitly reveal your encrypted NID.</Text>
            {profile.cloudScan && <>
            <Text style={styles.body}>Scanning sends a JPEG or PNG up to 6 MB to Google Gemini. Check the returned digits before saving. You can also enter them manually.</Text>
            <View style={styles.row}>
              <Action title="Scan with Gemini" icon="document-scanner" disabled={busy} onPress={() => { void scan(false); }} />
              {Platform.OS === "android" && <Action title="Take photo for Gemini" icon="photo-camera" disabled={busy} onPress={() => { void scan(true); }} />}
            </View>
            </>}
            <Field label={profile.nidSuffix ? "Replacement NID (optional)" : "NID (optional)"} value={nid} onChangeText={setNid}
              editable={!busy} keyboardType="number-pad" autoComplete="off" maxLength={24} />
            {notice && <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text>}
          </> : <Text style={styles.body}>{remove ? "Saving will remove your NID." : "NID storage is unavailable. You can save your other details."}</Text>}
          <Action title={busy ? "Please wait…" : "Save emergency profile"} primary disabled={busy} onPress={() => { void save(); }} />
        </Panel>}
      </View>
    </View>}
    {error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
  </SafetyScreen>;
}
