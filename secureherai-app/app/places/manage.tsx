import api from "../../services/api";
import type { Setup } from "../../components/SafetySetup";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Action, IconTile, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../../components/SafetyUI";
import { listSavedPlaces, type SavedPlace } from "../../services/savedPlaces";

export default function SavedPlacesScreen() {
  const [homeId, setHomeId] = useState<string | null>(null);
  const [loadingHome, setLoadingHome] = useState(true);
  const [saving, setSaving] = useState(false);
  async function chooseHome(placeId: string) {
    setSaving(true);
    setError("");
    try {
      await api.request("/user/safety-setup/home", { method: "PUT", body: JSON.stringify({ placeId }) });
      setHomeId(placeId);
    } catch {
      setError("Could not update Home. Try again.");
    } finally {
      setSaving(false);
    }
  }
  const desktop = useDesktopWeb();
  const [places, setPlaces] = useState<SavedPlace[]>();
  const [error, setError] = useState("");

  useFocusEffect(useCallback(() => {
    let focused = true;
    setLoadingHome(true);
    void api.request<Setup>("/user/safety-setup").then(setup => {
      if (focused) setHomeId(setup.homeId);
    }).catch(() => { if (focused) setHomeId(null); })
      .finally(() => { if (focused) setLoadingHome(false); });
    void listSavedPlaces().then((result) => {
      if (focused) { setPlaces(result); setError(""); }
    }).catch((cause: Error) => {
      if (focused) setError(cause.message);
    });
    return () => { focused = false; };
  }, []));

  return <SafetyScreen>
    <PageTitle title="Saved places" description="Add a place and choose one as Home. Assigned responders can see saved places during your SOS."
      action={<View style={styles.row}>
        <Action title="Safety map" icon="map" onPress={() => router.replace("/(tabs)/map")} />
        <Action title="Add place" icon="add" primary onPress={() => router.push("/places/edit")} />
      </View>} />
    {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
    {!places && !error ? <Text style={styles.body} accessibilityLiveRegion="polite">Loading saved places...</Text> : null}
    {places?.length === 0 ? <Panel>
      <IconTile icon="bookmark-outline" />
      <Text style={styles.heading}>No saved places</Text>
      <Text style={styles.body}>Add a place to find it again on the map.</Text>
    </Panel> : null}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
      {places?.map((place) => <Panel key={place.id} style={{ flexBasis: desktop ? "31%" : "100%", flexGrow: 1 }}>
        <IconTile icon={place.id === homeId ? "home" : "place"} />
        {place.id === homeId && <Text style={styles.label}>Home</Text>}
        <Text style={styles.heading}>{place.placeName}</Text>
        <Text style={styles.body}>{place.address || [place.latitude, place.longitude].join(", ")}</Text>
        <View style={styles.row}>
          {place.id !== homeId && <Action title="Set as Home" icon="home" disabled={saving || loadingHome} onPress={() => { void chooseHome(place.id); }} />}
          <Action title="View place" icon="arrow-forward" onPress={() => router.push({ pathname: "/places/details", params: { id: place.id } })} />
        </View>
      </Panel>)}
    </View>
  </SafetyScreen>;
}
