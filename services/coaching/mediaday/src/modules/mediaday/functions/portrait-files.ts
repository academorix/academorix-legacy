import { PORTRAIT_IMAGE_MIME } from "@academorix/domain";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coded } from "../../../../../../lib/errors";

/*
 * Every call this service makes to platform/files, in one place. No bytes are kept here: a file
 * is referenced by id, must be clean, of the right purpose and either unattached or already the
 * athlete's; bytes are read for the provider call only and dropped.
 */

export type CallOpts = { authData: AuthData } | undefined;

export const REFERENCE_PURPOSE = "portrait_reference";
export const KIT_PURPOSE = "portrait_kit";
export const RESULT_PURPOSE = "portrait_result";

export interface CheckedFile {
  id: string;
  mime: string;
  uploadedBy: string;
}

/**
 * The reference photo and kit photos exist, are clean images of the right purpose, and are not
 * attached to another record. Answers them in order (reference first). Throws a coded error.
 */
export async function checkFiles(
  athleteId: string,
  referenceFileId: string,
  kitFileIds: readonly string[],
  opts?: CallOpts,
): Promise<CheckedFile[]> {
  const wanted = [
    { id: referenceFileId, purpose: REFERENCE_PURPOSE },
    ...kitFileIds.map((id) => ({ id, purpose: KIT_PURPOSE })),
  ];
  const ids = wanted.map((w) => w.id);
  const [{ files: found }, { owners }] = await Promise.all([
    files.fileInfo({ fileIds: ids }, opts),
    files.fileOwners({ fileIds: ids }, opts),
  ]);
  const info = new Map(found.map((f) => [f.id, f]));
  const owner = new Map(owners.map((o) => [o.fileId, o.ownerId]));
  return wanted.map((w) => {
    const f = info.get(w.id);
    const o = owner.get(w.id) ?? null;
    // Attached to another athlete's record: indistinguishable from a missing file.
    if (!f || (o !== null && o !== athleteId))
      throw coded.notFound("mediaday_file_not_found", "file not found");
    if (f.purpose !== w.purpose || !(PORTRAIT_IMAGE_MIME as readonly string[]).includes(f.mime))
      throw coded.invalidArgument(
        "mediaday_file_wrong_kind",
        "The file was uploaded for something else or is not a photo",
      );
    if (f.status !== "clean")
      throw coded.failedPrecondition("mediaday_file_not_ready", "The photo isn't ready yet");
    return { id: f.id, mime: f.mime, uploadedBy: f.uploadedBy };
  });
}

/** Attach the caller's own uploads to the athlete (files checks the uploader and the purpose). */
export async function attachToAthlete(athleteId: string, fileIds: readonly string[]) {
  await files.attachFiles({
    fileIds: [...fileIds],
    ownerId: athleteId,
    readers: [],
    purposes: [REFERENCE_PURPOSE, KIT_PURPOSE],
  });
}

/** The bytes of one checked file, for the provider call only (never stored or logged). */
export async function readBytes(
  f: CheckedFile,
  opts: CallOpts,
): Promise<{ mime: string; bytes: Uint8Array }> {
  const c = await files.fileContent({ fileId: f.id, uploadedBy: f.uploadedBy }, opts);
  return { mime: c.mime, bytes: Buffer.from(c.base64, "base64") };
}

/** Store a made portrait as a private slot owned by the athlete; answers its file id. */
export async function storeResult(
  athleteId: string,
  asset: { mime: string; bytes: Uint8Array },
  opts: CallOpts,
): Promise<string> {
  const r = await files.storeGenerated(
    {
      purpose: RESULT_PURPOSE,
      ownerId: athleteId,
      name: "portrait",
      mime: asset.mime,
      base64: Buffer.from(asset.bytes).toString("base64"),
    },
    opts,
  );
  return r.file.id;
}

/** Remove files the athlete owns of one purpose (all of them, or the named ones). */
export async function removeFiles(
  athleteId: string,
  purpose: string,
  fileIds: readonly string[] | undefined,
  opts: CallOpts,
): Promise<void> {
  await files.removeOwnedFiles(
    { ownerId: athleteId, purpose, ...(fileIds ? { fileIds: [...fileIds] } : {}) },
    opts,
  );
}
