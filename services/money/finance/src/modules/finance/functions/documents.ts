import { fromPublicId } from "@academorix/db";
import { coded } from "../../../../../../lib/errors";

import { files } from "~encore/clients";

/*
 * Papers on a vendor or a recurring expense (row 15.30): `finance_document` uploads owned by the
 * record. Files' read rule lets `expenses.view` staff open them.
 */

const MAX_DOCUMENTS = 10;

/**
 * The record's papers after an edit: `requested` replaces `current` (omitted keeps it). Ids not
 * already on the record must be the caller's own `finance_document` uploads.
 */
export async function nextDocuments(
  userId: string,
  requested: readonly string[] | undefined,
  current: readonly string[],
): Promise<{ ids: string[]; added: string[] }> {
  if (requested === undefined) return { ids: [...current], added: [] };
  const ids = [...new Set(requested)];
  if (ids.length > MAX_DOCUMENTS)
    throw coded.invalidArgument("finance_attach_up_to_10_documents", "Attach up to 10 documents");
  const added = ids.filter((id) => !current.includes(id));
  for (const id of added) fromPublicId("file", id);
  if (added.length) {
    const { files: found } = await files.fileInfo({ fileIds: added });
    if (
      found.length !== added.length ||
      found.some((f) => f.purpose !== "finance_document" || f.uploadedBy !== userId)
    )
      throw coded.invalidArgument(
        "finance_attach_documents_you_uploaded_for_this_record",
        "Attach documents you uploaded for this record",
      );
  }
  return { ids, added };
}

/** Make the record the owner of its new papers. */
export async function attachDocuments(ownerId: string, added: readonly string[]): Promise<void> {
  if (added.length) await files.attachFiles({ fileIds: [...added], ownerId, readers: [] });
}
