import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Action, styles } from "./SafetyUI";
import type { Coordinate } from "./SafetyMap.types";
import api from "../services/api";

export type Place = { label: string; longitude: number; latitude: number };
export const coordinateOf = (place: Place): Coordinate => [place.longitude, place.latitude];

export default function PlaceSearch({ onSelect, placeholder = "Search Bangladesh" }: {
  onSelect: (place: Place) => void; placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function search() {
    if (busy || query.trim().length < 2) return;
    setBusy(true);
    setMessage("");
    setPlaces([]);
    try {
      const result = await api.request<Place[]>(`/map/search?q=${encodeURIComponent(query.trim())}`);
      setPlaces(result);
      if (!result.length) setMessage("No places found.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Search is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return <View style={{ gap: 8 }}>
    <View style={styles.row}>
      <TextInput value={query} onChangeText={setQuery} placeholder={placeholder} accessibilityLabel={placeholder}
        style={[styles.field, { flexGrow: 1, flexBasis: 160 }]} onSubmitEditing={search} maxLength={120} />
      <Action title={busy ? "Searching..." : "Search"} onPress={search} disabled={busy || query.trim().length < 2} />
    </View>
    {message ? <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text> : null}
    {places.map((place) => <Action key={`${place.longitude},${place.latitude},${place.label}`} title={place.label} onPress={() => {
      setPlaces([]);
      onSelect(place);
    }} />)}
  </View>;
}
