import { Text, View } from "../display/Primitives";
import { useCallback, useState } from "react";
import { Platform } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { directSmsSetup } from "../services/deviceSos";
import { androidSmsRelayStatus } from "../services/androidSmsRelay";
import { Action, Panel, styles } from "./SafetyUI";

export default function SmsFallbackReminder({ owner }: { owner?: string }) {
  const [show, setShow] = useState(false);
  const key = owner ? `secureher.sms-setup-snooze.${owner}` : null;
  useFocusEffect(useCallback(() => {
    setShow(false);
    if (Platform.OS !== "android" || !key) return;
    let active = true;
    void (async () => {
      const [setup, snoozed] = await Promise.all([directSmsSetup(), SecureStore.getItemAsync(key)]);
      if (!setup.supported || (snoozed && Number(snoozed) > Date.now())) return;
      const needsLocalSetup = !setup.simReady || !setup.savedRecipients;
      const relay = needsLocalSetup ? null : await androidSmsRelayStatus().catch(() => null);
      if (active) setShow(needsLocalSetup || Boolean(relay?.available && !relay.phone));
    })().catch(() => {});
    return () => { active = false; };
  }, [key]));

  if (!show || !key) return null;
  return <Panel>
    <Text copy style={styles.heading}>Set up automatic SOS texts</Text>
    <Text copy style={styles.body}>Let this phone text trusted contacts automatically from your default SIM. Carrier charges may apply.</Text>
    <View style={styles.row}>
      <Action title="Set up SMS" icon="sms" onPress={() => router.push({ pathname: "/(tabs)/settings", params: { edit: "delivery" } })} />
      <Action title="Later" onPress={() => {
        setShow(false);
        void SecureStore.setItemAsync(key, String(Date.now() + 24 * 60 * 60 * 1000)).catch(() => {});
      }} />
    </View>
  </Panel>;
}
