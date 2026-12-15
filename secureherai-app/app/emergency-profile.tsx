import { Text, View } from "../display/Primitives";
import { demo } from "../services/demo";
import { VerificationBadges, type Badges } from "../components/Verification";
import { useCallback, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import { Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Action, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../components/SafetyUI";
import MediaImage from "../components/MediaImage";
import api from "../services/api";

type Point = { latitude: number | null; longitude: number | null; observedAt?: string; lastUpdate?: string; triggeredAt?: string; address?: string };
type Profile = Badges & {
  fullName: string; phone?: string; email: string; dateOfBirth?: string; profilePicture?: string;
  bloodGroup?: string; allergies?: string; medicalNotes?: string;
  nidSuffix?: string; nid?: string;
  trigger?: Point; current?: Point;
  contacts?: { name: string; phone: string; relationship: string; email?: string }[];
  places?: (Point & { name: string; home: boolean })[];
};

function Position({ label, point }: { label: string; point?: Point }) {
  const timestamp = point?.lastUpdate || point?.observedAt || point?.triggeredAt;
  return <View style={{ gap: 4 }}>
    <Text copy style={styles.label}>{label}</Text>
    <Text copy selectable style={styles.body}>{point?.latitude != null && point.longitude != null
      ? [point.latitude, point.longitude].join(", ") : "No location available"}</Text>
    {!!(point?.address) && <Text style={styles.body}>{point.address}</Text>}
    {!!(timestamp) && <Text style={styles.body}>{new Date(timestamp).toLocaleString()}</Text>}
  </View>;
}

export default function EmergencyProfile() {
  const { alertId } = useLocalSearchParams<{ alertId?: string }>();
  if (!alertId) return <Redirect href="/(tabs)/settings" />;
  return <AssignedProfile key={alertId} alertId={alertId} />;
}

function AssignedProfile({ alertId }: { alertId: string }) {
  const desktop = useDesktopWeb();
  const path = "/responder/alerts/" + encodeURIComponent(alertId) + "/emergency-profile";
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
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
        setError("This profile requires an active assignment and a connection.");
      }
    }
  }, [path]);

  useFocusEffect(useCallback(() => {
    void load();
    const clear = () => {
      generation.current++;
      setProfile(undefined);
    };
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void load();
      else clear();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void load();
    }, 30000);
    return () => { clearInterval(timer); subscription.remove(); clear(); };
  }, [load]));

  return <SafetyScreen>
    <PageTitle title="Emergency profile" description="Only available during this assignment. Access is recorded."
      action={<Action title="Back" icon="arrow-back" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/settings")} />} />
    {!profile && !error && <Text copy style={styles.body}>Loading emergency profile…</Text>}
    {!!(!profile && error) && <Action title="Try again" onPress={() => { void load(); }} />}
    {profile && <View style={{ gap: 16, flexDirection: desktop ? "row" : "column", alignItems: desktop ? "flex-start" : "stretch" }}>
      <View style={{ gap: 16, flex: desktop ? 1 : undefined }}>
        <Panel>
          {!!(profile.profilePicture) && <MediaImage source={{ uri: profile.profilePicture }} style={{ height: 136, width: 136, borderRadius: 12 }} />}
          <Text style={styles.heading}>{profile.fullName}</Text>
          <VerificationBadges {...profile} />
          <Text selectable style={styles.body}>{[profile.phone, profile.email, profile.dateOfBirth].filter(Boolean).join(" · ")}</Text>
          {!!(profile.phone) && <Action disabled={demo} title="Call person" icon="phone" onPress={() => { void Linking.openURL("tel:" + profile.phone); }} />}
        </Panel>
        <Panel>
          <Text copy style={styles.heading}>SOS locations</Text>
          <Position label="Initial SOS location" point={profile.trigger} />
          <Position label="Latest shared location" point={profile.current} />
          <Action title="Refresh details" icon="refresh" onPress={() => { void load(); }} />
        </Panel>
      </View>
      <View style={{ gap: 16, flex: desktop ? 1.4 : undefined }}>
        <Panel>
          <Text copy style={styles.heading}>Medical and identity details</Text>
          <Text copy selectable style={styles.body}>Blood group · {profile.bloodGroup || "Unknown"}</Text>
          <Text copy selectable style={styles.body}>Allergies · {profile.allergies || "Not provided"}</Text>
          <Text copy selectable style={styles.body}>Medical notes · {profile.medicalNotes || "Not provided"}</Text>
          {!!(profile.nidSuffix) && <>
            <Text copy style={styles.body}>NID · {profile.nid || "•••• " + profile.nidSuffix}</Text>
            <Action title={profile.nid ? "Hide NID" : "Reveal NID"} onPress={() => {
              if (profile.nid) setProfile({ ...profile, nid: undefined });
              else void load(true);
            }} />
          </>}
        </Panel>
        <Panel>
          <Text copy style={styles.heading}>Trusted contacts</Text>
          {!profile.contacts?.length && <Text copy style={styles.body}>No contacts added.</Text>}
          {profile.contacts?.map(contact => <View key={contact.phone} style={{ gap: 5 }}>
            <Text style={styles.label}>{contact.name} · {contact.relationship}</Text>
            {!!(contact.email) && <Text selectable style={styles.body}>{contact.email}</Text>}
            <Action disabled={demo} title={"Call " + contact.phone} icon="phone" onPress={() => { void Linking.openURL("tel:" + contact.phone); }} />
          </View>)}
        </Panel>
        <Panel>
          <Text copy style={styles.heading}>Saved places</Text>
          {!profile.places?.length && <Text copy style={styles.body}>No saved places.</Text>}
          {profile.places?.map((place, index) => <Position key={index} label={(place.home ? "Home · " : "") + place.name} point={place} />)}
        </Panel>
      </View>
    </View>}
    {!!(error) && <Text copy accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
  </SafetyScreen>;
}
