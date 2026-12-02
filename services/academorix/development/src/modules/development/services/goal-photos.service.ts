import { ageOn, checkInPhotoDecision, GOAL_CHECK_IN_MAX_PHOTOS } from "@academorix/domain";
import { tryFromPublicId } from "@academorix/db";
import { APIError, ErrCode } from "encore.dev/api";
import { files } from "~encore/clients";

import { coded } from "#lib/errors";
import { GoalCheckInRow, type DevAthlete } from "../../../database/entities/entities";
import type { Em } from "../functions/model.function";
import type { GoalCheckInPhotoWire } from "../functions/wire.function";

/*
 * Check-in photos (row 2.33). A photo is the caller's own `goal_photo` upload in platform/files
 * (private bucket, virus-scanned); the check-in keeps its id only. Attaching makes the check-in
 * the file's owner, so a URL is signed per read through `ownedFileUrl` and never stored. The
 * shown copy is the 1024 px WebP files derives after a clean scan (EXIF / GPS stripped). The
 * minors photo-consent rule (the one certificates and the player card use) gates both ends: no
 * photo is accepted for a minor without consent, and none is served once consent is withdrawn.
 */

export const GOAL_PHOTO_PURPOSE = "goal_photo";
const SHOWN_VARIANT = "1024";

const decisionFor = (athlete: Pick<DevAthlete, "dateOfBirth" | "photoConsent">) =>
  checkInPhotoDecision({
    age: ageOn(athlete.dateOfBirth),
    guardianConsent: athlete.photoConsent,
  });

/** The minors consent rule for this athlete's check-in photos. */
export const checkInPhotosAllowed = (
  athlete: Pick<DevAthlete, "dateOfBirth" | "photoConsent"> | undefined,
): boolean => !!athlete && decisionFor(athlete).allowed;

/** The request's photo ids, de-duplicated and checked for shape and count. */
export function checkInPhotoIds(input: readonly string[] | null | undefined): string[] {
  const ids = [...new Set(input ?? [])];
  if (ids.length > GOAL_CHECK_IN_MAX_PHOTOS)
    throw coded.invalidArgument(
      "development_add_up_to_photos",
      `Add up to ${GOAL_CHECK_IN_MAX_PHOTOS} photos`,
    );
  if (ids.some((id) => !tryFromPublicId("file", id)))
    throw coded.invalidArgument("development_that_photo_was_not_found", "That photo wasn't found");
  return ids;
}

/**
 * Attach the caller's own `goal_photo` image uploads to the check-in. A photo already on another
 * check-in is refused, so one check-in can't take a photo away from another. Files refuses a
 * file the caller didn't upload, one still uploading and one the scan quarantined.
 */
export async function attachCheckInPhotos(
  em: Em,
  athlete: DevAthlete,
  checkInId: string,
  fileIds: readonly string[],
): Promise<void> {
  if (!fileIds.length) return;
  const decision = decisionFor(athlete);
  if (!decision.allowed)
    throw coded.failedPrecondition("development_goal_photos_failed_precondition", decision.reason);
  const { files: found } = await files.fileInfo({ fileIds: [...fileIds] });
  if (
    found.length !== fileIds.length ||
    found.some((f) => f.purpose !== GOAL_PHOTO_PURPOSE || !f.mime.startsWith("image/"))
  )
    throw coded.invalidArgument(
      "development_check_in_photo_must_be_image_uploaded",
      "A check-in photo must be an image uploaded as a goal photo",
    );
  const taken = await em.count(GoalCheckInRow, {
    photoFileIds: { $overlap: [...fileIds] },
  });
  if (taken > 0)
    throw coded.invalidArgument(
      "development_that_photo_is_already_on_another_check",
      "That photo is already on another check-in",
    );
  await files.attachFiles({ fileIds: [...fileIds], ownerId: checkInId, readers: [] });
}

/**
 * Signed URLs for a check-in's photos. `url` is null while the scan runs (or the file couldn't
 * be cleared); a photo files no longer holds is left out.
 */
export async function signCheckInPhotos(
  checkInId: string,
  fileIds: readonly string[],
): Promise<GoalCheckInPhotoWire[]> {
  const out = await Promise.all(
    fileIds.map(async (fileId): Promise<GoalCheckInPhotoWire | null> => {
      try {
        const signed = await files.ownedFileUrl({
          fileId,
          ownerId: checkInId,
          purpose: GOAL_PHOTO_PURPOSE,
          variant: SHOWN_VARIANT,
        });
        return { fileId, url: signed.url };
      } catch (e) {
        if (e instanceof APIError && e.code === ErrCode.NotFound) return null;
        return { fileId, url: null };
      }
    }),
  );
  return out.filter((p): p is GoalCheckInPhotoWire => p !== null);
}
