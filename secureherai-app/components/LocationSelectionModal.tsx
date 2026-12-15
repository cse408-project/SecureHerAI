import { Text, View } from "../display/Primitives";
import { useState } from "react";
import { Modal } from "react-native";
import * as Location from "expo-location";
import { getDevicePosition } from "../services/deviceLocation";
import SafetyMap from "./SafetyMap";
import { pin, type Coordinate } from "./SafetyMap.types";
import PlaceSearch from "./PlaceSearch";
import { SafetyScreen, PageTitle, Panel, Action, styles } from "./SafetyUI";

export interface SelectedLocation {
  latitude: number;
  longitude: number;
  address?: string;
  name?: string;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onLocationSelect: (location: SelectedLocation) => void;
  initialLocation?: SelectedLocation;
  title?: string;
  showCurrentLocationButton?: boolean;
  searchPlaceholder?: string;
  confirmButtonText?: string;
  enableSearch?: boolean;
}

function LocationPicker({ initialLocation, onClose, onLocationSelect, title = "Choose location",
  showCurrentLocationButton = true, searchPlaceholder, confirmButtonText = "Use this location",
  enableSearch = true }: Omit<Props, "visible">) {
  const [location, setLocation] = useState<SelectedLocation | undefined>(() =>
    Number.isFinite(initialLocation?.latitude) && Number.isFinite(initialLocation?.longitude)
      ? initialLocation
      : undefined,
  );
  const [message, setMessage] = useState("");
  const coordinate: Coordinate | undefined = location && [location.longitude, location.latitude];

  async function locate() {
    setMessage("Finding your location...");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("Location permission was declined. You can pick a point on the map.");
      const result = await getDevicePosition();
      setLocation(result.coords);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Location is unavailable.");
    }
  }

  return <SafetyScreen>
    <PageTitle title={title} />
    <Panel>
      {enableSearch && <PlaceSearch placeholder={searchPlaceholder} onSelect={(place) =>
        setLocation(place.coordinateOnly ? { latitude: place.latitude, longitude: place.longitude }
          : { ...place, address: place.label, name: place.label.split(",")[0] })} />}
      <Text copy style={styles.body}>{enableSearch ? "Tap the map, search a place or paste latitude, longitude." : "Tap the map to choose a location."}</Text>
      <View style={{ height: 320, borderRadius: 14, overflow: "hidden" }}>
        <SafetyMap center={coordinate}
          onPick={([longitude, latitude]) => setLocation({ longitude, latitude })}
          points={coordinate ? { type: "FeatureCollection", features: [pin(coordinate, "selected")] } : undefined} />
      </View>
      {location && <Text style={styles.body}>{location.address || `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`}</Text>}
      {message ? <Text copy accessibilityLiveRegion="polite" style={styles.body}>{message}</Text> : null}
      <View style={styles.row}>
        {showCurrentLocationButton && <Action title="Use my location" onPress={() => { void locate(); }} />}
        <Action title="Cancel" onPress={onClose} />
        <Action title={confirmButtonText} disabled={!location} primary onPress={() => {
          if (location) {
            onLocationSelect(location);
            onClose();
          }
        }} />
      </View>
    </Panel>
  </SafetyScreen>;
}

export default function LocationSelectionModal({ visible, ...props }: Props) {
  return <Modal visible={visible} onRequestClose={props.onClose} animationType="slide">
    {visible && <LocationPicker {...props} />}
  </Modal>;
}
