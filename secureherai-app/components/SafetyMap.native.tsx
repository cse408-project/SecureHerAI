import { Text, View } from "../display/Primitives";
import { emptyAreas } from "./mapAreas";
import palette from "../constants/palette.json";
import { useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { Map, Camera, GeoJSONSource, Images, Layer, type CameraRef, type MapRef } from "@maplibre/maplibre-react-native";
import { centerOfDhaka, densityPaint, emptyPoints, emptyRoute, mapStyle, pinImage, routeBounds, specialMarkers, markerColors, type MapProps } from "./SafetyMap.types";

export default function SafetyMap({ center, recenter, points, zoom, areas, overview, route, density, showIncidentPins, onPick, onPinsPress }: MapProps) {
  const camera = useRef<CameraRef>(null);
  const map = useRef<MapRef>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const lng = center?.[0];
  const lat = center?.[1];
  useEffect(() => {
    if (!ready) return;
    if (overview) camera.current?.fitBounds([88, 20.5, 92.8, 26.7], { padding: { top: 18, right: 18, bottom: 18, left: 18 }, duration: 250 });
    else camera.current?.easeTo({ center: lng != null && lat != null ? [lng, lat] : centerOfDhaka, zoom: zoom ?? (lng != null ? 14 : 12), duration: 250 });
  }, [ready, lng, lat, overview, recenter, zoom]);

  useEffect(() => {
    const bounds = routeBounds(route);
    if (ready && !overview && bounds) camera.current?.fitBounds(bounds, { padding: { top: 45, left: 45, bottom: 45, right: 45 }, duration: 250 });
  }, [ready, route, overview]);

  return <View style={{ flex: 1 }}>
    <Map ref={map} style={{ flex: 1 }} mapStyle={mapStyle} onDidFinishLoadingMap={() => { setReady(true); setError(false); }}
      onDidFailLoadingMap={() => setError(true)}
      onPress={async ({ nativeEvent: { lngLat, point } }) => {
        if (ready && onPinsPress) {
          const [x, y] = point;
          const hits = await map.current?.queryRenderedFeatures([[x - 8, y - 8], [x + 8, y + 8]], { layers: ["places", "saved"] }).catch(() => []);
          const ids = hits?.flatMap(({ properties }) => typeof properties?.pinId === "string" ? [properties.pinId] : []);
          if (ids?.length) {
            onPinsPress([...new Set(ids)]);
            return;
          }
          if (overview) {
            const areas = await map.current?.queryRenderedFeatures([[x - 1, y - 1], [x + 1, y + 1]], { layers: ["areas"] });
            const district = areas?.[0]?.properties?.district;
            if (district) return onPinsPress(["district:" + district]);
          }
        }
        if (lngLat) onPick?.([lngLat[0], lngLat[1]]);
      }}>
      <Camera ref={camera} initialViewState={{ center: center ?? centerOfDhaka, zoom: 12 }} />
      <Images images={{ "safety-pin": { source: pinImage, sdf: true } }} />
      <GeoJSONSource id="activity" data={areas ?? emptyAreas}>
        <Layer id="areas" type="fill" paint={{ "fill-color": ["get", "color"], "fill-opacity": 0.42, "fill-outline-color": ["get", "color"] }} />
      </GeoJSONSource>
      <GeoJSONSource id="locations-density" data={points ?? emptyPoints}>
        {density ? <Layer id="density" type="heatmap" filter={["==", ["get", "kind"], "report"]}
          paint={densityPaint} /> : null}
      </GeoJSONSource>
      <GeoJSONSource id="itinerary" data={route ?? emptyRoute}>
        <Layer id="route" type="line" paint={{ "line-color": palette.accent, "line-width": 5, "line-opacity": 0.92 }} />
      </GeoJSONSource>
      <GeoJSONSource id="locations" data={points ?? emptyPoints}>
        <Layer id="places" type="symbol" filter={["!", ["in", ["get","kind"], ["literal", showIncidentPins === false ? [...specialMarkers, "report"] : specialMarkers]]]}
          layout={{ "icon-image": "safety-pin", "icon-anchor": "bottom", "icon-size": 0.8, "icon-allow-overlap": true, "icon-ignore-placement": true }}
          paint={{ "icon-color": ["get", "color"], "icon-halo-color": palette.paper, "icon-halo-width": 1.2 }} />
        <Layer id="saved" type="circle" filter={["==", ["get","kind"], "saved"]}
          paint={{ "circle-radius": 10, "circle-color": markerColors.saved, "circle-stroke-width": 2, "circle-stroke-color": palette.paper }} />
        <Layer id="saved-center" type="circle" filter={["==", ["get","kind"], "saved"]}
          paint={{ "circle-radius": 4, "circle-color": palette.paper }} />
        <Layer id="endpoints" type="circle" filter={["in", ["get","kind"], ["literal", ["origin","destination"]]]}
          paint={{ "circle-color": ["get","color"], "circle-radius": 12, "circle-stroke-width": 2, "circle-stroke-color": palette.paper, "circle-translate": [0,-16] }} />
        <Layer id="accuracy" type="circle" filter={["==", ["get","kind"], "current"]}
          paint={{ "circle-color": markerColors.current, "circle-opacity": 0.2, "circle-radius": 16 }} />
        <Layer id="current" type="circle" filter={["==", ["get","kind"], "current"]}
          paint={{ "circle-color": markerColors.current, "circle-radius": 7, "circle-stroke-color": palette.paper, "circle-stroke-width": 2 }} />
        <Layer id="letters" type="symbol" filter={["in", ["get","kind"], ["literal", ["origin","destination"]]]}
          layout={{ "text-field": ["case", ["==", ["get","kind"], "origin"], "A", "B"], "text-size": 14, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true, "text-ignore-placement": true }}
          paint={{ "text-color": palette.paper, "text-halo-color": palette.paper, "text-halo-width": 0.3, "text-translate": [0,-16] }} />
      </GeoJSONSource>
    </Map>
    {!ready || error ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { justifyContent: "center", alignItems: "center" }]}>
      <Text copy accessibilityLiveRegion="polite" style={{ backgroundColor: palette.paper, color: error ? palette.danger : palette.muted,
        borderColor: palette.line, borderWidth: 1, padding: 12, borderRadius: 8 }}>
        {error ? "The map could not load." : "Loading map..."}
      </Text>
    </View> : null}
  </View>;
}
