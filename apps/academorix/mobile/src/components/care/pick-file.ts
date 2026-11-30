import type { FileDraft } from "@academorix/domain";

import { assetDraft, loadImagePicker } from "@/src/functions/picker-asset.function";

/**
 * Pick a photo / scan for a file slot. Until object storage exists the file stays on the
 * device: the slot carries its local URI (never uploaded).
 */
export async function pickFile(): Promise<FileDraft | null> {
  const picker = await loadImagePicker();
  const r = await picker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
  if (r.canceled || !r.assets[0]) return null;
  return assetDraft("photo", r.assets[0], Date.now());
}
