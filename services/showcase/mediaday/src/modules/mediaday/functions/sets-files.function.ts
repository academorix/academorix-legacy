import { PORTRAIT_IMAGE_MIME, type MediadayKitCheck } from "@academorix/domain";
import { files } from "~encore/clients";

import { coded } from "#lib/errors";
import { KIT_PURPOSE, REFERENCE_PURPOSE, type CallOpts } from "./portrait-files.function";

/*
 * The files Media day sets take (ACA-867 slice 2), checked through platform/files by id: no bytes,
 * no URL, nothing kept here but the id.
 *
 *   checkKitPhoto        a kit photo for the academy look: the caller's own clean, unattached
 *                        `portrait_kit` image (an object, never a person). Left unattached: the
 *                        academy-owned `kit_reference` slot is ruling 5 (a platform/files change).
 *   kitCheck             the photo's check word. The provider is the local fake, so the check is
 *                        too: every clean image is `sharp` (the real sharpness / has-a-person check
 *                        waits for the privacy review, ruling 7).
 *   checkReferencePhoto  an athlete's reference photo: the caller's own clean `portrait_reference`
 *                        image, unattached or already the athlete's.
 */

interface Found {
  id: string;
  purpose: string;
  mime: string;
  status: string;
  uploadedBy: string;
  owner: string | null;
}

async function found(fileId: string, opts?: CallOpts): Promise<Found | null> {
  const [{ files: info }, { owners }] = await Promise.all([
    files.fileInfo({ fileIds: [fileId] }, opts),
    files.fileOwners({ fileIds: [fileId] }, opts),
  ]);
  const f = info.find((x) => x.id === fileId);
  if (!f) return null;
  return {
    id: f.id,
    purpose: f.purpose,
    mime: f.mime,
    status: f.status,
    uploadedBy: f.uploadedBy,
    owner: owners.find((o) => o.fileId === fileId)?.ownerId ?? null,
  };
}

const notFound = () => coded.notFound("mediaday_file_not_found", "file not found");

function checkKind(f: Found, purpose: string) {
  if (f.purpose !== purpose || !(PORTRAIT_IMAGE_MIME as readonly string[]).includes(f.mime))
    throw coded.invalidArgument(
      "mediaday_file_wrong_kind",
      "The file was uploaded for something else or is not a photo",
    );
  if (f.status !== "clean")
    throw coded.failedPrecondition("mediaday_file_not_ready", "The photo isn't ready yet");
}

/** A new kit photo for the look: the caller's own clean, unattached `portrait_kit` image. */
export async function checkKitPhoto(fileId: string, uploadedBy: string): Promise<void> {
  const f = await found(fileId);
  // Someone else's upload, or a photo already attached to a record: indistinguishable from missing.
  if (!f || f.owner !== null || f.uploadedBy !== uploadedBy) throw notFound();
  checkKind(f, KIT_PURPOSE);
}

/** The check word of a clean kit photo under the local fake (deterministic). */
export function kitCheck(): MediadayKitCheck {
  return "sharp";
}

/**
 * A reference photo for `athleteId`: the caller's own clean `portrait_reference` image, not yet
 * attached, or already the athlete's own.
 */
export async function checkReferencePhoto(
  athleteId: string,
  fileId: string,
  uploadedBy: string,
): Promise<void> {
  const f = await found(fileId);
  if (!f) throw notFound();
  if (f.owner !== null && f.owner !== athleteId) throw notFound();
  if (f.owner === null && f.uploadedBy !== uploadedBy) throw notFound();
  checkKind(f, REFERENCE_PURPOSE);
}
