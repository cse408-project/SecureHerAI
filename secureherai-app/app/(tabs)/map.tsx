import { ScrollView, Text, View } from "../../display/Primitives";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Keyboard, Linking, StyleSheet } from "react-native";
import { router, useFocusEffect, useIsFocused } from "expo-router";
import { useMapLocation } from "../../components/useMapLocation";
import SafetyMap from "../../components/SafetyMap";
import { activityAreas, historyAreas, type Zone, type Summary } from "../../components/mapAreas";
import { emptyRoute, pin, type Coordinate } from "../../components/SafetyMap.types";
import RouteSearch from "../../components/RouteSearch";
import { coordinateOf, type Place } from "../../components/PlaceSearch";
import { Action, Dialog, PageTitle, Panel, SafetyScreen, palette, styles, useDesktopWeb } from "../../components/SafetyUI";
import TripCard from "../../components/TripCard";
import api from "../../services/api";
import { listSavedPlaces, type SavedPlace } from "../../services/savedPlaces";
import MapReportPreview, { incidentLabel } from "../../components/MapReportPreview";
import { chooseRoute, type Route } from "../../services/routeChoice";
import { getIncidentTypeColor } from "../../utils/incidentHelpers";

type Incident = { id: string; latitude: number; longitude: number; incidentType: string; generated?: boolean };
type TravelMode = "walking" | "cycling" | "driving";
const travelModes = [["walking", "Walking", "directions-walk"], ["cycling", "Cycling", "directions-bike"], ["driving", "Driving", "directions-car"]] as const;

