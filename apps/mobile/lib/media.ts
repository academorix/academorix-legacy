import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as SecureStore from "expo-secure-store";

/*
 * Photos for pickup people and document scans, over expo-image-picker. There is no object
 * storage yet (files service, 2C-1), so a picked image is copied into the app's own document
 * directory — `pending-uploads/` — and its local `file://` URI is what the record keeps. When
 * storage exists, the upload step replaces the URI with the stored object's reference.
 * Nothing leaves the phone today.
 */

export type ImageSource = "camera" | "library";

export type PickImageResult =
  | { ok: true; uri: string; width: number; height: number }
  | { ok: false; reason: "cancelled" | "denied" | "unavailable" };

const PENDING = "pending-uploads";

export async function pickImage(
  source: ImageSource,
  opts: { aspect?: [number, number]; purpose: "pickup-photo" | "document" | "card-photo" },
): Promise<PickImageResult> {
  try {
    const permission =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return { ok: false, reason: "denied" };
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      allowsEditing: opts.purpose !== "document",
      aspect: opts.aspect,
      quality: 0.7,
      exif: false,
    };
    const res =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return { ok: false, reason: "cancelled" };
    return {
      ok: true,
      uri: keepLocally(asset.uri, opts.purpose),
      width: asset.width,
      height: asset.height,
    };
  } catch {
    // The simulator has no camera: launchCameraAsync throws there.
    return { ok: false, reason: "unavailable" };
  }
}

/** Copies a picker temp file into the app's documents (the picker's cache copy can be purged). */
function keepLocally(uri: string, purpose: string): string {
  try {
    const dir = new Directory(Paths.document, PENDING);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const ext = uri.split(".").pop()?.toLowerCase() || "jpg";
    const dest = new File(dir, `${purpose}-${Date.now()}.${ext}`);
    new File(uri).copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

/** Removes a local pending file (e.g. the person removed the photo before saving). */
export function discardLocal(uri: string | null | undefined): void {
  if (!uri?.startsWith("file://") || !uri.includes(`/${PENDING}/`)) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* best effort */
  }
}

export function isLocalUri(ref: string | null | undefined): ref is string {
  return !!ref && ref.startsWith("file://");
}

const PENDING_KEY = "academorix.pendingUploads";

/**
 * Remembers which record a local file belongs to, so the upload step (when storage exists)
 * can find it: `{ "document:doc_…": "file://…" }` in SecureStore.
 */
export function rememberPendingUpload(recordKey: string, uri: string): void {
  try {
    const all = JSON.parse(SecureStore.getItem(PENDING_KEY) ?? "{}") as Record<string, string>;
    all[recordKey] = uri;
    SecureStore.setItem(PENDING_KEY, JSON.stringify(all));
  } catch {
    /* best effort — the file stays in pending-uploads either way */
  }
}
