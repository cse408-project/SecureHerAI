import { useDisplay } from "../../display/Preferences";
import { Text, View } from "../../display/Primitives";
import { AccountRole } from "../../components/AccountRole";
import { ConfirmedStatus, VerificationBadges, type Verification } from "../../components/Verification";
import { IdentityFields, MedicalFields, saveDetails, validateDetails, type Details, type DetailsDraft } from "../../components/ProfileDetails";
import SafetySetup from "../../components/SafetySetup";
import { useCallback, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Action, Dialog, Field, IconTile, PageTitle, Panel, SafetyScreen, Preference, styles, useDesktopWeb } from "../../components/SafetyUI";
import DatePicker from "../../components/DatePicker";
import WorkplaceFields, { hasWorkPoint, serviceFor, services, type Workplace } from "../../components/Workplace";
import MediaImage from "../../components/MediaImage";
import { useAlert } from "../../context/AlertContext";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import media from "../../services/media";
import { useNotifications } from "../../context/NotificationContext";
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
type Coverage = { responders: number; generated: number; radiusKm: number; sameService: number };
type PreferenceKey = "emailAlerts" | "smsAlerts" | "pushNotifications";
type Draft = {
  fullName: string; phoneNumber: string; dateOfBirth: string; profilePicture: string;
  status?: string;
  occupation: string; workplace: Workplace;
};
const preferenceLabels = [
  ["emailAlerts", "Email trusted contacts during SOS"],
  ["smsAlerts", "Text trusted contacts during SOS"],
  ["pushNotifications", "Push notifications"],
] as const;
const applicationLabels = {
  PENDING: "Application under review",
  APPROVED: "Application approved",
  DECLINED: "Application declined",
  CHANGES_NEEDED: "Changes requested",
  REVOKED: "Responder access revoked",
};
type ApplicationStatus = keyof typeof applicationLabels;
const deletionPhrase = "DELETE MY ACCOUNT";

