import { readiness, type Setup } from "../../utils/readiness";

const ready: Setup = { homeId: "home", homeName: "Home", hasPhone: true, emailVerified: true, step: 3,
  hasContact: true, reviewed: true, pushEnabled: true, textsEnabled: true, hasTextRecipient: true, voiceConfigured: true };

test("optional identity, medical and photo fields have no effect on setup", () => {
  expect(readiness(ready, true, true, false)).toMatchObject({ percent: 100, total: 8, next: 0 });
});

test("skip does not confirm settings or device registration", () => {
  expect(readiness({ ...ready, step: 0 }, false, false, false)).toMatchObject({ percent: 75, count: 6, next: 3 });
  expect(readiness({ ...ready, hasTextRecipient: false, pushEnabled: false }, true, true, false).count).toBe(6);
  expect(readiness({ ...ready, textsEnabled: false, voiceConfigured: false }, true, true, false).count).toBe(6);
});

test("continuing returns to the first incomplete section", () => {
  expect(readiness({ ...ready, homeId: null }, true, true, false).next).toBe(1);
  expect(readiness({ ...ready, reviewed: false }, true, true, false).next).toBe(2);
  expect(readiness({ ...ready, hasContact: false }, true, true, false).next).toBe(2);
});

test("the standalone simulation omits unsupported delivery checks", () => {
  expect(readiness(ready, false, false, true)).toMatchObject({ total: 6, percent: 100 });
});
