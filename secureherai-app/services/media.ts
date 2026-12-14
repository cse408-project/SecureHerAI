import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as Crypto from "expo-crypto";
import { File, FileMode } from "expo-file-system";
import api from "./api";

export type MediaAsset = { uri: string; mimeType?: string; fileName?: string; fileSize?: number; type?: string; width?: number; height?: number };
export type UploadResult = { success: boolean; url?: string; error?: string };
type PickResult =
  | { success: true; canceled?: false; assets: MediaAsset[] }
  | { success: false; canceled?: boolean; assets?: undefined; error?: string };

async function pickImage(camera: boolean): Promise<PickResult> {
  try {
    if (camera && Platform.OS !== "web") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new Error("Camera permission was declined.");
    }
    const result = camera && Platform.OS !== "web"
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    return result.canceled ? { success: false, canceled: true } : { success: true, assets: result.assets.map((asset) => ({ ...asset, fileName: asset.fileName ?? undefined, mimeType: asset.mimeType ?? undefined, type: asset.type ?? undefined })) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Could not open image picker." };
  }
}

export async function resolveMedia(reference: string): Promise<string> {
  if (!reference.startsWith("/api/media/")) return reference;
  return (await inspectMedia(reference)).uri;
}

export async function inspectMedia(reference: string) {
  const result = await api.request<{ path: string; contentType: string; pages: number }>("/media/access", {
    method: "POST", body: JSON.stringify({ reference }),
  });
  return { ...result, uri: new URL(result.path, api.getApiBaseUrl()).href };
}

export async function mediaForm(asset: string | MediaAsset) {
  const file = typeof asset === "string" ? { uri: asset } : asset;
  const data = new FormData();
  if (Platform.OS === "web") {
    const blob = await fetch(file.uri).then((response) => response.blob());
    data.append("file", blob, file.fileName ?? "attachment");
  } else {
    data.append("file", { uri: file.uri, name: file.fileName ?? "attachment",
      type: file.mimeType ?? "application/octet-stream" } as unknown as Blob);
  }
  return data;
}

async function upload(asset: string | MediaAsset): Promise<UploadResult> {
  try {
    const data = await mediaForm(asset);
    const result = await api.request<{ reference: string }>("/media", { method: "POST", body: data });
    return { success: true, url: result.reference };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Attachment upload failed." };
  }
}

const resumableThreshold = 1024 * 1024;
const evidenceLimit = 25 * 1024 * 1024;
type UploadState = { receivedBytes: number; chunkSize: number; reference?: string | null };

const sha256 = Crypto.CryptoDigestAlgorithm.SHA256;

async function chunkHash(bytes: ArrayBuffer) {
  const hash = await Crypto.digest(sha256, bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function resumableId(scope: string, size: number, hashes: string[]) {
  const hash = await Crypto.digestStringAsync(sha256, JSON.stringify(["evidence-v1", scope, size, hashes]));
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function uploadDraftEvidence(asset: MediaAsset, id: string,
  onProgress: (sent: number, size: number, uploadId: string) => void,
  signal: AbortSignal, recoveryScope?: string): Promise<string> {
  const blob = Platform.OS === "web" ? await fetch(asset.uri, { signal }).then(response => {
    if (!response.ok) throw new Error("Could not read the selected file.");
    return response.blob();
  }) : null;
  const file = Platform.OS === "web" ? null : new File(asset.uri);
  const size = blob?.size ?? file?.size ?? 0;
  if (size > evidenceLimit) throw new Error("Choose a file up to 25 MB.");
  if (size <= resumableThreshold) {
    const form = blob ? new FormData() : await mediaForm(asset);
    if (blob) form.append("file", blob, asset.fileName ?? "attachment");
    return (await api.request<{ reference: string }>("/media", { method: "POST", body: form, signal })).reference;
  }

  const handle = file?.open(FileMode.ReadOnly);
  async function read(offset: number, length: number): Promise<ArrayBuffer> {
    if (signal.aborted) throw new Error("File upload was cancelled.");
    let bytes: ArrayBuffer | undefined;
    if (handle) {
      handle.offset = offset;
      const part = await handle.readBytes(length);
      bytes = part.byteOffset === 0 && part.byteLength === part.buffer.byteLength ? part.buffer : part.slice().buffer;
    } else if (blob) {
      bytes = await blob.slice(offset, offset + length).arrayBuffer();
    }
    if (!bytes || bytes.byteLength !== length) throw new Error("The file changed. Select the file again.");
    return bytes;
  }

  try {
    const hashes: string[] = [];
    if (recoveryScope && (Platform.OS !== "web" || globalThis.crypto?.subtle)) {
      for (let offset = 0; offset < size; offset += resumableThreshold) {
        hashes.push(await chunkHash(await read(offset, Math.min(resumableThreshold, size - offset))));
      }
      id = await resumableId(recoveryScope, size, hashes);
    }

    if (signal.aborted) throw new Error("File upload was cancelled.");
    const path = `/media/uploads/${id}`;
    onProgress(0, size, id);
    let progress = await api.request<UploadState>(path, { method: "PUT", body: JSON.stringify({ sizeBytes: size }), signal });
    if (progress.reference) return progress.reference;
    onProgress(progress.receivedBytes, size, id);
    while (progress.receivedBytes < size) {
      const offset = progress.receivedBytes;
      const length = Math.min(progress.chunkSize, size - offset);
      const bytes = await read(offset, length);
      if (hashes.length && await chunkHash(bytes) !== hashes[offset / resumableThreshold]) {
        throw new Error("The file changed. Select the file again.");
      }
      progress = await api.request<UploadState>(`${path}/chunks/${offset}`, {
        method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: bytes, signal, timeoutMs: 45000,
      });
      if (progress.receivedBytes <= offset) throw new Error("The server could not save this part. Try again to resume.");
      onProgress(progress.receivedBytes, size, id);
    }
    if (progress.reference) return progress.reference;
    const completed = await api.request<UploadState>(`${path}/complete`, { method: "POST", signal, timeoutMs: 40000 });
    if (!completed.reference) throw new Error("The server could not finish this file. Try again to resume.");
    return completed.reference;
  } finally {
    handle?.close();
  }
}

const media = {
  takePhotoWithCamera: () => pickImage(true),
  takeEvidencePhotoWithCamera: () => pickImage(true),
  pickImageFromGallery: () => pickImage(false),
  async pickMultipleFilesFromGallery(): Promise<PickResult> {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        multiple: true, copyToCacheDirectory: true, type: ["image/*", "audio/*", "video/*", "application/pdf"],
      });
      return result.canceled ? { success: false, canceled: true } : {
        success: true,
        assets: result.assets.map((asset) => ({ ...asset, fileName: asset.name, fileSize: asset.size })),
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Could not open file picker." };
    }
  },
  uploadDraftEvidence,
  async discardDraftUpload(id: string) {
    await api.request<void>(`/media/uploads/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
  },
  uploadProfilePicture: upload,
  async uploadProfilePictureWithPicker(option: "camera" | "gallery"): Promise<UploadResult> {
    const result = await pickImage(option === "camera");
    const asset = result.assets?.[0];
    return asset ? upload(asset.uri) : { success: false, error: result.success ? undefined : result.error };
  },
  async deleteFileByUrl(reference: string): Promise<UploadResult> {
    if (!reference.startsWith("/api/media/")) return { success: false };
    try {
      await api.request<void>(reference.slice(4), { method: "DELETE" });
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Could not remove attachment." };
    }
  },
};

export default media;
