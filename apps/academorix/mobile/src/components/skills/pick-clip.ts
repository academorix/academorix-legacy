import { SKILL_CLIP_MAX_SECONDS } from "@academorix/domain";

import { assetExtension } from "@/src/functions/picker-asset.function";

/*
 * Film or pick a skills challenge clip (AI scope wave 2) with expo-image-picker, already in the
 * app: the camera records at most 60 seconds (`videoMaxDuration`), a picked clip longer than that
 * is refused here (and again by the server). The clip is read into a Blob for the signed
 * multipart upload; nothing is kept on the phone after it is sent. Loaded lazily so a build
 * without the native module still runs and answers "unavailable".
 */

export interface SkillClip {
  file: Blob & { name: string; type: string };
  durationS: number;
}

export type PickClipResult =
  | { ok: true; clip: SkillClip }
  | { ok: false; reason: "cancelled" | "denied" | "unavailable" | "too_long" };

export async function pickSkillClip(source: "camera" | "library"): Promise<PickClipResult> {
  try {
    // The OS prompt is lib/media's; the record screen shows the camera primer before it.
    const { pickerAllowed } = await import("@/src/functions/media.function");
    if (!(await pickerAllowed(source))) return { ok: false, reason: "denied" };
    const picker = await import("expo-image-picker");
    const options = {
      mediaTypes: ["videos"] as ("videos" | "images")[],
      videoMaxDuration: SKILL_CLIP_MAX_SECONDS,
      allowsEditing: false,
      exif: false,
    };
    const res =
      source === "camera"
        ? await picker.launchCameraAsync(options)
        : await picker.launchImageLibraryAsync(options);
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return { ok: false, reason: "cancelled" };
    // expo-image-picker reports the duration in milliseconds.
    const durationS = asset.duration ? asset.duration / 1000 : SKILL_CLIP_MAX_SECONDS;
    if (durationS > SKILL_CLIP_MAX_SECONDS + 1) return { ok: false, reason: "too_long" };
    const mime = asset.mimeType === "video/quicktime" ? "video/quicktime" : "video/mp4";
    const blob = await (await fetch(asset.uri)).blob();
    const name = asset.fileName ?? `skills-${Date.now()}.${assetExtension("clip", mime)}`;
    // Blob.type is read-only: a blob without one is re-wrapped with the clip's type.
    const typed = blob.type ? blob : new Blob([blob], { type: mime });
    const file = Object.assign(typed, { name }) as SkillClip["file"];
    return { ok: true, clip: { file, durationS: Math.round(durationS * 10) / 10 } };
  } catch {
    // The simulator has no camera: launchCameraAsync throws there.
    return { ok: false, reason: "unavailable" };
  }
}
