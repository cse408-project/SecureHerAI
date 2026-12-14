import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";

export type Areas = FeatureCollection<Polygon | MultiPolygon, { color: string; district?: string }>;
export type Zone = { latitudeCell: number; longitudeCell: number; level: "GREEN" | "YELLOW" | "RED" };
export type Summary = { period: string; district: string; records: number };
export const emptyAreas: Areas = { type: "FeatureCollection", features: [] };
const colors = { GREEN: "#17864e", YELLOW: "#edaf08", RED: "#ce2341" };

export function activityAreas(zones: Zone[]): Areas {
  return { type: "FeatureCollection", features: zones.map(({ latitudeCell: y, longitudeCell: x, level }) => ({
    type: "Feature", properties: { color: colors[level] },
    geometry: { type: "Polygon", coordinates: [[
      [x / 100, y / 100], [(x + 1) / 100, y / 100], [(x + 1) / 100, (y + 1) / 100],
      [x / 100, (y + 1) / 100], [x / 100, y / 100],
    ]] },
  })) };
}

export function historyAreas(entries: Summary[]): Areas {
  const shapes: Record<string, MultiPolygon["coordinates"]> = require("../assets/districts.json");
  const totals = new Map<string, number>();
  for (const row of entries) totals.set(row.district, (totals.get(row.district) ?? 0) + row.records);
  const features: Areas["features"] = [];
  for (const [district, total] of totals) {
    if (!Object.prototype.hasOwnProperty.call(shapes, district)) continue;
    features.push({ type: "Feature", properties: {
      district, color: total >= 25 ? "#502188" : total >= 10 ? "#8961be" : "#baa3df",
    }, geometry: { type: "MultiPolygon", coordinates: shapes[district] } });
  }
  return { type: "FeatureCollection", features };
}
