import { act, render, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import * as Location from "expo-location";
import { useMapLocation } from "../../components/useMapLocation";
import { getDevicePosition, recentDeviceLocation, watchDeviceLocation } from "../../services/deviceLocation";

jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) => require("react").useEffect(effect, [effect]),
}));
jest.mock("expo-location", () => ({
  getForegroundPermissionsAsync: jest.fn(async () => ({granted:true})),
  requestForegroundPermissionsAsync: jest.fn(),
}));
jest.mock("../../services/deviceLocation", () => ({
  getDevicePosition: jest.fn(), recentDeviceLocation: jest.fn(), watchDeviceLocation: jest.fn(),
}));
const center = jest.fn();
function Screen() {
  const location = useMapLocation(center);
  return <Text>{location.point?.latitude ?? "waiting"}</Text>;
}
const fix = (latitude:number, timestamp:number) => ({
  timestamp, coords: {latitude, longitude:90.4, accuracy:5},
}) as Location.LocationObject;

test("opening the map gets a fix when the shared watch is idle and ignores stale readings", async () => {
  const now = Date.now();
  const remove = jest.fn();
  jest.mocked(recentDeviceLocation).mockReturnValue(fix(10, now - 90000));
  jest.mocked(getDevicePosition).mockResolvedValue(fix(23.8, now));
  jest.mocked(watchDeviceLocation).mockResolvedValue({remove});
  const ui = await render(<Screen />);
  await waitFor(() => expect(ui.getByText("23.8")).toBeTruthy());
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  const emit = jest.mocked(watchDeviceLocation).mock.calls[0][0];
  await act(async () => { emit(fix(23.9, now + 50)); emit(fix(23.7, now - 5)); });
  expect(ui.getByText("23.9")).toBeTruthy();
  expect(center).toHaveBeenCalledTimes(1);
  await ui.unmount();
  expect(remove).toHaveBeenCalled();
});
