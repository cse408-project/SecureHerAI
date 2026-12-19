import { chooseRoute, type Route } from "../../services/routeChoice";
const alt: Route = { coordinates:[[90.001,23.011],[90.028,23.011]], kilometers:3.4,seconds:600 };
const main: Route = { coordinates:[[90.001,23.001],[90.028,23.001]], kilometers:3,seconds:500, alternatives:[alt] };
const zones = [9000,9001,9002].flatMap(longitudeCell => [
  {longitudeCell,latitudeCell:2300,level:longitudeCell === 9001 ? "RED" as const : "GREEN" as const,generated:true},
  {longitudeCell,latitudeCell:2301,level:"GREEN" as const},
]);
test("compares activity between turns, independently of map layers", () => {
  expect(chooseRoute(main,zones,false).route).toBe(main);
  expect(chooseRoute(main,zones,true)).toMatchObject({route:alt,generated:true});
});
test("unknown areas are never a shortcut to a lower score", () => {
  expect(chooseRoute(main,zones.filter(z => z.latitudeCell===2300),true).route).toBe(main);
  expect(chooseRoute(alt,[],true).note).toMatch(/one route/);
});
