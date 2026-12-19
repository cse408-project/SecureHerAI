import EvidenceCapture from "./EvidenceCapture";
import { Text, View } from "../display/Primitives";
import { Action, Field, styles } from "./SafetyUI";
import type { Verification } from "./Verification";
import media, { mediaForm, type MediaAsset } from "../services/media";
import api, { ApiRequestError } from "../services/api";

export type Details = {
  bloodGroup?: string; allergies?: string; medicalNotes?: string;
  nidAvailable?: boolean; nidSuffix?: string; cloudScan?: boolean; localScan?: boolean;
};

export type DetailsDraft = Details & {
  number: string; remove?: boolean; card?: MediaAsset; unmatched?: boolean;
  message?: string; withdraw?: boolean;
};

export function nidDigits(number: string) {
  return number.replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6)).replace(/[ -]/g, "");
}

export function validateDetails(details: DetailsDraft, birth: string) {
  const digits = nidDigits(details.number);
  if (digits && !/^(?:[0-9]{10}|[0-9]{13}|[0-9]{17})$/.test(digits)) return "Use 10, 13 or 17 digits for your national ID.";
  if (!details.card || details.remove) return;
  if (!birth) return "Add your date of birth under Personal to request verification.";
  if (!digits && !details.nidSuffix) return "Enter your national ID number before requesting verification.";
}

export async function saveDetails(details: DetailsDraft, manual = false) {
  const { bloodGroup, allergies, medicalNotes, number, remove, card, cloudScan, withdraw } = details;
  await api.request("/user/emergency-profile", { method: "PUT", body: JSON.stringify({
    bloodGroup, allergies, medicalNotes, nid: nidDigits(number) || undefined, removeNid: remove,
  }) });
  if (withdraw) await api.request("/user/verification", { method: "DELETE" });
  if (card && !remove) {
    const body = await mediaForm(card);
    if (manual) {
      await api.request("/user/verification", { method: "POST", body, timeoutMs: 45000 });
    } else {
      if (cloudScan) body.append("consent", "true");
      const result = await api.request<{matched:boolean}>("/user/verification/check", { method: "POST", body, timeoutMs: 45000 });
      return result.matched;
    }
  }
  return true;
}

type Props = {
  details: DetailsDraft;
  update: (next: DetailsDraft) => void;
  busy: boolean;
};

export function MedicalFields({ details, update, busy }: Props) {
  return <>
    <Text copy style={styles.body}>Only share what you want assigned responders to see during an SOS.</Text>
    <Text copy style={styles.label}>Blood group (optional)</Text>
    <View style={styles.row}>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(group =>
      <Action key={group} title={group} selected={details.bloodGroup === group} disabled={busy}
        onPress={() => update({ ...details, bloodGroup: details.bloodGroup === group ? "" : group })} />)}</View>
    <Field label="Allergies" editable={!busy} maxLength={500} value={details.allergies ?? ""} onChangeText={allergies => update({ ...details, allergies })} />
    <Field label="Medical notes" editable={!busy} multiline maxLength={1000} value={details.medicalNotes ?? ""} onChangeText={medicalNotes => update({ ...details, medicalNotes })} />
  </>;
}

