import type { UploadSource } from "@academorix/api";

import { pickedPhotoMime, pickedPhotoName } from "./attachments-model";

/*
 * Photos for an assistant question (ACA-1513): the photo library only (never the camera), up to
 * the room the question has left, no EXIF (no location or device data), HEIC handed over as JPEG.
 * Each photo is read into a named Blob for `useAssistantAttachments().add`, which checks it
 * against the server's rule and uploads it; nothing is copied into the app's own folders, so
 * nothing stays on the phone. Loaded lazily so a build without the native module still runs and
 * answers "unavailable".
 */

export type PickPhotosResult =
  | { ok: true; files: UploadSource[] }
  | { ok: false; reason: "cancelled" | "denied" | "unavailable" };

export async function pickAssistantPhotos(room: number): Promise<PickPhotosResult> {
  try {
    // The OS prompt for the photo library is lib/media's.
    const { pickerAllowed } = await import("@/src/functions/media.function");
    if (!(await pickerAllowed("library"))) return { ok: false, reason: "denied" };
    const picker = await import("expo-image-picker");
    const res = await picker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, room),
      exif: false,
      preferredAssetRepresentationMode:
        picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (res.canceled || !res.assets.length) return { ok: false, reason: "cancelled" };
    const now = Date.now();
    const files = await Promise.all(
      res.assets.map(async (asset, i) => {
        const mime = pickedPhotoMime(asset);
        const blob = await (await fetch(asset.uri)).blob();
        // Blob.type is read-only: a blob without one is re-wrapped with the photo's type.
        const typed = blob.type ? blob : new Blob([blob], { type: mime });
        return Object.assign(typed, { name: pickedPhotoName(asset, mime, now, i) });
      }),
    );
    return { ok: true, files };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
