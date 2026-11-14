import type { ImagePickerOptions } from "expo-image-picker";

/** What a picked photo is for: it decides the crop and the pending file's name. */
export type PickPurpose = "pickup-photo" | "document" | "card-photo" | "goal-photo" | "staff-photo";

/**
 * The image picker's options for a purpose (pure, so the crop rules are unit-tested). Document
 * scans and goal check-ins keep the whole picture; the rest open the system cropper. A staff
 * official photo is always a square crop (it is shown in a round mask everywhere). No EXIF: the
 * picked file carries no location or device data.
 */
export function pickerOptions(purpose: PickPurpose, aspect?: [number, number]): ImagePickerOptions {
  return {
    mediaTypes: ["images"],
    allowsEditing: purpose !== "document" && purpose !== "goal-photo",
    aspect: purpose === "staff-photo" ? [1, 1] : aspect,
    quality: 0.7,
    exif: false,
  };
}
