import { useRefreshOnFocus } from "./useRefreshOnFocus";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import api from "../services/api";
import { Action, Panel, styles } from "./SafetyUI";

export type Setup = { homeId: string | null; homeName: string | null; hasContact: boolean; reviewed: boolean };

export default function SafetySetup({ onReview }: { onReview?: () => void }) {
  const [setup, setSetup] = useState<Setup>();
  const [failed, setFailed] = useState(false);
  const refresh = useRefreshOnFocus(useCallback(() => {
    let active = true;
    setFailed(false);
    void api.request<Setup>("/user/safety-setup").then(result => {
      if (active) setSetup(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []));

  if (failed) return <View style={styles.row}>
    <Text style={styles.body}>Safety setup unavailable.</Text>
    <Action title="Retry setup" onPress={refresh} />
  </View>;
  if (!setup) return null;
  const completed = [setup.homeId, setup.hasContact, setup.reviewed].filter(Boolean).length;
  if (completed === 3) return null;
  return <Panel>
    <Text style={styles.heading}>Finish safety setup · {completed} of 3</Text>
    <Text style={styles.body}>Choose Home, add a trusted contact and review your details. During an SOS, assigned responders can see your profile, contacts and saved places.</Text>
    <View style={styles.row}>
      {!setup.homeId && <Action title="Choose Home" icon="home" onPress={() => router.push("/places/manage")} />}
      {!setup.hasContact && <Action title="Add trusted contact" icon="person-add" onPress={() => router.push("/(tabs)/contacts")} />}
      {!setup.reviewed && <Action title="Review profile" icon="person" onPress={onReview ?? (() => router.push({ pathname: "/(tabs)/settings", params: { edit: "profile" } }))} />}
    </View>
  </Panel>;
}
