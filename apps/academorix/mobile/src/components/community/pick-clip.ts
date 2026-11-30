import type { FileDraft } from "@academorix/domain";

import { assetDraft, loadImagePicker } from "@/src/functions/picker-asset.function";

/**
 * Pick one video clip from the library (the same `expo-image-picker` the photo picker uses, no new
 * dependency). The picker is asked to cap the length; the server checks it again.
 */
export async function pickClip(maxSeconds: number): Promise<FileDraft | null> {
  const picker = await loadImagePicker();
  const r = await picker.launchImageLibraryAsync({
    mediaTypes: ["videos"],
    videoMaxDuration: maxSeconds,
    quality: 0.8,
  });
  if (r.canceled || !r.assets[0]) return null;
  return assetDraft("clip", r.assets[0], Date.now());
}
