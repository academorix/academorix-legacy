import { fromPublicId } from "@academorix/db";
import { MATCH_NOTE_PURPOSE } from "@academorix/domain";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { idem } from "../../../../../../platform/service-kit/testing";
import { careFiles } from "../../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan.action";

/*
 * Test helper for the spoken-note suites (never called by service code): a voice recording as a
 * coach's app makes it, uploaded and checked through the files service's own path.
 */

/** The first bytes of an M4A file (the content check by type reads the `ftyp` box). */
export const M4A_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftypM4A ", "latin1"),
  Buffer.alloc(32),
]);

/** A voice recording `who` uploaded under `purpose`, checked and clean (the local scan runs inline). */
export async function recording(
  who: AuthData,
  tenantId: string,
  over: { purpose?: string; durationSeconds?: number } = {},
): Promise<string> {
  const purpose = over.purpose ?? MATCH_NOTE_PURPOSE;
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
      name: "match note.m4a",
      mime: "audio/mp4",
      sizeBytes: M4A_BYTES.length,
      durationSeconds: over.durationSeconds ?? 42,
    },
    { authData: who },
  );
  const key = `${fromPublicId("tenant", tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, M4A_BYTES, { contentType: "audio/mp4" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: who });
  await onFileUploaded({
    version: 1,
    dedupeKey: `x-${up.file.id}`,
    tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "audio/mp4",
    sizeBytes: M4A_BYTES.length,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}
