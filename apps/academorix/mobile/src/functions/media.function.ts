import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as SecureStore from "expo-secure-store";

import { pickerOptions, type PickPurpose } from "./picker-options.function";

/*
 * Photos for pickup people, document scans, goal check-ins and staff official photos, over
 * expo-image-picker. A picked image is
 * copied into the app's own document directory — `pending-uploads/` — until its screen saves
 * it: a document photo is then uploaded through the files service (`useFileUpload`) and the
 * local copy discarded; a pickup photo still stays on the phone (its record keeps the URI).
 */

export type ImageSource = "camera" | "library";

export type PickImageResult =
  | { ok: true; uri: string; width: number; height: number }
  | { ok: false; reason: "cancelled" | "denied" | "unavailable" };

const PENDING = "pending-uploads";

/**
 * The image picker's own OS prompt for the camera or the photo library; a screen gates the camera
 * on the permission primer first (spec 057 V.34), so this is a no-op once that is granted.
 */
export async function pickerAllowed(source: ImageSource): Promise<boolean> {
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  return permission.granted;
}

export async function pickImage(
  source: ImageSource,
  opts: {
    aspect?: [number, number];
    purpose: PickPurpose;
  },
): Promise<PickImageResult> {
  try {
    if (!(await pickerAllowed(source))) return { ok: false, reason: "denied" };
    const options = pickerOptions(opts.purpose, opts.aspect);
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

/** The local photo still waiting for `recordKey`'s upload, when its file is still on the phone. */
export function pendingUploadFor(recordKey: string): string | null {
  try {
    const all = JSON.parse(SecureStore.getItem(PENDING_KEY) ?? "{}") as Record<string, string>;
    const uri = all[recordKey];
    return uri && new File(uri).exists ? uri : null;
  } catch {
    return null;
  }
}

/** Drops `recordKey`'s pending photo (uploaded, or gone) and its local file. */
export function forgetPendingUpload(recordKey: string): void {
  try {
    const all = JSON.parse(SecureStore.getItem(PENDING_KEY) ?? "{}") as Record<string, string>;
    discardLocal(all[recordKey]);
    delete all[recordKey];
    SecureStore.setItem(PENDING_KEY, JSON.stringify(all));
  } catch {
    /* best effort */
  }
}
