import { Text, View } from "../display/Primitives";
import { useState } from "react";
import LocationSelectionModal from "./LocationSelectionModal";
import SafetyMap from "./SafetyMap";
import { pin } from "./SafetyMap.types";
import { Action, Dialog, Field, styles } from "./SafetyUI";

export type Workplace = { workAddress?: string; workLatitude?: number; workLongitude?: number };

export function hasWorkPoint(value: Workplace) {
  return Number.isFinite(value.workLatitude) && Number.isFinite(value.workLongitude);
}

export const services = { POLICE: "Police", MEDICAL: "Medical", FIRE: "Fire service", SECURITY: "Security", OTHER: "Other" } as const;
export function serviceFor(occupation?: string) {
  const name = occupation?.trim().toLowerCase();
  return (Object.keys(services) as (keyof typeof services)[]).find(key =>
    key !== "OTHER" && (services[key].toLowerCase() === name || key.toLowerCase() === name));
}

export default function WorkplaceFields({ value, onChange, busy, optional = false }: {
  value: Workplace; onChange: (value: Workplace) => void; busy: boolean; optional?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const point = hasWorkPoint(value) ? { latitude: value.workLatitude!, longitude: value.workLongitude! } : undefined;
  return <>
    <Field label={optional ? "Work address (optional)" : "Work address"} value={value.workAddress ?? ""}
      placeholder="Building, street and area" maxLength={255} editable={!busy}
      onChangeText={workAddress => onChange({ ...value, workAddress })} />
    <View style={styles.row}>
      <Action title={point ? "Change work pin" : "Choose workplace on map"} icon="place" disabled={busy} onPress={() => setOpen(true)} />
      {point && <Text style={styles.body}>{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</Text>}
      {optional && (point || !!value.workAddress) && <Action title="Clear workplace" disabled={busy} onPress={() => onChange({})} />}
    </View>
    <LocationSelectionModal visible={open} title="Choose workplace" initialLocation={point}
      searchPlaceholder="Address or latitude, longitude" confirmButtonText="Use this workplace"
      onClose={() => setOpen(false)}
      onLocationSelect={place => onChange({ workLatitude: place.latitude, workLongitude: place.longitude,
        workAddress: (place.address ?? value.workAddress ?? "").slice(0, 255) })} />
  </>;
}

export function WorkPin({ latitude, longitude, address }: { latitude?: number; longitude?: number; address?: string }) {
  const [open, setOpen] = useState(false);
  if (latitude == null || longitude == null) return null;
  return <>
    <View style={styles.row}>
      <Text copy selectable style={styles.body}>Work pin · {latitude.toFixed(5)}, {longitude.toFixed(5)}</Text>
      <Action title="View on map" icon="place" onPress={() => setOpen(true)} />
    </View>
    <Dialog title="Workplace" visible={open} onClose={() => setOpen(false)}>
      {address ? <Text style={styles.body}>{address}</Text> : null}
      <View style={{ height: 300 }}>
        <SafetyMap center={[longitude, latitude]} zoom={16} points={{
          type: "FeatureCollection", features: [pin([longitude, latitude], "selected")],
        }} />
      </View>
      <Action title="Close map" onPress={() => setOpen(false)} />
    </Dialog>
  </>;
}
