import { googleSignInError } from "../../services/googleSignInError";

describe("Android Google sign-in diagnostics", () => {
  beforeAll(() => { Object.defineProperty(globalThis, "__DEV__", { configurable: true, value: true }); });
  afterAll(() => { Reflect.deleteProperty(globalThis, "__DEV__"); });
  beforeEach(() => { jest.spyOn(console, "warn").mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());

  it("keeps cancellation silent", () => {
    expect(googleSignInError({ code: 12501 }, "Google")).toBeNull();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("identifies the native stage without exposing provider details", () => {
    const failure = googleSignInError({ code: 10, message: "secret" }, "Google");
    expect(failure?.message).toContain("signing certificate");
    expect(console.warn).toHaveBeenCalledWith("[SecureHerAI] Google sign-in code: 10");
  });

  it("distinguishes network errors during Firebase exchange", () => {
    expect(googleSignInError({ code: "auth/network-request-failed" }, "Firebase")?.message)
      .toContain("internet connection");
  });

  it("does not echo arbitrary error details", () => {
    const error = { code: "token.secret", message: "private" };
    expect(googleSignInError(error, "Google")?.message).toContain("Google unknown");
    expect(console.warn).toHaveBeenCalledWith("[SecureHerAI] Google sign-in code: unknown");
  });
});
