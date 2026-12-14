import { nidDigits, saveDetails, validateDetails } from "../../components/ProfileDetails";
import api from "../../services/api";
import { mediaForm } from "../../services/media";

jest.mock("../../services/api", () => ({ request: jest.fn() }));
jest.mock("../../services/media", () => ({ mediaForm: jest.fn() }));
jest.mock("../../components/SafetyUI", () => ({}));

const card = { uri: "file:///synthetic.png" };
const number = "০১২৩ ৪৫৬-৭৮৯";
const birth = "1998-03-26";

beforeEach(() => { jest.clearAllMocks(); });

test("normalizes Bangla digits and allows a profile with no NID", () => {
  expect(nidDigits(number)).toBe("0123456789");
  expect(validateDetails({ number: "" }, "")).toBeUndefined();
  expect(validateDetails({ number: "1234" }, birth)).toMatch(/digits/);
});

test("a photo by itself never submits a verification request", async () => {
  await saveDetails({ number, card, bloodGroup: "B+" });
  expect(api.request).toHaveBeenCalledTimes(1);
  expect(mediaForm).not.toHaveBeenCalled();
  expect(JSON.parse(String(jest.mocked(api.request).mock.calls[0][1]?.body))).toEqual({
    nid: "0123456789", bloodGroup: "B+",
  });
});

test("review requires a card, a birth date and a new or existing number", () => {
  expect(validateDetails({ number, review: true }, birth)).toMatch(/photo/);
  expect(validateDetails({ number, card, review: true }, "")).toMatch(/birth/);
  expect(validateDetails({ number: "", card, review: true }, birth)).toMatch(/number/);
  expect(validateDetails({ number: "", nidSuffix: "6789", card, review: true }, birth)).toBeUndefined();
});

test.each([true, false])("review shares with Google only when selected (%s)", async cloud => {
  const form = new FormData();
  const append = jest.spyOn(form, "append");
  jest.mocked(mediaForm).mockResolvedValue(form);
  await saveDetails({ number, card, review: true, cloud });
  expect(mediaForm).toHaveBeenCalledWith(card);
  expect(api.request).toHaveBeenLastCalledWith("/user/verification", expect.objectContaining({ method: "POST", body: form }));
  if (cloud) expect(append).toHaveBeenCalledWith("consent", "true");
  else expect(append).not.toHaveBeenCalled();
});

test("never submits a photo if saving the profile fails", async () => {
  jest.mocked(api.request).mockRejectedValueOnce(new Error("Offline"));
  await expect(saveDetails({ number, card, review: true })).rejects.toThrow("Offline");
  expect(mediaForm).not.toHaveBeenCalled();
});

test("withdrawing a request leaves the saved number alone", async () => {
  await saveDetails({ number: "", withdraw: true });
  expect(api.request).toHaveBeenLastCalledWith("/user/verification", { method: "DELETE" });
  expect(jest.mocked(api.request).mock.calls[0][1]?.body).toBe("{}");
});
