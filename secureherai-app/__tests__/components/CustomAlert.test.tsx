import { Modal } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import CustomAlert from "../../components/CustomAlert";

describe("CustomAlert", () => {
  test("shows the message and requires an explicit confirmation", () => {
    const confirm = jest.fn();
    render(<CustomAlert visible title="Remove contact" message="Remove this contact from your list?"
      type="error" confirmText="Remove" showCancel onConfirm={confirm} />);

    expect(screen.getByText("Remove this contact from your list?")).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Remove"));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  test("dismiss never invokes the action that the dialog is asking the user to confirm", () => {
    const confirm = jest.fn();
    const dismiss = jest.fn();
    render(<CustomAlert visible title="Remove contact" message="Remove this contact from your list?"
      type="error" onConfirm={confirm} onDismiss={dismiss} />);

    fireEvent(screen.UNSAFE_getByType(Modal), "requestClose");
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  test("keeps a hidden dialog out of the page", () => {
    render(<CustomAlert visible={false} title="Remove contact" message="Hidden message" />);
    expect(screen.queryByText("Hidden message")).toBeNull();
  });
});
