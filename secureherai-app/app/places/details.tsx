import { Text, View } from "../../display/Primitives";
import { useCallback, useState } from "react";
import { Linking } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Action, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../../components/SafetyUI";
import SafetyMap from "../../components/SafetyMap";
import { pin, type Coordinate } from "../../components/SafetyMap.types";
import MediaImage from "../../components/MediaImage";
import { useAlert } from "../../context/AlertContext";
import { getSavedPlace, removeSavedPlace, type SavedPlace } from "../../services/savedPlaces";

export default function SavedPlaceDetails() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const desktop = useDesktopWeb();
  const { showConfirmAlert } = useAlert();
  const [place, setPlace] = useState<SavedPlace>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    let focused = true;
    void getSavedPlace(id).then((result) => {
      if (focused) { setPlace(result); setError(""); }
    }).catch((cause: Error) => { if (focused) setError(cause.message); });
    return () => { focused = false; };
  }, [id]));

  async function remove() {
    if (!place || busy) return;
    setBusy(true);
    try {
      await removeSavedPlace(place.id);
      router.dismissTo("/places/manage");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove the place.");
    } finally {
      setBusy(false);
    }
  }

  const point: Coordinate | undefined = place ? [Number(place.longitude), Number(place.latitude)] : undefined;
  return <SafetyScreen>
    <PageTitle title={place?.placeName ?? "Saved place"} description={place?.address}
      action={<Action title="Saved places" icon="arrow-back" onPress={() => router.dismissTo("/places/manage")} />} />
    {!id || error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error || "Choose a saved place to view."}</Text> : null}
    {id && !place && !error ? <Text copy style={styles.body}>Loading saved place...</Text> : null}
    {place && point ? <View style={{ flexDirection: desktop ? "row" : "column", gap: 16, alignItems: desktop ? "flex-start" : "stretch" }}>
      <Panel style={desktop ? { flex: 2 } : undefined}>
        <View style={{ height: desktop ? 420 : 310, borderRadius: 9, overflow: "hidden" }}>
          <SafetyMap center={point} points={{ type: "FeatureCollection", features: [pin(point, "saved")] }} />
        </View>
      </Panel>
      <Panel style={desktop ? { flex: 1 } : undefined}>
        <Text copy style={styles.heading}>Location</Text>
        {place.img_url ? <MediaImage source={{ uri: place.img_url }} style={{ width: "100%", height: 160, borderRadius: 8 }} resizeMode="cover" /> : null}
        <Text selectable style={styles.body}>{Number(place.latitude).toFixed(5)}, {Number(place.longitude).toFixed(5)}</Text>
        <Action title="Open in OpenStreetMap" icon="open-in-new" onPress={() => {
          void Linking.openURL(`https://www.openstreetmap.org/?mlat=${point[1]}&mlon=${point[0]}#map=16/${point[1]}/${point[0]}`)
            .catch(() => setError("Could not open OpenStreetMap."));
        }} />
        <View style={styles.row}>
          <Action title="Edit place" icon="edit" disabled={busy} onPress={() => router.push({ pathname: "/places/edit", params: { id: place.id } })} />
          <Action title="Remove place" icon="delete-outline" disabled={busy} onPress={() =>
            showConfirmAlert("Remove place", `Remove ${place.placeName} from your saved places?`, () => { void remove(); }, undefined, "error")} />
        </View>
      </Panel>
    </View> : null}
  </SafetyScreen>;
}
