import { MaterialIcons, Text, View } from "../display/Primitives";
import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import api from "../services/api";
import { palette, styles } from "./SafetyUI";

export type Badges = { identityVerified?: boolean; responderVerified?: boolean };
export type Verification = Badges & { status: string; ready: boolean; cloudScan: boolean };
export type Fields = Record<string, boolean>;

export function ConfirmedStatus({ label, document = false }: { label: string; document?: boolean }) {
  return <View accessible accessibilityLabel={label} accessibilityLiveRegion="polite"
    style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 }}>
    <MaterialIcons name={document ? "verified" : "check-circle"} size={18} color={palette.verified} />
    <Text copy style={[styles.label, { color: palette.verified, flexShrink: 1 }]}>{label}</Text>
  </View>;
}

export function VerificationBadges({ identityVerified, responderVerified, professionalOnly }: Badges & { professionalOnly?: boolean }) {
  return <View style={styles.row}>
    {identityVerified && <ConfirmedStatus label="NID checked" document />}
    {responderVerified && <ConfirmedStatus label="Staff document checked" document />}
    {!professionalOnly && !identityVerified && <Text copy style={styles.body}>NID unchecked</Text>}
  </View>;
}

export function FieldResults({ fields }: { fields: Fields }) {
  return <View style={{ gap: 5 }}>
    <Text copy style={styles.label}>Document comparison</Text>
    {Object.entries(fields).map(([name, found]) => <Text copy key={name} style={styles.body}>
      {name} · {found ? "Likely match" : "Check manually"}
    </Text>)}
    <Text copy style={styles.body}>Confirm each detail against the original document before approving.</Text>
  </View>;
}

type Member = { fullName: string; service: string; verified: boolean };

export function AssignedTeam({ alertId }: { alertId: string }) {
  const [team, setTeam] = useState<Member[]>([]);
  useFocusEffect(useCallback(() => {
    let active = true;
    const update = async () => {
      const members = await api.request<Member[]>("/sos/alerts/" + alertId + "/team").catch(() => []);
      if (active) setTeam(members);
    };
    setTeam([]);
    void update();
    const timer = setInterval(update, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [alertId]));
  return <>{team.map((member, index) => <View key={index} style={styles.row}>
    <Text style={styles.label}>{member.fullName} ({member.service.toLowerCase()})</Text>
    {member.verified ? <VerificationBadges responderVerified professionalOnly /> :
      <Text copy style={styles.body}>Credential verification unavailable</Text>}
  </View>)}</>;
}
