import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import {
  applyTripSample, dismissAndroidTrip, readAndroidTrip, showAndroidTrip, startAndroidTrip, unsetTripLocation,
  updateAndroidTrip, switchToForegroundTrip, type TripSession,
} from "../../services/androidTrip";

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
  startLocationUpdatesAsync: jest.fn().mockResolvedValue(undefined),
  stopLocationUpdatesAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
  scheduleNotificationAsync: jest.fn().mockResolvedValue("trip-status"),
}));
jest.mock("expo-task-manager", () => ({ isTaskDefined: () => true }));
jest.mock("../../services/api", () => ({ __esModule: true, default: { request: jest.fn().mockResolvedValue(undefined) } }));

const session = (id: string): TripSession => ({ id, owner: "test-user", endsAt: Date.now() + 60000,
  level: "UNKNOWN", background: true });

beforeEach(() => { mockStored = null; jest.clearAllMocks(); });

test("stopping a trip supersedes queued location writes and notifications", async () => {
  const trip = await startAndroidTrip(session("first"));
  const previousWrite = updateAndroidTrip(trip.id, stored => ({ ...stored, level: "RED" }));
  const stopping = dismissAndroidTrip(trip);
  const lateWrite = updateAndroidTrip(trip.id, stored => ({ ...stored, level: "YELLOW" }));
  const lateNotice = showAndroidTrip(trip.id, true);
  await Promise.all([previousWrite, stopping, lateWrite, lateNotice]);
  await expect(lateWrite).resolves.toBeNull();
  await expect(readAndroidTrip()).resolves.toBeNull();
  expect(Location.stopLocationUpdatesAsync).toHaveBeenCalledTimes(1);
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});

test("an old background sample cannot overwrite paused or foreground recovery state", async () => {
  const previous = await startAndroidTrip({ ...session("paused"), lastUpdate: Date.now(), level: "GREEN", presence: "presence" });
  const late = { ...previous, lastUpdate: previous.lastUpdate! + 1, level: "RED" as const };
  const paused = await updateAndroidTrip(previous.id, unsetTripLocation);
  const afterLateSample = await updateAndroidTrip(previous.id, current => applyTripSample(current, previous, late));
  expect(afterLateSample).toEqual(paused);
  expect(paused).toMatchObject({ level: "UNKNOWN", locationPaused: true, presence: undefined });

  const foreground = await switchToForegroundTrip(previous.id);
  expect(foreground).toMatchObject({ level: "UNKNOWN", background: false });
  const next = await startAndroidTrip(session("new"));
  await dismissAndroidTrip(previous);
  await expect(readAndroidTrip()).resolves.toEqual(next);
});
