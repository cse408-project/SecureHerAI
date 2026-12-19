import { SearchField } from "../../components/PageControlBar";
import { Text, View } from "../../display/Primitives";
import { demo } from "../../services/demo";
import { useCallback, useState } from "react";
import { Linking } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import api from "../../services/api";
import { Action, EmptyState, Field, IconTile, PageTitle, Panel, SafetyScreen, SafetySwitch, styles, useDesktopWeb } from "../../components/SafetyUI";
import { useAlert } from "../../context/AlertContext";
import { useAuth } from "../../context/AuthContext";
import { offlineTrustedContacts, syncTrustedContacts } from "../../services/deviceSos";

type Contact = {
  contactId: string;
  name: string;
  phone: string;
  email?: string;
  relationship: string;
  shareLocation?: boolean;
  smsEnabled?: boolean;
};
const blank = { contactId: "", name: "", phone: "", email: "", relationship: "", shareLocation: false, smsEnabled: true };

export default function Contacts() {
  const desktop = useDesktopWeb();
  const { fromSetup } = useLocalSearchParams<{ fromSetup?: string }>();
  const { user } = useAuth();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const digits = needle.replace(/[\s()+-]/g, "");
  const matches = contacts.filter(item => !needle ||
    [item.name, item.email, item.relationship].some(value => value?.toLowerCase().includes(needle)) ||
    (digits && item.phone?.replace(/\D/g, "").includes(digits)));
  const [draft, setDraft] = useState<Contact | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { showConfirmAlert } = useAlert();

  const load = useCallback(async () => {
    try {
      const result = await api.getTrustedContacts();
      if (!result.success) throw new Error(result.error);
      setContacts(result.data.contacts ?? []);
      setError("");
    } catch (cause) {
      const offline = await offlineTrustedContacts().catch(() => null);
      if (offline) {
        setContacts(offline);
        setNotice("Showing the contacts saved on this phone.");
      } else setError(cause instanceof Error ? cause.message : "Contacts could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function save() {
    if (!draft || busy) return;
    const enteredPhone = draft.phone.trim().replace(/[\s()-]/g, "");
    const phone = /^01\d{9}$/.test(enteredPhone) ? "+88" + enteredPhone : enteredPhone;
    if (!/^\+[1-9]\d{8,14}$/.test(phone)) {
      setError("Enter a Bangladeshi mobile number or a phone number with its country code.");
      return;
    }
    const email = draft.email?.trim() || undefined;
    const contact = { name: draft.name.trim(), phone, relationship: draft.relationship.trim(),
      email, shareLocation: Boolean(draft.shareLocation), smsEnabled: draft.smsEnabled !== false };
    setBusy(true);
    try {
      const response = draft.contactId ? await api.updateTrustedContact(draft.contactId, contact) : await api.addTrustedContact(contact);
      if (!response.success) throw new Error(response.error);
      setDraft(null);
      await load();
      if (user) void syncTrustedContacts(user).catch(() => {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Contact could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return <SafetyScreen>
    <PageTitle title="Trusted contacts" description="Choose who can receive SOS emails and texts."
      action={!draft ? <Action title="Add contact" icon="person-add" primary onPress={() => setDraft(blank)} /> : undefined} />
    {fromSetup === "1" && !draft && <View style={styles.row}>
      <Action title="Back to setup" icon="arrow-back" onPress={() => {
        router.setParams({ fromSetup: undefined });
        router.navigate("/(tabs)");
      }} />
    </View>}
    {error ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
    {notice ? <Text copy accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
    <View style={{ flexDirection: desktop ? "row-reverse" : "column", alignItems: desktop ? "flex-start" : "stretch", gap: 16 }}>
    {draft ? <Panel style={desktop ? { width: 360 } : undefined}>
      <Text copy style={styles.heading}>{draft.contactId ? "Edit contact" : "Add contact"}</Text>
      {([["name", "Name"], ["relationship", "Relationship"], ["phone", "Phone number"], ["email", "Email (optional)"]] as const)
        .map(([key, label]) => <Field key={key} label={label} value={draft[key] ?? ""}
            keyboardType={key === "phone" ? "phone-pad" : key === "email" ? "email-address" : "default"}
            autoCapitalize={key === "email" ? "none" : "sentences"} onChangeText={(text) => setDraft({ ...draft, [key]: text })} />)}
      <View style={styles.row}>
        <SafetySwitch accessibilityLabel="Include SOS location in messages" value={Boolean(draft.shareLocation)}
          disabled={busy}
          onValueChange={(shareLocation) => setDraft({ ...draft, shareLocation })} />
        <Text copy style={[styles.body, { flex: 1 }]}>Include SOS location in messages</Text>
      </View>
      {draft.shareLocation && <Text copy style={styles.body}>Anyone with the SMS or email can open its map link, even after the SOS ends. Live updates require email verification.</Text>}
      <View style={styles.row}>
        <SafetySwitch accessibilityLabel="Send automatic SOS texts" value={draft.smsEnabled !== false}
          disabled={busy} onValueChange={(smsEnabled) => setDraft({ ...draft, smsEnabled })} />
        <Text copy style={[styles.body, { flex: 1 }]}>Text this contact when automatic SOS texts are enabled</Text>
      </View>
      <View style={styles.row}>
        <Action title="Cancel" disabled={busy} onPress={() => setDraft(null)} />
        <Action loading={Boolean(busy)} title={busy ? "Saving..." : "Save contact"} primary onPress={() => { void save(); }}
          disabled={busy || !draft.name.trim() || !draft.phone.trim() || !draft.relationship.trim()} />
      </View>
    </Panel> : null}
    <View style={{ flex: desktop ? 1 : undefined, gap: 12, minWidth: 0 }}>
    {loading ? <Text copy style={styles.body}>Loading contacts...</Text> : !contacts.length && !error && !draft ?
      <EmptyState icon="people-outline" title="No trusted contacts yet"
        message="Add someone you trust to receive SOS updates. You can choose how to contact each person." /> : null}
    {contacts.length > 0 && <SearchField value={query} onChange={setQuery} placeholder="Search contacts" />}
    {contacts.length > 0 && !matches.length && <Text copy style={styles.body}>No matching contacts.</Text>}
    {matches.map((contact) => <Panel key={contact.contactId}>
      <View style={styles.row}><IconTile icon="person-outline" /><View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.heading}>{contact.name}</Text>
        <Text style={styles.body}>{contact.relationship} · {contact.phone}</Text>
        {contact.email ? <Text style={styles.body}>{contact.email}</Text> : null}
        <Text copy style={styles.body}>{contact.shareLocation ? "SOS location sharing on" : "SOS location sharing off"}</Text>
      </View></View>
      <View style={styles.row}>
        <Action disabled={demo} title="Call" icon="call" onPress={() => { void Linking.openURL(`tel:${contact.phone}`).catch(() => setError("Calling is unavailable on this device.")); }} />
        <Action disabled={demo} title="Text" icon="sms" onPress={() => { void Linking.openURL(`sms:${contact.phone}`).catch(() => setError("Texting is unavailable on this device.")); }} />
        <Action title="Edit" onPress={() => setDraft(contact)} />
        <Action title="Remove" onPress={() => showConfirmAlert("Remove contact", `Remove ${contact.name} from trusted contacts?`,
          () => {
            void api.deleteTrustedContact(contact.contactId).then((result) => {
              if (!result.success) throw new Error(result.error);
              if (user) void syncTrustedContacts(user).catch(() => {});
              return load();
            }).catch((cause) => setError(cause.message));
          }, undefined, "error")} />
      </View>
    </Panel>)}
    </View>
    </View>
  </SafetyScreen>;
}
