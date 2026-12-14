import { useCallback, useMemo, useRef, useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as Location from "expo-location";
import SafetyMap from "../../components/SafetyMap";
import { activityAreas, historyAreas, type Zone, type Summary } from "../../components/mapAreas";
import { emptyRoute, pin, type Coordinate } from "../../components/SafetyMap.types";
import PlaceSearch, { coordinateOf, type Place } from "../../components/PlaceSearch";
import { Action, PageTitle, Panel, SafetyScreen, palette, styles, useDesktopWeb } from "../../components/SafetyUI";
import TripCard from "../../components/TripCard";
import api from "../../services/api";
import { listSavedPlaces, type SavedPlace } from "../../services/savedPlaces";
import MapReportPreview, { incidentLabel } from "../../components/MapReportPreview";
import { getIncidentTypeColor } from "../../utils/incidentHelpers";
import { getDevicePosition, recentDeviceLocation } from "../../services/deviceLocation";

type Incident = { id: string; latitude: number; longitude: number; incidentType: string };
type TravelMode = "walking" | "cycling" | "driving";
type Route = { coordinates: Coordinate[]; kilometers: number; seconds: number };
const travelModes = [["walking", "Walking", "directions-walk"], ["cycling", "Cycling", "directions-bike"], ["driving", "Driving", "directions-car"]] as const;

export default function MapScreen() {
  const desktop = useDesktopWeb();
  const [incidents, setIncidents] = useState<Incident[]>();
  const [layersError, setLayersError] = useState("");
  const [saved, setSaved] = useState<SavedPlace[]>([]);
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [center, setCenter] = useState<Coordinate>();
  const [mode, setMode] = useState<TravelMode>("walking");
  const [route, setRoute] = useState<Route | null>(null);
  const [busy, setBusy] = useState(false);
  const [density, setDensity] = useState(false);
  const [zones, setZones] = useState<Zone[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [history, setHistory] = useState(false);
  const [showZones, setShowZones] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState("");
  const periods = useMemo(() => [...new Set(summaries.map(row => row.period))].sort().reverse(), [summaries]);
  const period = periods.includes(selectedPeriod) ? selectedPeriod : periods[0];
  const areas = useMemo(() => history ? historyAreas(summaries.filter(row => row.period === period)) : showZones ? activityAreas(zones) : undefined,
    [history, summaries, period, showZones, zones]);
  const [showIncidents, setShowIncidents] = useState(true);
  const [showSaved, setShowSaved] = useState(true);
  const [showMyReports, setShowMyReports] = useState(false);
  const [myReports, setMyReports] = useState<Incident[]>([]);
  const [myReportsStatus, setMyReportsStatus] = useState("");
  const [incidentType, setIncidentType] = useState("");
  const [selectedReports, setSelectedReports] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string>();
  const [pickOrigin, setPickOrigin] = useState(false);
  const [message, setMessage] = useState("");
  const routeRequest = useRef<AbortController | null>(null);

  const layerRequest = useRef(0);
  const loadLayers = useCallback(async () => {
    const request = ++layerRequest.current;
    const [reports, favorites, activity, archive] = await Promise.allSettled([
      api.request<Incident[]>("/map/incidents"), listSavedPlaces(),
      api.request<Zone[]>("/safety/zones"), api.request<Summary[]>("/archive"),
    ]);
    if (request !== layerRequest.current) return;
    setIncidents(reports.status === "fulfilled" ? reports.value : undefined);
    setZones(activity.status === "fulfilled" ? activity.value : []);
    setSummaries(archive.status === "fulfilled" ? archive.value : []);
    setSaved(favorites.status === "fulfilled" ? favorites.value : []);
    setLayersError(reports.status === "rejected" ? "Public incidents could not be loaded."
      : activity.status === "rejected" ? "Activity zones are unavailable."
      : archive.status === "rejected" ? "District history is unavailable."
      : favorites.status === "rejected" ? "Saved places could not be loaded." : "");
  }, []);

  useFocusEffect(useCallback(() => {
    void loadLayers();
    const timer = setInterval(() => { void loadLayers(); }, 300000);
    return () => { layerRequest.current++; clearInterval(timer); routeRequest.current?.abort(); };
  }, [loadLayers]));

  useFocusEffect(useCallback(() => {
    if (!showMyReports) return;
    let focused = true;
    setMyReportsStatus("Loading your report pins...");
    void api.getUserReports().then(({ success, reports }) => {
      if (!focused) return;
      const located = (reports ?? []).flatMap(({ reportId, location, incidentType, visibility }) =>
        visibility !== "public" && typeof location?.latitude === "number" && typeof location.longitude === "number"
          ? [{ id: reportId, latitude: location.latitude, longitude: location.longitude, incidentType }] : []);
      setMyReports(located);
      setMyReportsStatus(!success ? "Your report pins could not be loaded." : located.length
        ? "Your non-public report pins are visible only to you on this map." : "You have no non-public reports with a location.");
    });
    return () => { focused = false; };
  }, [showMyReports]));

  const visibleIncidents = useMemo(() => (incidents ?? []).filter((incident) => !incidentType || incident.incidentType === incidentType),
    [incidents, incidentType]);

  const points = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: [
      ...(showSaved ? saved.map((place) => pin([Number(place.longitude), Number(place.latitude)], "saved", place.id)) : []),
      ...visibleIncidents.map((incident) => pin([incident.longitude, incident.latitude], "report", incident.id, getIncidentTypeColor(incident.incidentType))),
      ...(showMyReports ? myReports.map((incident) => pin([incident.longitude, incident.latitude], "own-report", incident.id, palette.ink)) : []),
      ...(origin ? [pin(coordinateOf(origin), "origin")] : []),
      ...(destination ? [pin(coordinateOf(destination), "destination")] : []),
    ],
  }), [saved, showSaved, visibleIncidents, showMyReports, myReports, origin, destination]);

  function clearRoute() {
    routeRequest.current?.abort();
    setRoute(null);
    setMessage("");
  }

  function startAt(place: Place) {
    setOrigin(place);
    setCenter(coordinateOf(place));
    setPickOrigin(false);
    clearRoute();
  }

  function select(place: Place) {
    setDestination(place);
    setCenter(coordinateOf(place));
    setPickOrigin(false);
    clearRoute();
  }

  async function locate() {
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error("Location permission was declined.");
      const cached = recentDeviceLocation();
      const position = cached && Date.now() - cached.timestamp <= 15000 && (cached.coords.accuracy ?? Infinity) <= 250
        ? cached : await getDevicePosition();
      const place = { latitude: position.coords.latitude, longitude: position.coords.longitude, label: "My location" };
      startAt(place);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Location is unavailable.");
    }
  }

  async function directions(nextMode: TravelMode = mode) {
    if (!origin || !destination) return;
    routeRequest.current?.abort();
    const request = new AbortController();
    routeRequest.current = request;
    setMessage("");
    setRoute(null);
    setBusy(true);
    try {
      const result = await api.request<Route>("/map/route", {
        method: "POST", body: JSON.stringify({ origin: coordinates(origin), destination: coordinates(destination), mode: nextMode }),
        signal: request.signal,
      });
      if (!request.signal.aborted) setRoute(result);
    } catch (error) {
      if (!request.signal.aborted) setMessage(error instanceof Error ? error.message : "Directions are unavailable.");
    } finally {
      if (routeRequest.current === request) {
        routeRequest.current = null;
        setBusy(false);
      }
    }
  }

  const routeLayer = useMemo(() => route ? {
    type: "FeatureCollection" as const,
    features: [{ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: route.coordinates }, properties: null }],
  } : emptyRoute, [route]);

  function externalDirections() {
    if (!destination) return;
    const url = new URL("https://www.google.com/maps/dir/");
    url.searchParams.set("api", "1");
    url.searchParams.set("destination", `${destination.latitude},${destination.longitude}`);
    url.searchParams.set("travelmode", "transit");
    if (origin) url.searchParams.set("origin", `${origin.latitude},${origin.longitude}`);
    void Linking.openURL(url.toString()).catch(() => setMessage("Could not open directions."));
  }

  const matchingReports = [...(showIncidents ? visibleIncidents : []), ...(showMyReports ? myReports : [])]
    .filter((incident) => selectedReports.includes(incident.id));
  const matchingPlaces = showSaved ? saved.filter((place) => selectedReports.includes(place.id)) : [];
  const previewReport = matchingReports.find((incident) => incident.id === previewId);
  const previewPlace = matchingPlaces.find((place) => place.id === previewId);
  const modeLabel = travelModes.find(([value]) => value === mode)?.[1];

  return <SafetyScreen>
    <PageTitle title="Safety map" description="Explore places, public incident locations, and directions."
      action={<Action title="Manage saved places" icon="bookmark-outline" onPress={() => router.push("/places/manage")} />} />
    <TripCard compact />
    <View style={[layout.columns, desktop && layout.desktopColumns]}>
    <Panel style={desktop && layout.map}>
      <PlaceSearch placeholder="Find a destination in Bangladesh" onSelect={select} />
      <View style={[layout.canvas, desktop && layout.largeCanvas]}>
        <SafetyMap center={center} points={history ? undefined : points} route={history ? undefined : routeLayer}
          areas={areas} overview={history} density={!history && density} showIncidentPins={showIncidents}
          onPinsPress={history ? ([id]) => {
            if (id.startsWith("district:")) router.push({ pathname: "/archive", params: { district: id.slice(9), year: period } });
          } : pickOrigin ? undefined : (ids) => {
            setSelectedReports(ids);
            setPreviewId(ids[0]);
          }}
          onPick={history ? undefined : ([longitude, latitude]) => {
            setSelectedReports([]);
            (pickOrigin ? startAt : select)({ label: "Selected map point", longitude, latitude });
          }} />
        {previewReport || previewPlace ? <View style={layout.preview}>
          <ScrollView style={layout.previewScroll} contentContainerStyle={{ gap: 8, padding: 12 }}>
            <View style={styles.row}>
              {matchingReports.length + matchingPlaces.length > 1 ? <Text style={styles.label}>
                {matchingReports.length + matchingPlaces.length} pins here
              </Text> : null}
              <Action title="Close map preview" icon="close" variant="quiet" onPress={() => setSelectedReports([])} />
            </View>
            {matchingReports.length + matchingPlaces.length > 1 ? <View style={styles.row}>
              {matchingReports.map((report, index) => <Action key={report.id} title={`${incidentLabel(report.incidentType)} ${index + 1}`}
                selected={previewId === report.id} onPress={() => setPreviewId(report.id)} />)}
              {matchingPlaces.map((place) => <Action key={place.id} title={place.placeName}
                selected={previewId === place.id} onPress={() => setPreviewId(place.id)} />)}
            </View> : null}
            {previewReport ? <MapReportPreview key={previewReport.id} reportId={previewReport.id} type={previewReport.incidentType} /> : null}
            {previewPlace ? <>
              <Text accessibilityRole="header" style={styles.heading}>{previewPlace.placeName}</Text>
              {previewPlace.address ? <Text style={styles.body} numberOfLines={2}>{previewPlace.address}</Text> : null}
              <View style={styles.row}>
                <Action title="View saved place" icon="arrow-forward" onPress={() => router.push({ pathname: "/places/details", params: { id: previewPlace.id } })} />
                <Action title="Set as destination" icon="directions" onPress={() => {
                  select({ label: previewPlace.placeName, latitude: Number(previewPlace.latitude), longitude: Number(previewPlace.longitude) });
                  setSelectedReports([]);
                }} />
              </View>
            </> : null}
          </ScrollView>
        </View> : null}
      </View>
      <View style={styles.row}>
        <Action title="Current map" icon="map" selected={!history} onPress={() => setHistory(false)} />
        <Action title="District history" icon="history" selected={history} onPress={() => {
          setSelectedReports([]);
          setHistory(true);
        }} />
        <Action title="Browse archive" icon="library-books" onPress={() => router.push("/archive")} />
      </View>
      {history ? <>
        <View style={styles.row}>{periods.map(value => <Action key={value} title={value} selected={value===period}
          onPress={() => setSelectedPeriod(value)} />)}</View>
        <Text style={styles.label}>{areas?.features.length} districts with published history {period}</Text>
        <Text style={styles.body}>{period?.length===4 ? "The Daily Star crime articles naming each district. Counts reflect news coverage." : "Historical news reports of sexual violence from Mendeley Data."}</Text>
        <Text style={styles.body}>Select a shaded district to see its history. Purple shows historical record counts, from light to dark (1-9, 10-24, 25+). These totals do not trigger trip alerts.</Text>
        <Text style={styles.body} accessibilityRole="link" onPress={() => void Linking.openURL("https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/")}>Boundaries adapted from BBS and OCHA ROAP via geoBoundaries (CC BY 3.0 IGO)</Text>
      </> : <>
      <View style={styles.row}>
        <Action title="Activity zones" icon="grid-on" selected={showZones} onPress={() => {
          setShowZones(!showZones);
          if (!showZones) setDensity(false);
        }} />
        <Action title="Incident pins" icon="place" selected={showIncidents} onPress={() => {
          setShowIncidents(!showIncidents);
          setSelectedReports([]);
        }} />
        <Action title="Report density" icon="layers" selected={density} onPress={() => {
          setDensity(!density);
          if (!density) setShowZones(false);
        }} />
        <Action title="My report pins" icon="person-outline" selected={showMyReports} onPress={() => {
          setShowMyReports(!showMyReports);
          setSelectedReports([]);
        }} />
        {saved.length ? <Action title="Saved place pins" icon="bookmark-outline" selected={showSaved} onPress={() => setShowSaved(!showSaved)} /> : null}
      </View>
      {showZones && <Text style={styles.body}>Green means lower, yellow elevated and red high reported activity. Zones use 90 days of public reports from at least three contributors. Unshaded areas are unknown. Start Going outside for trip alerts.</Text>}
      {density && <Text style={styles.body}>Density shows overlapping public reports of the selected types across all dates. Trip alerts use recent activity zones.</Text>}
      {showMyReports && myReportsStatus ? <Text accessibilityLiveRegion="polite" style={styles.body}>{myReportsStatus}</Text> : null}
      {showMyReports && myReports[0] ? <Action title="Zoom to my latest report" onPress={() => {
        setCenter([myReports[0].longitude, myReports[0].latitude]);
      }} /> : null}
      </>}
      {layersError ? <View style={styles.row}>
        <Text accessibilityLiveRegion="polite" style={styles.error}>{layersError}</Text>
        <Action title="Retry map data" onPress={() => { void loadLayers(); }} />
      </View> : null}
      {history ? null : incidents ? <Text accessibilityLiveRegion="polite" style={styles.body}>{incidents.length
        ? `${visibleIncidents.length} public report${visibleIncidents.length === 1 ? "" : "s"} with approximate locations.`
        : "No public reports with a location yet."}</Text> : !layersError ? <Text style={styles.body}>Loading public reports...</Text> : null}
      {!history && incidents?.length ? <View style={styles.row}>
        {["", ...new Set(incidents.map((incident) => incident.incidentType).filter(Boolean))].map((type) =>
          <Action key={type} title={type ? incidentLabel(type) : "All incident types"} selected={incidentType === type} onPress={() => {
            setIncidentType(type);
            setSelectedReports([]);
          }} />)}
        {visibleIncidents[0] && (showIncidents || density) ? <Action title="Zoom to latest report" onPress={() => {
          setCenter([visibleIncidents[0].longitude, visibleIncidents[0].latitude]);
        }} /> : null}
      </View> : null}
      {saved.length ? <View style={styles.row}>{saved.map((place) => <Action key={place.id} title={place.placeName} onPress={() =>
        select({ label: place.placeName, latitude: Number(place.latitude), longitude: Number(place.longitude) })} />)}</View> : null}
    </Panel>
    <Panel style={desktop && layout.directions}>
      <Text accessibilityRole="header" aria-level={2} style={styles.heading}>Directions</Text>
      <Text style={styles.label}>Starting point</Text>
      {origin ? <Text style={styles.body}>{origin.label}</Text> : null}
      <PlaceSearch placeholder="Find a starting point" onSelect={startAt} />
      <View style={styles.row}>
        <Action title="Start at my location" icon="my-location" onPress={() => { void locate(); }} />
        <Action title={pickOrigin ? "Cancel map selection" : "Pick start on map"} icon="place" selected={pickOrigin}
          onPress={() => setPickOrigin(!pickOrigin)} />
      </View>
      {pickOrigin ? <Text accessibilityLiveRegion="polite" style={styles.body}>Select a starting point on the map.</Text> : null}
      <Text style={styles.label}>Destination</Text>
      <Text style={styles.body}>{destination?.label ?? "Search or pick a point on the map."}</Text>
      <View style={styles.row}>
        {travelModes.map(([option, title, icon]) => <Action key={option} title={title} icon={icon} selected={mode === option}
          onPress={() => {
            if (option === mode && (route || busy)) return;
            setMode(option);
            if (origin && destination) void directions(option);
          }} />)}
      </View>
      <View style={styles.row}>
        <Action title={busy ? "Finding directions..." : "Show directions"} primary disabled={!origin || !destination || busy} onPress={() => { void directions(); }} />
        <Action title="Open transit directions" disabled={!destination} onPress={externalDirections} />
      </View>
      <Text accessibilityLiveRegion="polite" style={styles.body}>{route
        ? `${modeLabel} · ${route.kilometers.toFixed(1)} km · about ${Math.ceil(route.seconds / 60)} min`
        : busy ? `Finding a ${mode} route...` : !origin || !destination ? "Choose both endpoints to get a route." : ""}</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null}
    </Panel>
    </View>
  </SafetyScreen>;
}

function coordinates({ latitude, longitude }: Place) {
  return { latitude, longitude };
}

const layout = StyleSheet.create({
  columns: { gap: 16 },
  desktopColumns: { flexDirection: "row", alignItems: "flex-start" },
  map: { flex: 2.1 },
  directions: { flex: 1, minWidth: 300 },
  canvas: { height: 340, overflow: "hidden", borderRadius: 9, backgroundColor: palette.pale },
  largeCanvas: { height: 510 },
  preview: { position: "absolute", left: 10, bottom: 35, right: 10, maxWidth: 360, zIndex: 3,
    borderRadius: 10, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.paper, elevation: 7 },
  previewScroll: { maxHeight: 225 },
});
