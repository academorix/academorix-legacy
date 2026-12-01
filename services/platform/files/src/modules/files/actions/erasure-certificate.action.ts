import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { careFiles } from "../services/bucket.service";
import { getOrm } from "../../../database/orm";
import { withStorageRetry } from "../services/storage-retry.service";

/*
 * The certificate of erasure (ACA-854, apps/academorix/docs/src/internal/policies/tenant-erasure.md): one factual PDF per
 * erased academy, made by tenancy once every service has reported, and kept here in the private
 * `care-files` bucket (signed URLs only, never public) for the academy's snapshotted
 * `retention.audit.years`. Its row lives in `erasure_certificates` (RLS ENABLE + FORCE), not in
 * `files`: the certificate is made after the erasure, and files' tenant erasure keeps this table
 * as a carve-out, so a redelivered `due` can't take it away. Internal only: tenancy stores and
 * removes it; tenancy and identity ask for a signed URL after their own check against the owner
 * recorded at closing. No person data: the PDF carries the academy name, dates, service names and
 * table names only.
 */

const PDF_MIME = "application/pdf";
/** A certificate is a page or two of text. */
export const CERTIFICATE_MAX_BYTES = 2 * 1024 * 1024;
/** A console download: five minutes, like every other download. */
const CONSOLE_TTL_S = 5 * 60;
/** The emailed link: seven days, the longest a presigned URL lives. */
const EMAIL_TTL_S = 7 * 24 * 60 * 60;

/**
 * The folder under the academy's `<tenant uuid>/` prefix that holds its certificate. Files' tenant
 * erasure sweeps that prefix and leaves this folder alone (erasure.ts), like the table.
 */
export const CERTIFICATE_DIR = "erasure-certificate/";

const objectKey = (tenantId: string, fileId: string) =>
  `${fromPublicId("tenant", tenantId)}/${CERTIFICATE_DIR}${fromPublicId("file", fileId)}.pdf`;

interface CertificateRow {
  id: string;
  object_key: string;
}

async function certificateOf(tenantId: string): Promise<CertificateRow | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<CertificateRow[]>(
      `SELECT id::text AS id, object_key FROM erasure_certificates WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return rows[0] ?? null;
}

/** Store an academy's certificate. Idempotent: an academy has one, and a second call returns it. */
export const storeErasureCertificate = api(
  { expose: false, method: "POST", path: "/internal/files/erasure-certificate" },
  async (req: { tenantId: string; base64: string }): Promise<{ fileId: string }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      const existing = await certificateOf(req.tenantId);
      if (existing) return { fileId: toPublicId("file", existing.id) };
      const bytes = Buffer.from(req.base64, "base64");
      if (
        bytes.length === 0 ||
        bytes.length > CERTIFICATE_MAX_BYTES ||
        bytes.subarray(0, 5).toString("latin1") !== "%PDF-"
      )
        throw coded.invalidArgument(
          "files_erasure_certificate_is_not_a_pdf",
          "the erasure certificate must be a PDF of at most 2 MB",
        );
      const fileId = newPublicId("file");
      const key = objectKey(req.tenantId, fileId);
      // The object first (no transaction open), then the row in one short transaction.
      await withStorageRetry(() => careFiles.upload(key, bytes, { contentType: PDF_MIME }));
      const inserted = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<{ id: string }[]>(
          `INSERT INTO erasure_certificates (id, tenant_id, object_key, size_bytes, sha256, created_at)
           VALUES (?::uuid, ?::uuid, ?, ?, ?, now())
           ON CONFLICT (tenant_id) DO NOTHING
           RETURNING id::text AS id`,
          [
            fromPublicId("file", fileId),
            fromPublicId("tenant", req.tenantId),
            key,
            bytes.length,
            createHash("sha256").update(bytes).digest("hex"),
          ],
        ),
      );
      if (inserted.length) return { fileId };
      // A concurrent call won: drop our copy and answer with theirs.
      await careFiles.remove(key).catch(() => undefined);
      const won = await certificateOf(req.tenantId);
      if (!won) throw coded.notFound("files_file_not_found", "file not found");
      return { fileId: toPublicId("file", won.id) };
    }),
);

/**
 * A signed URL for an academy's certificate. The caller has already checked the reader against
 * the owner recorded at closing; `use` picks the lifetime (console: 5 minutes, email: 7 days).
 */
export const erasureCertificateUrl = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/files/erasure-certificate/url",
    sensitive: true,
  },
  async (req: {
    tenantId: string;
    fileId: string;
    use: "console" | "email";
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      fromPublicId("file", req.fileId);
      const row = await certificateOf(req.tenantId);
      if (!row || toPublicId("file", row.id) !== req.fileId)
        throw coded.notFound("files_file_not_found", "file not found");
      const ttl = req.use === "email" ? EMAIL_TTL_S : CONSOLE_TTL_S;
      const signed = await careFiles.signedDownloadUrl(row.object_key, { ttl });
      return { url: signed.url, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
    }),
);

/**
 * Remove an academy's certificate at the end of its retention (tenancy's daily sweep). The object
 * goes first (retried, no transaction open; already gone counts as removed), then the row. A
 * failed delete throws and the row stays for the next day's run.
 */
export const removeErasureCertificate = api(
  { expose: false, method: "POST", path: "/internal/files/erasure-certificate/remove" },
  async (req: { tenantId: string; fileId: string }): Promise<{ removed: boolean }> =>
    guard(async () => {
      fromPublicId("file", req.fileId);
      const row = await certificateOf(req.tenantId);
      if (!row || toPublicId("file", row.id) !== req.fileId) return { removed: false };
      await withStorageRetry(() => careFiles.remove(row.object_key));
      await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute(`DELETE FROM erasure_certificates WHERE id = ?::uuid`, [row.id]),
      );
      return { removed: true };
    }),
);