export default function MapScreen() {
  const desktop = useDesktopWeb();
  const focused = useIsFocused();
  const [pickOrigin, setPickOrigin] = useState(false);
  const [incidents, setIncidents] = useState<Incident[]>();
  const [country, setCountry] = useState(false);
  const [layersError, setLayersError] = useState("");
  const [saved, setSaved] = useState<SavedPlace[]>([]);
  const [manualStart, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [center, setCenter] = useState<Coordinate>();
  const [recenter, setRecenter] = useState(0);
  const [layers, setLayers] = useState(false);
  const [routeStart, setRouteStart] = useState<Place | null>(null);
  const pendingLocation = useRef<"start" | "end" | "center" | null>(null);
  const location = useMapLocation(useCallback((place: Place) => {
    const pending = pendingLocation.current;
    pendingLocation.current = null;
    if (!pending) { setCenter(previous => previous ?? coordinateOf(place)); return; }
    setCenter(coordinateOf(place));
    setRecenter(n => n + 1);
    if (pending === "end") setDestination(place);
    if (pending === "start") setPickOrigin(false);
  }, []));
  const origin = manualStart ?? routeStart ?? location.point;
  const [mode, setMode] = useState<TravelMode>("walking");
  const [zones, setZones] = useState<Zone[]>([]);
  const [routes, setRoute] = useState<Route | null>(null);
  const [lowerActivity, setLowerActivity] = useState(false);
  const choice = useMemo(() => routes && chooseRoute(routes,zones,lowerActivity),[routes,zones,lowerActivity]);
  const route = choice?.route;
  const [busy, setBusy] = useState(false);
  const [density, setDensity] = useState(false);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [history, setHistory] = useState(false);
  const [showZones, setShowZones] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState("");
  const periods = useMemo(() => [...new Set(summaries.map(row => row.period))].sort().reverse(), [summaries]);
  const period = periods.includes(selectedPeriod) ? selectedPeriod : periods[0];
  const areas = useMemo(() => history ? historyAreas(summaries.filter(row => row.period === period)) : showZones ? activityAreas(zones) : undefined,
    [history, summaries, period, showZones, zones]);
  const [normalPins, setNormalPins] = useState(true);
  const [densityPins, setDensityPins] = useState(false);
  const showIncidents = density ? densityPins : normalPins;
  const [showSaved, setShowSaved] = useState(true);
  const [showMyReports, setShowMyReports] = useState(false);
  const [myReports, setMyReports] = useState<Incident[]>([]);
  const [myReportsStatus, setMyReportsStatus] = useState("");
  const [incidentType, setIncidentType] = useState("");
  const [selectedReports, setSelectedReports] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string>();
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

  const types = useMemo(() => [...new Set((incidents ?? []).map(row => row.incidentType).filter(Boolean))], [incidents]);
  const generatedIds = useMemo(() => new Set(incidents?.filter(row => row.generated).map(row => row.id)), [incidents]);
  const visibleIncidents = useMemo(() => (incidents ?? []).filter((incident) => !incidentType || incident.incidentType === incidentType),
    [incidents, incidentType]);

  const generatedCount = visibleIncidents.filter(incident => incident.generated).length;
  const position = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: location.point ? [pin(coordinateOf(location.point), "current")] : [],
  }), [location.point]);

  const points = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: [
      ...(showSaved ? saved.map((place) => pin([Number(place.longitude), Number(place.latitude)], "saved", place.id)) : []),
      ...visibleIncidents.map((incident) => pin([incident.longitude, incident.latitude], "report", incident.id, incident.generated ? palette.accent : getIncidentTypeColor(incident.incidentType))),
      ...(showMyReports ? myReports.map((incident) => pin([incident.longitude, incident.latitude], "own-report", incident.id, palette.ink)) : []),
      ...(origin && (manualStart || destination) ? [pin(coordinateOf(origin), "origin")] : []),
      ...(destination ? [pin(coordinateOf(destination), "destination")] : []),
      ...position.features,
    ],
  }), [position, manualStart, saved, showSaved, visibleIncidents, showMyReports, myReports, origin, destination]);

  function clearRoute() {
    pendingLocation.current = null;
    setRouteStart(null);
    routeRequest.current?.abort();
    setRoute(null);
    setMessage("");
  }

  function startAt(place: Place) {
    setCountry(false);
    setOrigin(place);
    setCenter(coordinateOf(place));
    setPickOrigin(false);
    clearRoute();
  }

  function select(place: Place) {
    setCountry(false);
    setDestination(place);
    setCenter(coordinateOf(place));
    setPickOrigin(false);
    clearRoute();
  }

  function locate() {
    setCountry(false);
    if (!location.point) { pendingLocation.current = "center"; location.retry(); return; }
    setCenter(coordinateOf(location.point));
    setRecenter(n => n + 1);
    setSelectedReports([]);
  }

  async function directions(nextMode: TravelMode = mode) {
    setCountry(false);
    if (!origin || !destination) return;
    if (origin.latitude === destination.latitude && origin.longitude === destination.longitude) {
      setMessage("Choose different starting and destination points.");
      return;
    }
    routeRequest.current?.abort();
    const request = new AbortController();
    routeRequest.current = request;
    setMessage("");
    setRoute(null);
    setBusy(true);
    if (!manualStart) setRouteStart(origin);
    try {
      const result = await api.request<Route>("/map/route", {
        method: "POST", body: JSON.stringify({ origin: coordinates(origin), destination: coordinates(destination), mode: nextMode, compare: true }),
        signal: request.signal,
      });
      if (!request.signal.aborted) setRoute(result);
    } catch (error) {
      if (!request.signal.aborted) {
        setRouteStart(null);
        setMessage(error instanceof Error ? error.message : "Directions are unavailable.");
      }
    } finally {
      if (routeRequest.current === request) {
        if (request.signal.aborted) setRouteStart(null);
        routeRequest.current = null;
        setBusy(false);
      }
    }
  }

  const readyToRoute = focused && !!origin && !!destination && !routes && !busy && !message && !history;
  const requestDirections = useEffectEvent(() => { void directions(); });
  useEffect(() => {
    if (!readyToRoute) return;
    const timer = setTimeout(() => requestDirections(), 250);
    return () => clearTimeout(timer);
  }, [readyToRoute, origin, destination]);

  const routeLayer = useMemo(() => route ? {
    type: "FeatureCollection" as const,
    features: [{ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: route.coordinates }, properties: {} }],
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

  const selectedIds = new Set(selectedReports);
  const matchingReports = selectedIds.size ? [
    ...(showIncidents ? visibleIncidents : []), ...(showMyReports ? myReports : []),
  ].filter(incident => selectedIds.has(incident.id)) : [];
  const matchingPlaces = showSaved ? saved.filter((place) => selectedIds.has(place.id)) : [];
  const availableIds = new Set([...matchingReports, ...matchingPlaces].map(item => item.id));
  const previewIds = selectedReports.filter(id => availableIds.has(id));
  const previewIndex = previewIds.findIndex(id => id === previewId);
  const previewReport = matchingReports.find((incident) => incident.id === previewId);
  const previewPlace = matchingPlaces.find((place) => place.id === previewId);
  const modeLabel = travelModes.find(([value]) => value === mode)?.[1];

  const districtButton = <Action title="District history" icon="history" variant="quiet" onPress={() => {
    setSelectedReports([]); setLayers(false); setCountry(false); setHistory(true);
  }} />;

  function chooseCurrent(start: boolean) {
    setCountry(false);
    clearRoute();
    if (start) setOrigin(null);
    else setDestination(null);
    if (!location.point) {
      pendingLocation.current = start ? "start" : "end";
      location.retry();
      return;
    }
    if (start) { locate(); setPickOrigin(false); }
    else { select(location.point); if (!manualStart) setPickOrigin(true); }
  }

  const endpoints = <View style={{ gap: 8 }}>
    {([true, false] as const).map(start => <RouteSearch key={String(start)} start={start} active={pickOrigin === start}
      selected={start ? origin : destination} saved={saved}
      onFocus={() => { setPickOrigin(start); setSelectedReports([]); }}
      onChoose={start ? startAt : select} onLocate={() => chooseCurrent(start)} />)}
  </View>;

  return <SafetyScreen>
    <PageTitle title="Safety map" action={!desktop ? <TripCard compact /> : undefined} />
    <View style={[layout.columns, desktop && layout.desktopColumns]}>
    <Panel style={desktop && layout.map}>
      <View style={styles.row}>
        {history ? <>
          <Action title="Back to map" icon="arrow-back" onPress={() => setHistory(false)} />
          <Action title="Browse archive" icon="library-books" onPress={() => router.push("/archive")} />
        </> : <>
          <Action title={location.error ? "Retry location" : "My location"} icon="my-location" onPress={locate} />
          <Action title="Layers" icon="layers" selected={layers} onPress={() => setLayers(!layers)} />
          {desktop && districtButton}
        </>}
      </View>
      {!!location.error && <Text style={styles.error}>{location.error}</Text>}
      {!desktop && !history && endpoints}
      {!history && generatedIds.size > 0 ? <View style={[styles.row, layout.summary]}>
        <View style={layout.dot} />
        <Text style={[styles.label, { flex: 1 }]} accessibilityLiveRegion="polite">
          {visibleIncidents.length.toLocaleString()} reports · {generatedCount.toLocaleString()} generated
        </Text>
        <Action title="See all" variant="quiet" onPress={() => {
          setSelectedReports([]); setCountry(true); setRecenter(n => n + 1);
        }} />
      </View> : null}
      <View style={[layout.canvas, desktop && layout.largeCanvas]}>
        <SafetyMap center={center} recenter={recenter} points={history ? position : points} route={history ? undefined : routeLayer}
          zoom={location.point || manualStart || destination ? 15 : 11}
          areas={areas} overview={history || country} density={!history && density} showIncidentPins={showIncidents}
          onPinsPress={history ? ([id]) => {
            if (id.startsWith("district:")) router.push({ pathname: "/archive", params: { district: id.slice(9), year: period } });
          } : (ids) => {
            const ordered = [...ids].sort((a, b) => Number(generatedIds.has(a)) - Number(generatedIds.has(b)));
            setSelectedReports(ordered);
            setPreviewId(ordered[0]);
          }}
          onPick={history ? undefined : ([longitude, latitude]) => {
            Keyboard.dismiss();
            setSelectedReports([]);
            (pickOrigin ? startAt : select)({ label: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`, longitude, latitude });
          }} />
        {previewReport || previewPlace ? <View style={layout.preview}>
          <ScrollView style={layout.previewScroll} contentContainerStyle={{ gap: 8, padding: 12 }}>
            <View style={styles.row}>
              {previewIds.length > 1 ? <>
                <Text style={styles.label}>{previewIndex + 1} of {previewIds.length} pins</Text>
                <Action title="Next pin" variant="quiet" onPress={() => setPreviewId(previewIds[(previewIndex + 1) % previewIds.length])} />
              </> : null}
              <Action title="Close map preview" icon="close" variant="quiet" onPress={() => setSelectedReports([])} />
            </View>
            {previewReport ? <MapReportPreview key={previewReport.id} reportId={previewReport.id}
              type={previewReport.incidentType} generated={previewReport.generated} onZoom={() => {
                setCountry(false); setRecenter(n => n + 1);
                setCenter([previewReport.longitude, previewReport.latitude]); setSelectedReports([]);
              }} /> : null}
            {previewPlace ? <>
              <Text accessibilityRole="header" style={styles.heading}>{previewPlace.placeName}</Text>
              {previewPlace.address ? <Text style={styles.body} numberOfLines={2}>{previewPlace.address}</Text> : null}
              <View style={styles.row}>
                <Action title="View saved place" icon="arrow-forward" onPress={() => router.push({ pathname: "/places/details", params: { id: previewPlace.id } })} />
                <Action title="Set as start" onPress={() => {
                  startAt({ label: previewPlace.placeName, latitude: Number(previewPlace.latitude), longitude: Number(previewPlace.longitude) });
                  setSelectedReports([]);
                }} />
                <Action title="Set as destination" icon="directions" onPress={() => {
                  select({ label: previewPlace.placeName, latitude: Number(previewPlace.latitude), longitude: Number(previewPlace.longitude) });
                  setSelectedReports([]);
                }} />
              </View>
            </> : null}
          </ScrollView>
        </View> : null}
      </View>
      {history ? <>
        <View style={styles.row}>{periods.map(value => <Action key={value} title={value} selected={value===period}
          onPress={() => setSelectedPeriod(value)} />)}</View>
        <Text style={styles.label}>{areas?.features.length} districts with published history {period}</Text>
        <Text copy style={styles.body}>{period?.length===4 ? "The Daily Star crime articles naming each district. Counts reflect news coverage." : "Historical news reports of sexual violence from Mendeley Data."}</Text>
        <Text copy style={styles.body}>Select a shaded district to see its history. Purple shows historical record counts, from light to dark (1-9, 10-24, 25+). These totals do not trigger zone warnings.</Text>
        <Text style={styles.body} accessibilityRole="link" onPress={() => void Linking.openURL("https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/")}>Boundaries adapted from BBS and OCHA ROAP via geoBoundaries (CC BY 3.0 IGO)</Text>
      </> : null}
      <Dialog title="Map layers" visible={layers && !history} onClose={() => setLayers(false)}>
      <View style={styles.row}>
        <Action title="Done" primary icon="done" onPress={() => setLayers(false)} />
        {!desktop && districtButton}
      </View>
      <Text copy style={styles.body}>Blue dot: your location. Pink ring: saved place. Pins: reports.</Text>
      <View style={styles.row}>
        <Action title="Activity zones" icon="grid-on" selected={showZones} onPress={() => {
          setShowZones(!showZones);
          if (!showZones) { setDensity(false); setSelectedReports([]); }
        }} />
        <Action title="Incident pins" icon="place" selected={showIncidents} onPress={() => {
          if (density) setDensityPins(!densityPins);
          else setNormalPins(!normalPins);
          setSelectedReports([]);
        }} />
        <Action title="Report density" icon="layers" selected={density} onPress={() => {
          setSelectedReports([]);
          setDensity(!density);
          if (!density) setShowZones(false);
        }} />
        <Action title="My report pins" icon="person-outline" selected={showMyReports} onPress={() => {
          setShowMyReports(!showMyReports);
          setSelectedReports([]);
        }} />
        {saved.length ? <Action title="Saved place pins" icon="bookmark-outline" selected={showSaved} onPress={() => setShowSaved(!showSaved)} /> : null}
      </View>
      {generatedIds.size > 0 && <Text copy style={styles.body}>Purple pins are generated reports. They count toward density, activity zones and zone warnings.</Text>}
      {showZones && <Text copy style={styles.body}>Green means lower, yellow elevated and red high reported activity. Zones use 90 days of public reports from at least three contributors. Unshaded areas are unknown. Start Safety Mode for zone warnings.</Text>}
      {density && <Text copy style={styles.body}>Density shows overlapping public reports of the selected types across all dates. Zone warnings use recent activity zones.</Text>}
      {showMyReports && myReportsStatus ? <Text accessibilityLiveRegion="polite" style={styles.body}>{myReportsStatus}</Text> : null}
      {showMyReports && myReports[0] ? <Action title="Zoom to my latest report" onPress={() => {
        setLayers(false); setCountry(false); setRecenter(n => n + 1); setCenter([myReports[0].longitude, myReports[0].latitude]);
      }} /> : null}
      {incidents ? <Text copy accessibilityLiveRegion="polite" style={styles.body}>{incidents.length
        ? `${visibleIncidents.length} public report${visibleIncidents.length === 1 ? "" : "s"} with approximate locations.`
        : "No public reports with a location yet."}</Text> : !layersError ? <Text copy style={styles.body}>Loading public reports...</Text> : null}
      {types.length ? <View style={styles.row}>
        {["", ...types].map((type) =>
          <Action key={type} title={type ? incidentLabel(type) : "All incident types"} selected={incidentType === type} onPress={() => {
            setIncidentType(type);
            setSelectedReports([]);
          }} />)}
        {visibleIncidents[0] && (showIncidents || density) ? <Action title="Zoom to latest report" onPress={() => {
          setLayers(false); setCountry(false); setRecenter(n => n + 1); setCenter([visibleIncidents[0].longitude, visibleIncidents[0].latitude]);
        }} /> : null}
      </View> : null}
      <Action title="Manage saved places" icon="bookmark-outline" onPress={() => { setLayers(false); router.push("/places/manage"); }} />
      </Dialog>
      {layersError ? <View style={styles.row}>
        <Text accessibilityLiveRegion="polite" style={styles.error}>{layersError}</Text>
        <Action title="Retry map data" onPress={() => { void loadLayers(); }} />
      </View> : null}
    </Panel>
    <View style={[layout.columns, desktop && layout.directions]}>
    {!history && (desktop || destination) ? <Panel>
      <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Directions</Text>
      {desktop && endpoints}
      {destination && <>
      <View style={styles.row}>
        <Action title="Swap" icon="swap-vert" disabled={!origin} onPress={() => {
          if (!origin) return;
          clearRoute();
          setOrigin(destination);
          setDestination({ ...origin, label: manualStart ? origin.label : "Previous location" });
          setPickOrigin(false);
        }} />
        <Action title="Reset" icon="refresh" variant="quiet" onPress={() => {
          clearRoute(); setDestination(null); setOrigin(null); setPickOrigin(false);
          if (location.point) locate();
        }} />
      </View>
      <View style={styles.row}>
        {travelModes.map(([option, title, icon]) => <Action key={option} title={title} icon={icon} selected={mode === option}
          onPress={() => {
            if (option === mode && (route || busy)) return;
            setMode(option);
            if (origin && destination) void directions(option);
          }} />)}
      </View>
      <View style={styles.row}>
        <Action title="Shortest" icon="straighten" selected={!lowerActivity} onPress={() => setLowerActivity(false)} />
        <Action title="Lower activity" icon="shield" selected={lowerActivity} onPress={() => setLowerActivity(true)} />
      </View>
      {lowerActivity && <Text copy style={styles.body}>Uses recent reports. Conditions can change.</Text>}
      {choice && <Text copy style={styles.body}>{choice.note}</Text>}
      {choice?.generated && <Text copy style={styles.body}>Includes generated reports</Text>}
      <View style={styles.row}>
        <Action loading={Boolean(busy)} title={busy ? "Finding directions..." : "Show directions"} primary disabled={!origin || !destination || busy} onPress={() => { void directions(); }} />
        <Action title="Transit" icon="open-in-new" variant="quiet" disabled={!destination} onPress={externalDirections} />
      </View>
      <Text copy accessibilityLiveRegion="polite" style={styles.body}>{route
        ? `${modeLabel} · ${route.kilometers.toFixed(1)} km · about ${Math.ceil(route.seconds / 60)} min`
        : busy ? `Finding a ${mode} route...` : !origin || !destination ? "Choose both endpoints to get a route." : ""}</Text>
      {message ? <Text copy accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null}
      </>}
    </Panel> : null}
    {desktop && <TripCard compact />}
    </View>
    </View>
  </SafetyScreen>;
}

function coordinates({ latitude, longitude }: Place) {
  return { latitude, longitude };
}

const layout = StyleSheet.create({
  summary: { borderRadius: 9, backgroundColor: palette.pale, paddingHorizontal: 12 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: palette.accent },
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
