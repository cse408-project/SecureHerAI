import { Text, View } from "../display/Primitives";
import { Action, Dialog, IconTile, styles, type SafetyIcon } from "./SafetyUI";

interface CustomAlertProps {
  visible: boolean;
  title: string;
  message: string;
  type?: "success" | "error" | "warning" | "info";
  onConfirm?: () => void;
  onCancel?: () => void;
  onDismiss?: () => void;
  confirmText?: string;
  cancelText?: string;
  showCancel?: boolean;
}

const icons: Record<NonNullable<CustomAlertProps["type"]>, SafetyIcon> = {
  success: "check-circle", error: "error-outline", warning: "warning", info: "info-outline",
};

export default function CustomAlert({
  visible, title, message, type = "info", onConfirm, onCancel, onDismiss, confirmText = "OK",
  cancelText = "Cancel", showCancel = false,
}: CustomAlertProps) {
  const dismiss = onDismiss ?? onCancel ?? (() => {});
  return <Dialog visible={visible} title={title} onClose={dismiss}>
    <IconTile icon={icons[type]} danger={type === "error"} />
    <Text copy style={styles.body}>{message}</Text>
    <View style={styles.row}>
      {showCancel ? <Action title={cancelText} onPress={onCancel ?? dismiss} /> : null}
      <Action title={confirmText} variant={showCancel && type === "error" ? "danger" : "primary"}
        onPress={onConfirm ?? dismiss} />
    </View>
  </Dialog>;
}
