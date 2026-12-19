import { act, render, waitFor } from "@testing-library/react-native";
import { LiveLocationProvider, refreshLiveAlerts } from "../../components/LiveLocation";
import api from "../../services/api";
import { AppState } from "react-native";
import * as Location from "expo-location";

const mockAlertChanged = jest.fn();
jest.mock("expo", () => ({requireOptionalNativeModule:()=>null}));
jest.mock("../../services/session", () => ({readBearer:async()=>null}));
jest.mock("../../services/deviceLocation", () => ({
  getDevicePosition: async () => { throw Error("No fix"); },
  watchDeviceLocation: async () => ({ remove: jest.fn() }),
}));
jest.mock("../../components/SafetyUI", () => ({}));
jest.mock("../../context/AuthContext", () => ({useAuth: () => ({user:{userId:"owner"}})}));
jest.mock("../../context/TripContext", () => ({useTrip: () => ({trip:{id:"one"},alertChanged:mockAlertChanged})}));
jest.mock("../../display/Preferences", () => ({useDisplay: () => ({bn:false})}));
jest.mock("../../components/HandsFree", () => ({useHandsFree: () => ({watch:{state:"armed"}})}));
jest.mock("../../services/api", () => ({request:jest.fn()}));
jest.mock("../../services/demo", () => ({demo:false}));
jest.mock("../../services/websocketService", () => ({websocketService:{addMessageListener:()=>()=>{}}}));
jest.mock("expo-location", () => ({
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted:false })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted:false })),
}));

test.each([true, false])("activity resumes never loop location prompts (granted=%s)", async granted => {
  const changes = jest.mocked(AppState.addEventListener);
  changes.mockClear();
  const check = jest.mocked(Location.getForegroundPermissionsAsync);
  check.mockResolvedValue({granted, canAskAgain:true} as Location.LocationPermissionResponse);
  jest.mocked(api.request).mockResolvedValue([{id:"own",owner:true}]);
  const ui = await render(<LiveLocationProvider />);
  await waitFor(() => expect(check).toHaveBeenCalled());
  const resume = changes.mock.calls.find(([name]) => name === "change")![1] as (state:string) => void;
  for (let repeat = 0; repeat < 3; repeat++) {
    await act(async () => { resume("background"); resume("active"); });
  }
  expect(check.mock.calls.length).toBeGreaterThanOrEqual(4);
  expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(granted ? 0 : 1);
  await ui.unmount();
});

test("cancelling the last personal SOS resumes detectors even with a responder assignment", async () => {
  const request = jest.mocked(api.request);
  request.mockResolvedValue([{id:"own",owner:true},{id:"assigned",owner:false}]);
  const ui = await render(<LiveLocationProvider />);
  await waitFor(() => expect(mockAlertChanged).toHaveBeenLastCalledWith(true));
  mockAlertChanged.mockClear();
  request.mockRejectedValueOnce(new Error("offline"));
  await act(async () => refreshLiveAlerts());
  expect(mockAlertChanged).not.toHaveBeenCalled();
  request.mockResolvedValue([{id:"assigned",owner:false}]);
  await act(async () => refreshLiveAlerts());
  expect(mockAlertChanged).toHaveBeenLastCalledWith(false);
  await ui.unmount();
});
