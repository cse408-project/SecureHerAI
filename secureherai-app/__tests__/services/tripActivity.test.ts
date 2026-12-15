
import api from "../../services/api";
import { activityLabel, checkArea, shouldNotify } from "../../services/tripActivity";

jest.mock("../../services/api", () => ({ request: jest.fn() }));
describe("trip warnings", () => {
  it("warns on entering elevated activity and on escalation within the cooldown", () => {
    expect(shouldNotify({ level: "UNKNOWN" }, { level: "YELLOW" })).toBe(true);
    expect(shouldNotify({ level: "YELLOW", lastNotification: Date.now() }, { level: "RED" })).toBe(true);
  });

  it("does not repeat a warning for the same level or a rapid downgrade", () => {
    expect(shouldNotify({ level: "RED" }, { level: "RED" })).toBe(false);
    expect(shouldNotify({ level: "RED", lastNotification: Date.now() }, { level: "YELLOW" })).toBe(false);
    expect(shouldNotify({ level: "YELLOW" }, { level: "UNKNOWN" })).toBe(false);
  });
});

it("warns for generated reports using the regular trip flow and labels the source", async () => {
  const now = Date.now();
  (api.request as jest.Mock).mockResolvedValueOnce({
    expiresAt: new Date(now + 60000).toISOString(),
    cells: [
      { latitudeCell: 2376, longitudeCell: 9039, score: 10, level: "RED", generated: true },
      { latitudeCell: 2377, longitudeCell: 9039, score: 10, level: "RED", generated: false },
    ],
  });
  const fix = (latitude: number, timestamp: number) => ({
    coords: { latitude, longitude: 90.395, accuracy: 15 }, timestamp,
  } as Parameters<typeof checkArea>[1]);
  const previous = { level: "UNKNOWN" as const };
  const next = await checkArea(previous, fix(23.765, now));
  expect(shouldNotify(previous, next)).toBe(true);
  expect(activityLabel(next.level, next.generated)).toContain("generated reports");
  const live = await checkArea(next, fix(23.775, now + 1));
  expect(activityLabel(live.level, live.generated)).toBe("High reported activity");
});
