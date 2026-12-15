import { Text, View } from "../../display/Primitives";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Action, Field, PageTitle, Panel, SafetyScreen, styles } from "../../components/SafetyUI";
import LocationSelectionModal, { type SelectedLocation } from "../../components/LocationSelectionModal";
import MediaImage from "../../components/MediaImage";
import { getSavedPlace, savePlace } from "../../services/savedPlaces";
import media from "../../services/media";

export default function EditSavedPlace() {
  const { id, fromSetup } = useLocalSearchParams<{ id?: string; fromSetup?: string }>();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [location, setLocation] = useState<SelectedLocation>();
  const [image, setImage] = useState("");
  const [localPhoto, setLocalPhoto] = useState("");
  const [loading, setLoading] = useState(Boolean(id));
  const [ready, setReady] = useState(!id);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  useEffect(() => {
    if (!id) return;
    let current = true;
    void getSavedPlace(id).then((place) => {
      if (!current) return;
      setName(place.placeName);
      setAddress(place.address);
      setImage(place.img_url);
      setLocation({ latitude: Number(place.latitude), longitude: Number(place.longitude) });
      setReady(true);
    }).catch((cause: Error) => { if (current) setError(cause.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [id]);

  async function pickPhoto(camera: boolean) {
    const result = await (camera ? media.takePhotoWithCamera() : media.pickImageFromGallery());
    if (result.success && result.assets[0]) setLocalPhoto(result.assets[0].uri);
    else if (!result.success && !result.canceled) setError(result.error ?? "Could not select an image.");
  }

  async function submit() {
    if (submitting.current || !location || !name.trim()) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      let reference = image.trim();
      if (localPhoto) {
        const upload = await media.uploadProfilePicture(localPhoto);
        if (!upload.success || !upload.url) throw new Error(upload.error ?? "Could not upload the photo.");
        reference = upload.url;
        setImage(reference);
        setLocalPhoto("");
      }
      await savePlace({ placeName: name.trim(), address: address.trim(), latitude: location.latitude,
        longitude: location.longitude, img_url: reference }, id);
      router.dismissTo(id ? { pathname: "/places/details", params: { id } } : { pathname: "/places/manage", params: { fromSetup } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the place.");
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  return <SafetyScreen>
    <PageTitle title={id ? "Edit saved place" : "Add saved place"}
      action={<Action title="Back" icon="arrow-back" disabled={busy} onPress={() => router.canGoBack() ? router.back() : router.replace("/places/manage")} />} />
    {loading ? <Text copy style={styles.body}>Loading saved place...</Text> : null}
    {error ? <Text copy style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {ready ? <Panel>
      <Field label="Place name" value={name} onChangeText={setName} maxLength={255} editable={!busy} />
      <Field label="Address (optional)" value={address} onChangeText={setAddress} maxLength={255} editable={!busy} />
      <Text copy style={styles.label}>Location</Text>
      {location ? <Text style={styles.body}>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</Text> : null}
      <View style={styles.row}>
        <Action title={location ? "Change location" : "Choose location"} icon="place" disabled={busy} onPress={() => setPicking(true)} />
      </View>
      <Field label="Image URL (optional)" autoCapitalize="none" keyboardType="url"
        value={localPhoto ? "" : image} onChangeText={(value) => { setImage(value); setLocalPhoto(""); }} maxLength={255} editable={!busy} />
      {localPhoto || image.trim() ? <MediaImage source={{ uri: localPhoto || image.trim() }} style={{ width: "100%", maxWidth: 340, height: 160, borderRadius: 8 }} resizeMode="cover" /> : null}
      <View style={styles.row}>
        <Action title={localPhoto ? "Change photo" : "Choose photo"} icon="image" disabled={busy} onPress={() => { void pickPhoto(false); }} />
        {Platform.OS !== "web" ? <Action title="Take photo" icon="photo-camera" disabled={busy} onPress={() => { void pickPhoto(true); }} /> : null}
        {localPhoto || image ? <Action title="Remove photo" disabled={busy} onPress={() => { setImage(""); setLocalPhoto(""); }} /> : null}
      </View>
      <View style={styles.row}>
        <Action title={busy ? "Saving..." : "Save place"} icon="check" primary disabled={busy || !name.trim() || !location} onPress={() => { void submit(); }} />
      </View>
    </Panel> : null}
    <LocationSelectionModal visible={picking} initialLocation={location} onClose={() => setPicking(false)}
      onLocationSelect={(point) => { setLocation(point); if (point.address) setAddress(point.address); }} />
  </SafetyScreen>;
}
