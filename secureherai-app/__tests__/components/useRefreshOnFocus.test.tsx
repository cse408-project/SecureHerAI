import { act, renderHook } from "@testing-library/react-native";
import { useRefreshOnFocus } from "../../components/useRefreshOnFocus";

jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));

test("refresh cleans up prior work and cannot restart an inactive screen", () => {
  const events: string[] = [];
  const load = () => {
    events.push("start");
    return () => { events.push("cleanup"); };
  };
  const { result, rerender, unmount } = renderHook(() => useRefreshOnFocus(load));
  const refresh = result.current;
  rerender(undefined);
  act(() => refresh());
  expect(events).toEqual(["start", "cleanup", "start"]);
  unmount();
  act(() => refresh());
  expect(events).toEqual(["start", "cleanup", "start", "cleanup"]);
});
