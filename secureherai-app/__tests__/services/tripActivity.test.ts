jest.mock("../../services/api", () => ({}));

import { shouldNotify } from "../../services/tripActivity";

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
