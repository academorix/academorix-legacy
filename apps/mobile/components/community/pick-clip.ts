import type { FileDraft } from "@academorix/domain";
import type * as ImagePicker from "expo-image-picker";

/**
 * Pick one video clip from the library (the same `expo-image-picker` the photo picker uses, no new
 * dependency). The picker is asked to cap the length; the server checks it again. Loaded lazily so a
 * build without the native module answers with a readable error.
 */
export async function pickClip(maxSeconds: number): Promise<FileDraft | null> {
  let picker: typeof ImagePicker;
  try {
    picker = await import("expo-image-picker");
  } catch {
    throw new Error("Attaching files needs the latest app build.");
  }
  const r = await picker.launchImageLibraryAsync({
    mediaTypes: ["videos"],
    videoMaxDuration: maxSeconds,
    quality: 0.8,
  });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  const mime = a.mimeType ?? "video/mp4";
  return {
    name: a.fileName ?? `clip-${Date.now()}.${mime === "video/quicktime" ? "mov" : "mp4"}`,
    mime,
    sizeBytes: a.fileSize ?? 5_000_000,
    url: a.uri,
  };
}
