import type { FeatureCollection, LineString, Point } from "geojson";
import palette from "../constants/palette.json";

export type Coordinate = [longitude: number, latitude: number];
export type MapProps = {
  center?: Coordinate;
  recenter?: number;
  points?: FeatureCollection<Point>;
  zoom?: number;
  route?: FeatureCollection<LineString>;
  areas?: import("./mapAreas").Areas;
  overview?: boolean;
  density?: boolean;
  showIncidentPins?: boolean;
  onPick?: (coordinate: Coordinate) => void;
  onPinsPress?: (ids: string[]) => void;
};

export const centerOfDhaka: Coordinate = [90.4125, 23.8103];
export const mapStyle = "https://tiles.openfreemap.org/styles/liberty";
export const emptyPoints: FeatureCollection<Point> = { type: "FeatureCollection", features: [] };
export const emptyRoute: FeatureCollection<LineString> = { type: "FeatureCollection", features: [] };

export const pinImage = require("../assets/images/map-pin.png");

export const markerColors = { saved: "#d92f73", current: "#1167dc", origin: "#00695c", destination: "#7227a0" };
function zoomScale(a: number, b: number, c: number, d: number):
    ["interpolate", ["linear"], ["zoom"], number, number, number, number, number, number, number, number] {
  return ["interpolate", ["linear"], ["zoom"], 6, a, 9, b, 12, c, 15, d];
}

export const densityPaint = {
  "heatmap-radius": zoomScale(7, 12, 20, 26),
  "heatmap-intensity": zoomScale(0.055, 0.16, 0.45, 0.95),
  "heatmap-opacity": 0.68,
};

export const specialMarkers = ["saved", "current", "origin", "destination"];

export function pin(coordinate: Coordinate, kind: string, pinId?: string, color?: string) {
  return {
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: coordinate },
    properties: { kind, pinId, color: color ?? markerColors[kind as keyof typeof markerColors] ?? palette.accent },
  };
}

export function routeBounds(route?: FeatureCollection<LineString>): [number, number, number, number] | undefined {
  const coordinates = route?.features[0]?.geometry.coordinates;
  if (!coordinates?.length) return;
  const [longitude, latitude] = coordinates[0];
  return coordinates.reduce<[number, number, number, number]>((bounds, [x, y]) => [
    Math.min(bounds[0], x), Math.min(bounds[1], y), Math.max(bounds[2], x), Math.max(bounds[3], y),
  ], [longitude, latitude, longitude, latitude]);
}
