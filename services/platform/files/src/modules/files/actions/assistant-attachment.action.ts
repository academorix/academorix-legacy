import {
  ASSISTANT_ATTACHMENT_PURPOSE,
  ASSISTANT_ATTACHMENT_TYPES,
  CARE_SERVICE_FILE_PURPOSES,
  MAX_ASSISTANT_ATTACHMENTS,
  SPECIAL_CATEGORY_FILE_PURPOSES,
  assistantAttachmentVerdict,
  type AssistantAttachmentRefusal,
} from "@academorix/domain";
import { toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { careFiles } from "../services/bucket.service";
import { getOrm } from "../../../database/orm";
import { pgArrayLiteral } from "../functions/pg-array-literal.function";

/*
 * Assistant attachments (ACA-1513). A person attaches up to five images or PDFs to a chat
 * question; each is an upload with purpose `assistant_attachment` (images and PDFs only, the
 * document slot's 10 MB, scanned like every file, private bucket). The assistant names them by id
 * only. Two internal reads, both as the caller and both re-checking every rule
 * (`assistantAttachmentVerdict` in @academorix/domain):
 *
 * - `assistantAttachmentCheck`: the assistant's check before a question starts (a verdict per
 *   file, never a URL), so a refusal reaches the person with its own code before anything is spent;
 * - `assistantAttachmentUrls`: the AI engine's read for ONE model step: a signed GET URL per clean
 *   file, valid two minutes, handed to the provider and never stored, logged or audited (by the
 *   engine or here). Any refusal refuses the whole step.
 *
 * Refused: another person's file (not found), a file of any other purpose or attached to a record
 * (a care-service or special-category file is never read by AI), a file whose server-side hash
 * matches a care-service or special-category file of the academy (the same papers uploaded again),
 * a file not scanned clean, another type or over 10 MB. The hash is the server's own: it is taken
 * from the stored bytes when the upload completes (api.ts `completeUpload`).
 */

/** The signed link's life: long enough for the provider to fetch it during the step. */
export const ATTACHMENT_URL_TTL_S = 120;

/** Every purpose whose bytes the assistant must never send, matched by hash. */
const RESTRICTED_PURPOSES = [
  ...new Set([...CARE_SERVICE_FILE_PURPOSES, ...SPECIAL_CATEGORY_FILE_PURPOSES]),
];

export const isAssistantAttachment = (purpose: string): boolean =>
  purpose === ASSISTANT_ATTACHMENT_PURPOSE;

/** The MIME types an attachment upload may declare. */
export const attachmentMimeAllowed = (mime: string): boolean => !!ASSISTANT_ATTACHMENT_TYPES[mime];

/**
 * The hashes among `shas` that a care-service or special-category file of this academy has. Both
 * lists are bound as one array literal each (`pgArrayLiteral`): a JS array would be spread into a
 * comma list and Postgres would refuse the statement.
 */
async function restrictedHashes(em: EntityManager, shas: readonly string[]): Promise<Set<string>> {
  if (!shas.length) return new Set();
  const rows = await em.execute<{ sha256: string }[]>(
    `SELECT DISTINCT sha256 FROM files
      WHERE sha256 = ANY(?::text[])
        AND purpose = ANY(?::text[])
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [pgArrayLiteral(shas), pgArrayLiteral(RESTRICTED_PURPOSES)],
  );
  return new Set(rows.map((r) => r.sha256));
}

/** One file row as the verdict reads it (raw SQL inside the caller's tenant: RLS applies). */
interface AttachmentRow {
  id: string;
  purpose: string;
  owner_id: string | null;
  uploaded_by: string;
  status: string;
  mime: string;
  size_bytes: string | number;
  sha256: string | null;
  object_key: string;
}

export interface AttachmentVerdict {
  id: string;
  row: AttachmentRow | null;
  refusal: AssistantAttachmentRefusal | null;
}

/** The caller's verdict per named file (in the order named). */
async function verdicts(
  a: ReturnType<typeof tenantCaller>,
  fileIds: readonly string[],
): Promise<AttachmentVerdict[]> {
  if (fileIds.length > MAX_ASSISTANT_ATTACHMENTS)
    throw coded.invalidArgument(
      "files_assistant_attachment_refused",
      `at most ${MAX_ASSISTANT_ATTACHMENTS} attachments`,
    );
  const uuids = fileIds.flatMap((id) => {
    const u = tryFromPublicId("file", id);
    return u ? [u] : [];
  });
  return withTenant(await getOrm(), a, async (em) => {
    const rows = uuids.length
      ? await em.execute<AttachmentRow[]>(
          `SELECT id::text, purpose, owner_id, uploaded_by::text, status, mime, size_bytes,
                  sha256, object_key
             FROM files
            WHERE id = ANY(?::uuid[])
              AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
          [pgArrayLiteral(uuids)],
        )
      : [];
    const byId = new Map(rows.map((r) => [toPublicId("file", r.id), r]));
    const hit = await restrictedHashes(
      em,
      rows.flatMap((r) => (isAssistantAttachment(r.purpose) && r.sha256 ? [r.sha256] : [])),
    );
    return fileIds.map((id) => {
      const row = byId.get(id) ?? null;
      const refusal = assistantAttachmentVerdict(
        row && {
          purpose: row.purpose,
          ownerId: row.owner_id,
          uploadedBy: toPublicId("user", row.uploaded_by),
          status: row.status,
          mime: row.mime,
          sizeBytes: Number(row.size_bytes),
          matchesRestricted: !!row.sha256 && hit.has(row.sha256),
        },
        a.userID,
      );
      return { id, row, refusal };
    });
  });
}

export interface AttachmentCheckWire {
  id: string;
  /** Null when the assistant may send the file; else the stable refusal code. */
  refusal: AssistantAttachmentRefusal | null;
  /** Only for a file that passed: its type and size (never a name or a URL). */
  mime: string | null;
  sizeBytes: number | null;
}

/** The assistant's check of a question's attachments, as the caller (no URL is signed). */
export const assistantAttachmentCheck = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/assistant-attachments/check",
  },
  async (req: { fileIds: string[] }): Promise<{ files: AttachmentCheckWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return {
        files: (await verdicts(a, req.fileIds ?? [])).map((v) => ({
          id: v.id,
          refusal: v.refusal,
          mime: v.refusal || !v.row ? null : v.row.mime,
          sizeBytes: v.refusal || !v.row ? null : Number(v.row.size_bytes),
        })),
      };
    }),
);

/**
 * The engine's read for one model step: a two-minute signed URL per attachment, every rule checked
 * again as the caller. Any refusal refuses all of them (`files_assistant_attachment_refused`, a
 * fixed sentence: nothing says which file or why). The URLs are never stored, logged or audited.
 */
export const assistantAttachmentUrls = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/assistant-attachments/urls",
    sensitive: true,
  },
  async (req: { fileIds: string[] }): Promise<{ files: { mime: string; url: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const checked = await verdicts(a, req.fileIds ?? []);
      const rows = checked.flatMap((v) => (v.refusal === null && v.row ? [v.row] : []));
      if (rows.length !== checked.length)
        throw coded.failedPrecondition(
          "files_assistant_attachment_refused",
          "An attachment can't be sent to Academorix AI",
        );
      const files: { mime: string; url: string }[] = [];
      for (const row of rows) {
        const signed = await careFiles.signedDownloadUrl(row.object_key, {
          ttl: ATTACHMENT_URL_TTL_S,
        });
        files.push({ mime: row.mime, url: signed.url });
      }
      return { files };
    }),
);
