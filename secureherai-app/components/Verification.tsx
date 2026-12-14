import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import api from "../services/api";
import { Action, palette, styles } from "./SafetyUI";

export type Badges = { identityVerified?: boolean; responderVerified?: boolean };
export type Verification = Badges & { status: string; ready: boolean; cloudScan: boolean };
export type Fields = Record<string, boolean>;

export function VerificationBadges({ identityVerified, responderVerified, professionalOnly }: Badges & { professionalOnly?: boolean }) {
  return <View style={styles.row}>
    {[identityVerified && "NID checked", responderVerified && "Staff document checked"].map(label => label ?
      <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <MaterialIcons name="verified" size={18} color={palette.verified} />
        <Text style={[styles.label, { color: palette.verified }]}>{label}</Text>
      </View> : null)}
    {!professionalOnly && !identityVerified && <Text style={styles.body}>NID unchecked</Text>}
  </View>;
}

export function VerificationLink({ admin }: { admin: boolean }) {
  const [data, setData] = useState<Verification>();
  useFocusEffect(useCallback(() => {
    let active = true;
    setData(undefined);
    void api.request<Verification>("/user/verification").then(value => {
      if (active) setData(value);
    }).catch(() => {});
    return () => { active = false; };
  }, []));
  return <>
    {data && <VerificationBadges {...data} />}
    <View style={styles.row}>
      <Action title={data?.status === "PENDING" ? "Identity review pending" : "Identity verification"}
        icon="verified-user" onPress={() => router.push("/verification")} />
      {admin && <Action title="Review identities" icon="assignment" onPress={() => router.push({ pathname: "/verification", params: { review: "1" } })} />}
    </View>
  </>;
}

export function FieldResults({ fields }: { fields: Fields }) {
  return <View style={{ gap: 5 }}>
    <Text style={styles.label}>Document comparison</Text>
    {Object.entries(fields).map(([name, found]) => <Text key={name} style={styles.body}>
      {name} · {found ? "Matches" : "Check manually"}
    </Text>)}
    <Text style={styles.body}>Compare the original document with each saved field. Request a new copy if any details differ.</Text>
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
      <Text style={styles.body}>Credential verification unavailable</Text>}
  </View>)}</>;
}
