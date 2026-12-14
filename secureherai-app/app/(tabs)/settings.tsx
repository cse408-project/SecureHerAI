import { AccountRole } from "../../components/AccountRole";
import { VerificationLink } from "../../components/Verification";
import SafetySetup from "../../components/SafetySetup";
import { useCallback, useRef, useState } from "react";
import { AppState, Platform, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Action, Dialog, Field, IconTile, PageTitle, Panel, SafetyScreen, SafetySwitch, styles, useDesktopWeb } from "../../components/SafetyUI";
import DatePicker from "../../components/DatePicker";
import LocationSelectionModal from "../../components/LocationSelectionModal";
import MediaImage from "../../components/MediaImage";
import { useAlert } from "../../context/AlertContext";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import media from "../../services/media";
import pushDelivery from "../../services/pushNotificationService";
import type { User } from "../../types/auth";
import { directSmsSetup, enableDirectSms, syncTrustedContacts } from "../../services/deviceSos";
import { androidSmsRelayStatus, pairAndroidSmsRelay, unlinkAndroidSmsRelay } from "../../services/androidSmsRelay";
import type { NearbyPreferences } from "../../services/nearby";

type Profile = User & { deletionRequiresPassword?: boolean };
type Preferences = {
  emailAlerts: boolean;
  smsAlerts: boolean;
  pushNotifications: boolean;
  sosKeyword: string;
};
type PreferenceKey = "emailAlerts" | "smsAlerts" | "pushNotifications";
type Draft = {
  fullName: string; phoneNumber: string; dateOfBirth: string; profilePicture: string;
  status?: string;
  currentLatitude?: number; currentLongitude?: number;
};
const preferenceLabels = [
  ["emailAlerts", "Email trusted contacts during SOS"],
  ["smsAlerts", "Text trusted contacts during SOS"],
  ["pushNotifications", "Push notifications"],
] as const;
const deletionPhrase = "DELETE MY ACCOUNT";