export default function SettingsScreen() {
  const desktop = useDesktopWeb();
  const { user, logout, checkAuthState, firebaseEnabled, initiateGoogleLogin } = useAuth();
  const { showConfirmAlert } = useAlert();
  const { backgroundReady, enableBackgroundNotifications, confirmPushRegistration } = useNotifications();
  const [application, setApplication] = useState<ApplicationStatus>();
  const [googleCheckFailed, setGoogleCheckFailed] = useState(false);
  const [profile, setProfile] = useState<Profile>();
  const [preferences, setPreferences] = useState<Preferences>();
  const [nearby, setNearby] = useState<NearbyPreferences>();
  const { t } = useDisplay();
  const { edit, fromSetup } = useLocalSearchParams<{ edit?: string; fromSetup?: string }>();
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [section, setSection] = useState<"Personal" | "Medical" | "National ID">("Personal");
  const [details, setDetails] = useState<DetailsDraft>();
  const openedDetails = useRef(false);
  const selectSection = useCallback((value: typeof section) => {
    if (value !== "Personal") openedDetails.current = true;
    setSection(value);
  }, []);
  const [verification, setVerification] = useState<Verification>();
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [coverage, setCoverage] = useState<Coverage>();
  const suggestApplying = coverage && (coverage.responders < 3 || coverage.sameService === 0);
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
  const editRequest = useRef(0);

  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    const current = () => version === loadVersion.current;
    setGoogleCheckFailed(false);
    const [profileResult, settingsResult] = await Promise.allSettled([
      api.request<{ data: Profile }>("/user/profile"),
      api.request<{ settings: Preferences }>("/settings"),
    ]);
    if (!current()) return;
    const data = profileResult.status === "fulfilled" ? profileResult.value.data : undefined;
    setProfile(data);
    setPreferences(settingsResult.status === "fulfilled" ? settingsResult.value.settings : undefined);
    if (data && data.googleLinked == null && firebaseEnabled) {
      void api.request<{ googleLinked: boolean }>("/auth/firebase/google-status").then(({ googleLinked }) => {
        if (!current()) return;
        if (typeof googleLinked !== "boolean") return setGoogleCheckFailed(true);
        setProfile(previous => previous && previous.userId === data.userId && previous.googleLinked == null
          ? { ...previous, googleLinked } : previous);
      }).catch(() => { if (current()) setGoogleCheckFailed(true); });
    }
    function update<T>(request: Promise<T>, apply: (value: T | undefined) => void) {
      void request.catch(() => undefined).then(value => { if (current()) apply(value); });
    }
    update(api.request<Verification>("/user/verification"), setVerification);
    update(api.request<NearbyPreferences>("/nearby/preferences"), setNearby);
    update(directSmsSetup(), setSim);
    update(androidSmsRelayStatus(), setSmsRelay);
    setCoverage(undefined);
    if (data?.role === "USER" && (data.suggestedService || serviceFor(data.occupation)) && hasWorkPoint(data)) {
      update(api.request<Coverage>("/responder-application/coverage"), setCoverage);
    }
    if (data?.role === "USER" || data?.role === "RESPONDER") {
      update(api.request<{ status: ApplicationStatus } | undefined>("/responder-application"),
        result => setApplication(result?.status));
    } else setApplication(undefined);
    setError(profileResult.status === "rejected" || settingsResult.status === "rejected" ? "Some settings could not be loaded." : "");
  }, [firebaseEnabled]);

  useFocusEffect(useCallback(() => {
    void load();
    const subscription = Platform.OS === "android" ? AppState.addEventListener("change", state => {
      if (state === "active") void directSmsSetup().then(setSim).catch(() => {});
    }) : undefined;
    return () => {
      loadVersion.current++;
      subscription?.remove();
      editRequest.current++;
      setDeliveryOpen(false);
      setDraft(undefined);
      setDetails(undefined);
      setPhoto("");
    };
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

  const editProfile = useCallback(() => {
    if (!profile) return;
    setError("");
    setNotice("");
    setPhoto("");
    setSection("Personal");
    openedDetails.current = false;
    setDetails(undefined);
    const request = ++editRequest.current;
    void api.request<Details>("/user/emergency-profile").then(data => {
      if (editRequest.current === request) setDetails({ ...data, number: "" });
    }).catch(() => {
      if (editRequest.current === request) setError("Medical and ID details are unavailable. Reopen your profile to retry.");
    });
    setDraft({
      fullName: profile.fullName, phoneNumber: profile.phoneNumber ?? "", dateOfBirth: profile.dateOfBirth ?? "",
      profilePicture: profile.profilePicture ?? "",
      status: profile.responderInfo?.status,
      occupation: profile.occupation ?? "",
      workplace: { workAddress: profile.workAddress, workLatitude: profile.workLatitude, workLongitude: profile.workLongitude },
    });
  }, [profile]);

  useFocusEffect(useCallback(() => {
    if (!edit || !profile || draft) return;
    if (edit === "phrase" && !preferences) return;
    router.setParams({ edit: undefined });
    if (edit === "phrase") setNewPhrase(preferences!.sosKeyword);
    else if (edit === "delivery") setDeliveryOpen(true);
    else if (["profile", "medical", "nid"].includes(edit)) {
      editProfile();
      if (edit !== "profile") selectSection(edit === "medical" ? "Medical" : "National ID");
    }
  }, [edit, profile, draft, editProfile, preferences, selectSection]));

  function pickPhoto(camera: boolean) {
    void change(async () => {
      const result = await (camera ? media.takePhotoWithCamera() : media.pickImageFromGallery());
      if (result.success && result.assets[0]) setPhoto(result.assets[0].uri);
      else if (!result.success && !result.canceled) throw new Error(result.error ?? "Could not select a photo.");
    });
  }

  function saveProfile() {
    if (!draft || !draft.fullName.trim()) return;
    const { workplace, occupation, ...personal } = draft;
    const workAddress = workplace.workAddress?.trim() ?? "";
    if (profile?.role !== "RESPONDER" && Boolean(workAddress) !== hasWorkPoint(workplace)) {
      setSection("Personal");
      setError("Enter the work address and choose its pin, or clear the workplace.");
      return;
    }
    const invalid = details && validateDetails(details, draft.dateOfBirth);
    if (invalid) {
      setError(invalid);
      setSection("National ID");
      return;
    }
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
      const personalChanged = draft.fullName.trim() !== profile?.fullName || phoneNumber !== (profile?.phoneNumber ?? "") ||
        draft.dateOfBirth !== (profile?.dateOfBirth ?? "") || reference !== (profile?.profilePicture ?? "") ||
        draft.status !== profile?.responderInfo?.status || occupation.trim() !== (profile?.occupation ?? "") ||
        workAddress !== (profile?.workAddress ?? "") || workplace.workLatitude !== profile?.workLatitude ||
        workplace.workLongitude !== profile?.workLongitude;
      if (personalChanged) {
        await api.request("/user/profile", { method: "PUT", body: JSON.stringify({
          ...personal, occupation: occupation.trim(),
          ...(profile?.role === "RESPONDER" ? {} : workAddress ? { ...workplace, workAddress } : { clearWorkplace: true }),
          fullName: draft.fullName.trim(), phoneNumber: phoneNumber || undefined,
          clearPhoneNumber: !phoneNumber && Boolean(profile?.phoneNumber),
          dateOfBirth: draft.dateOfBirth || undefined, profilePicture: reference,
        }) });
      }
      if (details && openedDetails.current) {
        try {
          await saveDetails(details);
        } catch {
          await load();
          setError((personalChanged ? "Personal details saved. " : "") + "Could not confirm medical or ID changes. Check your profile before retrying.");
          return;
        }
      }
      editRequest.current++;
      setDraft(undefined);
      setDetails(undefined);
      setPhoto("");
      setRevision(previous => previous + 1);
      if (personalChanged) await checkAuthState();
      await load();
      setNotice(details?.review ? "Profile saved. Verification submitted." : "Profile saved.");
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
      setRevision(value => value + 1);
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
      setRevision(value => value + 1);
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
  const dialogError = error ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null;
  const closeProfile = () => { if (!isBusy.current) { editRequest.current++; setDraft(undefined); setDetails(undefined); setPhoto(""); setError(""); } };
  const closeDeletion = () => { if (!isBusy.current) { setDeleting(false); setError(""); } };
  const closePhrase = () => { if (!isBusy.current) { setNewPhrase(undefined); setError(""); } };

  const deliveryControls = <>
          {preferences ? preferenceLabels.map(([key, label]) => <Preference key={key} label={label}
            value={preferences[key]} disabled={busy} onValueChange={value => updatePreference(key, value)} />) : <Text copy style={styles.body}>{error ? "Preferences unavailable." : "Loading notification preferences..."}</Text>}
          {preferences?.smsAlerts && <>
            <Text copy style={styles.body}>Add Bangladeshi mobile numbers in Trusted contacts and enable automatic texts for each recipient.</Text>
            {Platform.OS === "android" && <Text copy style={styles.body}>Offline texts use this phone’s SMS SIM. Cellular SMS service and any required carrier credit still apply.</Text>}
            {sim?.supported && sim.simReady && sim.savedRecipients !== null && (sim.savedRecipients === 0
              ? <Text copy style={styles.body}>No recipients are saved for offline texts. Enable at least one trusted contact.</Text>
              : <ConfirmedStatus label={`Offline texts · ${sim.savedRecipients} ${sim.savedRecipients === 1 ? "number saved" : "numbers saved"} on this phone`} />)}
            {sim?.supported && sim.simReady && sim.savedRecipients === null && <Text copy style={styles.body}>
              Sync contacts while online before relying on offline texts.
            </Text>}
            {!sim?.supported && !smsRelay?.phone &&
              <Text copy style={styles.body}>Link a phone with a default SMS SIM in the Android app to send automatic texts.</Text>}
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
                  setRevision(value => value + 1);
                  setNotice(updated.savedRecipients === null ? "The offline contact list could not be synced. Try again online." :
                    "Offline contacts synced.");
                }); }} />}
            </View>
          </>}
          {preferences?.smsAlerts && smsRelay && !smsRelay.available && !smsRelay.phone &&
            <Text copy style={styles.body}>Texting from other devices is currently unavailable.</Text>}
          {!!((smsRelay?.available || smsRelay?.phone)) && <View style={{ gap: 8 }}>
            <Text copy style={styles.label}>Automatic Android texts</Text>
            {smsRelay.phone && smsRelay.available ? <ConfirmedStatus label={`${smsRelay.phone} linked${smsRelay.thisPhone ? " (this phone)" : ""}`} />
              : <Text copy style={styles.body}>{smsRelay.phone ? `${smsRelay.phone} is linked.` :
                "Link an Android phone in its SecureHerAI settings to send SOS texts for web and Android."}</Text>}
            {!!(smsRelay.phone && !smsRelay.available) && <Text copy style={styles.body}>Linked SMS delivery is currently unavailable.</Text>}
            <View style={styles.row}>
              {smsRelay.available && !smsRelay.thisPhone && sim?.supported && <Action
                title={smsRelay.phone ? "Replace with this phone" : "Link this phone"} icon="link"
                disabled={busy || !preferences?.smsAlerts || !sim.simReady || !sim.savedRecipients} onPress={() => {
                  void change(async () => {
                    const linked = await pairAndroidSmsRelay(confirmPushRegistration);
                    setSmsRelay(linked);
                    setRevision(value => value + 1);
                    if (!linked.thisPhone || !linked.available) throw new Error("Couldn’t confirm this phone is ready for SOS texts.");
                  });
                }} />}
              {!!(smsRelay.phone) && <Action title="Unlink phone" icon="link-off" disabled={busy} onPress={() => {
                void change(async () => {
                  await unlinkAndroidSmsRelay();
                  setSmsRelay(await androidSmsRelayStatus());
                  setNotice("Phone unlinked.");
                  setRevision(value => value + 1);
                });
              }} />}
            </View>
          </View>}
          {preferences?.pushNotifications && (backgroundReady
            ? <ConfirmedStatus label="This device is registered for notifications" />
            : <View style={styles.row}><Action title="Enable background notifications" icon="notifications-active" disabled={busy} onPress={() => {
              void change(async () => {
                if (!await enableBackgroundNotifications()) setNotice("Background notifications are unavailable or permission was declined.");
              });
            }} /></View>)}
  </>;

  return <SafetyScreen>
    <PageTitle title="Settings" description="Manage your profile, notifications and account."
      action={fromSetup === "1" ? <Action title="Back to setup" icon="arrow-back" onPress={() => {
        router.setParams({ fromSetup: undefined });
        router.navigate("/(tabs)");
      }} /> : undefined} />
    {deliveryOpen && <Dialog visible title="Notifications and texts" onClose={() => !busy && setDeliveryOpen(false)}>
      {deliveryControls}
      {dialogError}
      {!!notice && <Text copy style={styles.body} accessibilityLiveRegion="polite">{notice}</Text>}
      <Action title="Done" primary disabled={busy} onPress={() => setDeliveryOpen(false)} />
    </Dialog>}
    {!draft && !deleting && newPhrase === undefined ? dialogError : null}
    {notice ? <Text copy style={styles.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
    <View style={{ flexDirection: desktop ? "row" : "column", gap: 16, alignItems: desktop ? "flex-start" : "stretch" }}>
      <View style={{ flex: desktop ? 1 : undefined, minWidth: 0, gap: 16 }}>
        <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Profile</Text>
          {profile ? <>
            <View style={styles.row}>
              {profile.profilePicture ? <MediaImage source={{ uri: profile.profilePicture }} style={{ width: 55, height: 55, borderRadius: 10 }} />
                : <IconTile icon="person-outline" />}
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.label}>{profile.fullName}</Text>
                <Text selectable style={styles.body}>{profile.email}</Text>
              </View>
            </View>
            {!profile.profilePicture && <View style={styles.row}>
              <Text copy style={[styles.body, { flex: 1, minWidth: 170 }]}>A clear, recent photo helps assigned responders recognize you during an SOS.</Text>
              <Action title="Add photo" icon="add-a-photo" disabled={busy} onPress={editProfile} />
            </View>}
            <View style={styles.row}>
              <AccountRole role={profile.role} />
              {profile.emailVerified && <ConfirmedStatus label="Email verified" />}
            </View>
            {profile.role === "ADMIN" && <View style={styles.row}>
              <Action title="Admin dashboard" primary icon="admin-panel-settings" onPress={() => router.push("/admin")} />
            </View>}
            {verification?.identityVerified || verification?.responderVerified ? <VerificationBadges {...verification} professionalOnly={!verification.identityVerified} /> : null}
            {verification?.status === "PENDING" ? <Text copy style={styles.body}>National ID review pending</Text> : null}
            {verification && ["DECLINED", "REVOKED", "EXPIRED"].includes(verification.status) &&
              <Text copy style={styles.body}>National ID review {verification.status.toLowerCase()}. Open Edit profile to review your details.</Text>}
            {profile.occupation ? <Text style={styles.body}>{t("Occupation ·")} {profile.occupation}</Text> : null}
            {(profile.responderInfo?.address || profile.workAddress) ?
              <Text style={styles.body}>{t("Workplace ·")} {profile.responderInfo?.address || profile.workAddress}</Text> : null}
            {profile.phoneNumber ? <Text style={styles.body}>{t("Phone ·")} {profile.phoneNumber}</Text> : null}
            {profile.dateOfBirth ? <Text style={styles.body}>{t("Date of birth ·")} {profile.dateOfBirth}</Text> : null}
            {profile.responderInfo ? <Text style={styles.body}>{t("Responder status ·")} {profile.responderInfo.status.toLowerCase().replaceAll("_", " ")}</Text> : null}
            <View style={styles.row}>
              <Action title="Edit profile" primary icon="edit" disabled={busy} onPress={editProfile} />
              <Action title="Saved places" icon="home" onPress={() => router.push("/places/manage")} />
            </View>
          </> : <Text copy style={styles.body}>{error ? "Profile unavailable." : "Loading profile..."}</Text>}
        </Panel>
        <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Account</Text>
          {profile?.googleLinked ? <ConfirmedStatus label="Google account linked" />
            : firebaseEnabled && profile ? <View style={styles.row}>
              {profile.googleLinked === false ? <Action title="Link Google account" icon="link" disabled={busy} onPress={() => {
                void change(async () => {
                  if (!await initiateGoogleLogin(true)) return;
                  setProfile(previous => previous?.userId === profile.userId ? { ...previous, googleLinked: true } : previous);
                });
              }} /> : googleCheckFailed ? <>
                <Text copy style={styles.body}>Couldn’t check your Google account.</Text>
                <Action title="Retry Google status" icon="refresh" disabled={busy} onPress={() => void load()} />
              </> : <Text copy style={styles.body}>Checking Google account…</Text>}
            </View> : null}
          <View style={styles.row}>
            <Action title="Sign out" icon="logout" disabled={busy} onPress={() =>
              showConfirmAlert("Sign out", "Sign out of SecureHerAI?", () => { void change(logout); })} />
            <Action title="Delete account" icon="delete-outline" variant="destructive" disabled={busy || !profile} onPress={() => {
              setPassword(""); setConfirmation(""); setError(""); setDeleting(true);
            }} />
          </View>
        </Panel>
        <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Responder access</Text>
          <Text copy style={styles.body}>{user?.role === "ADMIN" ? "Verify staff applications before granting access to SOS invitations."
            : user?.role === "RESPONDER" ? "Open the responder inbox to set your duty status and manage response requests."
            : application ? applicationLabels[application] : "Police, medical, fire, security, and other response staff can apply using their work credentials."}</Text>
          {user?.role === "USER" && !application && coverage && <Text copy style={styles.body}>
            {coverage.responders} mapped {coverage.responders === 1 ? "responder" : "responders"} within {coverage.radiusKm} km of work{coverage.generated ? ` (including ${coverage.generated} generated)` : ""}.
            {profile?.suggestedService && coverage.sameService != null ? ` ${services[profile.suggestedService]} · ${coverage.sameService}.` : ""}
            {suggestApplying ? " If you have a staff credential, consider applying to help cover this area." : ""}
          </Text>}
          {user?.role === "RESPONDER" && !!application && application !== "APPROVED" &&
            <Text copy style={styles.body}>Profile update · {applicationLabels[application]}</Text>}
          <View style={styles.row}>
            {user?.role === "RESPONDER" && <Action title="Responder details" icon="edit" onPress={() => router.push("/responder-access")} />}
            <Action title={user?.role === "ADMIN" ? "Review responder applications"
            : user?.role === "RESPONDER" ? "Open responder inbox" : application ? "View application" : suggestApplying ? "Apply as a responder" : "Apply or check status"} icon="badge"
            onPress={() => router.push(user?.role === "RESPONDER" ? { pathname: "/(tabs)/sos", params: { view: "response" } } : "/responder-access")} /></View>
        </Panel>
      </View>
      <View style={{ flex: desktop ? 1 : undefined, minWidth: 0, gap: 16 }}>
        <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Notification preferences</Text>
          {!deliveryOpen && deliveryControls}
        </Panel>
        {nearby?.available && <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Nearby safety</Text>
          {([
            ["shareArea", "Share an approximate area during SOS"],
            ["receiveNotices", "Receive nearby notices during a trip"],
          ] as const).map(([key, label]) => <Preference key={key} label={label}
            value={nearby[key]} disabled={busy} onValueChange={value => updateNearby(key, value)} />)}
          <Text copy style={styles.body}>People nearby can see an approximate area for a limited time. Only responders can accept the SOS.</Text>
        </Panel>}
        {preferences && profile ? <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Voice SOS</Text>
          <Text style={styles.body}>{t("Current phrase ·")} {preferences.sosKeyword}</Text>
          <View style={styles.row}><Action title="Edit SOS phrase" icon="mic-none" disabled={busy} onPress={() => {
            setError(""); setNewPhrase(preferences.sosKeyword);
          }} /></View>
        </Panel> : null}
      </View>
    </View>

    <SafetySetup summary key={revision} />
    {draft ? <Dialog visible title="Edit profile" onClose={closeProfile}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {(["Personal", "Medical", "National ID"] as const).map(name =>
          <Action key={name} title={name} style={{ flex: 1, paddingHorizontal: 3 }} disabled={busy || (name !== "Personal" && !details)} selected={name === section}
            onPress={() => selectSection(name)} />)}
      </View>
      {section !== "Personal" && !details && !error && <Text copy style={styles.body}>Loading profile details…</Text>}
      {section === "Personal" ? <>
        {photo || draft.profilePicture ? <MediaImage source={{ uri: photo || draft.profilePicture }} style={{ height: 115, borderRadius: 8 }} resizeMode="contain" /> :
          <Text copy style={styles.body}>Choose a recent photo that clearly shows your face. This is optional.</Text>}
        <View style={styles.row}>
          {photo || draft.profilePicture ? <Action title="Remove photo" disabled={busy} onPress={() => {
            setPhoto(""); setDraft({ ...draft, profilePicture: "" });
          }} /> : null}
          <Action title="Choose photo" icon="image" disabled={busy} onPress={() => pickPhoto(false)} />
          {Platform.OS !== "web" ? <Action title="Take photo" icon="photo-camera" disabled={busy} onPress={() => pickPhoto(true)} /> : null}
        </View>
        <Field label="Full name" value={draft.fullName} onChangeText={(fullName) => setDraft({ ...draft, fullName })} maxLength={100} editable={!busy} />
        <Field label="Phone number (optional)" value={draft.phoneNumber} onChangeText={(phoneNumber) => setDraft({ ...draft, phoneNumber })}
          keyboardType="phone-pad" maxLength={20} editable={!busy} />
        <DatePicker label="Date of birth (optional)" value={draft.dateOfBirth} onDateChange={(dateOfBirth) => {
          if (!busy) setDraft({ ...draft, dateOfBirth });
        }} />
        {verification?.identityVerified || verification?.status === "PENDING" ?
          <Text copy style={styles.body}>Changing your name or birth date resets ID verification.</Text> : null}
        <Field label="Occupation (optional)" value={draft.occupation} editable={!busy} maxLength={80}
          onChangeText={occupation => setDraft({ ...draft, occupation })} />
        {profile?.role === "USER" && <>
          <Text copy style={styles.body}>For local responder opportunities, choose your service and add your workplace.</Text>
          <View style={styles.row}>{(Object.keys(services) as (keyof typeof services)[]).filter(key => key !== "OTHER").map(key =>
            <Action key={key} title={services[key]} selected={serviceFor(draft.occupation) === key} disabled={busy}
              onPress={() => setDraft({ ...draft, occupation: services[key] })} />)}</View>
        </>}
        {profile?.role !== "RESPONDER" && <WorkplaceFields optional value={draft.workplace} busy={busy}
          onChange={workplace => setDraft({ ...draft, workplace })} />}
        {profile?.responderInfo ? <>
          <Text copy style={styles.heading}>Responder profile</Text>
          <View style={styles.row}>
            <Text style={styles.body}>{profile.responderInfo.responderType} · {profile.responderInfo.badgeNumber}</Text>
          </View>
          {profile.responderInfo.branchName ? <Text style={styles.body}>{profile.responderInfo.branchName}</Text> : null}
          <Text copy style={styles.body}>To change your station, work pin or documents, open Responder details in Settings.</Text>
          <Text copy style={styles.label}>Availability</Text>
          <View style={styles.row}>
            {([["AVAILABLE", "Available"], ["BUSY", "Busy"], ["OFF_DUTY", "Off duty"]] as const).map(([status, label]) =>
              <Action key={status} title={label} selected={draft.status === status} disabled={busy} onPress={() => setDraft({ ...draft, status })} />)}
          </View>
        </> : null}
      </> : details && (section === "Medical"
        ? <MedicalFields details={details} update={setDetails} busy={busy} />
        : <IdentityFields details={details} update={setDetails} verification={verification} busy={busy} change={change} />)}
      {dialogError}
      <View style={styles.row}>
        <Action title={busy ? "Please wait..." : details?.review ? "Save and request verification" : "Save profile"} primary disabled={busy || !draft.fullName.trim() || (section !== "Personal" && !details)} onPress={saveProfile} />
        <Action title="Cancel" disabled={busy} onPress={closeProfile} />
      </View>
    </Dialog> : null}

    {newPhrase !== undefined ? <Dialog visible title="Edit SOS phrase" onClose={closePhrase}>
      <Text copy style={styles.body}>Say this phrase after you start Voice SOS.</Text>
      <Field label="SOS phrase" value={newPhrase} onChangeText={setNewPhrase} autoCapitalize="none" editable={!busy} />
      {dialogError}
      <View style={styles.row}>
        <Action title={busy ? "Saving..." : "Save phrase"} primary disabled={busy || !newPhrase.trim()} onPress={savePhrase} />
        <Action title="Cancel" disabled={busy} onPress={closePhrase} />
      </View>
    </Dialog> : null}

    {deleting ? <Dialog visible title="Delete account" onClose={closeDeletion}>
      <Text copy style={styles.body}>This permanently removes your account and its data. Type {deletionPhrase} to confirm.</Text>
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
