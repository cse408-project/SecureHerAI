import { nidDigits, saveDetails, validateDetails } from "../../components/ProfileDetails";
import api from "../../services/api";
import { mediaForm } from "../../services/media";

jest.mock("../../services/api", () => ({ request: jest.fn() }));
jest.mock("../../services/media", () => ({ mediaForm: jest.fn() }));
jest.mock("../../components/EvidenceCapture", () => () => null);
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

test("a number by itself never submits a verification request", async () => {
  await saveDetails({ number, bloodGroup: "B+" });
  expect(api.request).toHaveBeenCalledTimes(1);
  expect(mediaForm).not.toHaveBeenCalled();
  expect(JSON.parse(String(jest.mocked(api.request).mock.calls[0][1]?.body))).toEqual({
    nid: "0123456789", bloodGroup: "B+",
  });
});

test("checking a card requires a birth date and a new or existing number", () => {
  expect(validateDetails({ number, card }, "")).toMatch(/birth/);
  expect(validateDetails({ number: "", card }, birth)).toMatch(/number/);
  expect(validateDetails({ number: "", nidSuffix: "6789", card }, birth)).toBeUndefined();
});

test.each([true, false])("an unmatched check never creates a review automatically (%s)", async cloud => {
  const form = new FormData();
  const append = jest.spyOn(form, "append");
  jest.mocked(mediaForm).mockResolvedValue(form);
  jest.mocked(api.request).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ matched:false });
  expect(await saveDetails({ number, card, cloudScan:cloud })).toBe(false);
  expect(mediaForm).toHaveBeenCalledWith(card);
  expect(api.request).toHaveBeenLastCalledWith("/user/verification/check", expect.objectContaining({ method: "POST", body: form }));
  if (cloud) expect(append).toHaveBeenCalledWith("consent", "true");
  else expect(append).not.toHaveBeenCalled();
});

test("explicit escalation submits the photo for review without another cloud check", async () => {
  const form = new FormData();
  jest.mocked(mediaForm).mockResolvedValue(form);
  await saveDetails({ number, card, cloudScan:true },true);
  expect(api.request).toHaveBeenLastCalledWith("/user/verification", expect.objectContaining({method:"POST",body:form}));
});

test("never submits a photo if saving the profile fails", async () => {
  jest.mocked(api.request).mockRejectedValueOnce(new Error("Offline"));
  await expect(saveDetails({ number, card })).rejects.toThrow("Offline");
  expect(mediaForm).not.toHaveBeenCalled();
});

test("withdrawing a request leaves the saved number alone", async () => {
  await saveDetails({ number: "", withdraw: true });
  expect(api.request).toHaveBeenLastCalledWith("/user/verification", { method: "DELETE" });
  expect(jest.mocked(api.request).mock.calls[0][1]?.body).toBe("{}");
});
