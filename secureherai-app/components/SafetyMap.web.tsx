import { emptyAreas } from "./mapAreas";
import palette from "../constants/palette.json";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as LibreMap } from "maplibre-gl";
import { Asset } from "expo-asset";
import "maplibre-gl/dist/maplibre-gl.css";
import { centerOfDhaka, emptyPoints, emptyRoute, mapStyle, pinImage, routeBounds, type MapProps } from "./SafetyMap.types";

export default function SafetyMap(props: MapProps) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<LibreMap | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; }, [props]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let stopped = false;
    void import("maplibre-gl").then(({ Map, NavigationControl }) => {
      if (stopped || !container.current) return;
      const map = new Map({
        container: container.current, style: mapStyle, center: latest.current.center ?? centerOfDhaka,
        zoom: 12, maxZoom: 19,
      });
      instance.current = map;
      map.addControl(new NavigationControl({ showCompass: false }));
      map.on("error", (event) => { if (!map.getSource("locations") && !("sourceId" in event)) setError(true); });
      map.on("click", (event) => {
        if (latest.current.onPinsPress && map.getLayer("places")) {
          const { x, y } = event.point;
          const ids = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: ["places"] })
            .flatMap(({ properties }) => typeof properties.pinId === "string" ? [properties.pinId] : []);
          if (ids.length) {
            latest.current.onPinsPress([...new Set(ids)]);
            return;
          }
        }
        if (latest.current.overview && latest.current.onPinsPress && map.getLayer("areas")) {
          const district = map.queryRenderedFeatures(event.point, { layers: ["areas"] })[0]?.properties.district;
          if (district) return latest.current.onPinsPress(["district:" + district]);
        }
        latest.current.onPick?.([event.lngLat.lng, event.lngLat.lat]);
      });
      map.once("load", async () => {
        const icon = await map.loadImage(Asset.fromModule(pinImage).uri).catch(() => null);
        if (stopped) return;
        setError(false);
        map.addSource("activity", { type: "geojson", data: emptyAreas });
        map.addLayer({ id: "areas", source: "activity", type: "fill",
          paint: { "fill-color": ["get", "color"], "fill-opacity": 0.42, "fill-outline-color": ["get", "color"] } });
        map.addSource("locations", { type: "geojson", data: emptyPoints });
        map.addSource("itinerary", { type: "geojson", data: emptyRoute });
        map.addLayer({ id: "density", source: "locations", type: "heatmap",
          filter: ["==", ["get", "kind"], "report"], paint: { "heatmap-radius": 24, "heatmap-opacity": 0.65 } });
        map.addLayer({ id: "route", source: "itinerary", type: "line",
          paint: { "line-color": palette.accent, "line-width": 5, "line-opacity": 0.92 } });
        if (icon) {
          map.addImage("safety-pin", icon.data, { sdf: true });
          map.addLayer({ id: "places", source: "locations", type: "symbol",
            layout: { "icon-image": "safety-pin", "icon-anchor": "bottom", "icon-size": 0.8, "icon-allow-overlap": true, "icon-ignore-placement": true },
            paint: { "icon-color": ["get", "color"], "icon-halo-color": palette.paper, "icon-halo-width": 1.2 } });
        } else {
          map.addLayer({ id: "places", source: "locations", type: "circle",
            paint: { "circle-color": ["get", "color"], "circle-radius": 8, "circle-stroke-width": 2, "circle-stroke-color": palette.paper } });
        }
        setReady(true);
      });
    }).catch(() => { if (!stopped) setError(true); });
    return () => { stopped = true; instance.current?.remove(); instance.current = null; };
  }, []);

  useEffect(() => {
    const map = instance.current;
    if (!ready || !map) return;
    (map.getSource("activity") as GeoJSONSource).setData(props.areas ?? emptyAreas);
    (map.getSource("locations") as GeoJSONSource).setData(props.points ?? emptyPoints);
    (map.getSource("itinerary") as GeoJSONSource).setData(props.route ?? emptyRoute);
    map.setLayoutProperty("density", "visibility", props.density ? "visible" : "none");
    map.setFilter("places", props.showIncidentPins === false ? ["!=", ["get", "kind"], "report"] : null);
  }, [ready, props.areas, props.points, props.route, props.density, props.showIncidentPins]);

  const lng = props.center?.[0];
  const lat = props.center?.[1];
  useEffect(() => {
    if (!ready) return;
    if (props.overview) instance.current?.fitBounds([[88, 20.5], [92.8, 26.7]], { padding: 18 });
    else instance.current?.easeTo({ center: lng != null && lat != null ? [lng, lat] : centerOfDhaka, zoom: lng != null ? 14 : 12 });
  }, [ready, lng, lat, props.overview]);

  useEffect(() => {
    const bounds = routeBounds(props.route);
    if (ready && !props.overview && bounds) instance.current?.fitBounds(bounds, { padding: 45, maxZoom: 16 });
  }, [ready, props.route, props.overview]);

  return <div style={{ height: "100%", width: "100%", position: "relative" }}>
    <div ref={container} role="region" aria-label="OpenStreetMap" style={{ height: "100%", width: "100%" }} />
    {!ready || error ? <div role="status" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
      <span style={{ background: palette.paper, color: error ? palette.danger : palette.muted, border: `1px solid ${palette.line}`,
        padding: "10px 14px", borderRadius: 8, fontSize: 14 }}>{error ? "The map could not load." : "Loading map..."}</span>
    </div> : null}
  </div>;
}
