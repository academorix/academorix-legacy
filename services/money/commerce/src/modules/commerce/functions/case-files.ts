import { fromPublicId } from "@academorix/db";
import { coded } from "../../../../../../lib/errors";

import { files } from "~encore/clients";

/*
 * Files on a support case note (row 15.30): `commerce_attachment` uploads in platform/files,
 * owned by the case. Staff with `cases.manage` read them (files' rule); a family-visible note's
 * files are granted to the payer, an internal note's never are.
 */

const MAX_NOTE_FILES = 5;

/** The caller's own `commerce_attachment` uploads for one note (deduplicated, up to 5). */
export async function noteFiles(
  userId: string,
  ids: readonly string[] | undefined,
): Promise<string[]> {
  const out = [...new Set(ids ?? [])];
  if (out.length > MAX_NOTE_FILES)
    throw coded.invalidArgument("commerce_attach_up_to_5_files", "Attach up to 5 files");
  if (!out.length) return out;
  for (const id of out) fromPublicId("file", id);
  const { files: found } = await files.fileInfo({ fileIds: out });
  if (
    found.length !== out.length ||
    found.some((f) => f.purpose !== "commerce_attachment" || f.uploadedBy !== userId)
  )
    throw coded.invalidArgument(
      "commerce_attach_files_you_uploaded_for_this_case",
      "Attach files you uploaded for this case",
    );
  return out;
}

/** Attach a note's files to the case, readable by `readers` besides case staff. */
export async function attachNoteFiles(
  caseId: string,
  fileIds: readonly string[],
  readers: readonly string[],
): Promise<void> {
  if (fileIds.length)
    await files.attachFiles({ fileIds: [...fileIds], ownerId: caseId, readers: [...readers] });
}
