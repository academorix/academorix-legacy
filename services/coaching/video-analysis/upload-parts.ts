import { files } from "~encore/clients";

import type { tenantCaller } from "../../lib/authz";

/** What the upload endpoints store in the idempotency body: ids only, never a signed link. */
export interface StoredUploadStart {
  fileId: string;
}

/**
 * The upload start the client receives, signed AFTER the idempotency helper: part links are
 * minted fresh and only while the caller's upload is still pending. Once it is complete a replay
 * answers the file with no parts (`uploadId` empty), so no link can overwrite stored bytes.
 */
export async function signedUploadStart(
  a: ReturnType<typeof tenantCaller>,
  ownerId: string,
  stored: StoredUploadStart,
) {
  const up = await files.resignVideoUpload({ ownerId, fileId: stored.fileId }, { authData: a });
  return {
    fileId: stored.fileId,
    uploadId: up.uploadId,
    partSize: up.partSize,
    parts: up.parts,
    expiresAt: up.expiresAt,
  };
}
