import { currentRequest } from "encore.dev";
import { files } from "~encore/clients";

import type { tenantCaller } from "../../../../../../lib/authz";

/** What the upload endpoints store in the idempotency body: ids only, never a signed link. */
export interface StoredUploadStart {
  fileId: string;
}

/**
 * The caller's browser origin (the `Origin` header of this request), handed to the files service
 * so the Doha bucket's resumable session answers that origin's CORS checks; files keeps only a
 * plain https origin. A native app sends none.
 */
function callerOrigin(): string | undefined {
  const req = currentRequest();
  const o = req && req.type === "api-call" ? req.headers["origin"] : undefined;
  return typeof o === "string" && o ? o : undefined;
}

/**
 * The upload start the client receives, signed AFTER the idempotency helper: part links are
 * minted fresh and only while the caller's upload is still pending. Once it is complete a replay
 * answers the file with no parts (`uploadId` empty), so no link can overwrite stored bytes. With
 * the Doha bucket it carries one resumable session instead of parts; it is passed through to the
 * caller and kept nowhere (the idempotency body holds the file id only).
 */
export async function signedUploadStart(
  a: ReturnType<typeof tenantCaller>,
  ownerId: string,
  stored: StoredUploadStart,
) {
  const origin = callerOrigin();
  const up = await files.resignVideoUpload(
    { ownerId, fileId: stored.fileId, ...(origin ? { origin } : {}) },
    { authData: a },
  );
  return {
    fileId: stored.fileId,
    uploadId: up.uploadId,
    partSize: up.partSize,
    parts: up.parts,
    ...(up.resumable ? { resumable: up.resumable } : {}),
    expiresAt: up.expiresAt,
  };
}
