import { fireEvent, render } from "@testing-library/react-native";
import RouteSearch from "../../components/RouteSearch";
import api from "../../services/api";

jest.mock("../../services/api", () => ({ request: jest.fn() }));
jest.mock("../../components/SafetyMap.types", () => ({
  markerColors: { origin:"green", destination:"purple", saved:"pink" },
}));

const home = {id:"home",placeName:"Home",address:"Mirpur",latitude:23.8,longitude:90.36,img_url:""};

test.each([true,false])("both route fields suggest local options only while editing (start=%s)", async start => {
  const onChoose = jest.fn();
  const onLocate = jest.fn();
  const ui = await render(<RouteSearch active start={start} selected={null} saved={[home]}
    onFocus={jest.fn()} onChoose={onChoose} onLocate={onLocate} />);
  const field = ui.getByLabelText(start ? "Search starting point" : "Search destination");
  expect(ui.queryByText("Home")).toBeNull();
  await fireEvent(field,"focus");
  await fireEvent.press(ui.getByText("My location"));
  expect(onLocate).toHaveBeenCalledTimes(1);
  await fireEvent(field,"focus");
  await fireEvent.changeText(field,"mir");
  expect(ui.queryByText("My location")).toBeNull();
  await fireEvent.press(ui.getByText("Home"));
  expect(onChoose).toHaveBeenCalledWith({ label:"Home",latitude:23.8,longitude:90.36 });
  expect(ui.queryByText("Home")).toBeNull();
  expect(api.request).not.toHaveBeenCalled();
});

test("place search waits for submit and keeps the selected coordinates", async () => {
  const onChoose = jest.fn();
  const result = {label:"Dhaka",latitude:23.81,longitude:90.41};
  jest.mocked(api.request).mockResolvedValueOnce([result]);
  const ui = await render(<RouteSearch active start={false} selected={null} saved={[]}
    onFocus={jest.fn()} onChoose={onChoose} onLocate={jest.fn()} />);
  const field = ui.getByLabelText("Search destination");
  await fireEvent(field,"focus");
  await fireEvent.changeText(field,"Dhaka");
  expect(api.request).not.toHaveBeenCalled();
  await fireEvent(field,"submitEditing");
  await fireEvent.press(await ui.findByText("Dhaka"));
  expect(onChoose).toHaveBeenCalledWith(result);
});
