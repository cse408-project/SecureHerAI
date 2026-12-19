import { View, Text, TextInput, MaterialIcons } from "../display/Primitives";
import palette from "../constants/palette.json";
import React from "react";
import { TouchableOpacity, ActivityIndicator, Switch } from "react-native";
import type { CreateContactRequest } from "../types/contacts";

interface ContactFormProps {
  isEdit?: boolean;
  contact: CreateContactRequest;
  onContactChange: (contact: CreateContactRequest) => void;
  onSubmit: () => void;
  onCancel: () => void;
  isSubmitting: boolean;
}

export default function ContactForm({
  isEdit = false,
  contact,
  onContactChange,
  onSubmit,
  onCancel,
  isSubmitting,
}: ContactFormProps) {
  const updateContact = (field: keyof CreateContactRequest, value: any) => {
    onContactChange({ ...contact, [field]: value });
  };

  return (
    <View style={{ backgroundColor: palette.paper, borderRadius: 12, padding: 24, maxWidth: 448, width: "100%", elevation: 6 }}>
      <Text copy style={{ fontSize: 20, fontWeight: "700", color: palette.accent, marginBottom: 24, textAlign: "center" }}>
        {isEdit ? "Edit Contact" : "Add New Contact"}
      </Text>

      {/* Name Field */}
      <View style={{ marginBottom: 20 }}>
        <Text style={{ fontWeight: "600", color: palette.ink, marginBottom: 8 }}>
          Full Name <Text style={{ color: palette.danger }}>*</Text>
        </Text>
        <View style={fieldStyle}>
          <MaterialIcons
            name="person"
            size={22}
            color={palette.accent}
            style={{ marginRight: 12 }}
          />
          <TextInput
            style={{ flex: 1, color: palette.ink, fontSize: 16 }}
            placeholder="Enter full name"
            placeholderTextColor="#9CA3AF"
            value={contact.name}
            onChangeText={(text) => updateContact("name", text)}
            autoCapitalize="words"
            blurOnSubmit={false}
          />
        </View>
      </View>

      {/* Phone Field */}
      <View style={{ marginBottom: 20 }}>
        <Text style={{ fontWeight: "600", color: palette.ink, marginBottom: 8 }}>
          Phone Number <Text style={{ color: palette.danger }}>*</Text>
        </Text>
        <View style={fieldStyle}>
          <MaterialIcons
            name="phone"
            size={22}
            color={palette.accent}
            style={{ marginRight: 12 }}
          />
          <TextInput
            style={{ flex: 1, color: palette.ink, fontSize: 16 }}
            placeholder="+880 1712 345678"
            placeholderTextColor="#9CA3AF"
            value={contact.phone}
            onChangeText={(text) => updateContact("phone", text)}
            keyboardType="phone-pad"
            blurOnSubmit={false}
          />
        </View>
        <Text copy style={{ fontSize: 12, color: palette.muted, marginTop: 4 }}>
          Include country code (e.g., +880 for Bangladesh)
        </Text>
      </View>

      {/* Email Field */}
      <View style={{ marginBottom: 20 }}>
        <Text copy style={{ fontWeight: "600", color: palette.ink, marginBottom: 8 }}>
          Email Address
        </Text>
        <View style={fieldStyle}>
          <MaterialIcons
            name="email"
            size={22}
            color={palette.accent}
            style={{ marginRight: 12 }}
          />
          <TextInput
            style={{ flex: 1, color: palette.ink, fontSize: 16 }}
            placeholder="example@email.com"
            placeholderTextColor="#9CA3AF"
            value={contact.email}
            onChangeText={(text) => updateContact("email", text)}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            blurOnSubmit={false}
          />
        </View>
      </View>

      {/* Relationship Field */}
      <View style={{ marginBottom: 20 }}>
        <Text style={{ fontWeight: "600", color: palette.ink, marginBottom: 8 }}>
          Relationship <Text style={{ color: palette.danger }}>*</Text>
        </Text>
        <View style={fieldStyle}>
          <MaterialIcons
            name="group"
            size={22}
            color={palette.accent}
            style={{ marginRight: 12 }}
          />
          <TextInput
            style={{ flex: 1, color: palette.ink, fontSize: 16 }}
            placeholder="Family, Friend, Colleague, etc."
            placeholderTextColor="#9CA3AF"
            value={contact.relationship}
            onChangeText={(text) => updateContact("relationship", text)}
            autoCapitalize="words"
            blurOnSubmit={false}
          />
        </View>

        {/* Quick relationship buttons */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 12, gap: 8 }}>
          {["Family", "Friend", "Colleague", "Neighbor"].map((rel) => (
            <TouchableOpacity
              key={rel}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: contact.relationship === rel ? palette.accent : palette.line, backgroundColor: contact.relationship === rel ? palette.accent : palette.paper }}
              onPress={() => updateContact("relationship", rel)}
            >
              <Text
                style={{ color: contact.relationship === rel ? "white" : palette.ink }}
              >
                {rel}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Share Location Toggle */}
      <View style={{ backgroundColor: palette.background, borderRadius: 12, padding: 16, marginBottom: 24 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flex: 1, marginRight: 16 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
              <MaterialIcons
                name="location-on"
                size={20}
                color={palette.accent}
                style={{ marginRight: 8 }}
              />
              <Text copy style={{ fontWeight: "600", color: palette.ink }}>
                Share Location
              </Text>
            </View>
            <Text copy style={{ fontSize: 12, color: palette.muted, lineHeight: 16 }}>
              Allow this contact to see your location during emergencies
            </Text>
          </View>
          <Switch
            value={contact.shareLocation}
            onValueChange={(value) => updateContact("shareLocation", value)}
            trackColor={{ false: "#E5E7EB", true: palette.accent }}
            thumbColor="#FFFFFF"
            ios_backgroundColor="#E5E7EB"
          />
        </View>
      </View>

      {/* Action Buttons */}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: palette.background, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: palette.line }}
          onPress={onCancel}
        >
          <Text copy style={{ textAlign: "center", fontWeight: "600", color: palette.ink, fontSize: 16 }}>
            Cancel
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={{ flex: 1, borderRadius: 12, padding: 16, backgroundColor: palette.accent, opacity: isSubmitting ? 0.6 : 1 }}
          onPress={onSubmit}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="white" size="small" />
              <Text copy style={{ fontWeight: "600", color: "white", marginLeft: 8, fontSize: 16 }}>
                {isEdit ? "Updating..." : "Adding..."}
              </Text>
            </View>
          ) : (
            <Text copy style={{ textAlign: "center", fontWeight: "600", color: "white", fontSize: 16 }}>
              {isEdit ? "Update Contact" : "Add Contact"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const fieldStyle = {
  flexDirection: "row", alignItems: "center", backgroundColor: palette.background,
  borderWidth: 1, borderColor: palette.line, borderRadius: 12, padding: 16,
} as const;
