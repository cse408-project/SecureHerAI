import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import ReportAttachments, { useReportAttachments } from "../../components/ReportAttachments";

jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { userId: "owner" } }) }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "local-id" }));
jest.mock("../../services/media", () => ({ uploadDraftEvidence: jest.fn() }));
jest.mock("../../components/Motion", () => ({ Reveal: ({ children }: React.PropsWithChildren) => children }));
jest.mock("../../components/EvidenceCapture", () => {
  const { Text } = jest.requireMock("react-native");
  return { __esModule: true, discardCapture: jest.fn(), default: ({ onKeep }: React.ComponentProps<typeof import("../../components/EvidenceCapture").default>) =>
    <Text onPress={() => onKeep?.({ uri: "blob:local", fileName: "Recording.webm", mimeType: "audio/webm" })}>Keep</Text> };
});
jest.mock("../../components/AttachmentViewer", () => {
  const { Text } = jest.requireMock("react-native");
  return function Preview({ local, onClose }: { local: { uri: string }; onClose(): void }) {
    return <Text onPress={onClose}>{local.uri}</Text>;
  };
});

function Draft() {
  const attachments = useReportAttachments("draft");
  return <ReportAttachments attachments={attachments} />;
}

test("a kept recording can be reviewed and removed without uploading", async () => {
  const screen = await render(<Draft />);
  await fireEvent.press(screen.getByText("Keep"));
  await fireEvent.press(screen.getByText("Preview"));
  await fireEvent.press(screen.getByText("blob:local"));
  await fireEvent.press(screen.getByText("Remove Recording.webm"));
  expect(screen.queryByText("Preview")).toBeNull();
  expect(jest.requireMock("../../services/media").uploadDraftEvidence).not.toHaveBeenCalled();
});
