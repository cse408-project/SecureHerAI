import { useReducedMotion } from "./Motion";
import { emptyAreas } from "./mapAreas";
import palette from "../constants/palette.json";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as LibreMap } from "maplibre-gl";
import { Asset } from "expo-asset";
import "maplibre-gl/dist/maplibre-gl.css";
import { centerOfDhaka, densityPaint, emptyPoints, emptyRoute, mapStyle, pinImage, routeBounds, specialMarkers, markerColors, type MapProps } from "./SafetyMap.types";

export default function SafetyMap(props: MapProps) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<LibreMap | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; }, [props]);
  const reduced = useReducedMotion();
  const duration = reduced ? 0 : 420;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let stopped = false;
    let observer: ResizeObserver | undefined;
    void import("maplibre-gl").then(({ Map, NavigationControl }) => {
      if (stopped || !container.current) return;
      const map = new Map({
        container: container.current, style: mapStyle, center: latest.current.center ?? centerOfDhaka,
        zoom: 12, maxZoom: 19,
      });
      instance.current = map;
      observer = new ResizeObserver(() => map.resize());
      observer.observe(container.current);
      map.addControl(new NavigationControl({ showCompass: false }));
      map.on("error", (event) => { if (!map.getSource("locations") && !("sourceId" in event)) setError(true); });
      map.on("click", (event) => {
        if (latest.current.onPinsPress && map.getLayer("places")) {
          const { x, y } = event.point;
          // Hit-test the current coordinates even while MapLibre is rebuilding the symbol tiles.
          const hits: { id: string; distance: number }[] = [];
          const symbols = map.getLayer("places")?.type === "symbol";
          for (const feature of latest.current.points?.features ?? []) {
            const { pinId, kind } = feature.properties ?? {};
            if (typeof pinId !== "string" || (kind === "report" && latest.current.showIncidentPins === false)) continue;
            const [lng, lat] = feature.geometry.coordinates;
            const point = map.project([lng, lat]);
            const anchored = symbols && kind !== "saved";
            const dx = point.x - x;
            const dy = point.y - y - (anchored ? 13 : 0);
            if (Math.abs(dx) <= 15 && Math.abs(dy) <= (anchored ? 19 : 15)) {
              hits.push({ id: pinId, distance: dx * dx + dy * dy });
            }
          }
          const ids = hits.sort((a, b) => a.distance - b.distance).map(hit => hit.id);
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
          filter: ["==", ["get", "kind"], "report"], paint: densityPaint });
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
        map.addLayer({ id: "saved", source: "locations", type: "circle", filter: ["==", ["get","kind"], "saved"],
          paint: { "circle-radius": 10, "circle-color": markerColors.saved, "circle-stroke-width": 2, "circle-stroke-color": palette.paper } });
        map.addLayer({ id: "saved-center", source: "locations", type: "circle", filter: ["==", ["get","kind"], "saved"],
          paint: { "circle-radius": 4, "circle-color": palette.paper } });
        map.addLayer({ id: "endpoints", source: "locations", type: "circle", filter: ["in", ["get","kind"], ["literal", ["origin","destination"]]],
          paint: { "circle-color": ["get","color"], "circle-radius": 12, "circle-stroke-width": 2, "circle-stroke-color": palette.paper, "circle-translate": [0,-16] } });
        map.addLayer({ id: "accuracy", source: "locations", type: "circle", filter: ["==", ["get","kind"], "current"],
          paint: { "circle-color": markerColors.current, "circle-opacity": 0.2, "circle-radius": 16 } });
        map.addLayer({ id: "current", source: "locations", type: "circle", filter: ["==", ["get","kind"], "current"],
          paint: { "circle-color": markerColors.current, "circle-radius": 7, "circle-stroke-color": palette.paper, "circle-stroke-width": 2 } });
        if (map.getStyle().glyphs) map.addLayer({ id: "letters", source: "locations", type: "symbol", filter: ["in", ["get","kind"], ["literal", ["origin","destination"]]],
          layout: { "text-field": ["case", ["==", ["get","kind"], "origin"], "A", "B"], "text-size": 14, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true, "text-ignore-placement": true },
          paint: { "text-color": palette.paper, "text-halo-color": palette.paper, "text-halo-width": 0.3, "text-translate": [0,-16] } });
        setReady(true);
      });
    }).catch(() => { if (!stopped) setError(true); });
    return () => { stopped = true; observer?.disconnect(); instance.current?.remove(); instance.current = null; };
  }, []);

  useEffect(() => {
    const map = instance.current;
    if (!ready || !map) return;
    (map.getSource("activity") as GeoJSONSource).setData(props.areas ?? emptyAreas);
    (map.getSource("locations") as GeoJSONSource).setData(props.points ?? emptyPoints);
    (map.getSource("itinerary") as GeoJSONSource).setData(props.route ?? emptyRoute);
    map.setLayoutProperty("density", "visibility", props.density ? "visible" : "none");
    map.setFilter("places", ["!", ["in", ["get","kind"], ["literal", props.showIncidentPins === false ? [...specialMarkers, "report"] : specialMarkers]]]);
  }, [ready, props.areas, props.points, props.route, props.density, props.showIncidentPins]);

  const lng = props.center?.[0];
  const lat = props.center?.[1];
  useEffect(() => {
    if (!ready) return;
    if (props.overview) instance.current?.fitBounds([[88, 20.5], [92.8, 26.7]], { padding: 18, duration });
    else instance.current?.easeTo({ duration, center: lng != null && lat != null ? [lng, lat] : centerOfDhaka, zoom: props.zoom ?? (lng != null ? 14 : 12) });
  }, [ready, duration, lng, lat, props.overview, props.recenter, props.zoom]);

  useEffect(() => {
    const bounds = routeBounds(props.route);
    if (ready && !props.overview && bounds) instance.current?.fitBounds(bounds, { padding: 45, maxZoom: 16, duration });
  }, [ready, duration, props.route, props.overview]);

  return <div style={{ height: "100%", width: "100%", position: "relative" }}>
    <div ref={container} role="region" aria-label="OpenStreetMap" style={{ height: "100%", width: "100%" }} />
    {!ready || error ? <div role="status" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
      <span style={{ background: palette.paper, color: error ? palette.danger : palette.muted, border: `1px solid ${palette.line}`,
        padding: "10px 14px", borderRadius: 8, fontSize: 14 }}>{error ? "The map could not load." : "Loading map..."}</span>
    </div> : null}
  </div>;
}