export default function SettingsScreen() {
  const desktop = useDesktopWeb();
  const { user, logout, checkAuthState, firebaseEnabled, initiateGoogleLogin } = useAuth();
  const { showConfirmAlert } = useAlert();
  const [profile, setProfile] = useState<Profile>();
  const [preferences, setPreferences] = useState<Preferences>();
  const [nearby, setNearby] = useState<NearbyPreferences>();
  const [draft, setDraft] = useState<Draft>();
  const [pickingLocation, setPickingLocation] = useState(false);
  const [photo, setPhoto] = useState("");
  const [newPhrase, setNewPhrase] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [sim, setSim] = useState<Awaited<ReturnType<typeof directSmsSetup>>>();
  const [smsRelay, setSmsRelay] = useState<Awaited<ReturnType<typeof androidSmsRelayStatus>>>();
  const isBusy = useRef(false);

  const load = useCallback(async () => {
    const [profileResult, settingsResult] = await Promise.allSettled([
      api.request<{ data: Profile }>("/user/profile"),
      api.request<{ settings: Preferences }>("/settings"),
    ]);
    if (profileResult.status === "fulfilled") setProfile(profileResult.value.data);
    if (settingsResult.status === "fulfilled") setPreferences(settingsResult.value.settings);
    void api.request<NearbyPreferences>("/nearby/preferences").then(setNearby).catch(() => {});
    void directSmsSetup().then(setSim).catch(() => {});
    void androidSmsRelayStatus().then(setSmsRelay).catch(() => {});
    setError(profileResult.status === "rejected" || settingsResult.status === "rejected" ? "Some settings could not be loaded." : "");
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
    if (Platform.OS !== "android") return;
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void directSmsSetup().then(setSim).catch(() => {});
    });
    return () => subscription.remove();
  }, [load]));

  async function change(task: () => Promise<void>) {
    if (isBusy.current) return;
    isBusy.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save changes.");
    } finally {
      isBusy.current = false;
      setBusy(false);
    }
  }

  function editProfile() {
    if (!profile) return;
    setError("");
    setPhoto("");
    setDraft({
      fullName: profile.fullName, phoneNumber: profile.phoneNumber ?? "", dateOfBirth: profile.dateOfBirth ?? "",
      profilePicture: profile.profilePicture ?? "",
      status: profile.responderInfo?.status,
      currentLatitude: profile.currentLatitude, currentLongitude: profile.currentLongitude,
    });
  }

  function pickPhoto(camera: boolean) {
    void change(async () => {
      const result = await (camera ? media.takePhotoWithCamera() : media.pickImageFromGallery());
      if (result.success && result.assets[0]) setPhoto(result.assets[0].uri);
      else if (!result.success && !result.canceled) throw new Error(result.error ?? "Could not select a photo.");
    });
  }

  function saveProfile() {
    if (!draft || !draft.fullName.trim()) return;
    void change(async () => {
      let reference = draft.profilePicture.trim();
      if (photo) {
        const upload = await media.uploadProfilePicture(photo);
        if (!upload.success || !upload.url) throw new Error(upload.error ?? "Could not upload the profile photo.");
        reference = upload.url;
        setDraft({ ...draft, profilePicture: reference });
        setPhoto("");
      }
      const phoneNumber = draft.phoneNumber.trim();
      await api.request("/user/profile", { method: "PUT", body: JSON.stringify({
        ...draft, fullName: draft.fullName.trim(), phoneNumber: phoneNumber || undefined,
        clearPhoneNumber: !phoneNumber && Boolean(profile?.phoneNumber),
        dateOfBirth: draft.dateOfBirth || undefined, profilePicture: reference,
      }) });
      setDraft(undefined);
      await checkAuthState?.();
      await load();
      setNotice("Profile saved.");
    });
  }

  function updatePreference(key: PreferenceKey, value: boolean) {
    if (!preferences) return;
    void change(async () => {
      const next = { ...preferences, [key]: value };
      const { emailAlerts, smsAlerts, pushNotifications } = next;
      await api.request("/settings/notifications", { method: "PUT", body: JSON.stringify({ preferences: { emailAlerts, smsAlerts, pushNotifications } }) });
      setPreferences(next);
      setNotice("Notification preferences saved.");
      if (key === "smsAlerts" && user && Platform.OS === "android") {
        await syncTrustedContacts(user).catch(() => {});
        await directSmsSetup().then(setSim).catch(() => {});
      }
    });
  }

  function savePhrase() {
    const phrase = newPhrase?.trim();
    if (!phrase) return;
    void change(async () => {
      await api.request("/settings/sos-keyword", { method: "PUT", body: JSON.stringify({ sosKeyword: phrase }) });
      setPreferences((previous) => previous && ({ ...previous, sosKeyword: phrase }));
      setNewPhrase(undefined);
      setNotice("SOS phrase saved.");
    });
  }

  function updateNearby(key: "shareArea" | "receiveNotices", value: boolean) {
    if (!nearby?.available) return;
    void change(async () => {
      const next: NearbyPreferences = { ...nearby, [key]: value };
      const { shareArea, receiveNotices } = next;
      const updated = await api.request<NearbyPreferences>("/nearby/preferences", {
        method: "PUT", body: JSON.stringify({ shareArea, receiveNotices }),
      });
      setNearby(updated);
      setNotice("Nearby safety preferences saved.");
    });
  }

  const requiresPassword = profile?.deletionRequiresPassword !== false;
  const dialogError = error ? <Text accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null;
  const closeProfile = () => { if (!isBusy.current) { setDraft(undefined); setError(""); } };
  const closeDeletion = () => { if (!isBusy.current) { setDeleting(false); setError(""); } };
  const closePhrase = () => { if (!isBusy.current) { setNewPhrase(undefined); setError(""); } };

  return <SafetyScreen>
    <PageTitle title="Settings" description="Manage your profile, notifications, and account."
      action={<Action title="Open alerts inbox" icon="notifications-none" onPress={() => router.push({ pathname: "/(tabs)/sos", params: { view: "inbox" } })} />} />
    {!draft && !deleting && newPhrase === undefined ? dialogError : null}
    {notice ? <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
    <View style={{ flexDirection: desktop ? "row" : "column", gap: 16, alignItems: desktop ? "flex-start" : "stretch" }}>
      <View style={{ flex: desktop ? 1 : undefined, minWidth: 0, gap: 16 }}>
        <Panel>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Profile</Text>
          {profile ? <>
            <View style={styles.row}>
              {profile.profilePicture ? <MediaImage source={{ uri: profile.profilePicture }} style={{ width: 55, height: 55, borderRadius: 10 }} />
                : <IconTile icon="person-outline" />}
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.label}>{profile.fullName}</Text>
                <Text selectable style={styles.body}>{profile.email}</Text>
              </View>
            </View>
            <AccountRole role={profile.role} />
            {profile.role === "ADMIN" && <View style={styles.row}>
              <Action title="Admin dashboard" primary icon="admin-panel-settings" onPress={() => router.push("/admin")} />
            </View>}
            <VerificationLink key={profile.fullName + profile.dateOfBirth} admin={user?.role === "ADMIN"} />
            {profile.phoneNumber ? <Text style={styles.body}>Phone · {profile.phoneNumber}</Text> : null}
            {profile.dateOfBirth ? <Text style={styles.body}>Date of birth · {profile.dateOfBirth}</Text> : null}
            {profile.responderInfo ? <Text style={styles.body}>Responder status · {profile.responderInfo.status.toLowerCase().replaceAll("_", " ")}</Text> : null}
            <View style={styles.row}><Action title="Emergency profile" icon="medical-services" onPress={() => router.push("/emergency-profile")} />
              <Action title="Home and saved places" icon="home" onPress={() => router.push("/places/manage")} />
              <Action title="Edit profile" icon="edit" disabled={busy} onPress={editProfile} /></View>
          </> : <Text style={styles.body}>{error ? "Profile unavailable." : "Loading profile..."}</Text>}
        </Panel>
        <Panel>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Account</Text>
          <View style={styles.row}>
            <Action title="Link Google account" icon="link" disabled={busy || !firebaseEnabled} onPress={() => {
              void change(async () => { await initiateGoogleLogin(true); });
            }} />
            <Action title="Sign out" icon="logout" disabled={busy} onPress={() =>
              showConfirmAlert("Sign out", "Sign out of SecureHerAI?", () => { void change(logout); })} />
            <Action title="Delete account" icon="delete-outline" variant="danger" disabled={busy || !profile} onPress={() => {
              setPassword(""); setConfirmation(""); setError(""); setDeleting(true);
            }} />
          </View>
        </Panel>
        <Panel>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Responder access</Text>
          <Text style={styles.body}>{user?.role === "ADMIN" ? "Verify staff applications before granting access to SOS invitations."
            : user?.role === "RESPONDER" ? "Open the responder inbox to set your duty status and manage response requests."
            : "Police, medical, fire, security, and other response staff can apply using their work credentials."}</Text>
          <View style={styles.row}><Action title={user?.role === "ADMIN" ? "Review responder applications"
            : user?.role === "RESPONDER" ? "Open responder inbox" : "Apply or check status"} icon="badge"
            onPress={() => router.push(user?.role === "RESPONDER" ? { pathname: "/(tabs)/sos", params: { view: "response" } } : "/responder-access")} /></View>
        </Panel>
      </View>
      <View style={{ flex: desktop ? 1 : undefined, minWidth: 0, gap: 16 }}>
        <Panel>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Notification preferences</Text>
          {preferences ? preferenceLabels.map(([key, label]) => <View key={key} style={[styles.pageTitle, { minHeight: 42 }]}>
            <Text style={styles.label}>{label}</Text>
            <SafetySwitch accessibilityLabel={label} value={preferences[key]} disabled={busy}
              onValueChange={(value) => updatePreference(key, value)} />
          </View>) : <Text style={styles.body}>{error ? "Preferences unavailable." : "Loading notification preferences..."}</Text>}
          {preferences?.smsAlerts && <>
            <Text style={styles.body}>Add Bangladeshi mobile numbers in Trusted contacts and enable automatic texts for each recipient.</Text>
            {Platform.OS === "android" && <Text style={styles.body}>Offline texts use this phone’s SMS SIM. Cellular SMS service and any required carrier credit still apply.</Text>}
            {sim?.supported && sim.simReady && sim.savedRecipients !== null && <Text style={styles.body} accessibilityLiveRegion="polite">
              {sim.savedRecipients === 0 ? "No recipients are saved for offline texts. Enable at least one trusted contact." :
                `Default SMS SIM available. ${sim.savedRecipients} ${sim.savedRecipients === 1 ? "number saved" : "numbers saved"} on this phone for offline SOS.`}
            </Text>}
            {sim?.supported && sim.simReady && sim.savedRecipients === null && <Text style={styles.body}>
              Sync contacts while online before relying on offline texts.
            </Text>}
            {!sim?.supported && !smsRelay?.phone &&
              <Text style={styles.body}>Link a phone with a default SMS SIM in the Android app to send automatic texts.</Text>}
            <View style={styles.row}>
              <Action title="Manage trusted contacts" icon="group" disabled={busy} onPress={() => router.push("/(tabs)/contacts")} />
              {sim?.supported && <Action title={sim.simReady ? "Sync offline contacts" : "Enable SMS from this phone"} icon="sms" disabled={busy}
                onPress={() => { void change(async () => {
                  if (!sim.simReady && !await enableDirectSms()) {
                    setNotice("Allow SMS access and choose a default SMS SIM in Android settings.");
                    return;
                  }
                  if (user) await syncTrustedContacts(user);
                  const updated = await directSmsSetup();
                  setSim(updated);
                  setNotice(updated.savedRecipients === null ? "The offline contact list could not be synced. Try again online." :
                    "Offline contacts synced.");
                }); }} />}
            </View>
          </>}
          {preferences?.smsAlerts && smsRelay && !smsRelay.available && !smsRelay.phone &&
            <Text style={styles.body}>Online texts require Android notification delivery and phone linking on the server.</Text>}
          {(smsRelay?.available || smsRelay?.phone) && <View style={{ gap: 8 }}>
            <Text style={styles.label}>Automatic Android texts</Text>
            <Text style={styles.body}>{smsRelay.phone ? `${smsRelay.phone} is linked${smsRelay.thisPhone ? " (this phone)" : ""}.` :
              "Link an Android phone in its SecureHerAI settings to send SOS texts for web and Android."}</Text>
            {smsRelay.phone && !smsRelay.available && <Text style={styles.body}>Linked SMS delivery is currently unavailable.</Text>}
            <View style={styles.row}>
              {smsRelay.available && !smsRelay.thisPhone && sim?.supported && <Action
                title={smsRelay.phone ? "Replace with this phone" : "Link this phone"} icon="link"
                disabled={busy || !preferences?.smsAlerts || !sim.simReady || !sim.savedRecipients} onPress={() => {
                  void change(async () => {
                    setSmsRelay(await pairAndroidSmsRelay());
                    setNotice("This phone can now send SOS texts, including for web alerts.");
                  });
                }} />}
              {smsRelay.phone && <Action title="Unlink phone" icon="link-off" disabled={busy} onPress={() => {
                void change(async () => {
                  await unlinkAndroidSmsRelay();
                  setSmsRelay(await androidSmsRelayStatus());
                  setNotice("Phone unlinked.");
                });
              }} />}
            </View>
          </View>}
          <View style={styles.row}><Action title="Enable background notifications" icon="notifications-active" disabled={busy} onPress={() => {
            void change(async () => {
              const enabled = await pushDelivery.enable();
              setNotice(enabled ? "Background notifications enabled on this device." : "Background notifications are unavailable or permission was declined.");
            });
          }} /></View>
        </Panel>
        {nearby?.available && <Panel>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Nearby safety</Text>
          {([
            ["shareArea", "Share an approximate area during SOS"],
            ["receiveNotices", "Receive nearby notices during a trip"],
          ] as const).map(([key, label]) => <View style={styles.row} key={key}>
            <SafetySwitch accessibilityLabel={label} value={nearby[key]} disabled={busy}
              onValueChange={(value) => updateNearby(key, value)} />
            <Text style={[styles.body, { flex: 1 }]}>{label}</Text>
          </View>)}
        </Panel>}
        {preferences && profile ? <Panel>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Voice SOS</Text>
          <Text style={styles.body}>Current phrase · {preferences.sosKeyword}</Text>
          <View style={styles.row}><Action title="Edit SOS phrase" icon="mic-none" disabled={busy} onPress={() => {
            setError(""); setNewPhrase(preferences.sosKeyword);
          }} /></View>
        </Panel> : null}
      </View>
    </View>

    <SafetySetup />
    {draft ? <Dialog visible title="Edit profile" onClose={closeProfile}>
      <Field label="Full name" value={draft.fullName} onChangeText={(fullName) => setDraft({ ...draft, fullName })} maxLength={100} editable={!busy} />
      <Field label="Phone number (optional)" value={draft.phoneNumber} onChangeText={(phoneNumber) => setDraft({ ...draft, phoneNumber })}
        keyboardType="phone-pad" maxLength={20} editable={!busy} />
      <Text style={styles.body}>This profile field is optional. SOS texts use your Android SIM.</Text>
      <DatePicker label="Date of birth (optional)" value={draft.dateOfBirth} onDateChange={(dateOfBirth) => {
        if (!busy) setDraft({ ...draft, dateOfBirth });
      }} />
      <Field label="Profile photo URL (optional)" value={photo ? "" : draft.profilePicture} onChangeText={(profilePicture) => {
        setPhoto(""); setDraft({ ...draft, profilePicture });
      }} keyboardType="url" autoCapitalize="none" maxLength={500} editable={!busy} />
      {photo || draft.profilePicture ? <MediaImage source={{ uri: photo || draft.profilePicture }} style={{ height: 115, borderRadius: 8 }} resizeMode="contain" /> : null}
      <View style={styles.row}>
        <Action title="Choose photo" icon="image" disabled={busy} onPress={() => pickPhoto(false)} />
        {Platform.OS !== "web" ? <Action title="Take photo" icon="photo-camera" disabled={busy} onPress={() => pickPhoto(true)} /> : null}
      </View>
      {profile?.responderInfo ? <>
        <Text style={styles.heading}>Responder profile</Text>
        <View style={styles.row}>
          <Text style={styles.body}>{profile.responderInfo.responderType} · {profile.responderInfo.badgeNumber}</Text>
        </View>
        {profile.responderInfo.branchName ? <Text style={styles.body}>{profile.responderInfo.branchName}</Text> : null}
        <Action title="Choose work location" icon="place" disabled={busy} onPress={() => setPickingLocation(true)} />
        <Text style={styles.label}>Availability</Text>
        <View style={styles.row}>
          {([["AVAILABLE", "Available"], ["BUSY", "Busy"], ["OFF_DUTY", "Off duty"]] as const).map(([status, label]) =>
            <Action key={status} title={label} selected={draft.status === status} disabled={busy} onPress={() => setDraft({ ...draft, status })} />)}
        </View>
      </> : null}
      {dialogError}
      <View style={styles.row}>
        <Action title={busy ? "Saving..." : "Save profile"} primary disabled={busy || !draft.fullName.trim()} onPress={saveProfile} />
        <Action title="Cancel" disabled={busy} onPress={closeProfile} />
      </View>
      <LocationSelectionModal visible={pickingLocation} onClose={() => setPickingLocation(false)}
        onLocationSelect={(point) => setDraft({ ...draft, currentLatitude: point.latitude, currentLongitude: point.longitude })} />
    </Dialog> : null}

    {newPhrase !== undefined ? <Dialog visible title="Edit SOS phrase" onClose={closePhrase}>
      <Text style={styles.body}>Say this phrase after you start Voice SOS.</Text>
      <Field label="SOS phrase" value={newPhrase} onChangeText={setNewPhrase} autoCapitalize="none" editable={!busy} />
      {dialogError}
      <View style={styles.row}>
        <Action title={busy ? "Saving..." : "Save phrase"} primary disabled={busy || !newPhrase.trim()} onPress={savePhrase} />
        <Action title="Cancel" disabled={busy} onPress={closePhrase} />
      </View>
    </Dialog> : null}

    {deleting ? <Dialog visible title="Delete account" onClose={closeDeletion}>
      <Text style={styles.body}>This permanently removes your account and its data. Type {deletionPhrase} to confirm.</Text>
      {requiresPassword ? <Field label="Account password" value={password} onChangeText={setPassword} secureTextEntry editable={!busy} /> : null}
      <Field label="Confirmation text" value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" editable={!busy} />
      {dialogError}
      <View style={styles.row}>
        <Action title={busy ? "Deleting..." : "Delete my account"} variant="danger"
          disabled={busy || confirmation !== deletionPhrase || (requiresPassword && !password)} onPress={() => {
            void change(async () => {
              await api.request("/auth/delete-account", { method: "DELETE", body: JSON.stringify({ password, confirmationText: confirmation }) });
              await logout();
            });
          }} />
        <Action title="Cancel" disabled={busy} onPress={closeDeletion} />
      </View>
    </Dialog> : null}
  </SafetyScreen>;
}
