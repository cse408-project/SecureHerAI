import { Text, View } from "../display/Primitives";
import { useState } from "react";
import { Action, Dialog, styles } from "./SafetyUI";

export default function CancelSos({ disabled, onConfirm }: { disabled?: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <Action title="Cancel SOS" variant="destructive" disabled={disabled} onPress={() => setOpen(true)} />
    <Dialog visible={open} title="Cancel this SOS?" onClose={close}>
      <Text copy style={styles.body}>This ends your active alert. Messages already sent to your contacts cannot be recalled.</Text>
      <View style={styles.row}>
        <Action title="Keep SOS active" primary onPress={close} />
        <Action title="End SOS" variant="destructive" disabled={disabled} onPress={() => { close(); onConfirm(); }} />
      </View>
    </Dialog>
  </>;
}
