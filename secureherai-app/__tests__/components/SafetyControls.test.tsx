import { fireEvent, render } from "@testing-library/react-native";
import CancelSos from "../../components/CancelSos";
import { Field } from "../../components/SafetyUI";

test("cancelling an active SOS requires an explicit confirmation", () => {
  const onConfirm = jest.fn();
  const ui = render(<CancelSos onConfirm={onConfirm} />);
  fireEvent.press(ui.getByLabelText("Cancel SOS"));
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.press(ui.getByLabelText("Keep SOS active"));
  expect(ui.queryByLabelText("End SOS")).toBeNull();
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.press(ui.getByLabelText("Cancel SOS"));
  fireEvent.press(ui.getByLabelText("End SOS"));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(ui.queryByLabelText("End SOS")).toBeNull();
});

test("a password is hidden by default and can be revealed and hidden again", () => {
  const ui = render(<Field label="Password" secureTextEntry value="example" />);
  const field = () => ui.getByLabelText("Password");
  expect(field().props.secureTextEntry).toBe(true);
  fireEvent.press(ui.getByLabelText("Show password"));
  expect(field().props.secureTextEntry).toBe(false);
  expect(field().props.value).toBe("example");
  fireEvent.press(ui.getByLabelText("Hide password"));
  expect(field().props.secureTextEntry).toBe(true);
});
