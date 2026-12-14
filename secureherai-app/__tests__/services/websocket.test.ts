import { Client } from "@stomp/stompjs";
import { readBearer } from "../../services/session";
import websocketService from "../../services/websocketService";

jest.mock("@stomp/stompjs", () => ({ Client: jest.fn() }));
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("../../services/session", () => ({ readBearer: jest.fn() }));
jest.mock("../../services/api", () => ({
  __esModule: true,
  default: { getWebSocketUrl: () => "ws://localhost:8080/ws/emergency" },
}));

describe("notification WebSocket", () => {
  beforeEach(() => jest.resetAllMocks());
  afterEach(() => websocketService.disconnect());

  it("cancels an in-flight connection when the user signs out", async () => {
    let completeRead!: (token: string) => void;
    jest.mocked(readBearer).mockReturnValue(new Promise((resolve) => { completeRead = resolve; }));

    const connecting = websocketService.connect();
    websocketService.disconnect();
    completeRead("test-session");

    await expect(connecting).resolves.toBe(false);
    expect(Client).not.toHaveBeenCalled();
  });

  it("reuses the client when its transport is reconnecting", async () => {
    jest.mocked(readBearer).mockResolvedValue("test-session");
    const client = {
      active: true,
      connected: false,
      activate: jest.fn(),
      deactivate: jest.fn().mockResolvedValue(undefined),
    };
    jest.mocked(Client).mockImplementation(() => client as unknown as Client);

    await websocketService.connect();
    await websocketService.connect();

    expect(Client).toHaveBeenCalledTimes(1);
    expect(client.activate).toHaveBeenCalledTimes(1);
  });
});
