import { liftSubject } from "@/src/build/modules/subject-lift";

import { pickImage, type ImageSource, type PickImageResult } from "./media.function";

/*
 * The player-card photo: pick (the existing image picker, cropped 3:4), then lift the
 * subject on device (iOS 17+ Vision — `modules/subject-lift`). Where lifting isn't
 * available (Android, older iOS, a build without the module) or finds no person, the card
 * uses the original photo with a gradient mask. Nothing is uploaded for background removal.
 */

export type CardPhotoResult =
  | { ok: true; photoUri: string; cutoutUri: string | null }
  | Extract<PickImageResult, { ok: false }>;

export async function pickCardPhoto(
  source: ImageSource,
  onLifting?: () => void,
): Promise<CardPhotoResult> {
  const picked = await pickImage(source, { purpose: "card-photo", aspect: [3, 4] });
  if (!picked.ok) return picked;
  onLifting?.();
  const cutoutUri = await liftSubject(picked.uri);
  return { ok: true, photoUri: picked.uri, cutoutUri };
}
