import type { Zone } from "../components/mapAreas";
import type { Coordinate } from "../components/SafetyMap.types";

export type TravelMode = "walking" | "cycling" | "driving";
export const travelModes = [["walking", "Walking", "directions-walk"], ["cycling", "Cycling", "directions-bike"], ["driving", "Driving", "directions-car"]] as const;

export type Route = { coordinates: Coordinate[]; kilometers: number; seconds: number; alternatives?: Route[] };
type Cell = Zone & { generated?: boolean };

export function chooseRoute(result: Route, zones: Cell[], lowerActivity: boolean) {
  const routes = [result,...(result.alternatives ?? [])].sort((a,b) => a.kilometers-b.kilometers);
  const shortest = routes[0];
  if (routes.length === 1) return { route: shortest, note: "Only one route was available.", generated:false };
  if (!lowerActivity) return { route:shortest, note:"Shortest of the available routes.", generated:false };

  const cells = new Map(zones.map(zone => [zone.latitudeCell + "," + zone.longitudeCell, zone]));
  let generated = false;
  function exposure(route:Route) {
    let weighted = 0, unknown = 0, total = 0;
    for (let i=1; i<route.coordinates.length; i++) {
      const [x,y] = route.coordinates[i-1];
      const [endX,endY] = route.coordinates[i];
      const dx = endX-x, dy = endY-y;
      const meters = 111320 * Math.hypot(dx*Math.cos(y*Math.PI/180),dy);
      // Sample long segments as well as turns. Weight by distance, not vertex count.
      const steps = Math.max(1,Math.ceil(meters/75));
      for (let j=0; j<steps; j++) {
        const t = (j+0.5)/steps;
        const cell = cells.get(Math.floor((y+t*dy)*100)+","+Math.floor((x+t*dx)*100));
        const length = meters/steps;
        total += length;
        if (!cell) { unknown += length; continue; }
        if (cell.generated) generated = true;
        weighted += length*(cell.level === "RED" ? 3 : cell.level === "YELLOW" ? 1 : 0);
      }
    }
    return {route,weighted,unknown,covered:total > 0 && unknown <= total/2};
  }
  const scores = routes.map(exposure);
  const baseline = scores[0];
  const candidates = scores.filter(s => s.covered && s.unknown <= baseline.unknown + 1);
  if (!baseline.covered || candidates.length < 2)
    return { route:shortest, note:"Limited zone data. Showing the shortest available route.", generated };
  const best = candidates.reduce((a,b) => b.weighted < a.weighted ? b : a);
  return { route:best.route, generated, note:best === baseline
    ? "No lower-activity alternative found." : "Less distance through elevated or high activity zones." };
}
