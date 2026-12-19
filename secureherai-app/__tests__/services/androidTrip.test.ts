import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { applyTripSample, dismissAndroidTrip, unsetTripLocation, type TripSession } from "../../services/androidTrip";

let mockStored: string | null = null;
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => mockStored,
  setItemAsync: async (_key: string, value: string) => { mockStored = value; },
  deleteItemAsync: async () => { mockStored = null; },
}));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  hasStartedLocationUpdatesAsync: jest.fn().mockResolvedValue(true),
  stopLocationUpdatesAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
  scheduleNotificationAsync: jest.fn().mockResolvedValue("trip-status"),
}));
jest.mock("../../services/api", () => ({ __esModule: true, default: { request: jest.fn().mockResolvedValue(undefined) } }));

const session = (id: string): TripSession => ({ id, owner: "test-user", endsAt: Date.now() + 60000,
  level: "UNKNOWN", background: true });

beforeEach(() => { mockStored = null; jest.clearAllMocks(); });

test("an upgraded device retires the old Expo tracking service and both notifications", async () => {
  mockStored = JSON.stringify(session("first"));
  await dismissAndroidTrip();
  await dismissAndroidTrip();
  expect(mockStored).toBeNull();
  expect(Location.stopLocationUpdatesAsync).toHaveBeenCalledTimes(1);
  expect(Notifications.dismissNotificationAsync).toHaveBeenCalledTimes(2);
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});

test("a delayed area response cannot overwrite a paused or replaced session", () => {
  const previous: TripSession = { ...session("paused"), lastUpdate: Date.now(), level: "GREEN", presence: "presence" };
  const late: TripSession = { ...previous, lastUpdate: previous.lastUpdate! + 1, level: "RED" };
  const paused = unsetTripLocation(previous);
  expect(applyTripSample(paused,previous,late)).toEqual(paused);
  expect(paused).toMatchObject({ level: "UNKNOWN", locationPaused: true, presence: undefined });
  const next = session("new");
  expect(applyTripSample(next,previous,late)).toEqual(next);
});
