import type { FileDraft } from "@academorix/domain";
import type * as ImagePicker from "expo-image-picker";

/**
 * Pick a photo / scan for a file slot. Until object storage exists the file stays on the
 * device: the slot carries its local URI (never uploaded). Loaded lazily so a build without
 * the image-picker native module still runs — it answers with a readable error instead.
 */
export async function pickFile(): Promise<FileDraft | null> {
  let picker: typeof ImagePicker;
  try {
    picker = await import("expo-image-picker");
  } catch {
    throw new Error("Attaching files needs the latest app build.");
  }
  const r = await picker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  const mime = a.mimeType ?? "image/jpeg";
  return {
    name: a.fileName ?? `photo-${Date.now()}.${mime === "image/png" ? "png" : "jpg"}`,
    mime,
    sizeBytes: a.fileSize ?? 500_000,
    url: a.uri,
  };
}