export function IdentityFields({ details, update, verification, busy, change }: Props & {
  verification?: Verification; change: (task: () => Promise<void>) => Promise<void>;
}) {
  const pending = verification?.status === "PENDING";
  const verified = verification?.identityVerified;
  const saved = details.nidSuffix;
  const canScan = details.localScan || details.cloudScan;
  const clearCard = { card: undefined, unmatched: false, message: "" };

  function choose(capture?: MediaAsset) {
    void change(async () => {
      const result = capture ? { success: true as const, assets: [capture] } : await media.pickImageFromGallery();
      if (!result.success) {
        if (!result.canceled) throw new Error("Could not open the photo.");
        return;
      }
      const card = result.assets[0];
      if (!card || (card.fileSize && card.fileSize > 6 * 1024 * 1024) ||
        (card.mimeType && !["image/png", "image/jpeg"].includes(card.mimeType))) {
        throw new Error("Choose a JPEG or PNG up to 6 MB.");
      }
      const next = { ...details, ...clearCard, card };
      if (!canScan || (saved && !details.number)) {
        update(next);
        return;
      }
      update({ ...next, message: "Reading your ID…" });
      try {
        const response = await api.request<{ nid: string }>("/user/emergency-profile/scan?consent=" + !!details.cloudScan,
          { method: "POST", body: await mediaForm(card), timeoutMs: 40000 });
        update({ ...next, number: response.nid, message: "Check each digit before saving." });
      } catch (cause) {
        update({ ...next, message: cause instanceof ApiRequestError && cause.status === 422
          ? "Couldn’t read the number. Check the photo or enter it yourself."
          : cause instanceof Error ? cause.message : "Could not upload the ID photo. Try again." });
      }
    });
  }

  if (!details.nidAvailable) return <Text copy style={styles.body}>National ID is currently unavailable.</Text>;
  return <>
    {saved ? <View style={styles.row}>
      <Text copy style={styles.label}>National ID  •••• {saved}</Text>
      <Action title={details.remove ? "Undo removal" : "Remove ID"} disabled={busy}
        onPress={() => update({ ...details, ...clearCard, remove: !details.remove, number: "", withdraw: false })} />
    </View> : null}
    {details.remove ? <Text copy style={styles.body}>Saving removes your ID and any verification.</Text> : <>
      <Field label={saved ? "New number (only to replace)" : "National ID number (optional)"} value={details.number}
        onChangeText={number => update({ ...details, number })} keyboardType="number-pad" autoComplete="off" editable={!busy} maxLength={24} />
      <Text copy style={styles.body}>Assigned responders can reveal this number during an active SOS.</Text>
      {pending || verified ? <>
        <Text copy style={styles.label}>{verified ? "NID checked" : "Review pending"}</Text>
        <Text copy style={styles.body}>Changing your name, birth date or ID resets verification.</Text>
        <Action title={details.withdraw ? "Undo" : verified ? "Remove verification" : "Withdraw request"} disabled={busy}
          onPress={() => update({ ...details, withdraw: !details.withdraw })} />
        {details.withdraw ? <Text copy style={styles.body}>Save to confirm. Your ID number will stay in your profile.</Text> : null}
      </> : <>
        {verification?.status === "DECLINED" || verification?.status === "REVOKED" || verification?.status === "EXPIRED" ?
          <Text copy style={styles.body}>Check your details and submit a new photo to try again.</Text> : null}
        {details.cloudScan && !details.card && <Text copy style={styles.body}>Choosing a photo lets Google Gemini read it for verification. You can also enter your number without a photo.</Text>}
        {details.card ? <View style={styles.row}>
          <Text copy style={styles.label}>ID photo selected</Text>
          <Action title="Remove photo" disabled={busy} onPress={() => update({ ...details, ...clearCard })} />
          {details.unmatched && <Action title="Try another photo" disabled={busy} onPress={() => choose()} />}
        </View> : <View style={styles.row}>
          <Action title={canScan && !saved ? "Scan ID" : "Add ID photo"} icon="document-scanner" disabled={busy} onPress={() => choose()} />
          <EvidenceCapture photoOnly disabled={busy} onKeep={choose} />
        </View>}
        {details.unmatched ? <Text copy style={styles.body} accessibilityLiveRegion="polite">Your profile is saved. We couldn&apos;t match the ID. Try another photo or send it to an administrator for up to seven days.</Text>
          : details.message ? <Text copy style={styles.body} accessibilityLiveRegion="polite">{details.message}</Text> : null}
        {!details.card && <Text copy style={styles.body}>To verify your ID, add a clear JPEG or PNG up to 6 MB.</Text>}
        {!verification ? <Text copy style={styles.body}>Review status unavailable. Reopen your profile to try again.</Text> : null}
      </>}
    </>}
  </>;
}
