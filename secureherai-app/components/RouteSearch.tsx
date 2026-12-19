import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Platform } from "react-native";
import { MaterialIcons, Pressable, ScrollView, Text, TextInput, View } from "../display/Primitives";
import { useDisplay } from "../display/Preferences";
import api from "../services/api";
import type { SavedPlace } from "../services/savedPlaces";
import { parseMapPoint } from "../utils/mapPoint";
import type { Place } from "./PlaceSearch";
import { markerColors } from "./SafetyMap.types";
import { palette, styles } from "./SafetyUI";

export default function RouteSearch({ start, selected, active, saved, onFocus, onChoose, onLocate }: {
  start: boolean; selected: Place | null; active: boolean; saved: SavedPlace[];
  onFocus(): void; onChoose(place: Place): void; onLocate(): void;
}) {
  const { t } = useDisplay();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const term = query.trim();
  const needle = term.toLowerCase();
  const current = t("My location");
  const showLocation = [current, "My location"].some(label => label.toLowerCase().includes(needle));
  const favorites = saved.filter(item => [item.placeName, item.address].some(text => text?.toLowerCase().includes(needle)));
  const visible = active && open;

  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function search() {
    if (!term) return;
    if (showLocation && needle === current.toLowerCase()) return choose();
    const favorite = favorites.find(place => place.placeName.toLowerCase() === needle);
    if (favorite) return choose(savedPoint(favorite));
    const point = parseMapPoint(term);
    if (point) return choose({ ...point, label: term, coordinateOnly: true });
    if (point === null || term.length < 2 || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setMessage("Searching...");
    try {
      const data = await api.request<Place[]>("/map/search?q=" + encodeURIComponent(term), { signal: controller.signal });
      if (!controller.signal.aborted) {
        setResults(data);
        setMessage(data.length ? "" : "No places found.");
      }
    } catch {
      if (!controller.signal.aborted) setMessage("Search is unavailable.");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  function change(text: string) {
    pending.current?.abort();
    pending.current = null;
    setQuery(text);
    const point = parseMapPoint(text);
    setResults(point ? [{ ...point, label: text.trim(), coordinateOnly: true }] : []);
    setMessage(point === null ? "Check the coordinates. Enter latitude first, then longitude." : "");
  }

  function choose(place?: Place) {
    if (Platform.OS === "web") input.current?.blur();
    else Keyboard.dismiss();
    setOpen(false);
    setQuery("");
    if (place) onChoose(place);
    else onLocate();
  }

  const keepFocus = Platform.OS === "web" ? { onMouseDown: (event: React.MouseEvent) => event.preventDefault() } : {};
  const label = start ? "From" : "To";
  function item(key: string, name: string, icon: "my-location" | "favorite" | "place", place?: Place) {
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={name}
      {...keepFocus}
      onPress={() => choose(place)} style={({pressed}) => [styles.row, { flexWrap:"nowrap", minHeight: 46,
        paddingHorizontal: 12, backgroundColor: pressed ? palette.pale : palette.paper }]}>
      <MaterialIcons name={icon} size={19} color={icon === "favorite" ? markerColors.saved : palette.accent} />
      <Text style={[styles.label, {flex: 1}]} numberOfLines={2}>{name}</Text>
    </Pressable>;
  }
  return <View>
    <View style={[styles.row, { flexWrap:"nowrap", borderRadius:10, borderWidth:1, paddingHorizontal:10,
      backgroundColor: palette.paper, borderColor: active ? palette.accent : palette.line }]}>
      <Text style={{ width:26, lineHeight:26, borderRadius:13, textAlign:"center", color:"#ffffff", fontWeight:"700",
        overflow:"hidden", backgroundColor:start ? markerColors.origin : markerColors.destination }}>{start ? "A" : "B"}</Text>
      <Text copy style={styles.label}>{label}</Text>
      <TextInput ref={input} accessibilityLabel={start ? "Search starting point" : "Search destination"}
        placeholder={start ? "Choose a start" : "Choose a destination"} placeholderTextColor={palette.muted}
        style={[styles.field, {flex:1, borderWidth:0, paddingHorizontal: 2}]}
        value={visible ? query : selected?.label === "My location" ? current : selected?.label ?? ""}
        onFocus={() => { onFocus(); setOpen(true); change(""); }}
        onBlur={() => setOpen(false)}
        onChangeText={change} maxLength={120} autoCorrect={false} returnKeyType="search" submitBehavior="submit"
        onSubmitEditing={() => void search()} />
      {visible && term.length >= 2 && <Pressable {...keepFocus} accessibilityRole="button" accessibilityLabel="Search"
        style={{ width: 40, height: 44, alignItems:"center", justifyContent:"center" }} onPress={() => void search()}>
        <MaterialIcons name="search" size={22} color={palette.accent} />
      </Pressable>}
    </View>
    {visible && (showLocation || favorites.length > 0 || results.length > 0 || !!message) &&
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled"
        style={{maxHeight: 190, borderRadius: 10, borderColor: palette.line, borderWidth: 1, marginTop: 3}}>
        {showLocation && item("location", current, "my-location")}
        {favorites.map(place => item(place.id, place.placeName, "favorite", savedPoint(place)))}
        {results.map((place, i) => item("result-" + i, place.label, "place", place))}
        {!!message && !showLocation && !favorites.length && <Text copy style={[styles.body,{padding:12}]}>{message}</Text>}
      </ScrollView>}
  </View>;
}

function savedPoint(place: SavedPlace): Place {
  return { label: place.placeName, longitude: Number(place.longitude), latitude: Number(place.latitude) };
}
