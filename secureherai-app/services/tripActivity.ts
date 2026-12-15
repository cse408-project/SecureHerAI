import type { LocationObject } from "expo-location";
import api from "./api";

export type ActivityLevel = "UNKNOWN" | "GREEN" | "YELLOW" | "RED";
type AreaCell = { latitudeCell: number; longitudeCell: number; level: ActivityLevel; generated?: boolean; score?: number };
type AreaActivity = { days: number; version: number; expiresAt: string; cells: AreaCell[] };
export type TripCheck = {
  level: ActivityLevel;
  generated?: boolean;
  lastUpdate?: number;
  pendingLevel?: ActivityLevel;
  pendingSince?: number;
  lastNotification?: number;
};

export const activityLabels: Record<ActivityLevel, string> = {
  UNKNOWN: "Unknown",
  GREEN: "Lower reported activity",
  YELLOW: "Elevated reported activity",
  RED: "High reported activity",
};

export function activityLabel(level: ActivityLevel, generated?: boolean) {
  return generated && level !== "UNKNOWN" ? "Includes generated reports · " + activityLabels[level] : activityLabels[level];
}

let cache: { latitudeCell: number; longitudeCell: number; report: AreaActivity } | undefined;

export function coarseFix(location: LocationObject) {
  const { latitude, longitude, accuracy } = location.coords;
  const age = Date.now() - location.timestamp;
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 250
      || !Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180
      || !Number.isFinite(age) || age < -10000 || age > 30000) return null;
  return { latitudeCell: Math.min(8999, Math.floor(latitude * 100)),
    longitudeCell: Math.min(17999, Math.floor(longitude * 100)), accuracyMeters: accuracy,
    observedAt: new Date(location.timestamp).toISOString() };
}

export async function checkArea(current: TripCheck, location: LocationObject): Promise<TripCheck> {
  const area = coarseFix(location);
  if (!area) return { ...current, level: "UNKNOWN", generated: false, pendingLevel: undefined, pendingSince: undefined };
  if (current.lastUpdate != null && location.timestamp <= current.lastUpdate) return current;
  const { latitudeCell, longitudeCell } = area;
  const now = Date.now();
  if (!cache || now >= Date.parse(cache.report.expiresAt) || Math.abs(latitudeCell - cache.latitudeCell) > 2
      || Math.abs(longitudeCell - cache.longitudeCell) > 2) {
    const report = await api.request<AreaActivity>(`/safety/area-activity?latitudeCell=${latitudeCell}&longitudeCell=${longitudeCell}`);
    cache = { latitudeCell, longitudeCell, report };
  }
  const cell = cache.report.cells.find(item => item.latitudeCell === latitudeCell && item.longitudeCell === longitudeCell);
  const next = adjustedLevel(current.level, cell);
  const generated = next !== "UNKNOWN" && cell?.generated === true;
  const lastUpdate = location.timestamp;
  if (next === current.level || next === "UNKNOWN" || current.level === "UNKNOWN") {
    return { ...current, lastUpdate, level: next, generated, pendingLevel: undefined, pendingSince: undefined };
  }
  if (next !== current.pendingLevel || current.pendingSince == null) {
    return { ...current, lastUpdate, pendingLevel: next, pendingSince: now };
  }
  if (now - current.pendingSince < 15000) return { ...current, lastUpdate };
  return { ...current, lastUpdate, level: next, generated, pendingLevel: undefined, pendingSince: undefined };
}

function adjustedLevel(current: ActivityLevel, cell?: AreaCell): ActivityLevel {
  if (cell?.score == null) return "UNKNOWN";
  if (current === "RED" && cell.score >= 7.5) return "RED";
  if (current === "YELLOW" && cell.score >= 2.5 && cell.score < 8.5) return "YELLOW";
  if (current === "GREEN" && cell.score < 3.5) return "GREEN";
  return cell.level;
}

export function shouldNotify(previous: TripCheck, next: TripCheck) {
  if (previous.level === "YELLOW" && next.level === "RED") return true;
  return previous.level !== next.level && (next.level === "YELLOW" || next.level === "RED")
    && Date.now() - (previous.lastNotification ?? 0) >= 180000;
}
