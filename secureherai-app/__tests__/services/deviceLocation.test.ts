import * as Location from "expo-location";
import { forgetDeviceLocation, getDevicePosition, recentDeviceLocation, watchDeviceLocation } from "../../services/deviceLocation";

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3, High: 4 },
  getCurrentPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));

const watchPosition = jest.mocked(Location.watchPositionAsync);
const getPosition = jest.mocked(Location.getCurrentPositionAsync);

function fix(timestamp: number): Location.LocationObject {
  return { timestamp, coords: { latitude: 23.8, longitude: 90.4, altitude: null,
    accuracy: 20, altitudeAccuracy: null, heading: null, speed: null } };
}

beforeEach(() => {
  forgetDeviceLocation();
  jest.clearAllMocks();
});

test("shares one watcher until the last listener leaves", async () => {
  const remove = jest.fn();
  watchPosition.mockResolvedValueOnce({ remove });
  const first = jest.fn();
  const second = jest.fn();
  const [firstHandle, secondHandle] = await Promise.all([watchDeviceLocation(first), watchDeviceLocation(second)]);
  const [, publish] = watchPosition.mock.calls[0];
  expect(watchPosition).toHaveBeenCalledTimes(1);
  publish(fix(10));
  expect(first).toHaveBeenCalledWith(fix(10));
  expect(second).toHaveBeenCalledWith(fix(10));
  firstHandle.remove();
  publish(fix(11));
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledWith(fix(11));
  expect(remove).not.toHaveBeenCalled();
  secondHandle.remove();
  await Promise.resolve();
  expect(remove).toHaveBeenCalledTimes(1);
});

test("logout closes a pending watcher and ignores its callbacks for the next user", async () => {
  let completeWatch!: (watcher: Location.LocationSubscription) => void;
  watchPosition.mockReturnValueOnce(new Promise(resolve => { completeWatch = resolve; }));
  const oldListener = jest.fn();
  const oldWatch = watchDeviceLocation(oldListener);
  const [, stalePoint, staleError] = watchPosition.mock.calls[0];
  stalePoint(fix(15));
  forgetDeviceLocation();
  expect(recentDeviceLocation()).toBeNull();
  const removeNew = jest.fn();
  watchPosition.mockResolvedValueOnce({ remove: removeNew });
  const currentListener = jest.fn();
  const currentError = jest.fn();
  const currentWatch = await watchDeviceLocation(currentListener, currentError);
  const removeOld = jest.fn();
  completeWatch({ remove: removeOld });
  (await oldWatch).remove();
  stalePoint(fix(30));
  staleError?.("Stale permission error");
  expect(removeOld).toHaveBeenCalledTimes(1);
  expect(oldListener).toHaveBeenCalledTimes(1);
  expect(currentListener).not.toHaveBeenCalled();
  expect(currentError).not.toHaveBeenCalled();
  expect(recentDeviceLocation()).toBeNull();
  watchPosition.mock.calls[1][1](fix(20));
  expect(currentListener).toHaveBeenCalledWith(fix(20));
  expect(recentDeviceLocation()).toEqual(fix(20));
  currentWatch.remove();
});

test("deduplicates simultaneous requests with the same accuracy", async () => {
  getPosition.mockResolvedValueOnce(fix(10)).mockResolvedValueOnce(fix(15));
  const balanced = getDevicePosition();
  expect(getDevicePosition()).toBe(balanced);
  const high = getDevicePosition(Location.Accuracy.High);
  expect(getDevicePosition(Location.Accuracy.High)).toBe(high);
  await Promise.all([balanced, high]);
  expect(getPosition).toHaveBeenCalledTimes(2);
  expect(recentDeviceLocation()).toEqual(fix(15));
});
