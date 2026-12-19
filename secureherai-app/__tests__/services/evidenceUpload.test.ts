import api from "../../services/api";
import media, { mediaForm } from "../../services/media";

const chunkSize = 1024 * 1024;
let mockLength = chunkSize + 7;
const mockRead = jest.fn(async (length: number) => new Uint8Array(length).fill(length === 7 ? 9 : 3));
const mockClose = jest.fn();

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-document-picker", () => ({}));
jest.mock("expo-crypto", () => {
  const { createHash } = jest.requireActual("node:crypto") as typeof import("node:crypto");
  return {
    CryptoDigestAlgorithm: { SHA256: "SHA-256" },
    digest: async (_: string, bytes: ArrayBuffer) => Uint8Array.from(createHash("sha256").update(new Uint8Array(bytes)).digest()).buffer,
    digestStringAsync: async (_: string, text: string) => createHash("sha256").update(text).digest("hex"),
  };
});
jest.mock("expo-file-system", () => ({
  FileMode: { ReadOnly: "r" },
  File: class {
    async bytes() { return new Uint8Array([1, 2, 3]); }
    get size() { return mockLength; }
    open() { return { offset: 0, readBytes: mockRead, close: mockClose }; }
  },
}));
jest.mock("../../services/api", () => ({ __esModule: true, default: { request: jest.fn() } }));

test("native multipart uploads contain readable bytes instead of a URI-only part", async () => {
  const append = jest.spyOn(FormData.prototype, "append").mockImplementation(() => {});
  try {
    await mediaForm("file:///camera.jpg");
    expect(append).toHaveBeenCalledWith("file", expect.objectContaining({ bytes: expect.any(Function) }));
    const part = append.mock.calls[0][1] as unknown as { bytes(): Promise<Uint8Array> };
    expect(await part.bytes()).toEqual(new Uint8Array([1, 2, 3]));
  } finally {
    append.mockRestore();
  }
});

test("over-limit files never start a transfer", async () => {
  mockLength = 5 * chunkSize + 1;
  try {
    await expect(media.uploadDraftEvidence({ uri: "file:///large.mp4" }, "large", jest.fn(), new AbortController().signal))
      .rejects.toThrow("5 MB");
    expect(api.request).not.toHaveBeenCalled();
  } finally { mockLength = chunkSize + 7; }
});

test("retry seeks to the acknowledged byte after the connection drops", async () => {
  const request = jest.mocked(api.request);
  const draft = "/media/uploads/evidence-draft";
  const reference = "/api/media/private-evidence.mp4";
  request.mockResolvedValueOnce({ receivedBytes: 0, chunkSize });
  request.mockRejectedValueOnce(new Error("Connection interrupted"));
  request.mockResolvedValueOnce({ receivedBytes: chunkSize, chunkSize });
  request.mockResolvedValueOnce({ receivedBytes: mockLength, chunkSize });
  request.mockResolvedValueOnce({ receivedBytes: mockLength, chunkSize, reference });
  const file = { uri: "file:///video.mp4", fileName: "video.mp4" };
  const progress = jest.fn();
  const signal = new AbortController().signal;

  await expect(media.uploadDraftEvidence(file, "evidence-draft", progress, signal)).rejects.toThrow("Connection interrupted");
  await expect(media.uploadDraftEvidence(file, "evidence-draft", progress, signal)).resolves.toBe(reference);

  expect(request.mock.calls.map(([path]) => path)).toEqual([
    draft, `${draft}/chunks/0`, draft, `${draft}/chunks/${chunkSize}`, `${draft}/complete`,
  ]);
  const body = request.mock.calls[3][1]?.body as ArrayBuffer;
  expect(Array.from(new Uint8Array(body))).toEqual([9, 9, 9, 9, 9, 9, 9]);
  expect(mockRead.mock.calls.map(([length]) => length)).toEqual([chunkSize, 7]);
  expect(mockClose).toHaveBeenCalledTimes(2);
  expect(progress).toHaveBeenCalledWith(chunkSize, mockLength, "evidence-draft");
  expect(progress).toHaveBeenLastCalledWith(mockLength, mockLength, "evidence-draft");
});

test("reselecting identical bytes restores the same upload only for the same owner and target", async () => {
  const request = jest.mocked(api.request);
  request.mockClear();
  const reference = "/api/media/reopened.mp4";
  request.mockResolvedValueOnce({ receivedBytes: 0, chunkSize });
  request.mockRejectedValueOnce(new Error("Response lost"));
  request.mockResolvedValueOnce({ receivedBytes: chunkSize, chunkSize });
  request.mockResolvedValueOnce({ receivedBytes: mockLength, chunkSize });
  request.mockResolvedValueOnce({ receivedBytes: mockLength, chunkSize, reference });
  request.mockResolvedValue({ receivedBytes: mockLength, chunkSize, reference });
  const signal = new AbortController().signal;
  const file = { uri: "file:///selected.mp4", fileName: "selected.mp4" };
  const originalScope = JSON.stringify(["owner", "report-evidence:one"]);
  await expect(media.uploadDraftEvidence(file, "first", jest.fn(), signal, originalScope)).rejects.toThrow("Response lost");
  await expect(media.uploadDraftEvidence({ ...file, uri: "file:///reselected.mp4" }, "second", jest.fn(), signal, originalScope))
    .resolves.toBe(reference);
  for (const scope of [JSON.stringify(["owner", "report-evidence:two"]), JSON.stringify(["other", "report-evidence:one"])]) {
    await expect(media.uploadDraftEvidence(file, "third", jest.fn(), signal, scope)).resolves.toBe(reference);
  }
  mockRead.mockImplementationOnce(async (length: number) => new Uint8Array(length).fill(4));
  await expect(media.uploadDraftEvidence(file, "changed", jest.fn(), signal, originalScope)).resolves.toBe(reference);
  const paths = request.mock.calls.map(([path]) => path);
  const original = paths[0];
  expect(original).toMatch(/^\/media\/uploads\/[0-9a-f-]{36}$/);
  expect(paths.slice(0, 5)).toEqual([original, `${original}/chunks/0`, original, `${original}/chunks/${chunkSize}`, `${original}/complete`]);
  expect(new Set([original, ...paths.slice(5)]).size).toBe(4);
  request.mockReset();
});
