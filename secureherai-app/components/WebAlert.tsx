import palette from "../constants/palette.json";
import { View, Text } from "../display/Primitives";
import React from "react";
import { Modal, TouchableOpacity } from "react-native";

interface WebAlertButton {
  text: string;
  onPress?: () => void;
  style?: "cancel" | "destructive" | "default";
}

interface WebAlertProps {
  visible: boolean;
  title: string;
  message: string;
  buttons: WebAlertButton[];
  onClose: () => void;
}

export function WebAlert({
  visible,
  title,
  message,
  buttons,
  onClose,
}: WebAlertProps) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 16 }}
      >
        <View style={{ backgroundColor: palette.paper, borderRadius: 8, padding: 24, width: "100%", maxWidth: 384 }}>
          <Text copy style={{ fontSize: 18, fontWeight: "700", marginBottom: 8 }}>{title}</Text>
          <Text copy style={{ color: palette.muted, marginBottom: 24 }}>{message}</Text>

          <View style={{ flexDirection: "row", gap: 8 }}>
            {buttons.map((button, index) => (
              <TouchableOpacity
                key={index}
                style={{ flex: 1, padding: 12, borderRadius: 8, backgroundColor: button.style === "destructive" ? palette.danger : button.style === "cancel" ? palette.background : palette.accent }}
                onPress={() => {
                  if (button.onPress) {
                    button.onPress();
                  }
                  onClose();
                }}
              >
                <Text
                  style={{ textAlign: "center", color: button.style === "cancel" ? palette.ink : "white" }}
                >
                  {button.text}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

// Note: The platformAlert system has been replaced by the alertManager.tsx utility
// See utils/alertManager.tsx for the complete implementation
